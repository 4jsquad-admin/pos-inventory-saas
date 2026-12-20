import { describe, expect, it } from "vitest";
import { isReviewable, parseUnifiedDiff } from "../src/diff.js";

const DIFF = `diff --git a/apps/api/src/server.ts b/apps/api/src/server.ts
index 1111111..2222222 100644
--- a/apps/api/src/server.ts
+++ b/apps/api/src/server.ts
@@ -10,4 +10,5 @@ import { Hono } from "hono";
 const app = new Hono();
-app.get("/old", (c) => c.text("old"));
+app.get("/health", (c) => c.text("ok"));
+app.get("/version", (c) => c.text("1"));
 export default app;
\\ No newline at end of file
diff --git a/supabase/migrations/2_new.sql b/supabase/migrations/2_new.sql
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/supabase/migrations/2_new.sql
@@ -0,0 +1,2 @@
+create table things (id uuid);
+alter table things enable row level security;
diff --git a/old.ts b/old.ts
deleted file mode 100644
index 4444444..0000000
--- a/old.ts
+++ /dev/null
@@ -1 +0,0 @@
-export const x = 1;
diff --git a/a.ts b/b.ts
similarity index 90%
rename from a.ts
rename to b.ts
`;

describe("parseUnifiedDiff", () => {
  const files = parseUnifiedDiff(DIFF);

  it("finds every file with its status", () => {
    expect(files.map((f) => [f.path, f.status])).toEqual([
      ["apps/api/src/server.ts", "modified"],
      ["supabase/migrations/2_new.sql", "added"],
      ["old.ts", "deleted"],
      ["b.ts", "renamed"],
    ]);
  });

  it("records new-side line numbers for context and added lines, not removed ones", () => {
    expect([...files[0]!.commentableLines]).toEqual([10, 11, 12, 13]);
    expect([...files[1]!.commentableLines]).toEqual([1, 2]);
    expect(files[2]!.commentableLines.size).toBe(0);
  });
});

describe("isReviewable", () => {
  it("skips lockfiles, build output and binaries", () => {
    expect(isReviewable("pnpm-lock.yaml")).toBe(false);
    expect(isReviewable("apps/web/.next/server/page.js")).toBe(false);
    expect(isReviewable("apps/web/public/logo.png")).toBe(false);
    expect(isReviewable("packages/domain/src/batches.ts")).toBe(true);
  });
});
