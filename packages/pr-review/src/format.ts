import type { FileDiff } from "./diff.js";
import type { ReviewResult } from "./review.js";
import type { LeadFinding, Severity } from "./reviewers.js";

export const REVIEW_MARKER = "<!-- pos-multi-agent-review -->";

const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "🔴 Critical",
  major: "🟠 Major",
  minor: "🟡 Minor",
};

const VERDICT_LABEL = {
  approve: "✅ Looks good",
  comment: "💬 Comments, nothing blocking",
  request_changes: "⛔ Changes recommended before merge",
} as const;

export interface InlineComment {
  path: string;
  line: number;
  side: "RIGHT";
  body: string;
}

export interface ReviewPayload {
  body: string;
  comments: InlineComment[];
}

/** Opus 5.5 list prices per million tokens, for the cost line in the review. */
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };

export function estimateCostUsd(usage: ReviewResult["usage"]): number {
  return (
    (usage.inputTokens * PRICE.input +
      usage.outputTokens * PRICE.output +
      usage.cacheReadTokens * PRICE.cacheRead +
      usage.cacheWriteTokens * PRICE.cacheWrite) /
    1_000_000
  );
}

/**
 * Splits the lead reviewer's findings into inline comments (on lines GitHub will
 * accept) and a list in the review body (everything else).
 */
export function buildReviewPayload(result: ReviewResult, files: FileDiff[], omitted: string[] = []): ReviewPayload {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const comments: InlineComment[] = [];
  const general: LeadFinding[] = [];

  for (const finding of result.lead.findings) {
    const file = byPath.get(finding.path);
    if (file && finding.line > 0 && file.commentableLines.has(finding.line)) {
      comments.push({ path: finding.path, line: finding.line, side: "RIGHT", body: formatFinding(finding) });
    } else {
      general.push(finding);
    }
  }

  const counts = countBySeverity(result.lead.findings);
  const lines: string[] = [
    REVIEW_MARKER,
    `## Multi-agent review: ${VERDICT_LABEL[result.lead.verdict]}`,
    "",
    result.lead.summary,
    "",
    `**Findings:** ${counts.critical} critical, ${counts.major} major, ${counts.minor} minor` +
      (comments.length ? ` (${comments.length} inline)` : ""),
  ];

  if (general.length) {
    lines.push("", "### Findings outside the diff");
    for (const f of general) {
      const where = f.line > 0 ? `\`${f.path}:${f.line}\`` : `\`${f.path}\``;
      lines.push("", `**${SEVERITY_LABEL[f.severity]}** · ${where} · ${f.title}`, "", f.explanation);
      if (f.suggestion) lines.push("", `**Fix:** ${f.suggestion}`);
    }
  }

  lines.push("", "<details><summary>Reviewers</summary>", "");
  lines.push("| Reviewer | Raised | Kept |", "| --- | --- | --- |");
  for (const s of result.specialists) {
    const kept = result.lead.findings.filter((f) => f.reviewers.includes(s.reviewer.id)).length;
    const raised = s.error ? `failed: ${s.error}` : String(s.output?.findings.length ?? 0);
    lines.push(`| ${s.reviewer.name} | ${raised} | ${s.error ? "-" : kept} |`);
  }
  lines.push(
    "",
    `The lead reviewer checked each finding against the code and dropped ${result.lead.dropped} as unsupported or duplicate.`,
  );
  if (omitted.length) {
    lines.push("", `Too large to include in full, reviewed from the diff only: ${omitted.map((p) => `\`${p}\``).join(", ")}.`);
  }
  const u = result.usage;
  lines.push(
    "",
    `Model \`${result.model}\`, ${u.calls} calls, ${fmt(u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens)} input tokens ` +
      `(${fmt(u.cacheReadTokens)} from cache), ${fmt(u.outputTokens)} output tokens, about $${estimateCostUsd(u).toFixed(2)}.`,
    "",
    "</details>",
    "",
    "_Automated review by Claude. It can be wrong: treat findings as suggestions and use your judgment._",
  );

  return { body: lines.join("\n"), comments };
}

export function formatFinding(f: LeadFinding): string {
  const parts = [`**${SEVERITY_LABEL[f.severity]}: ${f.title}**`, "", f.explanation];
  if (f.suggestion) parts.push("", `**Fix:** ${f.suggestion}`);
  parts.push("", `<sub>Raised by ${f.reviewers.join(", ") || "lead"} · confidence ${f.confidence}</sub>`);
  return parts.join("\n");
}

function countBySeverity(findings: LeadFinding[]): Record<Severity, number> {
  const counts: Record<Severity, number> = { critical: 0, major: 0, minor: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}
