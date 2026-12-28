---
description: "Design how to build an issue's approved spec with the architect and threat-modeller subagents: schema and RLS, migration, API, test plan, build order."
argument-hint: "<issue-number> [--out <file>]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Bash(gh issue view:*) Agent Write
---

Design how to build an issue's approved spec, checked for security holes.

Arguments: $ARGUMENTS

1. Read the issue and its comments: `gh issue view <number> --comments`. The approved spec is the latest comment starting with
   `<!-- pos-agent-spec -->`. If there is none, stop and say to run `/spec <number>` first. If a comment starting with
   `<!-- pos-agent-design -->` exists, this is a revision: pass the latest one along as the previous design.
2. Start the `architect` subagent with the issue, the approved spec, any previous design and the comments since.
3. Start the `threat-modeller` subagent with the spec and the draft design.
4. If it found threats, start `architect` again with the draft and the threats to revise.
5. Write the result as markdown that starts with the line `<!-- pos-agent-design -->`, then `## Design draft`, the overview,
   `### Schema` (a table: table, change, row-level security), the draft migration in a collapsed `<details>` block as ```sql,
   `### API` (a table: route, roles, purpose), `### Business rules (packages/domain)`, `### Screens`, `### Test plan`, `### Risks`,
   `### Build order` (numbered), and the threats found in a collapsed `<details>` block.

If `--out <file>` was given, write it to that file and print only a one-line summary. Otherwise show it here and ask before
posting it to the issue with `gh issue comment`.
