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
| `apps/web` | Next.js back office: sign in and company setup, Items, Commissary (receive, produce, dispatch), Deliveries (outlets confirm what arrived), Stock (per location, expiry and write-offs). |
| `apps/pos` | React Native (Expo) counter app, scaffolded in the outlet phase. |
| `packages/pr-review` | Multi-agent Claude review that comments on every pull request. See its README. |
| `packages/planning` | Spec and design agents that work on GitHub issues. See its README. |
| `.claude/agents`, `.claude/skills` | Development agents and their slash commands. See [docs/agents.md](docs/agents.md) to run them locally or on GitHub. |
| `supabase/migrations` | Postgres schema. Every tenant row has `organization_id`, enforced by row-level security. |
| `supabase/tests` | Checks tenant isolation, signup and invites, and the stock engine (FIFO, roles, oversell, short deliveries, expiry). |

## Conventions

- Money is stored in centavos as integers (`price: 9500` is PHP 95.00).
- Calendar dates are `YYYY-MM-DD` in the outlet's local time zone (default `Asia/Manila`).
- Stock never changes directly: every change is a row in `stock_movements`, which updates its batch.
  Clients change stock only through database functions that check the user's role and pick batches
  first-expiring-first: `receive_supplier_stock`, `record_production`, `dispatch_transfer`,
  `receive_transfer`, `record_stock_out` (sell, waste, issue, adjust) and `record_batch_waste`.
  Read stock from the `stock_on_hand` and `batch_expiry_status` views.
- The database prices every sale. The till sends only items and quantities to `quote_sale` and
  `record_sale`. Prices come from `menu_prices` per outlet, and near-expiry discounts come from
  `discount_rules`, using the same rules as `discountedPrice()` in `@pos/domain`. A retried
  checkout with the same `client_ref` never sells twice. `void_sale` puts stock back. Report
  from the `daily_item_sales` view. Sales are numbered order slips until the BIR receipt rules
  are confirmed.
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

Local email confirmation is off, so a new account signs straight in. To run on a hosted Supabase project and Vercel, follow [docs/DEPLOY.md](docs/DEPLOY.md).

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
2. BIR-compliant receipts once the receipt rules are confirmed, plus end-of-day cash count.
3. Recipes with expected yield; outlet next-day orders; resolving short deliveries; team screen.
4. Customer accounts: sales orders, delivery receipts, invoices, payments, consignment counts, aging.
