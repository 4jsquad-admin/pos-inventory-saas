
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

/**
 * The specialist reviewers. Their instructions live in .claude/agents/<id>-reviewer.md,
 * so the GitHub pipeline here and the local /review command in Claude Code use the
 * same focus lists. Each reviewer reports only findings in its own lane; the lead
 * reviewer then checks every finding against the code, merges duplicates and drops
 * what doesn't hold up.
 *
 * To add a reviewer, add a .claude/agents/<id>-reviewer.md file with a "## Focus"
 * section and list it here.
 */
export interface Reviewer {
  id: string;
  name: string;
  focus: string;
}

const REVIEWER_NAMES: [id: string, name: string][] = [
  ["tenant-security", "Tenant isolation and security"],
  ["domain-rules", "Business rules and data integrity"],
  ["correctness", "Correctness and reliability"],
  ["tests", "Tests and maintainability"],
];

/** Pulls the "## Focus" section out of a subagent definition. */
export function extractFocus(markdown: string): string {
  const match = /^## Focus\s*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(markdown);
  const focus = match?.[1]?.trim();
  if (!focus) throw new Error("Subagent file has no '## Focus' section.");
  return focus;
}

export function loadReviewers(repoDir: string): Reviewer[] {
  return REVIEWER_NAMES.map(([id, name]) => {
    const file = join(repoDir, ".claude/agents", `${id}-reviewer.md`);
    return { id, name, focus: extractFocus(readFileSync(file, "utf8")) };
  });
}

export const Severity = z.enum(["critical", "major", "minor"]);
export type Severity = z.infer<typeof Severity>;

export const FindingSchema = z.object({
  path: z.string().describe("File path relative to the repository root, exactly as in the diff."),
  line: z
    .number()
    .int()
    .describe("Line number in the NEW version of the file that the finding is about. Use 0 for a finding about the whole file or the PR."),
  severity: Severity.describe(
    "critical: data leak across tenants, security hole, money or stock corruption, or data loss. major: a real bug or missing safeguard that should be fixed before merge. minor: worth fixing, not blocking.",
  ),
  confidence: z.enum(["high", "medium", "low"]),
  title: z.string().describe("One line, under 90 characters."),
  explanation: z.string().describe("What is wrong and what happens because of it, citing the code."),
  suggestion: z.string().describe("The concrete fix, as prose or a short code snippet. Empty string if none."),
});
export type Finding = z.infer<typeof FindingSchema>;

export const SpecialistOutput = z.object({
  findings: z.array(FindingSchema),
  notes: z.string().describe("Anything the lead reviewer should know, such as areas you could not check. Empty string if none."),
});
export type SpecialistOutput = z.infer<typeof SpecialistOutput>;

export const LeadFindingSchema = FindingSchema.extend({
  reviewers: z.array(z.string()).describe("Ids of the specialist reviewers that raised this finding."),
});
export type LeadFinding = z.infer<typeof LeadFindingSchema>;

export const LeadOutput = z.object({
  verdict: z.enum(["approve", "comment", "request_changes"]),
  summary: z.string().describe("Two to five sentences for the PR author: what the PR does and the main risks, if any."),
  findings: z.array(LeadFindingSchema),
  dropped: z
    .number()
    .int()
    .describe("How many specialist findings you dropped as unsupported, duplicate or out of scope."),
});
export type LeadOutput = z.infer<typeof LeadOutput>;
