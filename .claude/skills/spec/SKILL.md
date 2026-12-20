---
description: "Draft a spec for a GitHub issue with the spec-writer and domain-checker subagents: user stories, testable acceptance criteria, business rules, open questions."
argument-hint: "<issue-number> [--out <file>]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Bash(gh issue view:*) Agent Write
---

Draft a spec for an issue, checked against this codebase's rules.

Arguments: $ARGUMENTS

1. Read the issue and its comments: `gh issue view <number> --comments`. If a comment starting with
   `<!-- pos-agent-spec -->` exists, this is a revision: pass the latest one along as the previous spec.
2. Start the `spec-writer` subagent with the issue, the comments (without earlier agent comments) and any previous spec.
3. Start the `domain-checker` subagent with the issue and the draft.
4. If the checker found problems or open questions, start `spec-writer` again with the draft and the checker's findings to revise.
5. Write the result as markdown that starts with the line `<!-- pos-agent-spec -->`, then `## Spec draft`, the summary,
   `### User stories`, `### Acceptance criteria` (a table: ID, Given, When, Then), `### Business rules`, `### Tenants and roles`,
   `### Out of scope`, `### Open questions for the owner` (as `- [ ]` tasks), and a closing line:
   "Answer the open questions in a comment and run the spec again to revise, or approve it to move on to design."

If `--out <file>` was given, write it to that file and print only a one-line summary. Otherwise show it here and ask before
posting it to the issue with `gh issue comment`.
