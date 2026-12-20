# Development agents

Claude agents that help across the development cycle. A person still approves every merge and deploy.
The full plan: [Multi-agent SDLC plan](https://claude.ai/artifact/T2y2E1a4M9ntzEdQgRbVz5).

| Agent | Runs when | What it does | Workflow |
| --- | --- | --- | --- |
| Spec writer and domain checker | The `ai-spec` label is added to an issue | Drafts user stories and testable acceptance criteria, checked against the codebase's rules | `ai-planning.yml` (code in `packages/planning`) |
| Architect and threat modeller | The `ai-design` label is added to an issue (this approves the spec) | Drafts schema, RLS, migration, API and build order, checked for cross-tenant and cross-role holes | `ai-planning.yml` |
| PR review team | A PR is opened, reopened or marked ready; or the `ai-review` label is added | Four specialists and a lead post one review with inline comments | `pr-review.yml` (code in `packages/pr-review`) |
| Test writer | The `ai-tests` label is added to a PR | Adds missing domain, API and RLS tests to the PR branch, and reports tests that expose bugs | `ai-test-writer.yml` (instructions in `test-writer.md`) |
| CI fixer | CI fails on a PR | Finds the root cause, pushes a small fix or explains why it didn't | `ai-ci-fixer.yml` (instructions in `ci-fixer.md`) |

## Turning them on

1. Add a repository secret named `ANTHROPIC_API_KEY` (Settings, then Secrets and variables, then Actions).
   Until it exists every agent skips with a notice, and nothing else changes.
2. The test writer and CI fixer push commits through the Claude GitHub App, so their pushes re-run CI.
   The app must be installed on this repository.
3. Optional repository variables: `AGENT_MODEL` and `AGENT_EFFORT` for the planning agents, test writer and CI fixer, `REVIEW_MODEL` and `REVIEW_EFFORT`
   for the review team. All default to `claude-opus-5-5`.

## Guardrails

- The planning agents only post issue comments. The coding agents only work on PR branches in this repository, never on forks and never on `main`.
- The test writer commits test files only. The CI fixer never skips or weakens a test and never edits workflows.
- The CI fixer runs at most once in a row: if its own fix fails, it leaves the PR to a person.
- Their commits end with `[test-writer]` or `[ci-fixer]`, so they are easy to spot and revert.
- To change how an agent behaves, edit its instructions file here. For the review team, edit `packages/pr-review/guidelines.md`.
