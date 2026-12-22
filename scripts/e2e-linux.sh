#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
#
# Run the Playwright Electron suite headless on Linux (xvfb) inside Docker.
#   npm run test:e2e:linux [-- <playwright args>]
# Without a --project argument it runs --project=electron --project=timing --project=perf (the timing gates,
# then the heavy perf tests, run alone after it).
# ERFANA_E2E_SHARD=i/n runs one shard (Playwright --shard=i/n) and also writes a blob report to
# .local/e2e-linux/blob-report/ for `playwright merge-reports`; e2e-linux.yml runs 6 shards. Unset: the whole run.
# ERFANA_E2E_LINUX_WORKERS=N sets the worker count of a local run (default 3 on a Docker VM with
# 8+ CPUs, else the config's 2; CI always uses the config's 2). --workers / -j in the arguments wins.
# ERFANA_E2E_MENU_LAYER=1 launches the app with the menu layer on wherever a spec does not choose (fixtures default 0).
# ERFANA_ENGINE=own installs the Electron build electron-engine.lock.json pins for linux-x64 (scripts/install-engine.mjs)
# instead of stock Electron; the run then prints its --version and stops when it is not the locked version
# (e2e-linux-engine.yml, docs/ci.md § Linux e2e on our own engine).
# ERFANA_E2E_STOCK_ELECTRON=<version> installs that stock Electron instead (the C3 lane, engine plan T4; e2e/docker/run-suite.sh)
#
# CI shares one image build between the shards (e2e-linux.yml); a local run sets neither of these:
#   ERFANA_E2E_LINUX_IMAGE_ARCHIVE=<file>  load the image from <file> (docker save, zstd) instead of
#                                          building it; a missing or bad file falls back to the build.
#   ERFANA_E2E_LINUX_BUILD_ONLY=1          with the archive variable: build the image, write it to
#                                          <file> and stop before any test.
#
# The repo is bind-mounted read-write, but node_modules and out/ live in named Docker
# volumes so the host's macOS copies are never overwritten. The npm download cache has
# a volume too, and so does .e2e-temp/: the test projects stay on the Docker VM's own
# disk, where an atomic save (temp file + rename) is never caught half-done through
# the shared folder. Reports land in .local/e2e-linux/ (git-ignored), written by the
# container as the host user.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPORT_DIR=".local/e2e-linux"

hash_text() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi
}

# One volume set (and image tag) per checkout, so worktrees do not share node_modules.
KEY="$(printf '%s' "$ROOT" | hash_text | cut -c1-8)"
if [ -z "$KEY" ]; then
  echo "Could not derive a checkout key (no sha256sum or shasum)." >&2
  exit 2
fi
IMAGE="${ERFANA_E2E_LINUX_IMAGE:-erfana-e2e-linux}:$KEY"
NM_VOLUME="erfana-e2e-node-modules-$KEY"
OUT_VOLUME="erfana-e2e-out-$KEY"
TEMP_VOLUME="erfana-e2e-temp-$KEY"
NPM_VOLUME="erfana-e2e-npm-cache-$KEY"
CONTAINER_HOME=/tmp/home

SHARD="${ERFANA_E2E_SHARD:-}"
if [ -n "$SHARD" ] && ! [[ "$SHARD" =~ ^[1-9][0-9]*/[1-9][0-9]*$ ]]; then
  echo "ERFANA_E2E_SHARD must look like i/n (for example 1/4), got: $SHARD" >&2
  exit 2
fi

IMAGE_ARCHIVE="${ERFANA_E2E_LINUX_IMAGE_ARCHIVE:-}"
BUILD_ONLY="${ERFANA_E2E_LINUX_BUILD_ONLY:-}"
if [ -n "$BUILD_ONLY" ] && [ -z "$IMAGE_ARCHIVE" ]; then
  echo "ERFANA_E2E_LINUX_BUILD_ONLY needs ERFANA_E2E_LINUX_IMAGE_ARCHIVE (where to write the image)." >&2
  exit 2
