#!/usr/bin/env bash
# Prints what a claude-code-action run used, and its error message if it failed: the action's own log hides the message.
# Costs are at API list prices. On a Claude subscription nothing is billed per run; the figure shows relative usage.
set -euo pipefail
log="${1:-${RUNNER_TEMP:-/tmp}/claude-execution-output.json}"
if [ ! -s "$log" ]; then
  echo "No execution log at $log: the agent didn't start."
  exit 0
fi
summary=$(jq -r '[.. | objects | select(.type? == "result")] | last // empty |
  "Agent run: \(.subtype), \(.num_turns) turns, \((.duration_ms / 1000) | round)s, about $\((.total_cost_usd * 100 | round) / 100) at API prices",
  (.modelUsage // {} | to_entries[] | "\(.key): \(.value.inputTokens) input, \(.value.cacheCreationInputTokens) cache write, \(.value.cacheReadInputTokens) cache read, \(.value.outputTokens) output tokens"),
  (select(.is_error) | "Error: \(.result // (.errors // [] | join("; ")))")' "$log")
echo "$summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$summary" >> "$GITHUB_STEP_SUMMARY"; fi
