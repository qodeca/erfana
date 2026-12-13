#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Runs inside the e2e container (started by scripts/e2e-linux.sh): npm ci, build,
# then Playwright under xvfb. "$@" are the Playwright arguments.
# Reads REPORT_DIR (relative to /work) and the optional ERFANA_E2E_SHARD (i/n, checked by
# scripts/e2e-linux.sh) from the environment.
set -u
cd /work

# A shard also writes a blob report (playwright.config.ts adds the blob reporter when
# ERFANA_E2E_SHARD is set) for the workflow's merge job.
shard_args=()
if [ -n "${ERFANA_E2E_SHARD:-}" ]; then
  shard_args=("--shard=$ERFANA_E2E_SHARD")
  export PLAYWRIGHT_BLOB_OUTPUT_DIR="/work/$REPORT_DIR/blob-report"
fi

status=0
npm ci --no-audit --no-fund || status=$?
# Same limit as the CI builds: V8's default in this container (about 2 GB) is too small.
if [ "$status" -eq 0 ]; then NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build --mode e2e || status=$?; fi
if [ "$status" -eq 0 ]; then
  PLAYWRIGHT_HTML_REPORT="/work/$REPORT_DIR/playwright-report" \
    xvfb-run -a --server-args="-screen 0 1920x1080x24" \
    bash e2e/docker/run-under-xvfb.sh \
    npx playwright test --output="/work/$REPORT_DIR/test-results" "${shard_args[@]+"${shard_args[@]}"}" "$@" || status=$?
fi
exit "$status"
