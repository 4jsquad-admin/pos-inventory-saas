---
description: "Multi-agent code review of the current branch: four specialist reviewer subagents in parallel, then a lead pass that verifies and merges their findings."
argument-hint: "[base, default origin/main] [--out <file>]"
disable-model-invocation: true
allowed-tools: Read Grep Glob Bash(git:*) Bash(gh pr view:*) Agent Write
---

Review the changes on this branch as a team: four specialists, then you as the lead reviewer.

Arguments: $ARGUMENTS

1. **Scope.** The base is the first argument if given, else `origin/main` (run `git fetch origin` first). The change under review is
   `git diff $(git merge-base <base> HEAD)`, which includes uncommitted work. If a PR exists for this branch, read its title and
   description with `gh pr view`. If there's no diff, say so and stop.
2. **Specialists.** In one message, start these four subagents in parallel, giving each the base, the diff command and the PR description:
   `tenant-security-reviewer`, `domain-rules-reviewer`, `correctness-reviewer`, `tests-reviewer`.
3. **Lead pass.** For every finding they return:
   - open the code and check it holds up; drop findings the code doesn't support, style preferences, and duplicates
   - merge findings that describe the same problem, noting every reviewer that raised it
   - set the final severity (critical, major, minor) and confidence yourself
   - add a finding of your own only for a critical or major problem all four missed
4. **Verdict.** "Changes recommended before merge" if any critical or major finding remains, "Looks good" if none remain, otherwise "Comments, nothing blocking".
5. **Report**, in this shape:

   ```
   <!-- pos-multi-agent-review -->
   ## Multi-agent review: <verdict>

   <two to five sentences: what the change does and the main risks>

   **Findings:** <n> critical, <n> major, <n> minor

   ### <severity>: <title>
   `path:line` · raised by <reviewer ids> · confidence <level>

   <what is wrong and what happens because of it>

   **Fix:** <the concrete fix>

   <details><summary>Reviewers</summary>

   | Reviewer | Raised | Kept |
   | --- | --- | --- |
   ...
   </details>

   _Automated review by Claude agents. Treat findings as suggestions and use your judgment._
   ```

   If `--out <file>` was given, write the report to that file and print only the verdict. Otherwise show it here.
   Don't post it to GitHub unless the person asks.
