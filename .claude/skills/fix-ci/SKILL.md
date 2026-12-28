---
description: "Find the root cause of a failing check and make a small fix with the ci-fixer subagent, without weakening tests."
argument-hint: "[GitHub Actions run id | PR number | failing command]"
disable-model-invocation: true
---

Use the `ci-fixer` subagent to fix a failing check.

Arguments: $ARGUMENTS

- A run id: get the failed steps' logs with `gh run view <id> --log-failed` and pass them on.
- A PR number: find its latest failed run with `gh pr checks <number>`, then do the same.
- A command, or nothing: run it (default: `pnpm typecheck && pnpm test`) and pass on the output.

When it finishes, report the root cause and what changed, or why it made no change.
