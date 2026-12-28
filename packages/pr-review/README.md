# Multi-agent PR review

Every pull request gets reviewed by a small team of Claude agents:

| Agent | Looks for |
| --- | --- |
| Tenant isolation and security | RLS gaps, cross-tenant references, org taken from client input, auth and role checks, injection, secrets |
| Business rules and data integrity | Centavos, outlet-local dates, stock only through `stock_movements`, FIFO and expiry, receivables |
| Correctness and reliability | Logic bugs, error handling, transactions, type holes, migrations, Next.js and Hono pitfalls |
| Tests and maintainability | Changed behaviour without a test, tests that can't fail, RLS policies without a check |
| Lead reviewer | Checks every specialist finding against the code, drops what doesn't hold up, merges duplicates, picks the verdict |

The four specialists work on the same context (README, `guidelines.md`, the PR description, the diff, full contents of
changed files, and the existing schema if product code changed). The first starts alone and the rest join once it
responds, so they read its prompt cache instead of each paying for the whole context. The lead reviewer then posts a single
GitHub review: findings on diff lines become inline comments, the rest go in the review body.
The review is always posted as a comment, so it never blocks a merge on its own.

## Turning it on

See [docs/agents.md](../../docs/agents.md). With an `ANTHROPIC_API_KEY` secret the workflow runs this package; with only a
`CLAUDE_CODE_OAUTH_TOKEN` (your Claude subscription) it runs the `/team-review` command in Claude Code and posts the report
as a PR comment. Locally, run `/team-review` in Claude Code.

Optional repository variables for this package: `REVIEW_MODEL` (default `claude-opus-5-5`) and `REVIEW_EFFORT`
(`low` to `max`, default `medium`).

The workflow (`.github/workflows/pr-review.yml`) runs when a non-draft PR is opened, reopened or marked ready.
To review again after new commits, add the `ai-review` label; the workflow removes it when done.

## Running it locally

```bash
ant auth login   # or set ANTHROPIC_API_KEY
pnpm --filter @pos/pr-review review -- --base origin/main --head HEAD --dry-run
```

`--dry-run` prints the review instead of posting it.

## Tuning

- Teach the reviewers about the codebase in [`guidelines.md`](guidelines.md): add a rule when they miss something
  or keep flagging something that is fine here.
- Change a specialist's focus in its file in [`.claude/agents`](../../.claude/agents) (the `## Focus` section). Both this package and `/team-review` read it. To add one, add a file and list it in [`src/reviewers.ts`](src/reviewers.ts) and the `/team-review` skill.
- Each review reports its token use and an estimated cost in the collapsed "Reviewers" section.

## Security notes

- PR content is passed to the models as data, and the agents have no tools: they can only write review text.
- The workflow uses `pull_request`, so PRs from forks don't get the API key.
- Anyone who can push a branch to this repository can change the review script in their PR and run it with the key,
  the same as any other CI secret.
