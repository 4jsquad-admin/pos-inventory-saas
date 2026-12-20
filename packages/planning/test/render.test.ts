import { describe, expect, it } from "vitest";
import { DESIGN_MARKER, findApprovedSpec, renderDesign, type Design } from "../src/design.js";
import { cell, issueText, renderSpec, SPEC_MARKER, type Spec } from "../src/spec.js";

const spec: Spec = {
  summary: "Outlets order stock from the commissary.",
  userStories: [{ role: "outlet staff", want: "to order croissants for tomorrow", soThat: "the commissary bakes enough" }],
  acceptanceCriteria: [{ id: "AC1", given: "an order of 10 | 20", when: "staff submits\nit", then: "the commissary sees it" }],
  businessRules: ["Quantities are whole units."],
  tenantAndRoles: "Only the outlet's own organization.",
  outOfScope: ["Supplier orders"],
  openQuestions: ["What is the cut-off time?"],
};

const design: Design = {
  overview: "Add outlet_orders.",
  schemaChanges: [{ table: "outlet_orders", change: "New table", rls: "Members of the organization" }],
  migrationSql: "create table outlet_orders (id uuid primary key);",
  apiRoutes: [{ method: "POST", path: "/orders", roles: "outlet staff", purpose: "Submit an order" }],
  domainChanges: [],
  uiChanges: ["Order screen"],
  testPlan: ["AC1: order appears for the commissary"],
  risks: [],
  buildOrder: ["Schema and RLS", "API", "Screen"],
};

describe("renderSpec", () => {
  const body = renderSpec({ spec, check: { problems: [{ where: "AC1", problem: "x", fix: "y" }], openQuestions: [] } }, "footer");

  it("starts with the marker so a re-run edits the same comment", () => {
    expect(body.startsWith(SPEC_MARKER)).toBe(true);
  });
  it("keeps table cells on one row", () => {
    expect(body).toContain("| AC1 | an order of 10 \\| 20 | staff submits<br>it | the commissary sees it |");
  });
  it("lists open questions as tasks and names the approval label", () => {
    expect(body).toContain("- [ ] What is the cut-off time?");
    expect(body).toContain("`ai-design`");
    expect(body).toContain("raised 1 problem(s)");
  });
});

describe("renderDesign", () => {
  const body = renderDesign({ design, threats: { threats: [] } }, "footer");
  it("includes the migration and a numbered build order", () => {
    expect(body.startsWith(DESIGN_MARKER)).toBe(true);
    expect(body).toContain("```sql\ncreate table outlet_orders (id uuid primary key);\n```");
    expect(body).toContain("1. Schema and RLS\n2. API\n3. Screen");
    expect(body).not.toContain("### Business rules");
  });
});

describe("issue handling", () => {
  const comments = [
    { id: 1, author: "owner", body: "Cut-off is 6pm." },
    { id: 2, author: "bot", body: `${SPEC_MARKER}\nold spec` },
    { id: 3, author: "bot", body: `${SPEC_MARKER}\nnew spec` },
  ];
  it("finds the latest spec", () => {
    expect(findApprovedSpec(comments)).toContain("new spec");
  });
  it("leaves agent comments out of the discussion", () => {
    const text = issueText({ number: 4, title: "Orders", body: "", labels: [] }, comments);
    expect(text).toContain("Cut-off is 6pm.");
    expect(text).not.toContain("old spec");
  });
  it("escapes pipes in cells", () => {
    expect(cell("a|b")).toBe("a\\|b");
  });
});
