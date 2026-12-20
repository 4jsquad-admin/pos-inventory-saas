#!/usr/bin/env bash
# Posts a file as a comment on an issue or PR, or edits the earlier comment that carries the same marker.
# Usage: upsert-comment.sh <issue-or-pr-number> <marker> <file>   (needs GH_TOKEN and GITHUB_REPOSITORY)
set -euo pipefail
number="$1"; marker="$2"; file="$3"
if [ ! -s "$file" ]; then
  echo "::error::The agent wrote no output to $file"
  exit 1
fi
id=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$number/comments" \
  --jq "[.[] | select(.body | contains(\"$marker\"))] | last | .id // empty" | tail -1)
if [ -n "$id" ]; then
  gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -F "body=@$file" --jq .html_url
else
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$number/comments" -F "body=@$file" --jq .html_url
fi
