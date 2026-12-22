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
# ERFANA_ENGINE=own (passed through by scripts/e2e-linux.sh): npm ci's postinstall put our engine build in
# node_modules/electron/dist. Print what is installed and stop unless it is the version the lock pins, so a
# run never reports results for the wrong engine. The --version line runs the binary itself (under xvfb, as
# Electron may open a display); the check reads process.versions.electron, which needs no display.
if [ "$status" -eq 0 ] && [ "${ERFANA_ENGINE:-}" = own ]; then
  want="$(node -p "require('./electron-engine.lock.json').platforms['linux-x64'].tag.replace(/^v/, '').replace(/-erfana\\.[0-9]+\$/, '')")" || status=$?
  # Shown in full (first 20 lines) with its exit code: a crash here is information, not a stop – the check below decides.
  # --no-sandbox for this probe only: in the container, Chromium's SUID sandbox helper (chrome-sandbox) is not
  # root-owned with mode 4755, and the bare binary aborts with "The SUID sandbox helper binary was found, but is
  # not configured correctly" (exit 133). The tests launch the app through Playwright and are not affected.
  ver_out="$(timeout 60 xvfb-run -a node_modules/electron/dist/electron --no-sandbox --version 2>&1)"; ver_rc=$?
  echo "electron --version (exit $ver_rc):"; printf '%s\n' "$ver_out" | head -20 | sed 's/^/  /'
  got="$(ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron -p 'process.versions.electron' 2>&1)"
  echo "ENGINE: own, process.versions.electron=$got, lock wants $want ($(cat node_modules/electron/dist/.erfana-engine.json 2>/dev/null | tr -d '\n '))"
  if [ "$got" != "$want" ]; then
    echo "The installed Electron is $got, not $want from electron-engine.lock.json; stopping before the tests." >&2
    status=4
  fi
fi
# Same limit as the CI builds: V8's default in this container (about 2 GB) is too small.
# ERFANA_E2E_STOCK_ELECTRON=<version> – the C3 lane (engine plan T4): stock Electron of that version in place of the one
# package.json pins, and the native modules rebuilt for it (scripts/install-app-deps.mjs takes its ABI from the binary).
if [ "$status" -eq 0 ] && [ -n "${ERFANA_E2E_STOCK_ELECTRON:-}" ]; then
  if [ "${ERFANA_ENGINE:-}" = own ]; then
    echo "ERFANA_E2E_STOCK_ELECTRON and ERFANA_ENGINE=own exclude each other; stopping before the tests." >&2
    status=4
  else
    npm install --no-save --no-audit --no-fund --ignore-scripts "electron@$ERFANA_E2E_STOCK_ELECTRON" \
      && node node_modules/electron/install.js \
      && node scripts/install-app-deps.mjs || status=$?
    got="$(ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron -p 'process.versions.electron' 2>&1)"
    echo "ENGINE: stock, process.versions.electron=$got, ERFANA_E2E_STOCK_ELECTRON wants $ERFANA_E2E_STOCK_ELECTRON"
    if [ "$status" -eq 0 ] && [ "$got" != "$ERFANA_E2E_STOCK_ELECTRON" ]; then
      echo "The installed Electron is $got, not $ERFANA_E2E_STOCK_ELECTRON; stopping before the tests." >&2
      status=4
    fi
  fi
fi

if [ "$status" -eq 0 ]; then NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build --mode e2e || status=$?; fi
if [ "$status" -eq 0 ]; then
  PLAYWRIGHT_HTML_REPORT="/work/$REPORT_DIR/playwright-report" \
    xvfb-run -a --server-args="-screen 0 1920x1080x24" \
    bash e2e/docker/run-under-xvfb.sh \
    npx playwright test --output="/work/$REPORT_DIR/test-results" "${shard_args[@]+"${shard_args[@]}"}" "$@" || status=$?
fi
exit "$status"
