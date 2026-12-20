# POS and inventory platform

A multi-tenant SaaS for food businesses that run one commissary and several outlets:
commissary production and dispatch, outlet POS, batch and expiry tracking with near-expiry
markdowns, account customers with payment terms and A/R, expenses, and owner dashboards.

The first client runs a cafe, a fried chicken outlet and a Korean BBQ buffet from one commissary.
The plan this code follows: [Cafe POS and inventory MVP plan](https://claude.ai/artifact/TKdTQtMr8SpvMD7fjbUHb8).

## Layout

| Path | What it is |
| --- | --- |
| `packages/domain` | Business rules shared by every app: FIFO stock, expiry, markdown pricing, payment terms, invoice status, aging, payment splitting, consignment. Pure TypeScript with tests. |
| `apps/api` | Node API (Hono). Exposes the domain rules; database access comes next. |
| `apps/web` | Next.js back office and owner dashboard. |
| `apps/pos` | React Native (Expo) counter app, scaffolded in the outlet phase. |
| `supabase/migrations` | Postgres schema. Every tenant row has `organization_id`, enforced by row-level security. |
| `supabase/tests` | Checks that tenants are isolated, stock only changes through movements, and signup and invites are safe. |

## Conventions

- Money is stored in centavos as integers (`price: 9500` is PHP 95.00).
- Calendar dates are `YYYY-MM-DD` in the outlet's local time zone (default `Asia/Manila`).
- Stock never changes directly: every change is a row in `stock_movements`, which updates its batch.
- Child rows reference parents by `(organization_id, id)`, so data can't point across tenants.

## Getting started

Local development runs Supabase in Docker, so install Docker Desktop first.

```bash
pnpm install
pnpm supabase start          # local Postgres, auth and studio; prints the URL and keys
cp .env.example .env         # then fill in the values from `pnpm supabase status`
cp .env.example apps/web/.env.local
pnpm --filter @pos/web dev   # http://localhost:3000 -> Create an account -> Set up your company
```

Local email confirmation is off, so a new account signs straight in. Moving to a hosted Supabase
project later means changing the URL and keys in the env files and running `pnpm supabase db push`.

Checks:

```bash
pnpm test          # domain and API tests
pnpm typecheck
pnpm db:test       # applies migrations to a throwaway Postgres and runs the RLS and onboarding checks
pnpm --filter @pos/api dev    # API on http://localhost:8787 (routes under /v1 need a signed-in user)
```

`pnpm db:test` needs Postgres binaries (`initdb`, `pg_ctl`, `psql`) on the machine, and must not run as root.
Set `PG_BIN` if they are not on your `PATH`.

Copy `.env.example` to `.env` for local settings. Never commit `.env`.

## Next steps

1. Team screen: invite users by email with a role (the database side is done).
2. Commissary hub: supplier receipts, recipes with expected yield, production runs, outlet orders, dispatch and receiving.
3. Customer accounts: sales orders, delivery receipts, invoices, payments, consignment counts, aging.
