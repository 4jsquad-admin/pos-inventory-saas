import { describe, expect, it } from "vitest";
import { parseUnifiedDiff } from "../src/diff.js";
import { buildReviewPayload, estimateCostUsd, REVIEW_MARKER } from "../src/format.js";
import type { ReviewResult } from "../src/review.js";
import { fileURLToPath } from "node:url";
import { extractFocus, loadReviewers, type LeadFinding } from "../src/reviewers.js";

const REVIEWERS = loadReviewers(fileURLToPath(new URL("../../..", import.meta.url)));

const files = parseUnifiedDiff(`diff --git a/x.ts b/x.ts
--- a/x.ts
+++ b/x.ts
@@ -1,2 +1,3 @@
 const a = 1;
+const b = a / 3;
 export { a };
`);

const finding = (over: Partial<LeadFinding>): LeadFinding => ({
  path: "x.ts",
  line: 2,
  severity: "major",
  confidence: "high",
  title: "Division loses centavos",
  explanation: "Dividing by 3 produces a fraction.",
  suggestion: "Use splitAmount from packages/domain.",
  reviewers: ["domain-rules"],
  ...over,
});

const result = (findings: LeadFinding[]): ReviewResult => ({
  model: "claude-opus-5-5",
  specialists: [
    { reviewer: REVIEWERS[0]!, output: { findings: [], notes: "" } },
    { reviewer: REVIEWERS[1]!, output: { findings: findings.map(({ reviewers: _, ...f }) => f), notes: "" } },
    { reviewer: REVIEWERS[2]!, error: "rate limited by the Claude API" },
  ],
  lead: { verdict: "request_changes", summary: "Adds b.", findings, dropped: 1 },
  usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 50_000, cacheWriteTokens: 50_000, calls: 4 },
});

describe("buildReviewPayload", () => {
  it("puts findings on diff lines inline and the rest in the body", () => {
    const payload = buildReviewPayload(
      result([finding({}), finding({ line: 40, title: "Far away" }), finding({ path: "other.ts", line: 0, title: "Whole file" })]),
      files,
    );
    expect(payload.comments).toHaveLength(1);
    expect(payload.comments[0]).toMatchObject({ path: "x.ts", line: 2, side: "RIGHT" });
    expect(payload.comments[0]!.body).toContain("Division loses centavos");
    expect(payload.body.startsWith(REVIEW_MARKER)).toBe(true);
    expect(payload.body).toContain("`x.ts:40` · Far away");
    expect(payload.body).toContain("`other.ts` · Whole file");
    expect(payload.body).toContain("0 critical, 3 major, 0 minor (1 inline)");
  });

  it("reports failed reviewers instead of hiding them", () => {
    const payload = buildReviewPayload(result([]), files);
    expect(payload.body).toContain("failed: rate limited by the Claude API");
  });
});

describe("estimateCostUsd", () => {
  it("prices cache reads and writes separately", () => {
    // 1000*4 + 500*20 + 50000*0.2 + 50000*5 = 274000 per million
    expect(estimateCostUsd(result([]).usage)).toBeCloseTo(0.274, 3);
  });
});

describe("reviewer definitions", () => {
  it("loads every reviewer's focus from .claude/agents", () => {
    expect(REVIEWERS.map((r) => r.id)).toEqual(["tenant-security", "domain-rules", "correctness", "tests"]);
    for (const r of REVIEWERS) expect(r.focus.startsWith("- ")).toBe(true);
    expect(REVIEWERS[0]!.focus).toContain("Row-level security");
    expect(REVIEWERS[0]!.focus).not.toContain("How to report");
  });
  it("rejects a file without a Focus section", () => {
    expect(() => extractFocus("# Nothing here")).toThrow();
  });
});
