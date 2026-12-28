import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildContext, needsSchema } from "../src/context.js";

const repo = mkdtempSync(join(tmpdir(), "pr-review-"));
mkdirSync(join(repo, "supabase/migrations"), { recursive: true });
writeFileSync(join(repo, "supabase/migrations/1_init.sql"), "create table outlets ();");
afterAll(() => rmSync(repo, { recursive: true }));

const pr = { title: "t", body: "", baseRef: "main", headRef: "h" };
const diffOf = (path: string) => `diff --git a/${path} b/${path}
--- a/${path}
+++ b/${path}
@@ -1 +1 @@
-a
+b
`;

describe("buildContext", () => {
  it("includes the schema when product code changes", () => {
    for (const path of ["apps/api/src/index.ts", "apps/web/app/page.tsx", "packages/domain/src/money.ts", "supabase/tests/rls.sql"]) {
      expect(buildContext(repo, pr, diffOf(path)).sharedPrompt, path).toContain("create table outlets");
    }
  });

  it("leaves the schema out for docs, workflows and tooling", () => {
    for (const path of ["docs/agents.md", "apps/web/README.md", ".github/workflows/ci.yml", "packages/pr-review/src/main.ts"]) {
      expect(needsSchema(path), path).toBe(false);
      expect(buildContext(repo, pr, diffOf(path)).sharedPrompt, path).not.toContain("create table outlets");
    }
  });
});
