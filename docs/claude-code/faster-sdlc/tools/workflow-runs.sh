#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
# Counts the runs of every GitHub workflow since a date: result, trigger and median run time.
# Usage: bash docs/claude-code/faster-sdlc/tools/workflow-runs.sh 2026-12-25   (needs gh and jq)
# GitHub returns at most 1,000 runs per workflow, so a count of 1000 means "1,000 or more".
set -euo pipefail
since="${1:?give a start date, for example 2026-12-25}"
out=.local/faster-sdlc
mkdir -p "$out"
gh workflow list --all --limit 60 --json id,name | jq -r '.[]|[.id,.name]|@tsv' | while IFS=$'\t' read -r id name; do
  file="$out/runs-$id.tsv"
  gh api --paginate "repos/qodeca/erfana/actions/workflows/$id/runs?per_page=100&created=>=$since" \
    --jq '.workflow_runs[]|[.id,.event,(.conclusion//"none"),.head_branch,.head_sha,.created_at,((.updated_at|fromdate)-(.run_started_at|fromdate))]|@tsv' </dev/null >"$file"
  count=$(wc -l <"$file" | tr -d ' ')
  [ "$count" = 0 ] && continue
  results=$(cut -f3 "$file" | sort | uniq -c | awk '{printf "%s:%s ", $2, $1}')
  events=$(cut -f2 "$file" | sort | uniq -c | awk '{printf "%s:%s ", $2, $1}')
  median=$(cut -f7 "$file" | sort -n | awk '{a[NR]=$1} END {print a[int((NR+1)/2)]}')
  printf '%s | runs %s | %s| %s| median %s s\n' "$name" "$count" "$results" "$events" "$median"
done
