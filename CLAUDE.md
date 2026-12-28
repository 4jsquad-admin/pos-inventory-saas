# Working in this repository

Read `README.md` for the layout and conventions. The ones that matter most:

- Money is integer centavos. Dates are `YYYY-MM-DD` in the outlet's local time zone (default `Asia/Manila`).
- Stock changes only through `stock_movements` rows.
- Every tenant table has `organization_id` with row-level security; child rows reference parents by `(organization_id, id)`.
  The API takes the organization from the session, never from the request.
- Business rules live in `packages/domain` as pure functions with tests.

Before finishing a change, run `pnpm typecheck` and `pnpm test`, and `pnpm db:test` if you touched `supabase/`.

Development agents (review, tests, CI fixes, specs, designs) are in `.claude/agents` with commands in `.claude/skills`;
see `docs/agents.md`. Project review rules are in `packages/pr-review/guidelines.md`.