fi
if [ -n "$IMAGE_ARCHIVE" ] && ! command -v zstd >/dev/null 2>&1; then
  echo "ERFANA_E2E_LINUX_IMAGE_ARCHIVE needs zstd on PATH." >&2
  exit 2
fi

# Git Bash rewrites "/work"-style container paths into Windows paths; keep them as written.
export MSYS_NO_PATHCONV=1

if ! docker info >/dev/null 2>&1; then
  echo "Docker daemon is not reachable. Start Docker Desktop, Colima or OrbStack and retry." >&2
  exit 2
fi

# Default to the functional project, as `npm run test:e2e` does.
args=("$@")
has_project=0
for arg in "${args[@]+"${args[@]}"}"; do
  case "$arg" in --project|--project=*) has_project=1 ;; esac
done
if [ "$has_project" -eq 0 ]; then args=("--project=electron" "--project=timing" "--project=perf" "${args[@]+"${args[@]}"}"); fi

# Workers: a local run on a Docker VM with 8 or more CPUs runs 3 workers, not the config's 2:
# the full electron project took 19.5 instead of 26.3 minutes, all tests passing, on a 12-CPU,
# 14 GB Colima VM (docs/testing/e2e-worker-audit.md § Local Docker trial). CI (CI set) keeps the
# config's 2 until the CI trial there is done. --workers / -j in the arguments wins, then
# ERFANA_E2E_LINUX_WORKERS=N.
has_workers=0
for arg in "${args[@]}"; do
  case "$arg" in --workers|--workers=*|-j|-j*) has_workers=1 ;; esac
done
if [ "$has_workers" -eq 0 ] && [ -z "${CI:-}" ]; then
  workers="${ERFANA_E2E_LINUX_WORKERS:-}"
  if [ -z "$workers" ] && [ "$(docker info --format '{{.NCPU}}' 2>/dev/null || echo 0)" -ge 8 ]; then workers=3; fi
  if [ -n "$workers" ]; then
    if ! [[ "$workers" =~ ^[1-9][0-9]*$ ]]; then
      echo "ERFANA_E2E_LINUX_WORKERS must be a whole number of 1 or more, got: $workers" >&2
      exit 2
    fi
    args+=("--workers=$workers")
  fi
fi

# Loads the shared image. Returns 1 (and the caller builds instead) when the archive is
# missing, does not load, or does not hold this checkout's tag.
load_image() {
  if [ ! -f "$IMAGE_ARCHIVE" ]; then
    echo "No image archive at $IMAGE_ARCHIVE; building the image instead." >&2
    return 1
  fi
  if ! zstd -dc "$IMAGE_ARCHIVE" | docker load; then
    echo "Could not load $IMAGE_ARCHIVE; building the image instead." >&2
    return 1
  fi
  if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
    echo "$IMAGE_ARCHIVE does not hold $IMAGE; building the image instead." >&2
    return 1
  fi
  echo "Loaded $IMAGE from $IMAGE_ARCHIVE; skipping the image build."
}

if [ -z "$IMAGE_ARCHIVE" ] || [ -n "$BUILD_ONLY" ] || ! load_image; then
  docker build -t "$IMAGE" -f "$ROOT/e2e/docker/Dockerfile" "$ROOT/e2e/docker" || exit 1
fi

if [ -n "$BUILD_ONLY" ]; then
  mkdir -p "$(dirname "$IMAGE_ARCHIVE")"
  # -3 is zstd's default level; -T0 uses every core.
  if ! docker save "$IMAGE" | zstd -q -f -T0 -3 -o "$IMAGE_ARCHIVE"; then
    rm -f "$IMAGE_ARCHIVE"
    echo "Could not write $IMAGE to $IMAGE_ARCHIVE" >&2
    exit 1
  fi
  echo "Wrote $IMAGE to $IMAGE_ARCHIVE ($(du -h "$IMAGE_ARCHIVE" | cut -f1))"
  exit 0
fi

