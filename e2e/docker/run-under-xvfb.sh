#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Runs "$@" on the virtual X screen xvfb-run provides, with a window manager up
# first (see the Dockerfile for why). Used as: xvfb-run -a bash run-under-xvfb.sh <cmd...>
#
# One X display per Playwright worker. Only one window on a display holds the
# keyboard, so on one shared display every worker's app took OS focus from the
# others, and an app whose subject is focus (the menu layer closes its menu when
# the window loses focus, pick mode follows the page's focus) failed whenever
# another worker launched. Worker 0 keeps xvfb-run's display; this script starts
# one more Xvfb, each with its own openbox, for every further worker the
# Playwright arguments ask for (--workers=N, --workers N, -j N; else the
# config's 2), and hands the list to the suite as ERFANA_E2E_DISPLAYS
# (":99,:100,…"). playwright.config.ts, loaded in every worker, points that
# worker's DISPLAY at its own one (e2e/fixtures/workerDisplay.ts, by
# TEST_PARALLEL_INDEX), and the OS-focus lock (osFocusLock.ts) is then taken
# shared: no other worker's app can take the focus.
set -u

SCREEN="1920x1080x24"
# The config's default (playwright.config.ts `workers`) when the arguments name none.
DEFAULT_WORKERS=2
MAX_WORKERS=16

workers_from_args() {
  local want="" prev=""
  for arg in "$@"; do
    case "$prev" in --workers|-j) want="$arg" ;; esac
    case "$arg" in --workers=*) want="${arg#--workers=}" ;; esac
    prev="$arg"
  done
  if [[ "$want" =~ ^[0-9]+$ ]] && [ "$want" -ge 1 ]; then
    echo "$want"
  elif [[ "$want" =~ ^[0-9]+%$ ]]; then
    # A share of the cores, as Playwright reads it.
    local cores
    cores="$(nproc 2>/dev/null || echo 1)"
    local n=$(( cores * ${want%\%} / 100 ))
    echo $(( n < 1 ? 1 : n ))
  else
    echo "$DEFAULT_WORKERS"
  fi
}

# Start the window manager on display $1 and wait (bounded) for it to take the screen.
start_wm() {
  local display="$1"
  DISPLAY="$display" openbox >/dev/null 2>&1 &
  wm_pids+=("$!")
  local up=0
  for _ in $(seq 1 50); do
    if DISPLAY="$display" xprop -root _NET_SUPPORTING_WM_CHECK 2>/dev/null | grep -q 'window id'; then up=1; break; fi
    sleep 0.1
  done
  if [ "$up" -ne 1 ]; then
    echo "warning: openbox did not start on $display within 5 s; focus and maximize tests may fail" >&2
  fi
  # Park the real X pointer in a corner. Xvfb starts it at the screen centre, over
  # the preview; sendInputEvent moves only the page's pointer, and Chromium on
  # Linux makes up a pointer move at the real one when windows change under it –
  # a hover the comment picker follows (the E-007 flake, spec 024, 2026-10-31).
  DISPLAY="$display" xdotool mousemove 0 0 || echo "warning: could not park the X pointer on $display" >&2
}

# Start one more Xvfb on the first free display number from $1; sets started_display.
# (Not a command substitution: that subshell would lose the server's PID.)
start_display() {
  local n="$1"
  while [ -e "/tmp/.X${n}-lock" ] || [ -e "/tmp/.X11-unix/X${n}" ]; do n=$(( n + 1 )); done
  Xvfb ":$n" -screen 0 "$SCREEN" -nolisten tcp >/dev/null 2>&1 &
  xvfb_pids+=("$!")
  for _ in $(seq 1 50); do
    if DISPLAY=":$n" xdpyinfo >/dev/null 2>&1; then started_display=":$n"; return 0; fi
    sleep 0.1
  done
  echo "warning: Xvfb :$n did not come up within 5 s" >&2
  return 1
}

wm_pids=()
xvfb_pids=()
started_display=""
# shellcheck disable=SC2329 # run by the EXIT trap
cleanup() {
  for pid in "${wm_pids[@]+"${wm_pids[@]}"}" "${xvfb_pids[@]+"${xvfb_pids[@]}"}"; do kill "$pid" 2>/dev/null; done
}
trap cleanup EXIT

workers="$(workers_from_args "$@")"
if [ "$workers" -gt "$MAX_WORKERS" ]; then workers="$MAX_WORKERS"; fi

displays=("$DISPLAY")
start_wm "$DISPLAY"
first="${DISPLAY#:}"
next=$(( ${first%%.*} + 1 ))
for _ in $(seq 2 "$workers"); do
  if ! start_display "$next"; then break; fi
  display="$started_display"
  start_wm "$display"
  displays+=("$display")
  next=$(( ${display#:} + 1 ))
done
if [ "${#displays[@]}" -lt "$workers" ]; then
  echo "warning: ${#displays[@]} X display(s) for $workers workers; workers share the first ones" >&2
fi
ERFANA_E2E_DISPLAYS="$(IFS=,; echo "${displays[*]}")"
export ERFANA_E2E_DISPLAYS

"$@"
exit $?
