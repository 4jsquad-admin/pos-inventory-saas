import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isReviewable, parseUnifiedDiff, type FileDiff } from "./diff.js";

export interface PullRequestInfo {
  number?: number;
  title: string;
  body: string;
  baseRef: string;
  headRef: string;
}

export interface ReviewContext {
  pr: PullRequestInfo;
  files: FileDiff[];
  /** The prompt text shared by every reviewer: conventions, diff and file contents. */
  sharedPrompt: string;
  /** Files whose full contents were left out to stay inside the size budget. */
  omitted: string[];
}

/** About 4 characters per token: keeps the shared prompt near 150K tokens at most. */
const MAX_CONTEXT_CHARS = 600_000;
const MAX_FILE_CHARS = 80_000;

function git(repoDir: string, args: string[]): string {
  return execFileSync("git", args, { cwd: repoDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

export function readDiff(repoDir: string, baseSha: string, headSha: string): string {
  return git(repoDir, ["diff", "--no-color", "--unified=5", "--find-renames", `${baseSha}...${headSha}`]);
}

function readIfExists(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}

export function buildContext(repoDir: string, pr: PullRequestInfo, diff: string): ReviewContext {
  const files = parseUnifiedDiff(diff).filter((f) => isReviewable(f.path));
  const omitted: string[] = [];
  const parts: string[] = [];
  let budget = MAX_CONTEXT_CHARS;
  const take = (text: string) => {
    budget -= text.length;
    parts.push(text);
  };

  const readme = readIfExists(join(repoDir, "README.md"));
  if (readme) take(`<project_readme>\n${readme}\n</project_readme>`);
  const guidelines = readIfExists(join(repoDir, "packages/pr-review/guidelines.md"));
  if (guidelines) take(`<review_guidelines>\n${guidelines}\n</review_guidelines>`);

  take(
    [
      "<pull_request>",
      `<title>${pr.title}</title>`,
      `<base>${pr.baseRef}</base> <head>${pr.headRef}</head>`,
      `<description>\n${pr.body || "(no description)"}\n</description>`,
      "</pull_request>",
    ].join("\n"),
  );

  const diffText = files.map((f) => f.patch).join("\n");
  take(`<diff>\n${diffText}\n</diff>`);

  // Full post-change contents of the changed files, so reviewers see the code around each hunk.
  const fileParts: string[] = [];
  for (const f of files) {
    if (f.status === "deleted") continue;
    const content = readIfExists(join(repoDir, f.path));
    if (content === undefined) continue;
    if (content.length > MAX_FILE_CHARS || content.length > budget) {
      omitted.push(f.path);
      continue;
    }
    budget -= content.length;
    fileParts.push(`<file path="${f.path}">\n${numberLines(content)}\n</file>`);
  }
  if (fileParts.length) parts.push(`<changed_files>\n${fileParts.join("\n")}\n</changed_files>`);

  // Tenant isolation depends on the schema, so any change to product code gets it. It is most of the
  // prompt on a small PR, so changes that can't touch the database (docs, workflows, tooling) go without.
  const migrationsDir = join(repoDir, "supabase/migrations");
  if (files.some((f) => needsSchema(f.path)) && existsSync(migrationsDir)) {
    const changed = new Set(files.map((f) => f.path));
    const schemaParts: string[] = [];
    for (const name of readdirSync(migrationsDir).sort()) {
      const rel = `supabase/migrations/${name}`;
      if (changed.has(rel) || !name.endsWith(".sql")) continue;
      const sql = readFileSync(join(migrationsDir, name), "utf8");
      if (sql.length > budget) break;
      budget -= sql.length;
      schemaParts.push(`<file path="${rel}">\n${sql}\n</file>`);
    }
    if (schemaParts.length) parts.push(`<existing_schema>\n${schemaParts.join("\n")}\n</existing_schema>`);
  }

  return { pr, files, sharedPrompt: parts.join("\n\n"), omitted };
}

/** Product code: everything that reads or writes the database, or renders what it returns. */
export function needsSchema(path: string): boolean {
  if (/\.mdx?$/i.test(path)) return false;
  return /^(apps|supabase|packages\/domain)\//.test(path);
}

function numberLines(content: string): string {
  return content
    .split("\n")
    .map((line, i) => `${String(i + 1).padStart(5)}| ${line}`)
    .join("\n");
}
