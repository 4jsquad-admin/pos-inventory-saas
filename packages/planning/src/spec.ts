import { z } from "zod";
import type { Issue, IssueComment } from "./github.js";
import { ask, type Agent } from "./llm.js";

export const SPEC_MARKER = "<!-- pos-agent-spec -->";

export const SpecSchema = z.object({
  summary: z.string().describe("Two or three sentences: what the feature is and who it is for."),
  userStories: z.array(
    z.object({
      role: z.string().describe("Who, in this business: owner, commissary staff, outlet cashier, account customer..."),
      want: z.string(),
      soThat: z.string(),
    }),
  ),
  acceptanceCriteria: z.array(
    z.object({
      id: z.string().describe("AC1, AC2, ..."),
      given: z.string(),
      when: z.string(),
      then: z.string(),
    }),
  ),
  businessRules: z
    .array(z.string())
    .describe("Rules the feature must keep, naming the packages/domain functions or conventions involved."),
  tenantAndRoles: z.string().describe("Which organization data it touches and which roles may do what."),
  outOfScope: z.array(z.string()),
  openQuestions: z.array(z.string()).describe("Questions only the business owner can answer. Empty if none."),
});
export type Spec = z.infer<typeof SpecSchema>;

const CheckSchema = z.object({
  problems: z.array(
    z.object({
      where: z.string().describe("An acceptance criterion id, 'business rules', 'stories', or 'missing'."),
      problem: z.string(),
      fix: z.string(),
    }),
  ),
  openQuestions: z.array(z.string()).describe("Questions the spec should ask the business owner and doesn't yet."),
});
type Check = z.infer<typeof CheckSchema>;

export interface SpecResult {
  spec: Spec;
  check: Check;
}

export function issueText(issue: Issue, comments: IssueComment[]): string {
  const discussion = comments
    .filter((c) => !c.body.includes(SPEC_MARKER) && !c.body.includes("<!-- pos-agent-design -->"))
    .map((c) => `<comment author="${c.author}">\n${c.body}\n</comment>`)
    .join("\n");
  return `<issue number="${issue.number}">\n<title>${issue.title}</title>\n<body>\n${issue.body || "(empty)"}\n</body>\n${discussion}\n</issue>`;
}

export async function runSpec(agent: Agent, issue: Issue, comments: IssueComment[]): Promise<SpecResult> {
  const previous = [...comments].reverse().find((c) => c.body.includes(SPEC_MARKER));
  const request =
    issueText(issue, comments) +
    (previous
      ? `\n\n<previous_spec>\n${previous.body}\n</previous_spec>\nThis is a revision: keep what the previous spec got right, and apply the answers and changes people gave in the comments since.`
      : "");

  // 1. The spec writer drafts.
  const draft = await ask(
    agent,
    SpecSchema,
    `You are the spec writer. Turn this request into a spec a developer can build and test from.

${request}

Write acceptance criteria as Given / When / Then that a test can check, with concrete values (amounts in centavos, dates as YYYY-MM-DD). Cover the unhappy paths: wrong role, another organization's data, zero or negative quantities, expired stock, partial payments, whatever applies. Name the packages/domain rules involved. Keep the scope to what the issue asks; list tempting extras under out of scope. Where the request is ambiguous, don't guess: add an open question.`,
    "spec writer",
  );

  // 2. The domain checker tests the draft against the codebase's rules.
  const check = await ask(
    agent,
    CheckSchema,
    `You are the domain checker. A spec writer drafted this spec from the issue below. Check it against the project's conventions and the existing code and schema.

${request}

<draft_spec>
${JSON.stringify(draft, null, 2)}
</draft_spec>

Look for: money not in integer centavos or rounding left unstated; dates not in the outlet's local time zone; stock that would change without a stock_movements row; anything that could cross organizations; roles that are missing or too broad; acceptance criteria that can't be tested or that contradict packages/domain; behaviour the issue asks for that no criterion covers. Report only real problems, each with a concrete fix. An empty list is a good result.`,
    "domain checker",
  );

  if (check.problems.length === 0 && check.openQuestions.length === 0) return { spec: draft, check };

  // 3. The spec writer revises with the checker's findings.
  const spec = await ask(
    agent,
    SpecSchema,
    `You are the spec writer. The domain checker reviewed your draft. Revise the spec to fix every problem it raised that holds up, and add its open questions where they are real. Keep everything else as it was.

${request}

<draft_spec>
${JSON.stringify(draft, null, 2)}
</draft_spec>

<domain_check>
${JSON.stringify(check, null, 2)}
</domain_check>`,
    "spec writer (revision)",
  );
  return { spec, check };
}

export function renderSpec(result: SpecResult, footer: string): string {
  const { spec, check } = result;
  const lines = [SPEC_MARKER, "## Spec draft", "", spec.summary, "", "### User stories", ""];
  for (const s of spec.userStories) lines.push(`- As **${s.role}**, I want ${s.want}, so that ${s.soThat}.`);
  lines.push("", "### Acceptance criteria", "", "| ID | Given | When | Then |", "| --- | --- | --- | --- |");
  for (const c of spec.acceptanceCriteria) lines.push(`| ${c.id} | ${cell(c.given)} | ${cell(c.when)} | ${cell(c.then)} |`);
  lines.push("", "### Business rules", "");
  for (const r of spec.businessRules) lines.push(`- ${r}`);
  lines.push("", "### Tenants and roles", "", spec.tenantAndRoles);
  if (spec.outOfScope.length) {
    lines.push("", "### Out of scope", "");
    for (const o of spec.outOfScope) lines.push(`- ${o}`);
  }
  if (spec.openQuestions.length) {
    lines.push("", "### Open questions for the owner", "");
    for (const q of spec.openQuestions) lines.push(`- [ ] ${q}`);
  }
  lines.push(
    "",
    "### Next step",
    "",
    "Answer the open questions in a comment and add the `ai-spec` label again to revise, or approve this spec by adding the `ai-design` label.",
    "",
    `<details><summary>How this was made</summary>\n\nA spec writer drafted it, a domain checker raised ${check.problems.length} problem(s), and the writer revised it.\n\n${footer}\n\n</details>`,
  );
  return lines.join("\n");
}

/** Escapes a value for a markdown table cell. */
export function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}
