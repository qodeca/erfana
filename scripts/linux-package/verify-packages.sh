#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Install the built packages in clean containers and use the app there:
#   bash scripts/linux-package/verify-packages.sh [ubuntu|fedora]
# The .deb goes into Ubuntu 24.04 with apt, the .rpm into Fedora 45 with dnf. The package must bring every library
# the app needs, so it goes in alone and is checked first; the test tools (a virtual screen, a window manager, a key
# sender) follow. Then smoke.mjs drives the installed app as a normal user, with the Chromium sandbox on.
# Reports: .local/verify-packages/<system>/. Run build.sh first.
#
# These throw-away containers run without Docker's seccomp and AppArmor rules: the rules forbid the user namespaces
# that Chromium's sandbox is made of. A real machine has no such rule. Docker or Podman, as in build.sh.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SELF=/work/scripts/linux-package/verify-packages.sh

# In the container, as the normal user: a virtual screen, a window manager, a session bus, then the app.
if [ "${1:-}" = "--as-user" ]; then
  mkdir -p "$HOME"
  cd /work || exit 2
  Xvfb :99 -screen 0 1600x1000x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
  export DISPLAY=:99
  sleep 2
  openbox >/tmp/openbox.log 2>&1 &
  dbus-run-session -- /opt/node/bin/node scripts/linux-package/smoke.mjs \
    --app /opt/Erfana/erfana --input xdotool --out ".local/verify-packages/$2"
  exit
fi

# In the container, as root: install, check, then hand over to the normal user.
if [ "${1:-}" = "--inside" ]; then
  system="$2" package="/work/$3" uid="$4"
  export DEBIAN_FRONTEND=noninteractive
  install_packages() {
    if [ "$system" = ubuntu ]; then
      apt-get install -y --no-install-recommends "$@"
    else
      dnf install -y --setopt=install_weak_deps=False --nogpgcheck "$@"
    fi >/tmp/install.log 2>&1 || { tail -40 /tmp/install.log; exit 1; }
  }
  if [ "$system" = ubuntu ]; then apt-get update -qq || exit 1; fi

  install_packages "$package"
  if [ "$system" = ubuntu ]; then
    echo "installed with apt: $(dpkg-query -W -f '${Package} ${Version} ${Architecture}, ${Status}' erfana)"
  else
    echo "installed with dnf: $(rpm -q erfana)"
  fi
  missing="$(ldd /opt/Erfana/erfana | grep 'not found')"
  if [ -n "$missing" ]; then
    echo "libraries the package does not bring:"
    echo "$missing"
    exit 1
  fi
  echo "libraries: none missing"
  command -v erfana >/dev/null || { echo "the erfana command is missing"; exit 1; }
  echo "command: $(command -v erfana) -> $(readlink -f "$(command -v erfana)")"

  if [ "$system" = ubuntu ]; then
    install_packages xvfb openbox xdotool dbus dbus-x11 fonts-dejavu-core desktop-file-utils
  else
    install_packages xorg-x11-server-Xvfb openbox xdotool dbus-daemon dbus-x11 dejavu-sans-mono-fonts \
      desktop-file-utils util-linux procps-ng
  fi
  desktop-file-validate /usr/share/applications/erfana.desktop || exit 1
  echo "menu entry: valid"
  id "$uid" >/dev/null 2>&1 || useradd -u "$uid" tester
  setpriv --reuid "$uid" --regid "$uid" --clear-groups env HOME=/tmp/tester bash "$SELF" --as-user "$system"
  exit
fi

ENGINE="${ERFANA_CONTAINER_ENGINE:-docker}"
VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$ROOT/package.json")"
KEY="$(printf '%s' "$ROOT" | sha256sum | cut -c1-8)"
# smoke.mjs needs Node and playwright-core. Neither belongs to the systems under test; both come from build.sh.
MODULES="erfana-linux-package-$KEY-modules"
NODE_VOLUME="erfana-linux-package-$KEY-node"
"$ENGINE" run --rm --user 0 -v "$NODE_VOLUME":/opt/node "erfana-linux-package:$KEY" \
  install -D /usr/local/bin/node /opt/node/bin/node || exit 2

status=0
for system in ${1:-ubuntu fedora}; do
  case "$system" in
    ubuntu) image=ubuntu:24.04 package="release/$VERSION/erfana-$VERSION-amd64.deb" ;;
    fedora) image=registry.fedoraproject.org/fedora:45 package="release/$VERSION/erfana-$VERSION-x86_64.rpm" ;;
    *) echo "Unknown system: $system (ubuntu or fedora)" >&2; exit 2 ;;
  esac
  mkdir -p "$ROOT/.local/verify-packages/$system"
  echo "== $system: $package in a clean $image"
  if "$ENGINE" run --rm --init --shm-size=1g --security-opt seccomp=unconfined --security-opt apparmor=unconfined \
    -v "$ROOT":/work -v "$MODULES":/work/node_modules:ro -v "$NODE_VOLUME":/opt/node:ro "$image" \
    bash "$SELF" --inside "$system" "$package" "$(id -u)"; then
    echo "== $system: PASS"
  else
    echo "== $system: FAIL"
    status=1
  fi
done
exit "$status"
