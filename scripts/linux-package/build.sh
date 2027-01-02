#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
#
# Build Erfana's Linux packages:  npm run build:linux
# Writes release/<version>/erfana-<version>-amd64.deb, erfana-<version>-x86_64.rpm and linux-unpacked/.
# The packages are not signed, and this script publishes nothing: for a release, release.yml uploads them.
#
# Everything runs in an Ubuntu 24.04 container (see the Dockerfile), so the result does not depend on this machine
# and no packaging tool has to be installed on it. The checkout is mounted; node_modules, out/ and the download
# caches live in the container's own volumes, so this machine's copies stay as they are.
# Needs Docker or Podman (ERFANA_CONTAINER_ENGINE chooses one).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$ROOT/scripts/linux-package"

if [ "${1:-}" = "--inside" ]; then
  cd /work
  # As in the release workflows: no package runs an install script; only these named steps do.
  npm ci --no-audit --no-fund --ignore-scripts
  npx --no-install patch-package --error-on-fail
  node scripts/install-engine.mjs
  node scripts/install-app-deps.mjs
  # V8's default limit in a container is too small for the renderer build.
  ERFANA_REQUIRE_ENGINE=own NODE_OPTIONS=--max-old-space-size=4096 npx electron-vite build
  npm run check:no-test-hooks
  npx electron-builder --linux deb rpm --x64 --publish never
  exit 0
fi

if [ "$(uname -m)" != "x86_64" ]; then
  echo "The Linux packages are built for x64, on an x64 machine." >&2
  exit 2
fi
ENGINE="${ERFANA_CONTAINER_ENGINE:-docker}"
if ! "$ENGINE" info >/dev/null 2>&1; then
  echo "$ENGINE is not running. Start it, or set ERFANA_CONTAINER_ENGINE=podman, and try again." >&2
  exit 2
fi

KEY="$(printf '%s' "$ROOT" | sha256sum | cut -c1-8)"
IMAGE="erfana-linux-package:$KEY"
VOLUME="erfana-linux-package-$KEY"
"$ENGINE" build -t "$IMAGE" -f "$HERE/Dockerfile" "$HERE"

VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$ROOT/package.json")"
OUT="$ROOT/release/$VERSION"
mkdir -p "$OUT"

mounts=(-v "$ROOT":/work -v "$VOLUME-modules":/work/node_modules -v "$VOLUME-out":/work/out -v "$VOLUME-cache":/tmp/home)
options=()
# Podman without root: keep this user's number inside, and let the container read the checkout under SELinux.
# Unlike verify-packages.sh this is no choice of the caller: relabelling the whole checkout is the only other way.
if "$ENGINE" --version | grep -qi podman; then
  options=(--userns=keep-id --security-opt label=disable)
  echo "Podman: the build container runs without SELinux separation, so that it can write to this checkout."
fi
"$ENGINE" run --rm ${options[@]+"${options[@]}"} --user 0 "${mounts[@]}" "$IMAGE" chown "$(id -u):$(id -g)" /work/node_modules /work/out /tmp/home
"$ENGINE" run --rm --init ${options[@]+"${options[@]}"} --user "$(id -u):$(id -g)" -e HOME=/tmp/home "${mounts[@]}" "$IMAGE" \
  bash /work/scripts/linux-package/build.sh --inside

ls -l "$OUT/erfana-$VERSION-amd64.deb" "$OUT/erfana-$VERSION-x86_64.rpm"
