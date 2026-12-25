#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Run the Playwright Electron suite in a macOS virtual machine (Tart) on this Mac.
#   npm run test:e2e:macos-vm [-- <playwright args>]
# Without a --project argument it runs --project=electron --project=timing --project=perf,
# as `npm run test:e2e` does.
#
# Why a VM: the focus tests (needsOsFocus, @os-focus) need Erfana to be the OS key window,
# and macOS gives that to no window while the screen is locked. The VM has its own
# display, logs in automatically and has no screen lock, so the whole macOS suite runs
# while this Mac is locked or in use. Linux runs the same suite in Docker
# (`npm run test:e2e:linux`); this script is the macOS equivalent.
#
# Nothing on this Mac is shared into the VM. The script streams in only the files git
# does not ignore (so `signing-secrets.local`, `.env` and other ignored files never reach
# it), and streams the reports back into .local/e2e-macos-vm/ (git-ignored).
# node_modules and out/ stay in the VM between runs; `npm ci` runs again only when
# package-lock.json changes.
#
# Needs: Apple Silicon, Tart (docs/testing/e2e-testing.md § macOS VM). The first run
# creates the VM from the Cirrus Labs base image (about 33 GB, once).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VM="${ERFANA_E2E_VM:-erfana-e2e}"
IMAGE="${ERFANA_E2E_VM_IMAGE:-ghcr.io/cirruslabs/macos-tahoe-base:latest}"
REPORT_DIR="${ERFANA_E2E_VM_REPORT_DIR:-.local/e2e-macos-vm}"
VM_LOG=".local/$VM.vm.log"
GUEST=/Users/admin/erfana
# This folder is emptied at the end of the run, so it may only be the report folder or a plain name inside it.
if ! [[ "$REPORT_DIR" =~ ^\.local/e2e-macos-vm(/[A-Za-z0-9_-]+)?$ ]]; then
  echo "ERFANA_E2E_VM_REPORT_DIR must be .local/e2e-macos-vm or a folder directly inside it, not '$REPORT_DIR'." >&2
  exit 2
fi

if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo "test:e2e:macos-vm needs macOS on Apple Silicon (Tart uses Apple's Virtualization framework)." >&2
  exit 2
fi
if ! command -v tart >/dev/null 2>&1; then
  echo "Tart is not installed. See docs/testing/e2e-testing.md § macOS VM (Tart)." >&2
  exit 2
fi

# Keep this Mac awake for the whole run: re-run this script under caffeinate unless it
# already runs under it (a sleeping host pauses the VM).
if [ -z "${ERFANA_E2E_CAFFEINATED:-}" ] && [ "$(ps -o comm= -p "$PPID" 2>/dev/null)" != caffeinate ]; then
  ERFANA_E2E_CAFFEINATED=1 exec caffeinate -dimsu /bin/bash "${BASH_SOURCE[0]}" "$@"
fi

if ! tart get "$VM" >/dev/null 2>&1; then
  echo "Creating the VM '$VM' from $IMAGE (one-time download, about 33 GB)." >&2
  tart clone "$IMAGE" "$VM" || exit 1
  tart set "$VM" --cpu 6 --memory 16384 --disk-size 90 || exit 1
fi

# One run at a time on this Mac: every worktree shares the one VM, and a second run would
# copy over the first one's checkout or stop the VM under it. The lock is machine-wide, not
# per checkout. A lock whose owner is gone is taken over.
LOCK="${ERFANA_E2E_VM_LOCK:-$HOME/.erfana-e2e-vm.lock}"
release_lock() { [ "$(cat "$LOCK/pid" 2>/dev/null)" = "$$" ] && rm -rf "$LOCK"; }
waited=0
until mkdir "$LOCK" 2>/dev/null; do
  owner="$(cat "$LOCK/pid" 2>/dev/null)"
  if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; then rm -rf "$LOCK"; continue; fi
  [ "$waited" -eq 0 ] && echo "Another macOS VM run (pid ${owner:-?}) holds $LOCK – waiting." >&2
  waited=1
  sleep 10
done
echo "$$" > "$LOCK/pid"
trap release_lock EXIT

# Start the VM headless when it is not running; stop it at the end only if we started it.
started=0
if ! tart exec "$VM" true >/dev/null 2>&1; then
  # 1920x1200 real pixels at 1x: some tests widen the window to 1800 px, and the pointer and
  # device-scale tests assume devicePixelRatio 1. The "px" unit matters: Tart reads a bare size
  # on a macOS VM as points, and the guest then came up at 1024x768 at 2x (about 55 failures).
  # Set on every cold start, so a VM made by an older copy of this script is corrected too.
  tart set "$VM" --display 1920x1200px || exit 1
  if [ -n "${ERFANA_E2E_VM_CPU:-}" ]; then tart set "$VM" --cpu "$ERFANA_E2E_VM_CPU" || exit 1; fi
  if [ -n "${ERFANA_E2E_VM_MEMORY:-}" ]; then tart set "$VM" --memory "$ERFANA_E2E_VM_MEMORY" || exit 1; fi
  mkdir -p "$ROOT/.local"
  tart run --no-graphics --no-audio "$VM" >"$ROOT/$VM_LOG" 2>&1 &
  started=1
  for _ in $(seq 1 60); do
    tart exec "$VM" true >/dev/null 2>&1 && break
    sleep 3
  done
  if ! tart exec "$VM" true >/dev/null 2>&1; then
    echo "The VM '$VM' did not answer within 3 minutes (see $VM_LOG)." >&2
    exit 2
  fi
fi
stop_vm() { if [ "$started" -eq 1 ]; then tart stop "$VM" >/dev/null 2>&1; fi; release_lock; }
trap stop_vm EXIT

