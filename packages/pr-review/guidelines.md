# Review guidelines

Every reviewer reads this file. Edit it to teach the reviewers about this codebase:
add a rule when a review misses something, or when it keeps flagging something that is fine here.

## Always flag

- Any path where one organization could read, change or reference another organization's rows.
- Money that is not integer centavos, or rounding that can lose or create a centavo.
- Dates computed in UTC where the outlet's local date is meant.
- Stock quantities changed without a `stock_movements` row.
- Secrets, keys or `.env` files in the diff.

## Don't flag

- Formatting, import order, or naming that is only a matter of taste.
- Missing tests for pure scaffolding (empty pages, config files).
- `apps/pos` placeholders until the outlet phase starts.
