# Planning agents

Requirements and design agents that work on GitHub issues. A person approves each step by adding a label.

1. Open an issue describing what the business needs (the "Feature request" template helps).
2. Add the `ai-spec` label. A **spec writer** drafts user stories, Given/When/Then acceptance criteria, business rules,
   tenant and role rules, and open questions. A **domain checker** tests the draft against the codebase's conventions
   (centavos, outlet-local dates, stock through movements, tenant isolation) and the writer revises. It's posted as one comment.
3. Answer the open questions in comments and add `ai-spec` again to revise. The same comment is updated.
4. Approve the spec by adding `ai-design`. An **architect** drafts schema changes with RLS, a migration, API routes,
   domain rule changes, a test plan mapped to the acceptance criteria and a build order. A **threat modeller** looks for
   cross-tenant and cross-role paths and double-applied money or stock, and the architect revises. Posted as one comment.
5. Comment and add `ai-design` again to revise.

The agents read the README, `packages/pr-review/guidelines.md`, `packages/domain`, `apps/api` and the Supabase schema and tests.
They have no tools and change no code: their output is an issue comment for people to check.

## Other ways to run it

In Claude Code, `/spec <issue>` and `/design <issue>` run the same stages with the subagents in `.claude/agents`, on your Claude subscription. On GitHub, a `CLAUDE_CODE_OAUTH_TOKEN` secret runs those commands when there is no API key. See [docs/agents.md](../../docs/agents.md).

## Running this package locally

```bash
ant auth login   # or set ANTHROPIC_API_KEY
GITHUB_TOKEN=... GITHUB_REPOSITORY=4jsquad-admin/pos-inventory-saas \
  pnpm --filter @pos/planning plan -- --stage spec --issue 12 --dry-run
```

Settings: `AGENT_MODEL` (default `claude-opus-5-5`) and `AGENT_EFFORT` (default `high`).
Each comment reports the number of calls and an estimated cost.
