import { z } from "zod";
import type { Issue, IssueComment } from "./github.js";
import { ask, type Agent } from "./llm.js";
import { cell, issueText, SPEC_MARKER } from "./spec.js";

export const DESIGN_MARKER = "<!-- pos-agent-design -->";

export const DesignSchema = z.object({
  overview: z.string().describe("Three to five sentences: the approach and why."),
  schemaChanges: z.array(
    z.object({
      table: z.string(),
      change: z.string().describe("New table, new columns, constraints, indexes."),
      rls: z.string().describe("The row-level security policies, by role."),
    }),
  ),
  migrationSql: z
    .string()
    .describe("A draft migration in the style of supabase/migrations, with RLS enabled and policies. Empty string if no schema change."),
  apiRoutes: z.array(
    z.object({
      method: z.string(),
      path: z.string(),
      roles: z.string().describe("Which roles may call it."),
      purpose: z.string(),
    }),
  ),
  domainChanges: z.array(z.string()).describe("New or changed functions in packages/domain."),
  uiChanges: z.array(z.string()).describe("Screens in apps/web or apps/pos. Empty if none."),
  testPlan: z.array(z.string()).describe("Tests to write, mapped to acceptance criteria ids."),
  risks: z.array(z.string()),
  buildOrder: z.array(z.string()).describe("Steps in the order to build them, each small enough for one PR."),
});
export type Design = z.infer<typeof DesignSchema>;

const ThreatSchema = z.object({
  threats: z.array(
    z.object({
      scenario: z.string().describe("Who does what, and what they get that they shouldn't."),
      severity: z.enum(["critical", "major", "minor"]),
      mitigation: z.string(),
    }),
  ),
});
type Threats = z.infer<typeof ThreatSchema>;

export interface DesignResult {
  design: Design;
  threats: Threats;
}

export function findApprovedSpec(comments: IssueComment[]): string | undefined {
  return [...comments].reverse().find((c) => c.body.includes(SPEC_MARKER))?.body;
}

export async function runDesign(agent: Agent, issue: Issue, comments: IssueComment[]): Promise<DesignResult> {
  const spec = findApprovedSpec(comments);
  if (!spec) throw new Error("No spec found on this issue. Add the ai-spec label first, then approve the spec with ai-design.");
  const previous = [...comments].reverse().find((c) => c.body.includes(DESIGN_MARKER));
  const request =
    `${issueText(issue, comments)}\n\n<approved_spec>\n${spec}\n</approved_spec>` +
    (previous
      ? `\n\n<previous_design>\n${previous.body}\n</previous_design>\nThis is a revision: keep what the previous design got right, and apply the changes people asked for in the comments since.`
      : "");

  // 1. The architect drafts the design.
  const draft = await ask(
    agent,
    DesignSchema,
    `You are the architect. The owner approved the spec below. Design how to build it in this codebase.

${request}

Fit the existing patterns: every tenant table has organization_id and RLS scoped by memberships; child rows reference parents by (organization_id, id); stock changes only through stock_movements; business rules live in packages/domain as pure functions with tests; the API takes the organization from the session, never from the request. Prefer extending existing tables and functions over new ones. Write the draft migration as real SQL. Map every acceptance criterion to at least one test in the test plan. Split the build into steps that each fit in one reviewable PR.`,
    "architect",
  );

  // 2. The threat modeller attacks the design.
  const threats = await ask(
    agent,
    ThreatSchema,
    `You are the threat modeller. Review this design for a multi-tenant system where outlets, commissary staff and owners of different businesses share one database.

${request}

<draft_design>
${JSON.stringify(draft, null, 2)}
</draft_design>

Find concrete ways the design lets someone read or change data they shouldn't: another organization's rows, another outlet's stock or sales, a cashier doing an owner's action, an account customer seeing other customers. Also money or stock that can be changed twice by a retry or a race. Check the draft SQL's policies line by line. Report only real threats with a specific mitigation. An empty list is a good result.`,
    "threat modeller",
  );

  if (threats.threats.length === 0) return { design: draft, threats };

  // 3. The architect revises with the threats.
  const design = await ask(
    agent,
    DesignSchema,
    `You are the architect. The threat modeller reviewed your design. Revise it so every threat that holds up is mitigated in the schema, policies, API or domain rules, and list any you judged not to apply under risks with the reason. Keep everything else as it was.

${request}

<draft_design>
${JSON.stringify(draft, null, 2)}
</draft_design>

<threats>
${JSON.stringify(threats, null, 2)}
</threats>`,
    "architect (revision)",
  );
  return { design, threats };
}

export function renderDesign(result: DesignResult, footer: string): string {
  const { design, threats } = result;
  const lines = [DESIGN_MARKER, "## Design draft", "", design.overview];
  if (design.schemaChanges.length) {
    lines.push("", "### Schema", "", "| Table | Change | Row-level security |", "| --- | --- | --- |");
    for (const s of design.schemaChanges) lines.push(`| \`${s.table}\` | ${cell(s.change)} | ${cell(s.rls)} |`);
  }
  if (design.migrationSql.trim()) {
    lines.push("", "<details><summary>Draft migration</summary>", "", "```sql", design.migrationSql.trim(), "```", "", "</details>");
  }
  if (design.apiRoutes.length) {
    lines.push("", "### API", "", "| Route | Roles | Purpose |", "| --- | --- | --- |");
    for (const r of design.apiRoutes) lines.push(`| \`${r.method} ${r.path}\` | ${cell(r.roles)} | ${cell(r.purpose)} |`);
  }
  const list = (title: string, items: string[], numbered = false) => {
    if (!items.length) return;
    lines.push("", `### ${title}`, "");
    items.forEach((item, i) => lines.push(numbered ? `${i + 1}. ${item}` : `- ${item}`));
  };
  list("Business rules (packages/domain)", design.domainChanges);
  list("Screens", design.uiChanges);
  list("Test plan", design.testPlan);
  list("Risks", design.risks);
  list("Build order", design.buildOrder, true);
  if (threats.threats.length) {
    lines.push("", "<details><summary>Threats found and mitigated</summary>", "");
    for (const t of threats.threats) lines.push(`- **${t.severity}**: ${t.scenario} Mitigation: ${t.mitigation}`);
    lines.push("", "</details>");
  }
  lines.push(
    "",
    "### Next step",
    "",
    "Comment with changes and add the `ai-design` label again to revise. When it looks right, the design is approved for building.",
    "",
    `<details><summary>How this was made</summary>\n\nAn architect drafted it, a threat modeller raised ${threats.threats.length} threat(s), and the architect revised it.\n\n${footer}\n\n</details>`,
  );
  return lines.join("\n");
}
