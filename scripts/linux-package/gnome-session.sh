#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Runs "$@" inside a private, invisible GNOME Wayland session:
#   scripts/linux-package/gnome-session.sh node scripts/linux-package/smoke.mjs --input mutter --desktop …
# Options, before the command: one of the first two, then --window-list.
#   --in-container   in a throw-away container, which is the sandbox itself (verify-packages.sh)
#   --no-gpu         hides the graphics card, as in a virtual machine
#   --window-list    lets the command ask the shell which windows it shows (starts.mjs). This is GNOME's unsafe mode,
#                    which opens all private interfaces of the shell, so nothing else gets it
# It is GNOME's own shell and portals, so the system's dialogs are the real ones – and a script may press their keys.
#
# The session runs in a bubblewrap sandbox: the disk is read-only apart from this checkout's .local/, and /run/user,
# /tmp, the system bus and the process list are its own. That is needed, not tidiness: a keyring daemon opens its
# login socket at the fixed path /run/user/<uid>/oo7-pam.sock, whatever XDG_RUNTIME_DIR says, and would take over the
# one of the desktop in use.
#
# Needs bwrap, gnome-shell, xdg-desktop-portal-gnome, a keyring (oo7 or gnome-keyring) and python3-gobject.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME="/run/user/$(id -u)"