# Node: the official nodejs.org build of the .nvmrc major, as nvm and CI use. The image's
# Homebrew node links a separate libnode.dylib, and the shell-guard tests (025-AC-077) run
# a copy of the node binary under another name, which then cannot load it.
want_node="$(tr -d '[:space:]' < "$ROOT/.nvmrc")"
NODE_HOME=/Users/admin/.erfana-node
tart exec "$VM" /bin/bash -c "
  set -euo pipefail
  if [ -x '$NODE_HOME/bin/node' ] && [ \"\$('$NODE_HOME/bin/node' -p 'process.versions.node.split(\".\")[0]')\" = '$want_node' ]; then exit 0; fi
  base=https://nodejs.org/dist/latest-v$want_node.x
  line=\$(curl -fsSL \"\$base/SHASUMS256.txt\" | grep -E ' node-v[0-9.]+-darwin-arm64\\.tar\\.gz\$')
  sum=\${line%% *}; file=\${line##* }
  echo \"Installing \$file in the VM\" >&2
  tmp=\$(mktemp -d)
  curl -fsSL -o \"\$tmp/\$file\" \"\$base/\$file\"
  [ \"\$(shasum -a 256 \"\$tmp/\$file\" | cut -c1-64)\" = \"\$sum\" ] || { echo \"SHA-256 mismatch for \$file\" >&2; exit 1; }
  mkdir -p '$NODE_HOME'
  tar -xzf \"\$tmp/\$file\" -C '$NODE_HOME' --strip-components 1
" || exit 1
GUEST_PATH="$NODE_HOME/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

# Copy the checkout in: every file git tracks or would add (ignored files stay here).
# The old copy is cleared first, except node_modules and out/, so deleted files go too.
tart exec "$VM" /bin/sh -c "mkdir -p '$GUEST' && find '$GUEST' -mindepth 1 -maxdepth 1 ! -name node_modules ! -name out ! -name .lock-hash -exec rm -rf {} +" || exit 1
(cd "$ROOT" && git ls-files -z --cached --others --exclude-standard \
  | while IFS= read -r -d '' f; do [ -f "$f" ] && printf '%s\0' "$f"; done \
  | tar --null -T - -cf -) \
  | tart exec -i "$VM" tar -xf - -C "$GUEST" || exit 1

args=("$@")
has_project=0
for arg in "${args[@]+"${args[@]}"}"; do
  case "$arg" in --project|--project=*) has_project=1 ;; esac
done
if [ "$has_project" -eq 0 ]; then args=("--project=electron" "--project=timing" "--project=perf" "${args[@]+"${args[@]}"}"); fi
quoted="$(printf '%q ' "${args[@]}")"
playwright_pass() { # <report folder suffix> <extra arguments, already quoted>
  printf '%s' "PLAYWRIGHT_HTML_REPORT=playwright-report$1 caffeinate -dimsu npx playwright test --output=test-results$1 $quoted$2"
}
# ERFANA_E2E_VM_PASSES holds one line of extra Playwright arguments per pass (scripts/e2e-macos-vms.mjs). The passes run
# one after the other, each with its own reports; all of them run, and one that fails fails the run. Unset: one pass.
if [ -z "${ERFANA_E2E_VM_PASSES:-}" ]; then
  playwright_runs="$(playwright_pass '' '')"
else
  playwright_runs='failed=0;'
  number=0
  while read -ra words; do
    number=$((number + 1))
    playwright_runs+=" $(playwright_pass "/pass-$number" "$(printf '%q ' "${words[@]}")") || failed=1;"
  done <<< "$ERFANA_E2E_VM_PASSES"
  playwright_runs+=' exit $failed'
fi

# The VM gets the files without git's data, so it is told which commit they are.
COMMIT="$(git -C "$ROOT" rev-parse --short HEAD)" || exit 1

# Quoted for the VM's shell: a value with a quote in it stays one value.
guest_env="$(printf '%s=%q ' CI "${CI:-}" ERFANA_E2E_COMMIT "$COMMIT" ERFANA_E2E_MENU_LAYER "${ERFANA_E2E_MENU_LAYER:-}" ERFANA_E2E_BENCH "${ERFANA_E2E_BENCH:-}" ERFANA_BENCH_LABEL "${ERFANA_BENCH_LABEL:-}")"

# In the VM: npm ci when the lock changed, the e2e build, then Playwright.
tart exec "$VM" /bin/bash -c "
  export PATH='$GUEST_PATH'
  cd '$GUEST' || exit 1
  echo \"node \$(node -v), npm \$(npm -v)\"
  hash=\$(shasum -a 256 package-lock.json electron-engine.lock.json | shasum -a 256 | cut -c1-64)
  if [ ! -d node_modules ] || [ \"\$(cat .lock-hash 2>/dev/null)\" != \"\$hash\" ]; then
    npm ci --no-audit --no-fund || exit 1
    echo \"\$hash\" > .lock-hash
  fi
  rm -rf test-results playwright-report
  npm run build:e2e || exit 1
  # caffeinate: the guest display must not sleep, or the focus tests lose the key window.
  export $guest_env ERFANA_E2E_MACOS_VM=1
  $playwright_runs
"
status=$?

# Reports back to this Mac.
mkdir -p "$ROOT/$REPORT_DIR"
find "$ROOT/$REPORT_DIR" -mindepth 1 -delete
tart exec "$VM" /bin/sh -c "cd '$GUEST' && tar -cf - \$(ls -d test-results playwright-report 2>/dev/null)" \
  | tar -xf - -C "$ROOT/$REPORT_DIR"
echo "Reports: $ROOT/$REPORT_DIR"
exit "$status"
