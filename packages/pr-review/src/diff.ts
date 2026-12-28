/**
 * Unified diff parsing. GitHub only accepts inline review comments on lines that
 * appear in the pull request's diff, so we record which new-file lines each
 * file's hunks cover.
 */

export interface FileDiff {
  /** Path in the new tree (the old path for a deleted file). */
  path: string;
  status: "added" | "modified" | "deleted" | "renamed";
  /** The raw diff text for this file, header included. */
  patch: string;
  /** New-file line numbers that GitHub accepts a RIGHT-side comment on. */
  commentableLines: Set<number>;
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnifiedDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  const chunks = diff.split(/^(?=diff --git )/m).filter((c) => c.startsWith("diff --git "));

  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    let oldPath: string | undefined;
    let newPath: string | undefined;
    let status: FileDiff["status"] = "modified";
    const commentableLines = new Set<number>();
    let newLine = 0;
    let inHunk = false;

    for (const line of lines) {
      if (!inHunk) {
        if (line.startsWith("--- ")) oldPath = stripPrefix(line.slice(4));
        else if (line.startsWith("+++ ")) newPath = stripPrefix(line.slice(4));
        else if (line.startsWith("new file mode")) status = "added";
        else if (line.startsWith("deleted file mode")) status = "deleted";
        else if (line.startsWith("rename to ")) {
          status = "renamed";
          newPath = line.slice("rename to ".length);
        } else if (line.startsWith("rename from ")) oldPath = line.slice("rename from ".length);
      }
      const hunk = HUNK_HEADER.exec(line);
      if (hunk) {
        inHunk = true;
        newLine = Number(hunk[1]);
        continue;
      }
      if (!inHunk) continue;
      if (line.startsWith("+")) {
        commentableLines.add(newLine);
        newLine += 1;
      } else if (line.startsWith(" ")) {
        commentableLines.add(newLine);
        newLine += 1;
      }
      // "-" lines and "\ No newline at end of file" don't advance the new side.
    }

    if (!newPath && !oldPath) {
      // Binary or mode-only change: take the path from the "diff --git a/x b/x" line.
      const header = /^diff --git a\/(.+) b\/(.+)$/.exec(lines[0] ?? "");
      newPath = header?.[2];
    }
    const path = status === "deleted" ? oldPath ?? newPath : newPath ?? oldPath;
    if (!path) continue;
    files.push({ path, status, patch: chunk.trimEnd(), commentableLines });
  }
  return files;
}

function stripPrefix(p: string): string | undefined {
  const trimmed = p.trim();
  if (trimmed === "/dev/null") return undefined;
  return trimmed.replace(/^[ab]\//, "");
}

/** Files that are noise for review: lockfiles, generated and vendored output. */
export function isReviewable(path: string): boolean {
  if (/(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(path)) return false;
  if (/(^|\/)(dist|build|\.next|node_modules|coverage)\//.test(path)) return false;
  if (/\.(png|jpe?g|gif|webp|ico|pdf|zip|woff2?|ttf|lockb)$/i.test(path)) return false;
  return true;
}