if [ "${1:-}" = "--in-container" ]; then
  shift
  if [ ! -e /run/.containerenv ] && [ ! -e /.dockerenv ]; then echo "--in-container: this is not a container." >&2; exit 2; fi
  # A toolbox or a dev container is one too, but it shares the home folder and the desktop of its user.
  if [ -e /run/.toolboxenv ] || [ -n "${DBUS_SESSION_BUS_ADDRESS:-}${WAYLAND_DISPLAY:-}" ] || [ -n "$(ls -A "$RUNTIME")" ]; then
    echo "--in-container: this container belongs to a desktop that someone uses. Leave the option out." >&2
    exit 2
  fi
  # The caller made $RUNTIME, empty and new for each session: only root can.
  ERFANA_GNOME_BASE="$(mktemp -d)" || exit 2
  mkdir -p "$ERFANA_GNOME_BASE/home/Pictures" "$ERFANA_GNOME_BASE/tmp"
  export ERFANA_GNOME_BASE HOME="$ERFANA_GNOME_BASE/home" TMPDIR="$ERFANA_GNOME_BASE/tmp"
  export ERFANA_PRIVATE_GNOME=1 XDG_RUNTIME_DIR="$RUNTIME" XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME
  unset DISPLAY XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME XDG_STATE_HOME
  dbus-run-session -- bash "${BASH_SOURCE[0]}" --inside "$@" 2>>"$ERFANA_GNOME_BASE/bus.log"
  status=$?
  if [ "$status" -ne 0 ]; then tail -n 30 "$ERFANA_GNOME_BASE"/*.log; fi
  exit "$status"
fi

if [ "${1:-}" != "--inside" ]; then
  gpu=()
  if [ "${1:-}" = "--no-gpu" ]; then shift; gpu=(--tmpfs /dev/dri); fi
  mkdir -p "$ROOT/.local"
  BASE="$(mktemp -d "$ROOT/.local/gnome-XXXXXX")" || exit 2
  mkdir -p "$BASE/home/Pictures" "$BASE/tmp"
  bwrap --ro-bind / / --dev-bind /dev /dev ${gpu[@]+"${gpu[@]}"} --proc /proc --unshare-pid --die-with-parent \
    --tmpfs /tmp --tmpfs /run/user --perms 0700 --dir "$RUNTIME" --tmpfs /run/dbus \
    --bind "$ROOT/.local" "$ROOT/.local" --chdir "$ROOT" \
    --unsetenv WAYLAND_DISPLAY --unsetenv DISPLAY --unsetenv DBUS_SESSION_BUS_ADDRESS --unsetenv SSH_AUTH_SOCK \
    --unsetenv XDG_CONFIG_HOME --unsetenv XDG_DATA_HOME --unsetenv XDG_CACHE_HOME --unsetenv XDG_STATE_HOME \
    --setenv HOME "$BASE/home" --setenv TMPDIR "$BASE/tmp" --setenv XDG_RUNTIME_DIR "$RUNTIME" \
    --setenv XDG_SESSION_TYPE wayland --setenv XDG_CURRENT_DESKTOP GNOME \
    --setenv ERFANA_PRIVATE_GNOME 1 --setenv ERFANA_GNOME_BASE "$BASE" \
    dbus-run-session -- bash "${BASH_SOURCE[0]}" --inside "$@" 2>>"$BASE/bus.log"
  status=$?
  # Kept only when something failed: the logs say why.
  if [ "$status" -eq 0 ]; then rm -rf "$BASE"; else echo "Session logs: $BASE" >&2; fi
  exit "$status"
fi
shift
if [ "${ERFANA_PRIVATE_GNOME:-}" != 1 ]; then echo "--inside is only for this script itself: it would change your own desktop's settings." >&2; exit 2; fi
window_list=()
if [ "${1:-}" = "--window-list" ]; then shift; window_list=(--unsafe-mode); fi

# GNOME will not start without a system bus: this one is empty, so nothing asks the real machine for anything.
dbus-daemon --session --address="unix:path=$RUNTIME/system_bus" --nofork --nopidfile &
export DBUS_SYSTEM_BUS_ADDRESS="unix:path=$RUNTIME/system_bus"
sleep 1

# A first login's welcome window and network discovery would take the keys.
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
gsettings set org.gnome.system.wsdd display-mode 'disabled' 2>/dev/null

# Standard error is the session's log; the command's own errors go to its standard output.
gnome-shell --headless ${window_list[@]+"${window_list[@]}"} --virtual-monitor 1600x1000 --wayland-display wayland-erfana >"$ERFANA_GNOME_BASE/shell.log" 2>&1 &
shell_pid=$!
# Everything this script started ends with it: in a container no sandbox does that, and a second session may follow.
trap 'kill $(jobs -p) 2>/dev/null; wait "$shell_pid" 2>/dev/null' EXIT
for _ in $(seq 60); do
  if [ -S "$XDG_RUNTIME_DIR/wayland-erfana" ]; then break; fi
  sleep 0.5
done
if [ ! -S "$XDG_RUNTIME_DIR/wayland-erfana" ]; then echo "gnome-shell did not start"; exit 2; fi
export WAYLAND_DISPLAY=wayland-erfana
sleep 3
dbus-update-activation-environment WAYLAND_DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_RUNTIME_DIR HOME
# An unlocked keyring of its own, as a login gives one.
if [ -x /usr/libexec/oo7-daemon ]; then
  /usr/libexec/oo7-daemon --login < <(printf 'erfana') >"$ERFANA_GNOME_BASE/keyring.log" 2>&1 &
else
  printf 'erfana' | gnome-keyring-daemon --unlock --components=secrets >"$ERFANA_GNOME_BASE/keyring.log" 2>&1
fi
# What a user answers once: Erfana may take screenshots.
gdbus call --session --dest org.freedesktop.impl.portal.PermissionStore \
  --object-path /org/freedesktop/impl/portal/PermissionStore \
  --method org.freedesktop.impl.portal.PermissionStore.SetPermission screenshot true screenshot "" "['yes']" >/dev/null
# This desktop has no keyboard of its own. Without a lasting one, a window that opens later can miss the first keys.
python3 "$ROOT/scripts/linux-package/mutter-keys.py" --hold &
sleep 2
# GNOME starts in the overview, where windows get no keys.
python3 "$ROOT/scripts/linux-package/mutter-keys.py" Escape
"$@" 2>&1
