#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Install the built packages in clean containers and use the app there:
#   bash scripts/linux-package/verify-packages.sh [ubuntu|fedora]
# The .deb goes into Ubuntu 24.04 with apt, the .rpm into Fedora 45 with dnf. The package must bring every library
# the app needs, so it goes in alone and is checked first; the test tools (a virtual screen, a window manager, a key
# sender) follow. Then smoke.mjs drives the installed app as a normal user, with the Chromium sandbox on.
# Then GNOME on Wayland starts, and the app must show its window in 30 of 30 normal starts and in 5 of 5
# with --disable-gpu, where a version with the fault of #722 never shows it (starts.mjs).
# Last, the package is removed and must leave nothing behind.
#
# ERFANA_VERIFY_UPDATE_FROM=<folder with an older .deb and .rpm> adds the update test, in containers of its own: the
# older package goes in and is used, the new one is installed over it, and the user's settings and project must
# still be there (update.mjs). A folder without the older package fails the test; it is never skipped in silence.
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

# In the container, as the normal user: one half of the update test, on a virtual screen.
if [ "${1:-}" = "--as-user-update" ]; then
  cd /work || exit 2
  exec xvfb-run -a dbus-run-session -- /work/node scripts/linux-package/update.mjs --phase "$3" \
    --app /opt/Erfana/erfana --home /home/tester/update --out ".local/verify-packages/$2"
fi

# In the container, as root: the steps both tests need.
if [ "${1:-}" = "--inside" ] || [ "${1:-}" = "--inside-update" ]; then
  uid=1000
  export DEBIAN_FRONTEND=noninteractive
  install_packages() {
    if [ "$system" = ubuntu ]; then
      apt-get install -y --no-install-recommends "$@"
    else
      dnf install -y --setopt=install_weak_deps=False --nogpgcheck "$@"
    fi >/tmp/install.log 2>&1 || { tail -40 /tmp/install.log; exit 1; }
  }
  installed_version() {
    if [ "$system" = ubuntu ]; then dpkg-query -W -f '${Version}' erfana; else rpm -q --qf '%{VERSION}' erfana; fi
  }
  add_user() {
    id "$uid" >/dev/null 2>&1 || useradd -u "$uid" tester
    mkdir -p /home/tester && chown -R "$uid:$uid" /home/tester /work
  }
  # A virtual X screen and what every app needs on one.
  install_screen() {
    if [ "$system" = ubuntu ]; then
      install_packages xvfb xauth dbus dbus-x11 fonts-dejavu-core "$@"
    else
      install_packages xorg-x11-server-Xvfb dbus-daemon dbus-x11 dejavu-sans-mono-fonts util-linux procps-ng "$@"
    fi
  }
  as_user() { setpriv --reuid "$uid" --regid "$uid" --clear-groups env HOME=/home/tester "$@"; }
  system="$2" package="/work/$3"
  if [ "$system" = ubuntu ]; then apt-get update -qq || exit 1; fi
fi

# In the container, as root: the older package, then the new one over it.
if [ "${1:-}" = "--inside-update" ]; then
  install_packages "/work/old/$4"
  old="$(installed_version)"
  install_screen
  add_user
  as_user bash "$SELF" --as-user-update "$system" before || exit 1
  install_packages "$package"
  new="$(installed_version)"
  echo "updated: $old -> $new"
  if [ "$old" = "$new" ]; then echo "the package tool did not install the new version"; exit 1; fi
  as_user bash "$SELF" --as-user-update "$system" after
  exit
fi