# The image builds without the checkout (the build context travels through the API), but the
# run bind-mounts it. A Docker VM that does not share this folder mounts an empty directory,
# and the run would fail later with "run-suite.sh: No such file or directory".
if ! docker run --rm -v "$ROOT":/work "$IMAGE" test -f /work/e2e/docker/run-suite.sh; then
  echo "Docker cannot see $ROOT: the Docker VM does not share this folder." >&2
  echo "  Colima: add it under 'mounts:' in ~/.colima/<profile>/colima.yaml (writable: true), then run 'colima restart'." >&2
  echo "  Docker Desktop: Settings > Resources > File sharing." >&2
  echo "  OrbStack: shares /Users by default; check that the checkout is under it." >&2
  exit 2
fi

# Fresh report folder every run; volumes are created root-owned, so hand them to the host user.
mkdir -p "$ROOT/$REPORT_DIR"
find "$ROOT/$REPORT_DIR" -mindepth 1 -delete
docker run --rm --user 0 \
  -v "$NM_VOLUME":/work/node_modules -v "$OUT_VOLUME":/work/out -v "$TEMP_VOLUME":/work/.e2e-temp \
  -v "$NPM_VOLUME":"$CONTAINER_HOME/.npm" \
  "$IMAGE" chown "$(id -u):$(id -g)" /work/node_modules /work/out /work/.e2e-temp "$CONTAINER_HOME/.npm" || exit 1

lock_before="$(hash_text < "$ROOT/package-lock.json")"

# A git worktree's .git is a file that points into the main clone's .git, outside /work, so git
# in the container failed there ("not a git repository") – and with it every test that reads the
# commit (file-freshness-latency.timing.e2e.ts). Mount that shared git folder read-only at the
# same absolute path. Only a POSIX path: a Windows one (Git Bash) is not a container path.
git_mounts=()
if [ -f "$ROOT/.git" ]; then
  GIT_COMMON="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  case "$GIT_COMMON" in
    /*) if [ -d "$GIT_COMMON" ]; then git_mounts=(-v "$GIT_COMMON":"$GIT_COMMON":ro); fi ;;
  esac
fi

# --init reaps the zombie processes Electron leaves; /dev/shm is enlarged for Chromium.
# --ulimit core=0: a crashed renderer would otherwise drop a core dump (over 200 MB)
# into the checkout root, which /work is.
docker run --rm \
  --init \
  --ulimit core=0 \
  --shm-size="${ERFANA_E2E_LINUX_SHM:-1g}" \
  --user "$(id -u):$(id -g)" \
  -e HOME="$CONTAINER_HOME" \
  -e ERFANA_E2E_LINUX_CONTAINER=1 \
  -e CI="${CI:-}" \
  -e ERFANA_E2E_BENCH="${ERFANA_E2E_BENCH:-}" \
  -e ERFANA_BENCH_LABEL="${ERFANA_BENCH_LABEL:-}" \
  -e ERFANA_E2E_SHARD="$SHARD" \
  -e ERFANA_E2E_MENU_LAYER="${ERFANA_E2E_MENU_LAYER:-}" \
  -e ERFANA_ENGINE="${ERFANA_ENGINE:-}" \
  -e ERFANA_E2E_STOCK_ELECTRON="${ERFANA_E2E_STOCK_ELECTRON:-}" \
  -e REPORT_DIR="$REPORT_DIR" \
  -v "$ROOT":/work \
  -v "$NM_VOLUME":/work/node_modules \
  -v "$OUT_VOLUME":/work/out \
  -v "$TEMP_VOLUME":/work/.e2e-temp \
  -v "$NPM_VOLUME":"$CONTAINER_HOME/.npm" \
  "${git_mounts[@]+"${git_mounts[@]}"}" \
  "$IMAGE" bash /work/e2e/docker/run-suite.sh "${args[@]}"
status=$?

# npm ci must never rewrite the lock. Keep the suite's own exit code when it failed.
if [ "$lock_before" != "$(hash_text < "$ROOT/package-lock.json")" ]; then
  echo "package-lock.json changed during the run" >&2
  if [ "$status" -eq 0 ]; then status=3; fi
fi
echo "Reports: $ROOT/$REPORT_DIR"
exit "$status"
