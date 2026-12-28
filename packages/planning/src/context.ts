import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** About 4 characters per token: keeps the project context near 100K tokens at most. */
const MAX_CONTEXT_CHARS = 400_000;

const SOURCE_DIRS = ["packages/domain/src", "apps/api/src", "supabase/migrations", "supabase/tests"];
const DOC_FILES = ["README.md", "packages/pr-review/guidelines.md"];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx|sql)$/.test(name)) out.push(full);
  }
  return out;
}

/**
 * The project material every planning agent reads: conventions, business rules,
 * API and schema. Returns the text and any files left out for size.
 */
export function buildProjectContext(repoDir: string): { text: string; omitted: string[] } {
  const parts: string[] = [];
  const omitted: string[] = [];
  let budget = MAX_CONTEXT_CHARS;

  for (const rel of DOC_FILES) {
    const full = join(repoDir, rel);
    if (!existsSync(full)) continue;
    const text = readFileSync(full, "utf8");
    budget -= text.length;
    parts.push(`<doc path="${rel}">\n${text}\n</doc>`);
  }
  for (const dir of SOURCE_DIRS) {
    for (const full of walk(join(repoDir, dir))) {
      const rel = relative(repoDir, full);
      const text = readFileSync(full, "utf8");
      if (text.length > budget) {
        omitted.push(rel);
        continue;
      }
      budget -= text.length;
      parts.push(`<file path="${rel}">\n${text}\n</file>`);
    }
  }
  return { text: `<project>\n${parts.join("\n")}\n</project>`, omitted };
}
