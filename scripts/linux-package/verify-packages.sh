#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Install the built packages in clean containers and use the app there:
#   bash scripts/linux-package/verify-packages.sh [ubuntu|fedora]
# The .deb goes into Ubuntu 24.04 with apt, the .rpm into Fedora 45 with dnf. The package must bring every library
# the app needs, so it goes in alone and is checked first; the test tools (a virtual screen, a window manager, a key
# sender) follow. Then smoke.mjs drives the installed app as a normal user, with the Chromium sandbox on.
# Last, the package is removed and must leave nothing behind.
# Reports: .local/verify-packages/<system>/. Run build.sh first.
#
# Podman without root is the default: Chromium's sandbox is made of user namespaces, and rootless Podman lets a program
# make them with every container rule left on. Docker forbids them, and a Docker machine that runs Ubuntu does so in its
# kernel too. The checkout is not mounted: the few files the test needs are copied in, the report is copied out.
#
# On a host with SELinux, GTK's file dialog aborts in a Fedora container: its icon loader makes a sandbox of its own, and
# SELinux lets no container mount the /dev/pts for it. ERFANA_VERIFY_SELINUX_OFF=1 drops the SELinux label from these
# containers only. It is off by default: this is the caller's decision, the script never takes it.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SELF=/work/scripts/linux-package/verify-packages.sh

# In the container, as the normal user: a virtual screen, a window manager, a session bus, then the app.
if [ "${1:-}" = "--as-user" ]; then
  cd /work || exit 2
  Xvfb :99 -screen 0 1600x1000x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
  export DISPLAY=:99
  sleep 2
  openbox >/tmp/openbox.log 2>&1 &
  dbus-run-session -- /work/node scripts/linux-package/smoke.mjs \
    --app /opt/Erfana/erfana --input xdotool --out ".local/verify-packages/$2"
  exit
fi

# In the container, as root: install, check, then hand over to the normal user.
if [ "${1:-}" = "--inside" ]; then
  system="$2" package="/work/$3" uid=1000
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
  mkdir -p /home/tester && chown -R "$uid:$uid" /home/tester /work
  setpriv --reuid "$uid" --regid "$uid" --clear-groups env HOME=/home/tester bash "$SELF" --as-user "$system"
  smoke=$?

  # Removing the package must take the whole app with it, empty folders too.
  if [ "$system" = ubuntu ]; then apt-get remove -y erfana; else dnf remove -y erfana; fi >/tmp/remove.log 2>&1 \
    || { tail -40 /tmp/remove.log; exit 1; }
  for left in /opt/Erfana /usr/bin/erfana /usr/share/applications/erfana.desktop; do
    if [ -e "$left" ] || [ -L "$left" ]; then echo "left behind after removal: $left"; exit 1; fi
  done
  echo "removal: nothing left behind"
  exit "$smoke"
fi

ENGINE="${ERFANA_CONTAINER_ENGINE:-podman}"
VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$ROOT/package.json")"
# The Node that runs smoke.mjs; the systems under test have none. The same pinned image as in the Dockerfile.
NODE_IMAGE="docker.io/library/$(sed -n 's/^FROM \(node:.*\) AS node$/\1/p' "$ROOT/scripts/linux-package/Dockerfile")"

mkdir -p "$ROOT/.local/verify-packages"
WORK="$(mktemp -d "$ROOT/.local/verify-packages/files-XXXXXX")" || exit 2
container=""
cleanup() {
  if [ -n "$container" ]; then "$ENGINE" rm -f "$container" >/dev/null; fi
  rm -rf "${WORK:?}"
}
trap cleanup EXIT

mkdir -p "$WORK/scripts" "$WORK/tests/fixtures/documents" "$WORK/node_modules" "$WORK/.local/verify-packages"
cp -r "$ROOT/scripts/linux-package" "$WORK/scripts/"
cp "$ROOT/tests/fixtures/documents/hello-world.pdf" "$WORK/tests/fixtures/documents/"
cp -r "$ROOT/node_modules/playwright-core" "$WORK/node_modules/"
container="$("$ENGINE" create "$NODE_IMAGE")" || exit 2
"$ENGINE" cp "$container:/usr/local/bin/node" "$WORK/node" || exit 2
"$ENGINE" rm "$container" >/dev/null
container=""

options=()
if [ "${ERFANA_VERIFY_SELINUX_OFF:-}" = 1 ]; then
  options+=(--security-opt label=disable)
  echo "SELinux separation is off in these containers (ERFANA_VERIFY_SELINUX_OFF=1)"
fi

status=0
for system in ${1:-ubuntu fedora}; do
  case "$system" in
    ubuntu) image=docker.io/library/ubuntu:24.04 package="erfana-$VERSION-amd64.deb" ;;
    fedora) image=registry.fedoraproject.org/fedora:45 package="erfana-$VERSION-x86_64.rpm" ;;
    *) echo "Unknown system: $system (ubuntu or fedora)" >&2; exit 2 ;;
  esac
  echo "== $system: $package in a clean $image"
  container="$("$ENGINE" create --init --shm-size=1g ${options[@]+"${options[@]}"} "$image" bash "$SELF" --inside "$system" "$package")" || exit 2
  "$ENGINE" cp "$WORK" "$container:/work" || exit 2
  "$ENGINE" cp "$ROOT/release/$VERSION/$package" "$container:/work/$package" || exit 2
  if "$ENGINE" start --attach "$container"; then
    echo "== $system: PASS"
  else
    echo "== $system: FAIL"
    status=1
  fi
  "$ENGINE" cp "$container:/work/.local/verify-packages/$system" "$ROOT/.local/verify-packages/" 2>/dev/null
  "$ENGINE" rm "$container" >/dev/null
  container=""
done
exit "$status"