# In the container, as root: install, check, then hand over to the normal user.
if [ "${1:-}" = "--inside" ]; then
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

  install_screen openbox xdotool desktop-file-utils
  desktop-file-validate /usr/share/applications/erfana.desktop || exit 1
  echo "menu entry: valid"
  add_user
  as_user bash "$SELF" --as-user "$system"
  smoke=$?

  # A real desktop on Wayland, without a graphics card: here the window once stayed away (#722).
  if [ "$system" = ubuntu ]; then
    install_packages gnome-shell gnome-keyring python3-gi libglib2.0-bin xdg-desktop-portal
  else
    install_packages gnome-shell gnome-keyring python3-gobject glib2 xdg-desktop-portal
  fi
  starts=0
  start_app() {
    rm -rf "/run/user/${uid:?}"
    install -d -o "$uid" -g "$uid" -m 700 "/run/user/$uid" || exit 1
    (cd /work && as_user bash scripts/linux-package/gnome-session.sh --in-container --window-list /work/node \
      scripts/linux-package/starts.mjs --app /opt/Erfana/erfana "$@") || starts=1
  }
  start_app --count 30 --out ".local/verify-packages/$system/starts"
  start_app --count 5 --app-arg=--disable-gpu --out ".local/verify-packages/$system/starts-without-gpu"

  # Removing the package must take the whole app with it, empty folders too.
  if [ "$system" = ubuntu ]; then apt-get remove -y erfana; else dnf remove -y erfana; fi >/tmp/remove.log 2>&1 \
    || { tail -40 /tmp/remove.log; exit 1; }
  for left in /opt/Erfana /usr/bin/erfana /usr/share/applications/erfana.desktop; do
    if [ -e "$left" ] || [ -L "$left" ]; then echo "left behind after removal: $left"; exit 1; fi
  done
  echo "removal: nothing left behind"
  if [ "$smoke" -ne 0 ]; then exit "$smoke"; fi
  exit "$starts"
fi

ENGINE="${ERFANA_CONTAINER_ENGINE:-podman}"
VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$ROOT/package.json")"
# The Node that runs the test scripts; the systems under test have none. The same pinned image as in the Dockerfile.
NODE_IMAGE="docker.io/library/$(sed -n 's/^FROM \(node:.*\) AS node$/\1/p' "$ROOT/scripts/linux-package/Dockerfile")"

mkdir -p "$ROOT/.local/verify-packages"
WORK="$(mktemp -d "$ROOT/.local/verify-packages/files-XXXXXX")" || exit 2
container=""
cleanup() {
  if [ -n "$container" ]; then "$ENGINE" rm -f "$container" >/dev/null; fi
  rm -rf "${WORK:?}"
}
trap cleanup EXIT

mkdir -p "$WORK/old" "$WORK/scripts" "$WORK/tests/fixtures/documents" "$WORK/node_modules" "$WORK/.local/verify-packages"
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

# Run one test in a new container, and copy its report out.
in_container() {
  local system="$1" image="$2" mode="$3" old="${4:-}" result=0
  container="$("$ENGINE" create --init --shm-size=1g ${options[@]+"${options[@]}"} "$image" bash "$SELF" "$mode" "$system" "$package" ${old:+"$(basename "$old")"})" || exit 2
  "$ENGINE" cp "$WORK" "$container:/work" || exit 2
  "$ENGINE" cp "$ROOT/release/$VERSION/$package" "$container:/work/$package" || exit 2
  if [ -n "$old" ]; then "$ENGINE" cp "$old" "$container:/work/old/" || exit 2; fi
  "$ENGINE" start --attach "$container" || result=1
  "$ENGINE" cp "$container:/work/.local/verify-packages/$system" "$ROOT/.local/verify-packages/" 2>/dev/null
  "$ENGINE" rm "$container" >/dev/null
  container=""
  return "$result"
}

status=0
for system in ${1:-ubuntu fedora}; do
  case "$system" in
    ubuntu) image=docker.io/library/ubuntu:24.04 package="erfana-$VERSION-amd64.deb" ;;
    fedora) image=registry.fedoraproject.org/fedora:45 package="erfana-$VERSION-x86_64.rpm" ;;
    *) echo "Unknown system: $system (ubuntu or fedora)" >&2; exit 2 ;;
  esac
  echo "== $system: $package in a clean $image"
  result=PASS
  in_container "$system" "$image" --inside || result=FAIL
  if [ -n "${ERFANA_VERIFY_UPDATE_FROM:-}" ]; then
    case "$system" in
      ubuntu) old=("$ERFANA_VERIFY_UPDATE_FROM"/erfana-*-amd64.deb) ;;
      fedora) old=("$ERFANA_VERIFY_UPDATE_FROM"/erfana-*-x86_64.rpm) ;;
    esac
    if [ "${#old[@]}" -ne 1 ] || [ ! -f "${old[0]}" ]; then
      echo "ERFANA_VERIFY_UPDATE_FROM must hold exactly one older package for $system" >&2
      result=FAIL
    else
      echo "== $system: update from $(basename "${old[0]}")"
      in_container "$system" "$image" --inside-update "${old[0]}" || result=FAIL
    fi
  else
    echo "update test: not run, ERFANA_VERIFY_UPDATE_FROM is not set"
  fi
  echo "== $system: $result"
  if [ "$result" = FAIL ]; then status=1; fi
done
exit "$status"
