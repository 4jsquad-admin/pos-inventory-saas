import { z } from "zod";

/**
 * The specialist reviewers. Each one reads the same pull request context and
 * reports only findings in its own lane; the lead reviewer then checks every
 * finding against the code, merges duplicates and drops what doesn't hold up.
 *
 * To add a reviewer, add an entry here. Keep each focus list concrete: the
 * reviewer is told to stay inside it.
 */
export interface Reviewer {
  id: string;
  name: string;
  focus: string;
}

export const REVIEWERS: Reviewer[] = [
  {
    id: "tenant-security",
    name: "Tenant isolation and security",
    focus: `
- Row-level security: every tenant table has organization_id, RLS enabled, and policies that scope by the caller's memberships. New tables, views and functions must not bypass this (watch SECURITY DEFINER functions, views without security_invoker, and grants to anon/authenticated).
- Cross-tenant references: child rows reference parents by (organization_id, id); a query or insert must never let one organization read or point at another's rows.
- API handlers: the organization comes from the authenticated session, never from a request body or query string the client controls. Service-role keys only on the server.
- Authentication and authorization: signup, login, invitations and role checks (owner vs staff vs outlet). Missing checks, privilege escalation, IDOR.
- Injection (SQL, command, HTML), unsafe deserialization, secrets or keys committed to the repo, sensitive data in logs or error messages.`,
  },
  {
    id: "domain-rules",
    name: "Business rules and data integrity",
    focus: `
- Money is integer centavos everywhere (9500 is PHP 95.00). Flag floats, division without explicit rounding, mixing pesos and centavos, and totals that can drift by a centavo when split.
- Calendar dates are YYYY-MM-DD in the outlet's local time zone (default Asia/Manila). Flag UTC "today", Date parsing of date-only strings, and off-by-one expiry or aging.
- Stock never changes directly: every change is a stock_movements row that updates its batch. Flag direct quantity updates, missing movements, negative stock, and FIFO/expiry order mistakes.
- Receivables: payment terms, invoice status, aging buckets, payment allocation and consignment counts must stay consistent with packages/domain.
- Business logic duplicated outside packages/domain that should call the shared rules instead.`,
  },
  {
    id: "correctness",
    name: "Correctness and reliability",
    focus: `
- Logic errors, wrong conditions, unhandled cases (empty lists, nulls, zero, concurrent requests), and behaviour that contradicts the PR's stated intent.
- Error handling: swallowed errors, partial writes without a transaction, retries that double-apply, missing awaits and unhandled promise rejections.
- Type holes: unchecked casts, any, non-null assertions on values that can be missing, input not validated at the API boundary.
- Migrations: irreversible or locking changes, missing defaults on NOT NULL columns, ordering problems with existing data.
- Next.js and Hono specifics: server-only code leaking to the client, caching of per-tenant data, wrong status codes.`,
  },
  {
    id: "tests",
    name: "Tests and maintainability",
    focus: `
- Changed behaviour without a test that would catch a regression, especially business rules in packages/domain and RLS policies in supabase/tests.
- Tests that pass for the wrong reason: asserting on mocks, missing awaits, assertions that can't fail.
- New SQL tables or policies without a matching check in supabase/tests.
- Only flag maintainability issues that will cause real bugs or block the next change (dead code paths, misleading names on money or date values, copy-pasted logic). No style nits.`,
  },
];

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
