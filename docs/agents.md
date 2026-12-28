# Development agents

Claude agents help at each stage of development. A person still approves every spec, design, merge and deploy.
The full plan: [Multi-agent SDLC plan](https://claude.ai/artifact/T2y2E1a4M9ntzEdQgRbVz5).

The agents are defined once, as Claude Code subagents in [`.claude/agents`](../.claude/agents), and run two ways:
**locally** in Claude Code on your Claude subscription, through the slash commands below, or **on GitHub** through the workflows.

| Stage | Agents | Locally | On GitHub |
| --- | --- | --- | --- |
| Spec | `spec-writer`, `domain-checker` | `/spec <issue>` | Add the `ai-spec` label to an issue |
| Design | `architect`, `threat-modeller` | `/design <issue>` | Add the `ai-design` label (this approves the spec) |
| Tests | `test-writer` | `/write-tests [base]` | Add the `ai-tests` label to a PR |
| CI fixes | `ci-fixer` | `/fix-ci [run id, PR or command]` | Runs when CI fails on a PR |
| Review | `tenant-security-reviewer`, `domain-rules-reviewer`, `correctness-reviewer`, `tests-reviewer`, and a lead pass | `/team-review [base]` | Runs when a PR is opened or marked ready, unless only docs changed; add `ai-review` to re-run |

## Run them locally (Claude subscription)

1. Install Claude Code and sign in with your Claude account: run `claude` and follow the login prompt.
2. Install the GitHub CLI and sign in (`gh auth login`), so the agents can read issues and PRs.
3. Open Claude Code in this repository and type a command, for example `/team-review` on your branch before opening a PR,
   or `/spec 12` for issue 12.

Local runs use your subscription's usage limits, not an API key. They show results in the terminal and only post to GitHub,
commit or push when you ask.

## Run them on GitHub

The workflows need one repository secret (Settings, then Secrets and variables, then Actions, then New repository secret).
Until one exists, every agent workflow skips with a notice and nothing else changes.

**Option A: your Claude subscription.** On your computer, run:

```bash
claude setup-token
```

Approve access in the browser. The command prints a token that lasts a year; it isn't saved anywhere, so copy it straight away.
Save it as a repository secret named `CLAUDE_CODE_OAUTH_TOKEN`. Runs then count against your subscription's usage limits.

**Option B: an API key.** Create a key in the [Claude Console](https://platform.claude.com) and save it as `ANTHROPIC_API_KEY`.
Runs are billed per token. Spend limits belong to a Console workspace, not a key: create the key in its own workspace and set
that workspace's monthly spend limit. With a key, the review posts inline comments on the diff and each review, spec and design
reports its cost in the collapsed section at the end of what it posts.

If both secrets exist, the API key is used. Also install the [Claude GitHub App](https://github.com/apps/claude) on the repository:
the test writer and CI fixer push through it, so their commits re-run CI.

Optional repository variables: `AGENT_MODEL` (default `claude-opus-5-5`) for all agents, `AGENT_EFFORT` for the API-key
planning runs, `REVIEW_MODEL` for the API-key review, and `REVIEW_EFFORT` (default `medium`) for every review.

### What limits the cost

- A PR that only changes documentation isn't reviewed unless you add the `ai-review` label.
- In Claude Code runs, the correctness and tests reviewers use Sonnet, at half the price of Opus. The security and
  business-rules reviewers and the lead use Opus. Change it with the `model` line in `.claude/agents`.
- With an API key, the four reviewers share one cached copy of the PR, and the database schema is sent only when product
  code changed.
- Claude Code runs stop at a dollar limit, counted at API prices even on a subscription: `REVIEW_BUDGET_USD` (default 3)
  for a review and `AGENT_BUDGET_USD` (default 4) for the CI fixer and test writer. A run can end slightly over, because the
  limit is checked between steps.

## Changing how an agent behaves

- Each agent's instructions are its file in `.claude/agents`. The API-key review reads the four reviewers' **Focus** sections
  from those same files, so one edit changes both ways of running it. The API-key spec and design runs use the prompts in
  `packages/planning/src`, which follow the same subagent files: change both when you change one.
- Project rules every agent should know (what to always flag, what to ignore) go in `packages/pr-review/guidelines.md`.
- The commands' steps are in `.claude/skills/<command>/SKILL.md`.

## Guardrails

- The planning agents only post issue comments. The test writer and CI fixer work only on PR branches in this repository,
  never on forks and never on `main`.
- The test writer commits test files only. The CI fixer never skips or weakens a test and never edits workflows, and it runs
  at most once in a row.
- Their commits end with `[test-writer]` or `[ci-fixer]`, so they are easy to spot and revert.
