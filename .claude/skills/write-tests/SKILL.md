---
description: "Add the tests the current branch is missing (domain rules, API routes, RLS checks) with the test-writer subagent."
argument-hint: "[base, default origin/main]"
disable-model-invocation: true
---

Use the `test-writer` subagent to add the tests this branch is missing.

Arguments: $ARGUMENTS

Give it the base (the first argument, or `origin/main`) and, if a PR exists for this branch, its number and description from
`gh pr view`. When it finishes, report which behaviours it covered, which tests it left out because they exposed a bug, and
what those bugs are.
