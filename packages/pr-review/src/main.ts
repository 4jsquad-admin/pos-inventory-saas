/**
 * Multi-agent PR review entry point.
 *
 * In GitHub Actions (pull_request event) it reads the PR from GITHUB_EVENT_PATH,
 * reviews base...head, and posts one review on the PR.
 *
 * Locally:
 *   pnpm --filter @pos/pr-review review -- --base origin/main --head HEAD --dry-run
 * prints the review instead of posting it. Needs ANTHROPIC_API_KEY or `ant auth login`.
 *
 * Settings (environment): REVIEW_MODEL (default claude-opus-5-5), REVIEW_EFFORT (default medium).
 */
import Anthropic from "@anthropic-ai/sdk";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { buildContext, readDiff, type PullRequestInfo } from "./context.js";
import { buildReviewPayload } from "./format.js";
import { postReview } from "./github.js";
import { runReview, type ReviewOptions } from "./review.js";
import { loadReviewers } from "./reviewers.js";

interface PullRequestEvent {
  pull_request: {
    number: number;
    title: string;
    body: string | null;
    draft: boolean;
    base: { sha: string; ref: string };
    head: { sha: string; ref: string };
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    // pnpm passes a literal "--" through to the script.
    args: process.argv.slice(2).filter((a) => a !== "--"),
    options: {
      base: { type: "string" },
      head: { type: "string" },
      repo: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });

  const repoDir =
    values.repo ??
    process.env.GITHUB_WORKSPACE ??
    execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const event = process.env.GITHUB_EVENT_PATH
    ? (JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) as Partial<PullRequestEvent>)
    : undefined;
  const pr = event?.pull_request;

  const baseSha = values.base ?? pr?.base.sha;
  const headSha = values.head ?? pr?.head.sha ?? "HEAD";
  if (!baseSha) throw new Error("No base commit: pass --base, or run on a pull_request event.");

  const info: PullRequestInfo = {
    number: pr?.number,
    title: pr?.title ?? "(local review)",
    body: pr?.body ?? "",
    baseRef: pr?.base.ref ?? baseSha,
    headRef: pr?.head.ref ?? headSha,
  };

  const diff = readDiff(repoDir, baseSha, headSha);
  const ctx = buildContext(repoDir, info, diff);
  if (ctx.files.length === 0) {
    console.log("No reviewable changes in this diff; skipping.");
    return;
  }
  console.log(`Reviewing ${ctx.files.length} files (${ctx.sharedPrompt.length.toLocaleString()} characters of context).`);

  const client = new Anthropic({ timeout: 15 * 60 * 1000 });
  const result = await runReview(client, ctx, {
    reviewers: loadReviewers(repoDir),
    model: process.env.REVIEW_MODEL || undefined,
    effort: (process.env.REVIEW_EFFORT as ReviewOptions["effort"]) || undefined,
  });
  const payload = buildReviewPayload(result, ctx.files, ctx.omitted);

  for (const s of result.specialists) {
    console.log(`${s.reviewer.id}: ${s.error ? `failed (${s.error})` : `${s.output?.findings.length ?? 0} findings`}`);
  }
  console.log(`lead: ${result.lead.verdict}, ${result.lead.findings.length} findings kept, ${result.lead.dropped} dropped`);

  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${payload.body}\n`);

  const token = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY;
  if (values["dry-run"] || !pr || !token || !repository) {
    console.log("\n" + payload.body);
    for (const c of payload.comments) console.log(`\n--- ${c.path}:${c.line}\n${c.body}`);
    return;
  }
  const url = await postReview({ token, repository, prNumber: pr.number, commitSha: headSha }, payload);
  console.log(`Posted review: ${url}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
