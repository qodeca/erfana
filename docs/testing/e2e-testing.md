# E2E Testing with Playwright

## Overview

Erfana supports automated E2E testing using Playwright with Electron. This guide covers setup, configuration, and test patterns.

**Related documentation**:
- [E2E Selectors](./e2e-selectors.md) – Complete testid catalog (419 testids)
- [E2E Third-Party](./e2e-third-party.md) – Monaco, xterm.js, Mermaid testing
- [E2E Helpers](./e2e-helpers.md) – Test utilities and patterns (backward-compatible adapter)
- [E2E Debugging](./e2e-debugging.md) – Debugging and CI/CD
- [E2E Troubleshooting](./e2e-troubleshooting.md) – Common issues and fixes
- [E2E Lessons Learned](./e2e-lessons-learned.md) – Hard-won insights
- Spec #011 (archived) – Specification
- Spec #018 (archived) – E2E infrastructure overhaul (POM pattern, fixtures, condition-based waits)
- [Test ID constants](../../src/renderer/src/constants/testids.ts) – Source code
- [POM classes](../../e2e/pages/) – Page Object Model implementations
- [Fixtures](../../e2e/fixtures/index.ts) – Composed Playwright fixtures (POM, project, settings, open-file)
- [Wait helpers](../../e2e/utils/wait-helpers.ts) – Race-safe IPC wait utilities
- [Bounded exec](../../e2e/utils/bounded-exec.ts) – The only way an e2e helper may call `executeJavaScript` (a deadline that names the call)
- [macOS real input](../../e2e/utils/macosRealInput.ts) – Real OS keys and clicks on macOS: HID-level `CGEvent`s (`macos-real-input.swift`, built with `swiftc` on first use; needs the PostEvent permission, which the Tart VM's guest agent has). The macOS counterpart of `xdotool` and `windowsRealInput.ts`; a spec that types this way takes `needsOsFocus`

---

## Prerequisites

- Node.js 24+
- Playwright: already a devDependency (`@playwright/test`), installed by `npm ci`
- On Windows, a Git Bash environment – run the suite from Git Bash, or have all three of these:
  - `bash` on `PATH` (Git for Windows' `C:\Program Files\Git\bin`; its installer adds only `Git\cmd`): the browser specs make their `*.test` certificates with `bash generate.sh` (`e2e/fixtures/browser/server/certs.ts`), which uses Git's `openssl`. Without it every browser spec fails once `e2e/fixtures/browser/certs/generated/` is missing
  - `SHELL` = `C:\Program Files\Git\usr\bin\bash.exe` (the value Git Bash gives a program it starts): Erfana's terminal opens `$SHELL` when it exists and PowerShell otherwise, and the terminal specs type bash into it
  - Developer Mode on: several specs seed symlinks ([build/windows.md § 4](../build/windows.md))

  In the VM, `npm run test:e2e` (`npm run test:e2e:windows-vm`) sets the first two, and the VM build turns on Developer Mode there. `npm run test:e2e:windows-vm -- --show` sets the first two for its own process when `SHELL` is unset; `npm run test:e2e -- --show` and a bare `npx playwright test` set nothing. Developer Mode on the host is the owner's step: no script turns it on


---

## Quick start

### Running tests

On macOS, run the full suite in the Tart VM by default, and only the timing gate on the Mac itself (owner decision 73 in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md); setup and reasons: [macOS in a virtual machine](#macos-in-a-virtual-machine-tart)):

```bash
# The suite (electron, timing, perf), headless: Docker on Linux, the Tart VM on macOS, the Hyper-V VM on Windows (see below)
npm run test:e2e

# macOS, on the Mac itself: the timing gate (its budgets are enforced only on bare metal)
npm run build:e2e
caffeinate -dimsu npx playwright test --project=timing --project=perf --no-deps --workers=1
```

```bash
# The same run on this machine's own screen (builds in e2e mode, with the main-process test hooks)
npm run test:e2e -- --show

# Alias of `npm run test:e2e -- --show`
npm run test:e2e:headed

# Visual regression tests (builds in e2e mode too: the built-in browser cases drive the test hooks)
npm run test:e2e:visual

# Update visual baselines
npm run test:e2e:update-screenshots

# The built-in browser's hostile-page suite alone (the electron project runs it too)
npm run test:e2e:browser-isolation
```

### Headless by default, --show to watch

On Linux, Apple Silicon macOS and Windows, `npm run test:e2e` runs the suite where no window shows on your screen, so it never takes over the machine and runs while the screen is locked; on Intel Macs it prints one line and runs on the screen. `scripts/e2e.mjs` picks the runner by operating system:

| OS | `npm run test:e2e` | `npm run test:e2e -- --show` |
|----|--------------------|------------------------------|
| Linux | Docker under xvfb – `scripts/e2e-linux.sh`, as `npm run test:e2e:linux` ([below](#headless-on-linux-in-docker)) | On this machine's screen |
| macOS (Apple Silicon) | Tart VM – `scripts/e2e-macos-vm.sh`, as `npm run test:e2e:macos-vm` ([below](#macos-in-a-virtual-machine-tart)) | On this machine's screen |
| macOS (Intel) | No VM (Tart needs Apple Silicon): prints one line and runs on the screen | On this machine's screen |
| Windows | Hyper-V VM – `scripts/e2e-windows-vm.ps1`, as `npm run test:e2e:windows-vm` ([below](#windows-in-a-virtual-machine-hyper-v)). Needs the one-time VM setup; without it the run stops with an error, and `-- --show` is the way to run | On this machine's screen (in the [Git Bash environment](#prerequisites)) |

- `--show` can go anywhere among the arguments. It runs `npm run build:e2e`, then `playwright test`; the script removes `--show` first, because Playwright stops on an option it does not know.
- Every other argument passes through unchanged: `--project=…`, file paths, `-g`, `--workers`, `--repeat-each` and so on.
- With no `--project`, the run adds `--project=electron --project=timing --project=perf` – the same list `scripts/e2e-linux.sh`, `scripts/e2e-macos-vm.sh` and `scripts/e2e-windows-vm.ps1` add, which `scripts/e2e.test.mjs` checks.
- `npm run test:e2e:headed` is an alias of `npm run test:e2e -- --show`. `npm run test:e2e:no-build` still runs Playwright on the screen without a build.
- The Windows VM is switched on in one place: `WINDOWS_VM_READY` in `scripts/e2e.mjs` (true since 2026-12-19; false sends Windows back to the screen with one line).
- Environment variables reach the Docker or VM run only when the runner script forwards them: `CI`, `ERFANA_E2E_MENU_LAYER`, `ERFANA_E2E_BENCH` and `ERFANA_BENCH_LABEL`, and on the Windows VM also `ERFANA_E2E_TRANSCRIPTION` (but not `OPENAI_API_KEY`, so the `transcription` project still needs `-- --show`). Anything else, such as `ERFANA_MENU_LAYER`, needs `-- --show`.
- CI does not use this script: the workflows call `bash scripts/e2e-linux.sh` or `npx playwright test` directly.

```bash
npm run test:e2e -- e2e/terminal-prompt-detection.e2e.ts           # one file, headless, the three default projects
npm run test:e2e -- --show --project=electron e2e/foo.e2e.ts -g "x"  # one test, on your screen
```

### Test build vs production build

Erfana uses Electron fuses for security hardening. For E2E testing with debugging:

```bash
# Production build (inspector disabled - secure)
npm run build:mac

# Test build (inspector enabled - for Playwright debugging); sets ERFANA_TEST_BUILD=true
npm run build:mac:test
```

> **Security note**: Test builds have reduced security (inspector enabled). Only use for testing, never distribute.

| Build Type | `--inspect` Flag | Use Case |
|------------|------------------|----------|
| Production | Disabled (fuse) | Distribution to users |
| Test | Enabled | Playwright debugging, E2E tests |

### Headless on Linux in Docker

The `electron` project also runs on Linux under xvfb (a virtual X screen), inside Docker, so a run needs no visible window and does not take over the Mac. Any Docker engine works – Docker Desktop, OrbStack or Colima – but the checkout must be shared into the Docker VM. Docker Desktop and OrbStack share `/Users` by default. A new Colima profile shares your home folder; once `mounts:` in `~/.colima/<profile>/colima.yaml` lists folders, it shares only those: then add the checkout's folder (`writable: true`) and run `colima restart`. The script checks this before the run and stops with the fix when the folder is not shared (before 2026-11-08 the run failed later with `run-suite.sh: No such file or directory`). On Windows, run it from WSL; Git Bash also works, because the script sets `MSYS_NO_PATHCONV=1` so Git Bash does not rewrite the container paths. `npm run doctor` shows whether Docker sees the checkout.

**On an Apple Silicon Mac, use the setup in [On an Apple Silicon Mac](#on-an-apple-silicon-mac):** the plain command below stops there, because Erfana's engine has no arm64 Linux build.

```bash
# Whole functional suite, then the timing gates, then the perf tests, each alone (--project=electron --project=timing --project=perf is added when you pass no --project)
npm run test:e2e:linux

# Any Playwright arguments pass through
npm run test:e2e:linux -- e2e/editor-save.e2e.ts -g "Autosave"
```

What `scripts/e2e-linux.sh` does:

1. Builds the image from `e2e/docker/Dockerfile` for the Docker machine's own architecture (arm64 on Apple Silicon unless you ask for amd64): Node 24, the Electron runtime libraries, xvfb plus the openbox window manager, real `bash` and `zsh`, `git`, Python 3.12 and a C++ toolchain for node-pty. apt drops a mirror that sends nothing for 20 seconds and retries the download (up to 5 times), so a stalled mirror costs seconds rather than minutes. On CI the image is built once per run and loaded by every shard instead (`ERFANA_E2E_LINUX_IMAGE_ARCHIVE`, `ERFANA_E2E_LINUX_BUILD_ONLY` – [ci.md § Linux e2e](../ci.md#linux-e2e-e2e-linuxyml)); a local run sets neither and builds as before.
2. Mounts the repo read-write at `/work`, running as your own user id (HOME is `/tmp/home`). `node_modules`, `out/`, `.e2e-temp/` and the npm download cache live in **named Docker volumes** (`erfana-e2e-node-modules-<hash>`, `erfana-e2e-out-<hash>`, `erfana-e2e-temp-<hash>`, `erfana-e2e-npm-cache-<hash>`), so the macOS copies on the host are never touched. The test projects in `.e2e-temp/` stay on the Docker VM's own disk because, read through Docker Desktop's shared folder, a file the app saves atomically (temp file, then rename) can briefly look missing; the host's `.e2e-temp/` is not used by a Linux run. The image tag carries the same hash. The source is read live from the mount, so a branch switch or an edit in the checkout the run started from, while the run is going, can mix two versions of the code.
3. Runs `npm ci` (never `npm install`), runs `npx electron-vite build --mode e2e` with a 4 GB Node memory limit, as the CI builds do, then `xvfb-run -a … npx playwright test <args>` (`e2e/docker/run-suite.sh`). The script compares the hash of `package-lock.json` before and after and fails if it changed; the suite's own exit code wins when both fail.
4. Writes the HTML report and the test results straight to `.local/e2e-linux/` (git-ignored, emptied at the start of every run); the repo-root `playwright-report/` and `test-results/` are not used.

**Comparing two commits** (a before/after flake count): run the two commits one after the other – load alone makes tests fail ([A full run is noisy](#a-full-run-is-noisy)). Git worktrees are banned ([AGENTS.md](../../AGENTS.md) § One folder, one branch, one pull request), so use this folder: commit your work, `git switch --detach <commit>`, run, then `git switch -` back to your branch. To keep both versions at hand, ask the owner for a second clone. The image tag and the volumes are keyed by a hash of the checkout path, so a new clone's first run builds its own image and runs a fresh `npm ci`. Give a clone a real `node_modules` folder or none: the Docker run replaces a symlinked one.

**Sharded runs.** `ERFANA_E2E_SHARD=i/n` runs one shard of the run: `run-suite.sh` adds Playwright's `--shard=i/n`, and `playwright.config.ts` adds the blob reporter, which writes `.local/e2e-linux/blob-report/report-electron-i.zip`. Workers stay at 2 per shard and retries at 0. The CI job (`e2e-linux.yml`) runs the `electron` project as 20 shards on 20 runners at once (owner decisions 57, 61), then merges the blobs into one HTML report with `npx playwright merge-reports --reporter=html <blob folder>`. Without the variable the run is whole, as before. Reproduce one CI shard locally with `ERFANA_E2E_SHARD=2/20 npm run test:e2e:linux -- --project=electron`; `npx playwright test --project=electron --shard=2/20 --list` shows which tests a shard holds. The split is not Playwright's own: its equal-count slices put every browser-* test, and every test that takes the exclusive OS-focus lock, into the last two shards, which then took twice as long as the first two. The `e2e/reporters/balanced-shards.ts` reporter deals the tests out in turn instead (test 1 to shard 1, test 2 to shard 2, …), so each shard gets an equal share of every file. It keeps a `mode: 'serial'` or `mode: 'default'` block, and a whole file that is not fully parallel, in one shard, and prints `[balanced-shards] shard i/n: <kept> of <total> tests`. It does nothing without `--shard`.

The first run takes a few minutes longer (image build, `npm ci`, native rebuild); later runs reuse the volumes. A full run has not been timed on an Apple Silicon Mac with the amd64 machine below.

#### Sizing the Docker machine

The full suite was tested at 8 CPUs, 32 GB and `ERFANA_E2E_LINUX_SHM=4g`. Use at least that size; on Colima, `colima start --cpu 8 --memory 32`.

- The script gives the container 1 GB of shared memory (`/dev/shm`, which Chromium uses). Set `ERFANA_E2E_LINUX_SHM` to change it, for example `ERFANA_E2E_LINUX_SHM=4g npm run test:e2e:linux`.
- A local run on a Docker machine with 8 or more CPUs runs **3 workers**, not the config's 2 – about a quarter faster, measured in [e2e-worker-audit.md § Local Docker trial](e2e-worker-audit.md#local-docker-trial-19-dec-2026). A smaller machine and CI (`CI` set) keep 2. `ERFANA_E2E_LINUX_WORKERS=N` sets the count, and `--workers` / `-j` in the arguments wins over both. Each worker gets its own X display, so the count also sets how many displays start.
- A small machine can fail a heavy test for lack of resources. In a Docker machine with 6 CPUs and 12 GB, the 25 MB page in `e2e/html-preview-comments.perf.e2e.ts` (F-002) did not finish its reload in 600 s. With 8 CPUs, 32 GB and 4 GB of shared memory it finished: median 38.5 s with comments on, 19.0 s with them off ([known limits](../../specs/spec-t3-024-unified-comments/verification/known-limits.md)).
- On Colima, `colima start` for a new profile makes that profile the current Docker context. Restore your previous context afterwards (`docker context use <name>`), and pass the profile to a run through `DOCKER_CONTEXT` (`DOCKER_CONTEXT=colima-<profile> npm run test:e2e:linux`), which the script's `docker` calls honour.
- Colima's VM crashes on a Linux host, or the suite runs straight on a Linux host instead of in Docker: see [e2e-troubleshooting.md § Linux Docker run](./e2e-troubleshooting.md#linux-docker-run) and [§ Linux host run](./e2e-troubleshooting.md#linux-host-run-outside-docker).

#### On an Apple Silicon Mac

`electron-engine.lock.json` pins a `linux-x64` build and no `linux-arm64` one. On an arm64 Docker machine the run therefore stops before `npm ci` (`scripts/e2e-linux-engine.mjs`), because it would test stock Electron, without the browser tab's `<webview>` host. Use an amd64 image on a Colima profile with Rosetta (Apple's translator for x64 programs), for example to repeat a test that failed on Linux CI:

```bash
colima start -p erfana-amd64 --vm-type vz --vz-rosetta --cpu 8 --memory 16 --mount-type virtiofs --activate=false
DOCKER_CONTEXT=colima-erfana-amd64 DOCKER_DEFAULT_PLATFORM=linux/amd64 \
  npm run test:e2e:linux -- --project=electron --workers=2 --repeat-each=15 e2e/tree-keyboard.e2e.ts
```

When you no longer need the machine, `colima delete -p erfana-amd64 --data` removes it with its volumes.

`--activate=false` keeps your current Docker context. This setup ran single files many times over on 29 Dec 2026; 16 GB is enough for that. The whole suite has not been run on it, so use CI for the suite, or the larger size above. Timing results there are not comparable with CI.

#### From a Windows host

Run the script from Git Bash with Docker Desktop's `docker.exe` on `PATH`. Git Bash rewrites arguments that start with `/` (and `name:/path` volume
pairs) into Windows paths, which breaks the script's `docker run` mounts and `HOME=/tmp/home`; `MSYS2_ARG_CONV_EXCL` turns that off for the listed
prefixes. Verified 2026-11-08 (Windows 11, Docker Desktop, no WSL integration):

```bash
export PATH="$PATH:/c/Program Files/Docker/Docker/resources/bin"
export MSYS2_ARG_CONV_EXCL="erfana-e2e;/work;HOME=;/tmp;$PWD:"   # run from the repo root
bash scripts/e2e-linux.sh
```

Do not run the Windows e2e suite at the same time: both share the CPU, the Linux run takes several times longer, and `@os-focus` tests fail
with `os-focus lock: no exclusive lease within 170000 ms`. One test has failed only in this setup (Docker on a Windows host): see the `browser-capture-content.e2e.ts:338` row in the
[Windows flake register](../windows/known-flakes.md#register).

#### A full run is noisy

 With 2 workers, `dockview-resize` and the `file-operations` copy test have each failed once in a full run and then passed alone 3 of 3. The timing gates (`*.timing.e2e.ts`) no longer run beside them: they are the `timing` project, which runs after `electron` with one worker, because the save P95 missed its budget under load (1,001 ms) while it is about 780 ms alone (owner decision 2026-11-04). The heavy perf tests (`*.perf.e2e.ts`) are the `perf` project, which runs after `timing` with one worker: on 2026-11-08 F-002 held a shared [focus-lock](#os-keyboard-focus-the-focus-lock) lease for 6.5 minutes beside the functional suite, longer than an exclusive waiter's 170 s, so `html-preview-keyboard-focus.e2e.ts` timed out. The same run also failed `browser-tab-isolation.e2e.ts` (the popup button moved under the click while the canary list grew – the test now waits for the canary first) and `browser-tab-chrome.e2e.ts` (the zoom chip was missing: the zoom was 125 %, but the address needed the room, so fold step 3 had moved the chip into **More**, as designed; the test now reads the zoom from main's tab state, then from the chip or from More, by the row's `data-fold`). All three passed alone. Rerun a failing test alone before you treat it as real.

`--no-sandbox` is not needed: Playwright's `electron.launch` adds it itself unless `chromiumSandbox: true` is passed, and nothing in the app code or the fixtures changes for the container. The one environment change the fixtures needed is `XAUTHORITY` in the env allowlist (`scripts/lib/system-env.mjs`): `xvfb-run` protects its display with an auth file, and without the variable the app cannot open the display.

The script sets `ERFANA_E2E_LINUX_CONTAINER=1`. Tests read it only through `IS_LINUX_CONTAINER` (`e2e/utils/linux-container.ts`); no app code does.

**Not run in the container**

- The `visual` project: its baselines are `-darwin` and `-win32` PNGs (see `snapshotPathTemplate`), and there are no Linux baselines.
- The `transcription` project: needs `ERFANA_E2E_TRANSCRIPTION=1` and an API key, as everywhere.

**Skipped or adapted in the container**

| Test | What happens | Why |
|------|--------------|-----|
| `html-preview-drag-freeze.e2e.ts` › "should show the page on its settled area when a fast drag ends…" | skipped on every non-macOS host | Existing skip, unrelated to the container. |
| `html-preview-comments-preload.e2e.ts` › J-005 and SEC-24 | **fail, left as is** (owner decision, PR #425) | A test artefact, not an app fault: the screenshot shows the pin gone. The "pin gone" step expects 0 pin-coloured pixels near the element, but Linux renders text with coloured subpixel fringes (for example `231,190,140` and `140,186,231`), and one falls inside `accentPixelsNear`'s ±24 match of the pin colour `160,168,255` (either channel order), so the count stays at 1. Seen in the first Linux run of the comment specs (2026-10-28). |
| `html-preview-comments.e2e.ts` › E-007 | flaky (passed on retry), fixed 2026-10-31 | The pick jumped to "h2, line 28" (the Team card's heading). Cause: Xvfb starts the real X pointer at the screen centre, over the Team card; `sendInputEvent` moves only the page's pointer, and Chromium on Linux makes up a pointer move at the real one when windows change, which the picker follows as a hover. Fix: `run-under-xvfb.sh` parks the X pointer in a corner with `xdotool` (installed in the Dockerfile). Not seen on macOS or Windows. |

One test helper was changed for the container, safely for macOS and Windows too:

- `MonacoPage.focus()` and `waitForCursor()` no longer wait for the cursor to be *visible* (it blinks, so a 2 s poll can see only hidden phases); `focus()` waits for Monaco's `focused` class, clicking again until it takes, after waiting for the editor to be laid out.

`TerminalPage.waitForPrompt()` used to press Enter once on a still-blank screen in the container. That workaround was removed once the app kept its first prompt (#302, below); the wait now reads the screen until a prompt is drawn and stable, for up to `PROMPT_TIMEOUT_MS` (30 s), and a timeout reports the last screen it read (#288).

**Findings about the app on Linux** (tracked in #299)

- **Blank terminal after start – fixed in #302.** `TerminalService` used to drop all pty output while `isClearing` was set (the clear handshake), so a quick shell's first prompt could vanish and the terminal stayed blank until the first keystroke (2 to 6 terminal-opening tests per container run). Output that arrives during the handshake is now kept.
- **Splitter drag freeze.** Gone since the switch to Erfana's own engine; the three skipped tests run again.

**Environment notes**

- `/bin/sh` is linked to bash in the image. `ERFANA_E2E_FAST_SHELL` tests exec `/bin/sh -i`, which is bash on macOS; Ubuntu's dash made the blank-terminal race above more likely.
- Without a window manager Monaco-heavy specs lose focus and window maximize does nothing, so `e2e/docker/run-under-xvfb.sh` starts openbox before Playwright.
- The container runs with `--ulimit core=0`. Before that, a crashed renderer left a core dump of over 200 MB in the checkout root (seen 2026-11-08), because the checkout is the container's `/work`.

### macOS in a virtual machine (Tart)

**This is the default macOS path** (owner decision 73, 2026-12-19, in [ai-agent-operating-model-decisions.md](ai-agent-operating-model-decisions.md)): on a Mac, `npm run test:e2e` runs this VM (`scripts/e2e.mjs`), the same as `npm run test:e2e:macos-vm`. A run on the Mac itself (`npm run test:e2e -- --show`) needs someone at it (why: below). The VM has a fixed 1920×1200 display, logs in automatically and has no screen lock, and the owner's mouse, keyboard and focus never reach it, so the run does not depend on the host screen. The real Mac runs only the timing gate, because the timing budget is gated only on bare metal (the VM records it):

```bash
npm run test:e2e:macos-vm                        # electron, timing and perf, as test:e2e
npm run test:e2e:macos-vm -- e2e/foo.e2e.ts:42   # any Playwright arguments pass through

# On the Mac itself, after the VM run: the timing gate only
npm run build:e2e
caffeinate -dimsu npx playwright test --project=timing --project=perf --no-deps --workers=1
```

Why not the Mac itself: the [focus tests](#os-keyboard-focus-the-focus-lock) need Erfana to be the OS key window, which macOS gives to no window while the screen is locked or asleep, and the page geometry tests need a fixed screen size. Measured failures on the bare Mac:

- A locked screen failed all 167 focus tests with "the OS would not make Erfana the key window" (2026-11-08).
- On a headless Mac the only display is the Screen Sharing virtual display, and its resolution follows the connecting client: 1920×1080 against 1728×966 broke `browser-device-geometry.e2e.ts:124` and `:149` (page height 763 against 844), 2026-12-18.
- Display sleep after 10 minutes broke every `needsOsFocus` test with the same message, and the owner's own input stole focus (2026-12-18).

**Bare-metal option.** `npm run test:e2e -- --show` on the Mac still runs the whole suite – a full run was measured stable on 2026-12-18 (1,058 passed, 0 failed at `9f106e38`) – when all of these hold:

- the screen is at least 1920×1080 and keeps its size for the whole run (a Screen Sharing client must not change it);
- nobody uses the mouse or keyboard during the run;
- the run is kept awake: `caffeinate -dimsu npm run test:e2e -- --show`.

The VM script (`scripts/e2e-macos-vm.sh`) keeps the host awake itself: it re-runs itself under `caffeinate -dimsu` when it is not already under `caffeinate`, and runs Playwright in the VM under `caffeinate -dimsu` too.


**The engine in the VM:** `npm ci` installs the `darwin-arm64` build that `electron-engine.lock.json` pins, and Playwright runs with it. Docker on an Apple Silicon Mac needs an amd64 image for the engine: the lock has no `linux-arm64` build ([On an Apple Silicon Mac](#on-an-apple-silicon-mac)).

**Two VMs on a large Mac** (`scripts/e2e-macos-vms.mjs`, December 2026): the plain `npm run test:e2e`, with no arguments, on a Mac with at least 14 CPUs and about 60 GB of memory runs `electron` over two VMs, `erfana-e2e` and its copy `erfana-e2e-2` (made on the first run; the copy shares its disk blocks). macOS starts no third macOS VM. Any argument, or a smaller Mac, means the one-VM run.

- Each VM gets half of the tests (`--shard=N/2`, dealt out by `e2e/reporters/balanced-shards.ts`), half of the CPUs and up to 32 GB, and makes two passes: the files with no focus test, then the files with one, each on 2 workers. Focus tests take turns inside a VM ([the focus lock](#os-keyboard-focus-the-focus-lock)); 4 workers in a single pass made tests run out of their 170 s wait for that lock.
- `timing` and `perf` run after both VMs are done, with the second VM stopped, and only when `electron` passed – as in a one-VM run.
- The run fails when the VMs did not report every test, because Playwright ends a sharded run that found no test with success.
- Reports: `.local/e2e-macos-vm/1/`, `2/` (each with `pass-1` and `pass-2`) and `timing/`. The second VM's lock is `~/.erfana-e2e-vm.lock-2`.

**Real OS keys in the VM:** the Cirrus Labs image grants the Tart guest agent (`tart-guest-agent`) Accessibility and PostEvent in the guest's system TCC database, so a test run through `tart exec` may post `CGEvent` keys and clicks (`e2e/utils/macosRealInput.ts`). It has no Automation grant for System Events: an `osascript … keystroke` call hangs on a consent prompt nobody can answer and fails with `AppleEvent timed out (-1712)` (measured 2026-12-20), so use the `CGEvent` helper, not `osascript`.

**One-time setup** (Apple Silicon only):

1. Install [Tart](https://github.com/openai/tart) 2.41 or 2.42. Not 2.43.0: its `tart exec -i` stops copying after about 32 MB ([issue 1492](https://github.com/openai/tart/issues/1492)), so the project never reaches the VM (measured 2026-12-24). The Homebrew tap `cirruslabs/cli` fails on current Homebrew (2026-11-10), so download `tart.tar.gz` from the [releases page](https://github.com/openai/tart/releases), check it against `tart_<version>_checksums.txt`, unpack `tart.app` into `~/Applications` and link `tart.app/Contents/MacOS/tart` into your `PATH`.
2. Nothing else. The first run creates the VM `erfana-e2e` from `ghcr.io/cirruslabs/macos-tahoe-base:latest` (about 33 GB, once), with 6 CPUs, 16 GB memory, a 90 GB disk and a 1920×1200 display in real pixels at 1x, set again on every cold start (some tests widen the window to 1800 px, and the pointer and device-scale tests assume a device pixel ratio of 1). The size must carry the `px` unit (`tart set erfana-e2e --display 1920x1200px`): Tart reads a bare `1920x1200` on a macOS VM as points, and on 2026-12-20 the guest came up at 1024×768 at 2x, which failed about 55 tests (pointer picks landed on `body`). That image already has the Command Line Tools, automatic login and the screen lock off. Its Homebrew Node is not used: the script installs the nodejs.org build of the `.nvmrc` major into `/Users/admin/.erfana-node` (checked against `SHASUMS256.txt`), because the shell-guard tests run a copy of the node binary under another name (`ssh`, `nu.exe`), and Homebrew's node cannot load its separate `libnode.dylib` from there. `npm run doctor` warns about such a Node on any machine.

**How it works** (`scripts/e2e-macos-vm.sh`):

- It starts the VM headless (no window) when it is not running, and stops it at the end only if it started it.
- Nothing on the host is shared into the VM. The script streams in only the files git tracks or would add (`git ls-files --cached --others --exclude-standard`), so ignored files such as `signing-secrets.local` and `.env` never reach it, and it streams the reports back into `.local/e2e-macos-vm/` (git-ignored).
- `node_modules` and `out/` stay in the VM between runs. `npm ci` runs again only when `package-lock.json` or `electron-engine.lock.json` changes.
- One run at a time per VM: by default every clone shares the one VM, so the script takes a machine-wide lock (`~/.erfana-e2e-vm.lock`, override with `ERFANA_E2E_VM_LOCK`). A second run prints "Another macOS VM run … waiting" and starts when the first ends. A lock whose process is gone is taken over.
- To run two at once, use a second VM with its own lock. Make it with `tart clone erfana-e2e erfana-e2e-b` while the first VM is stopped, and run `ERFANA_E2E_VM=erfana-e2e-b ERFANA_E2E_VM_LOCK=$HOME/.erfana-e2e-vm-b.lock npm run test:e2e:macos-vm -- <specs>`. Name the lock after the VM, so that every clone waits for it. Do not do this during a two-VM run (`npm run test:e2e` on a large Mac, above): that run holds only the locks of its own two VMs, so a third VM does not start, or its load spoils the timing tests. Two runs from one folder both write `.local/e2e-macos-vm/`, and the later one empties it first: copy the first reports away before the second run ends. Remove the VM with `tart delete erfana-e2e-b`.
- Commands run through `tart exec` (the Tart guest agent), which runs them in the logged-in desktop session, so the app's windows can take focus.
- It sets `ERFANA_E2E_MACOS_VM=1`. The `timing` project then records the timing numbers without gating them, as on Windows: a VM is not the reference hardware (save P50 1,256 ms in the VM against about 780 ms on the host, 2026-11-10). Gate the timing budget on the Mac itself with `caffeinate -dimsu npx playwright test --project=timing --project=perf --no-deps --workers=1` after `npm run build:e2e`.
- Full-run failures the VM found (2026-11-10 to 2026-11-13), all fixed; the full run after the fixes passed 800 of 800 (1 skipped):
  - `browser-certificates-auth.e2e.ts` (certificate errors) – an app race, not a test fault. The refused load's own `did-fail-load` (and with it its history entry) could arrive after **Proceed anyway** or **Back to safety**: the tab then showed the load-error page over the loaded page or the empty tab, or did not step back. `BrowserTabPage` never turns a certificate error code into the load-error page (the same race on Windows, fixed there first – `isCertificateError` in `netErrorMessages.ts`), and `TabCertificates` steps back once the refused load's failure arrives. Reproduced 2 in 96 and 1 in 96 before, 0 in 96 after (8 repeats, 2 workers).
  - `browser-send.e2e.ts` (the send notice) – 45–48 s alone in the VM, over the 60 s limit under load; it now has 120 s.
  - `clipboard-actions.e2e.ts` Shift+F10 – the "Project Opened" toast covered the Settings button and paused under the pointer Playwright parked on it. `ProjectTreePage.openSettings()` dismisses a toast over the button first (`dismissToastsOver`, `e2e/utils/toast.ts`).
  - `markdown-preview-comments.e2e.ts` I-14 failed once and passed in every later run.

**What the first VM run found** (2026-11-10): 25 tests failed because the VM has only macOS's own `openssl` (LibreSSL 3.3), and `e2e/fixtures/browser/certs/generate.sh` then wrote EC keys with explicit curve parameters (Chromium and Node refuse them: "Certificate public key has explicit ECC parameters") and a CA named `placeholder` (LibreSSL ignores `-subj` when the config sets `prompt = no`). The script now asks for named curves and keeps the CA name in its config, so both OpenSSL and LibreSSL write the same certificates. Any Mac without Homebrew's OpenSSL had the same failures.

Variables: `ERFANA_E2E_VM` (VM name, default `erfana-e2e`), `ERFANA_E2E_VM_LOCK` (lock path) and `ERFANA_E2E_VM_IMAGE` (base image). Tart's licence is FSL-1.1-ALv2: any use except a product that competes with Tart.

### Windows in a virtual machine (Hyper-V)

`npm run test:e2e:windows-vm` runs the same suite in a Hyper-V VM on a Windows host, so the run does not depend on the host desktop's focus, lock state or screen size; `-- --show` runs it natively on the host instead. It is what `npm run test:e2e` runs on Windows; a full `electron` run takes about an hour ([Resources](./e2e-windows-vm.md#risks)). Setup (one admin step for the owner, then an unattended VM build), how a run works, the risks and troubleshooting: [e2e-windows-vm.md](./e2e-windows-vm.md).

**The engine in the VM:** `npm ci` installs the `win32-x64` build that `electron-engine.lock.json` pins, and Playwright runs with it. The engine lock's hash is part of the VM's install hash, so a new pin reinstalls. Before the tests, the guest checks that `process.versions.electron` is the version the lock pins and stops with exit code 4 when it is not, so a run never reports results for the wrong engine.

---

## Playwright configuration

`playwright.config.ts` in the project root configures eight Playwright projects:

| Project | Test match | Retries | Purpose |
|---------|-----------|---------|---------|
| `electron` | `**/*.e2e.ts` (ignores `visual-regression*` and `audio-transcription*`) | 0, also on CI | Functional E2E tests |
| `transcription` | `**/audio-transcription*.e2e.ts` | 0, also on CI | Env-gated: runs only with `ERFANA_E2E_TRANSCRIPTION=1` (real, paid OpenAI calls) |
| `browser-isolation` | `**/browser-tab-isolation.e2e.ts`, `**/browser-hostile-pages.e2e.ts`, `**/browser-hostile-terminal.e2e.ts` and `**/browser-local-files.e2e.ts`, tests tagged `@hostile-page` | 0, also on CI | The built-in browser's hostile-page suite – a subset of `electron`, to run alone with `npm run test:e2e:browser-isolation`. No retries: a hostile page that gets through once is an attack that worked |
| `visual` | `**/visual-regression*.e2e.ts` | 0 | Screenshot comparison (diffs must be investigated) |
| `guide` | `**/guide-tasks/*.guide.ts` | 0 | Guide task runs: each spec follows one `docs/user-guide` how-to page step by step |
| `bench` | `**/*.bench.ts` | 0 | Env-gated: runs only with `ERFANA_E2E_BENCH=1`. Records performance numbers rather than asserting behaviour – see [docs/performance/](../performance/) (e.g. the [preview typing benchmark](../performance/2026-10-21-deferred-preview.md)) |

**Where a browser page is drawn.** A tab the user opens is a `<webview>` in Erfana's window. A tab a page opens itself (`_blank`, `window.open` with `noopener`) and a popup window are native page views; `BrowserTabUiPage.openFromPage()` opens such a tab, and `e2e/menu-layer.e2e.ts` runs on it.

Page helpers that locate the page must handle both kinds: `pageViewBox()` (`e2e/pages/pageViewBox.ts`) finds a native view in the window's view tree and a guest by its `<webview>` element (a guest's `hostWebContents` is undefined on Electron 46).

**The "No keyring" row on Linux** shows once per project and run, in the project's first browser tab. So call `dismissHostRows()` on that first tab only, after a load: on a later tab it waits for a row that never comes. `openFromPage()` already calls it on the opener.

**Window zoom outlives a test.** The engine keeps it in the worker's `userDataDir`, so a test that zooms Erfana's window sets it back in an `afterEach` (as `e2e/browser-webview-defects.e2e.ts` does). Otherwise the next test in that worker starts zoomed, and pages and clicks land in the wrong place.

Visual project settings: `snapshotDir: './e2e/screenshots'`, `snapshotPathTemplate: '{snapshotDir}/{arg}-{platform}{ext}'`, `maxDiffPixelRatio: 0.01`, `animations: 'disabled'`.

The visual fixture pins the window's content size (`VISUAL_CONTENT_SIZE` in `e2e/fixtures/index.ts`) after the window exists, and throws if the window
manager does not grant it (#267). Page-level captures (welcome, editor, terminal) pass `clip: PAGE_CLIP`, a fixed `1280x800` rectangle. Element-level captures (settings overlay, confirm dialog,
image-viewer toolbar) need no clip: the element bounds are the capture.

Baselines are per platform and committed. Both the **darwin** and the **win32** set exist for all six states; the three page-level captures were
regenerated in both sets on 2026-09-04, after the clip above was introduced. **A capture-geometry change invalidates every platform's baselines, not just
the host you are sitting at** — the clip landed with only the win32 set regenerated, and the three darwin baselines then failed on dimensions alone
(`Expected an image 1400px by 868px, received 1280px by 800px`) until they were regenerated on a macOS host. Only that host can regenerate its own set, so
a clip change is finished when every platform has been visited. The two element-level baselines were not regenerated and still carry each host's own window
size. A missing baseline is not skipped — `assertBaselineExists` throws, and `playwright.config.ts` sets
`updateSnapshots: 'none'`, so the auto-write-on-first-run path stays closed. Generate a new platform's set with
`npm run test:e2e:update-screenshots` and commit it. On a Mac, see [Replacing macOS baselines from the VM](#replacing-macos-baselines-from-the-vm).

**Built-in browser surfaces** (`e2e/visual-regression.browser.e2e.ts`, issue #448): seven element-level or clipped captures – the toolbar
(navigation row + pick row, clipped to the two rows), the Select menu over the page (the whole browser panel), the
Select menu alone, the instruction dialog, and the certificate, load-error and crashed pages (the whole panel). On Erfana's own engine the
page is a `<webview>` in the window, so it is in the picture; the engine's outline of the picked element is hidden while the menu is open.
CI does not run this project, so run it after a change to these surfaces. Three things keep them
deterministic, and each is needed:

- **The target terminal runs the stub agent (`ECHO_AGENT`).** It is `cat`, or `node` on Windows, so the drawn name differs per platform. With the bare shell the dialog names
  the host's login shell and warns about it. The agent is started from a first tab and the tab under test opened after it, because a tab reads its
  target as it opens.
- **Ports are pinned in the drawn text.** The fixture servers listen on OS-assigned ports; `pinPortText()` replaces the port number in the panel's
  text nodes with `54321` right before the capture and fails if it is still drawn. Fields are not touched (React writes a controlled value back on
  its next render), so every capture is taken with the address bar at rest.
- **Renderer storage is wiped before each launch** (`visualResetRendererStorage`). `userDataDir` is worker-scoped, and without the wipe a panel size an
  earlier test persisted changed the browser panel's width by 20–30 px depending on test order.

The two visual option fixtures on `visualTest` (`e2e/fixtures/index.ts`) default to the old behaviour, so the six core baselines launch exactly as before:
`visualExtraLaunchArgs` (extra Chromium switches for both visual apps; the browser cases pass `BROWSER_CHROMIUM_ARGS`) and `visualResetRendererStorage`.
Both visual specs share `assertBaselineExists` from `e2e/utils/visual-baseline.ts`. The browser baselines exist in both sets: darwin (regenerated
2026-12-28 in the macOS VM) and win32 (all 13 pictures regenerated 2026-12-29 in the Windows VM). Take the win32 set from the VM, not from a desktop:
the **Project Opened** message and the terminal prompt show the project path, which on a desktop holds your account name. The steps are those of
[Replacing macOS baselines from the VM](#replacing-macos-baselines-from-the-vm), with `npm run test:e2e:windows-vm`, `.local/e2e-windows-vm/` and `-win32`. To choose what gets written, build in e2e mode (`npm run build:e2e`), then pass Playwright's mode yourself:
`npx playwright test --project=visual --update-snapshots=missing` writes only absent baselines and never rewrites an existing one;
`=changed` also rewrites every existing baseline that fails. Look at every written PNG before committing it.

The `settings-overlay` baseline draws the **Logs folder** row with the worker's temporary home path (`.e2e-temp/home-visual-<n>-<random>`), so a few
pixels change per run and per machine – within the 1 % `maxDiffPixelRatio`. A settings screen that gains a section needs that baseline regenerated on
every platform (on 2026-11-08 the darwin one still lacked the **Project tree** section).

See `playwright.config.ts` for the full configuration.

### Replacing macOS baselines from the VM

Use these steps on a Mac rather than `npm run test:e2e:update-screenshots`, which needs the Mac's own screen. Running it in the VM does not help: the
VM sends back only its reports, so a picture that `--update-snapshots` writes there never reaches the checkout. Take the pictures from the failing tests:

1. Run `npm run test:e2e:macos-vm -- --project=visual`. Each failing comparison leaves `<name>-actual.png`, `-expected.png` and `-diff.png` in
   `.local/e2e-macos-vm/test-results/`. Copy them out: the next run empties that folder.
2. Compare the three. Copy the actual picture over `e2e/screenshots/<name>-darwin.png` only when a change you know explains every difference. Any other
   difference may be a real defect: leave the baseline alone and look into it.
3. A test whose picture changed but still passed, or a new test with no baseline, leaves no actual picture. Put any PNG of another size at
   `e2e/screenshots/<name>-darwin.png`, run again, then do step 2 for it, against the old baseline from git. A new test has nothing to compare
   with: check its whole picture against the design before you save it. If you save no picture, remove the placeholder: `git restore` the old
   baseline, or delete the file of a new test.
4. Run the project once more. Every test must pass, except one that you left failing in step 2: report that one, and do not save its picture to get
   a pass. Name the replaced baselines in the pull request.

Passing does not prove that a baseline is current: on 2026-12-25 `browser-page-crashed` still passed with the old toolbar in it, because less than 1 % of
the panel had changed. So after a change to a part that several pictures share, such as the browser toolbar, check each picture that shows it.

---

## Page Object Model (POM) architecture

Erfana E2E tests use a Page Object Model pattern with composed Playwright fixtures.

### POM classes

Located in `e2e/pages/`:

| Class | Purpose |
|-------|---------|
| `KeyboardHelper` | Platform-aware keyboard shortcuts (Cmd/Ctrl abstraction) |
| `TerminalPage` | Terminal interactions – `waitForPrompt()`, `sendCommand()`, `waitForOutput()` |
| `MonacoPage` | Editor interactions – `waitForReady()`, `focus()`, `setContent()`, `placeCursorAfter(text)` (cursor after the first `text`, placed by model position through the test hook – never click a `.view-line`: word wrap splits a long line across rows), `typeWithoutWaiting()` (insert at the cursor with no waits, for edits followed at once by another action), `getContent()`, `visibleText()` |
| `MermaidPage` | Mermaid diagram interactions |
| `ProjectTreePage` | Project tree navigation, git decorations, toolbar buttons, and the row context menu – `fileRow()` / `folderRow()`, `waitForFile()` / `waitForFileGone()`, `newFileButton()` / `newFolderButton()` / `refreshButton()` / `closeProjectButton()`, `emptyState()`, `openContextMenu()` / `contextMenuItem()` / `runContextMenuAction()`, and the Welcome-tab recents – `recentProject(name)` / `switchToRecent(name)` |
| `DialogPage` | The modal surfaces – `ConfirmDialog` (`waitForConfirm()`, `accept()`, `decline()`) and the shared name-entry dialog behind New File / New Folder / Rename (`waitForNameEntry()`, `nameInput()`, `submitName()`, `validationError()`). The confirm dialog has testids; `FileSystemDialog` has none, so its controls are addressed by role and visible label |
| `TabBarPage` | Editor tab bar – `tab(fileName)`, `activeTab()`, `dirtyDot()`, `closeButton()`, `welcomeTab()`, `waitForTab()` / `waitForTabGone()`, `expectActive()`, `activate()`, `runContextMenuAction()` (Close / Close Others / Close All). Tabs are addressed by the filename they display, not by their path-hashed testid |
| `EditorPanelPage` | The source code tab and the Markdown preview – the way between them (`openAsSource()`, `openPreview()`), the formatting buttons (`format()`), the status indicators (`modifiedIndicator()`, `autosaveIndicator()`, `reloadIndicator()`), the stats bar, and the file-conflict notification |
| `SearchBarPage` | Find bar – `waitForOpen()` / `waitForClosed()`, `search()`, `matchCount()` / `waitForTotal()` / `waitForOrdinal()`, the case and whole-word toggles, next/prev/close |
| `ImageViewerPage` | Image viewer tab (#70, extended for #73) – `openFromTree()`, `waitForReady()`, `marker()` / `waitForMarker()`, `zoomIn()`, `transformStyle()`, `expectStatusState()`, `expectBanner()` / `expectNoBanner()`, `clickReload()`, `enterFullScreen()` / `exitFullScreen()`. Export (#73): three panel-scoped locators `exportPngButton()` / `exportPdfButton()` / `copyButton()`, their overlay-scoped twins `fullScreenExportPngButton()` / `fullScreenExportPdfButton()` / `fullScreenCopyButton()`, plus `clickExport()` and `expectExportBusy()` |
| `ImageViewerNarrowPage` | Extends the above for the narrow-width toolbar contract (#73) – `toolbar()`, `controls()`, `constrainPanelWidth()`, `toolbarScrollMetrics()`, `panelScrollLeft()`, `focusedTestId()`, `expectWithinPanel()`. A separate file only because the base POM is near the 500-line cap |
| `ToolbarOverflowPage` | Panel toolbar overflow (#451, #461) – the terminal header, project header and project row (`terminalHeader()`, `projectHeader()`, `projectRow()`), the Markdown and Mermaid toolbars (`markdownToolbar()`, `mermaidToolbar()`, and `mermaidGroup(toolbar)` – hover that, the Mermaid row itself lets the pointer through), `moreButton(row)`, `menu()` / `menuItem(label)` (by accessible name, whatever the item role), `rowActionTestIds(row)`, `dragPanelEdge(panel, edge, deltaX)` (a real pointer drag on the dock splitter found by geometry), `constrainRow(row, px)` / `releaseRow(row)` (an inline `max-width` the row's resize observer sees like a drag – for widths below the dock minimum, and for a resize with no pointer press, since pressing the sash moves focus to the body) and `reachability(row, testIds)` (each action whole in the row, in the "More actions" menu, or unreachable). Not a composed fixture – `toolbar-overflow.e2e.ts` and `editor-toolbar-overflow.e2e.ts` construct it |
| `ImportToolsPage` | Settings → Import tools section (#250) – `section()`, `row(format)` for `pdf` / `office` / `images` (each row carries `data-format` and `data-state`: `checking`, `unchecked`, `ready`, `missing` or `unsafe`), `recheckButton()`, `liveRegion()`, `waitForSettled(format)` (waits for `ready`, `missing` or `unsafe` and returns it) and `checkAgain()` (presses Check again and waits for the button to be enabled again). Not a composed fixture – `import-tool-status.e2e.ts` constructs it |
| `HtmlPreviewPage` | HTML preview (#111) – takes `(page, app)` because the previewed page runs in a sealed `WebContentsView` and is read main-side: `open()` (path-exact, waits for the `erfana-preview://` web contents), `snapshot()` / `eval()` / `livePreviews()` / `waitForTitled()` (address one of several with `HtmlPreviewPage.target(relPath)`), `waitForReady(basename)` (the placeholder's `aria-busy="false"`: main's `ready`, later than the title and the moment the still frame is taken – wait for it before switching away when a test needs that frame), `clickInPreview()` (untrusted, `will-navigate` path) vs `clickTrusted()` (real input event – the only way to a gesture-gated path such as an external link), `viewBounds()` (`{ x, y, width, height, visible }`, window content DIP – `x` and `y` because a view can keep the right size at the wrong place). The native-view reads are plain functions taking the `ElectronApplication` in `e2e/pages/html-preview.native.ts` (#124 split); the class methods are one-line delegates. DOM chrome: `placeholder()` / `panel()` / `stillFrame()` / `tab()` scoped by basename (the placeholder name is `HTML preview of <basename>`, followed by ` – press Enter …` while the page can be entered from the keyboard; both match), the failure badge, and the permission band (`chip()`, `openBand()`, `hostRow()`, `allowButton(origin)`, `confirmDialog()` / `confirmButton()` / `cancelButton()`, `allowedSection()`). Not a composed fixture – construct it in the test. Companions: `e2e/fixtures/localServer.ts` (ephemeral loopback server + `localServer` fixture) and `e2e/fixtures/logTail.ts` (condition-based read of what the worker's `~/.erfana/logs/main.log` gains after a mark; `new LogTail(appMainLogPath(homeDir))`) |
| `html-preview.native.ts` | The native-view reads behind `HtmlPreviewPage` (#124 split) – plain functions taking the `ElectronApplication`, read main-side: `previewSnapshot()`, `livePreviews()`, `evalInPreview()`, `clickInPreview()`, `clickTrusted()` and `viewBounds()`. The class methods of the same names are one-line delegates |
| `html-preview.frames.ts` | HTML preview frames (#124, part 2) – plain functions (like `html-preview.native.ts`, because `HtmlPreviewPage` keeps its app handle private): `frameTree()` (every frame with depth, URL and `document.title`, read main-side), `evalInFrame()` (a read), `clickInFrame()` (a click queued in the frame, so a navigating link cannot hang the call), `armFrameTrail()` / `readFrameTrail()` / `writerOf()` (which layer wrote a refused-frame entry, from Electron's own frame signals), `waitForBadgeCount()`, `readBadgeGroups()`, `resetHostZoom()`; `dismissToasts` re-exports the shared `dismissAllToasts`. The reads and clicks in frames are the test's own – the product runs no script in a page's frames |
| `html-preview.browser.ts` | "Open in default browser" (#124, part 4) – the launch seam: `armBrowserSeam(app, mode)` (`answer` / `hold` / `throw`), `setBrowserSeamMode()`, `releaseBrowserSeam()`, `browserSeamCalls()` / `waitForBrowserSeamCalls()`, `stubBrowserLookup()` (a fixed default-browser path, or `'reject'` to force the fallback), `expectedBrowserLaunch()`; plus `openInBrowserButton()`, `toastsOf(page, type)`, `dismissAllToasts()`, `rendererPlatform()` / `revealCommandFor()` |
| `html-preview.navigation.ts` | Same-tab links and history (#124, part 3) – panel-scoped chrome (`backButton()`, `linkModeToggle()`, `previewTabs()`, `turnSameTabOn()`), main-side reads (`livePages()` / `waitForLivePages()`, `waitForPage()`, `scrollState()`, `previewZoomLevel()`), real input inside the page (`clickLink()` with `button` and `accel`, `pressNavKeyInPage()`, `navChord()`, `zoomInPreview()`) and save-dialog recording (`recordSaveDialogs()` / `savedDialogNames()`). Toasts come from `html-preview.browser.ts` (`dismissAllToasts()`, `toastsOf()`) |
| `html-preview.focus.ts` | Keyboard focus into a previewed page and back (#124, QG-8 U1 and QG-11a H1) – plain functions taking the `ElectronApplication`, like `html-preview.native.ts`: `bandChip()`, `bringAppToFront()` (makes Erfana the OS key window and **fails** when the OS will not, naming the locked screen or inactive session as the cause), `focusState()` (native focus read main-side with `webContents.isFocused()` for the preview and its host window – `document.activeElement` cannot tell), `pressKeyInPage()` (real input through `webContents.sendInputEvent`; Playwright's `page.keyboard` drives the host and never reaches the page), and `recordHostFocusTrail()` / `hostFocusTrail()` (the order of host `focus()` calls and forwarded shortcuts, observable without OS focus) |
| `html-preview.comments.ts` | HTML Preview comments (P3, P4; docs/designs/comments/html-preview-comments.md §12.4) – plain functions taking the `ElectronApplication`: `commentLoads()` and `commentUnavailable()` read the main-side e2e hook `globalThis.__erfanaE2eComments` (installed only in an unpackaged build with `ERFANA_E2E_TEST_HOOKS=1`, which the fixtures set), never the page's markup; `newestLoad()` / `namesFile()` / `waitForCommentLoad()` pick a file's load; `DOM_TOKENS_EXPR` reads the `data-erfana-el` tokens left in the live DOM – none since P4, the preload strips them. **Comment stub (P4)**, standing in for main's comment handlers until P5: `armCommentStub()` / `commentStubRecord()` record the picks and anchor reports the page's frames send on `webContents.ipc`, `sendCommentState()` sends one frame a `preview-page:commentState`, `enterStubCommentMode()` turns the mode on and waits for the overlay (`OVERLAY_HOSTS_EXPR`, which also proves the host's shadow root is closed), `OVERLAY_HOST_EXPR` / `OVERLAY_HOST_OPEN_EXPR` name the host and read whether it is in the top layer (for a page that fights it), `overlayReportedUnavailable()` reads whether a frame said `overlay: 'unavailable'`, `clickAt()` / `pickAt()` are a frame-aware trusted click and the pick it sent, and `accentPixelsNear()` counts the pin colour in `capturePage()` pixels at an element's top-right corner – the closed shadow root's only outside view |
| `html-preview.comments-ui.ts` | HTML Preview comments – the reviewer's journeys (P7), shared by the four P7 specs (`html-preview-comments{,.frames,.safety,.perf}.e2e.ts`) on top of `html-preview.comments.ts`: `elementBox()` / `waitForBox()` (an element's box through same-project frames), trusted input `mouseAt()` / `clickPin()` / `pressInPage()`, pixel reads `pinCoverage()` / `accentInStill()` (the overlay is in a closed shadow root), the `CommentChrome` class (toolbar tools, drawer, menu and window of one preview tab), the disk oracle `singleBlockInsert()`, and `setGlobalSetting()` / `resetCommentSettings()` to put the identity back in `afterEach` |
| `BrowserTabPage` (`browser-tab.page.ts`) | Built-in browser tabs driven through the preload bridge `window.api.browserTab`, as the renderer drives them – `installRecorder()` (records every `browser-tab:state` event), `create()`, `open()` (a tab shown in `PAGE_AREA`), `page(tabId)`, `navigate()`, `openLocalFile()`, `history()`, `devTools()`, `close()`, `show()` / `hide()` / `moveTo()`, `lastState()` / `waitForState()`; main-side facts through the test hooks – `tabs()`, `browserSessionContents()`. The `browserTabs` fixture of `browserHarness.ts` |
| `BrowserPagePage` (`browser-page.page.ts`) | The page inside one browser tab, read and driven through the main-process test hooks (`browserHook`) – `url()`, `waitFor(code)`, `waitForLoaded()`, `waitForInputReady()`, input through main-side `webContents.sendInputEvent` in page CSS px (`click()`, `clickSelector()`, `type()`, `key()`, `wheel()`, `fill()`), `startInputProbe()` / `inputProbeCounts()`, `cookies()`, `canary()` (a hostile page's report). Also exports `browserHook()` and `testHook()`, the `app.evaluate` calls into the hooks. Playwright's own page mouse is never used for a browser tab |
| `BrowserTabUiPage`, `BrowserPanelUi` (`browser-tab-ui.page.ts`) | The browser's renderer UI driven through Erfana's DOM by role and name (commits 17–18). `BrowserTabUiPage`: `newTabButton`, `panels`, `editorTabs`, `visiblePanel()`, `openWithButton()`, `openFromAppMenu()`, `closeAll()`. `BrowserPanelUi` (one panel): `tabId()`, `addressBar`, `navigation`, `button()` / `tool()`, `placeholder`, `refused`, `strip` / `stripRow()` / `answerRow()` (waits out the input guard), `chips`, `findRow` / `findField` / `findCount`, `pageHeading` (the load-error, certificate and crashed pages), `menu()`, the second row (#530: `rowTwo`, `rowButton()`, `overflowButton` – the "…" when narrow – `zoomPercent`, `runAction()` and `chooseClearData()`, each through "…" when the row is narrow), `load()`, `waitForState()`, `page()`, `hookTab()`, `waitForAttached()` |
| `PickDriver` (`browser-pick.page.ts`) | Pick and send below the UI (commits 14–15): calls the bridge (`mode()`, `refine()`, `close()`, `write()`, `discard()`, `targetStatus()`) and reads main through the `pick` hook (`highlight()`, `state()`, `events()` / `waitForEvent()`); pointer and keys through main-side input (`rect()`, `move()`, `key()`, `hover()`, `waitForLabel()`). Also `mainHook()`, `openPicker()`, `expectBoxNear()`, `PICK_WAIT_MS` |
| `BrowserPickUi` (`browser-pick-ui.page.ts`) | The pick row, the Select menu and the instruction dialog over the page, by role and name – `row`, `pickButton`, `lastControl` (Zoom in, the toolbar's last control), `widthButton`, `label` (the violet label, #530), `expectNoStatusText()` (no status words in the label or the toolbar – there is no status bar), `target`, `still`, `actions`, `dialog`, `action(name)`, `driver()`, `confirm()` (hover, Return, wait for the panel) |
| `PickFlow`, `AgentTerminal`, `NoKeyTrap` (`browser-pick-flow.page.ts`) | The whole pick-and-send flow of one tab as a user drives it, on top of `BrowserPickUi` and `PickDriver`. `PickFlow`: `open()`, `load()`, the panel's header and dialog controls (`parentButton`, `childButton`, `path` / `crumb()` / `chip`, `closeButton`, `panelNote`, `panelTarget`, `dialogField` / `dialogSend` / `dialogCancel` / `dialogBack`, `showTerminal`, `openCapture`, `frame`, `statusChip`), the status slot as read (`statusText()`, `expectStatus()`, `recordStatus()` / `statusLog()` / `shownFor()`), main's state (`state()`, `highlightLabel()`, `waitForActive()`, `waitForFrozen()`, `routing()`, `waitForPageFocus()`, `focusErfana()`, `passClickWindows()` on the test clock), raw page input (`input()`, `move()`, `click()`, `key()`, `keyWithRepeats()`, `pickKey()`), `hover()`, `pickByClick()`, `pickByShortcut()`, `setTabWidth()`, `trustTestCa()`, paint reads (`livePaint()`, `windowPaint()`), the live outline's band read natively (`outlineBand()`: the band window's visibility, bounds and strip views over the page view's screen place, with main's tones and colours – the band never shows in `livePaint()`) and CDP watches. `AgentTerminal`: the app's terminal with an echo program in front, a stub agent (`open()`, `start()`, `text()`, `count()`) – `cat` on macOS and Linux, `node -e "process.stdin.pipe(process.stdout)"` on Windows (`ECHO_AGENT` in `e2e/fixtures/browser/echoAgent.ts`; a native program, which keeps its Windows parent; Git Bash's `cat` does not, so main finds it only through the console's process list, #723). `NoKeyTrap`: the no-key trap (`arm()`, `expectNoKeys()`). Plus capture-file readers (`capturesDir()`, `contextFiles()`, `newCapture()`, `captureBox()`, `readPng()`) |
| `BrowserSendUi`, `StubAgent` (`browser-send.page.ts`) | Pick and send end to end with a terminal running a program the test chose. `BrowserSendUi`: `open()`, `startStubAgent()` (the recording `fixtures/browser/stub-agent.cjs`) / `startStubAs()` / `stopStub()` / `startShell()` / `run()`, `waitForTarget()`, `load()`, `pickElement()` / `pickAt()`, `explainAndRead()`, `openDialog()`, the send notice and banner, toast recording (`recordToasts()`, `errorToasts()`, `infoToasts()`), `routingFocus()`, `windowKey()`, `advanceMainClock()`, `pickState()`, `fault()` / `failNextTerminalPaste()`, `captureFiles()` / `waitForCaptureCount()`. `StubAgent`: `received()`, `waitForSubmitted()`, `reset()`. Also `maskCaptureRefs()` |
| `SelectModeTab`, `selectModeTab`, `bannedPhrasesIn`, `htmlOutline` (`select-mode.page.ts`) | One Select-mode driver over the three tabs (#507). `selectModeTab.browser(flow)`, `.markdown(md)` and `.html(chrome, app, panelId, target)` each return a `SelectModeTab` – `name`, `toggle()`, `menu()`, `choose()`, `on()` – so one spec can run the same steps in every tab. `bannedPhrasesIn(window)` lists the old pick and comment-mode phrases (`BANNED_PHRASES`) found in the window's accessibility snapshot. `htmlOutline(app, box, target)` measures the HTML preview's outline in screen pixels from a `capturePage` image (the overlay is in a closed shadow root), returning `{ lineScreenPx, zoomFactor }`. Also exports `SELECT_MODE` |
| `MenuLayerPage` (`menu-layer.page.ts`) | The menu layer (#530, ADR 0011 as amended): the layer views have no Playwright page of their own, so it reads and drives them through main's `menuLayer` test hook (`src/main/testHooks/menuLayerHook.ts`) – `state()`, `isOn()`, `menu()`, `toasts()`, `waitForMenu()`, `waitForMenuGone()`, `chooseByPointer()`, `press()`, `waitForToasts()`, `label()`, `waitForLabel()`. Specs read `isOn()` and assert the path the window takes – the layer, or the DOM menu over the page's still |
| `settleSelectMode()` (`browser-pick.page.ts`) | Not a class: waits until turning the browser's Select mode on or off has finished – the label shows or goes, main's page view sits at the page area's top (the M5 fallback row moves it; the label window over the page does not), and the test clock is past the click guard. Use it after every Select mode toggle in a browser spec, instead of a fixed wait |
| `HostileSuite` (`browser-hostile.page.ts`) | The hostile-page suite: `open()` a fixture of `e2e/fixtures/browser/hostile/`, `report()` / `finish()` (the canary's attempts with their detail; `finish()` settles refused frames that never answer once a ready condition holds), `sentinel()` (a real click the page counts, before any "nothing happened" read), `mark()` / `expectStayed()` (the tab idle on the same address and the same document after a navigation attempt), `recordShellOpens()` / `shellOpens()` (`shell.openExternal`, `openPath`, `showItemInFolder` recorded), `windowCount()`, `popups()` / `popupExec()`, `frameExec()` (a frame's script with a user gesture), `trustTestCa()`, `expectOnlyTabsInBrowserSession()`. Also `leaks()` |
| `DownloadsDriver` (`browser-downloads.page.ts`) | Downloads from a browser tab: the save dialog stubbed and its options recorded (`answerSaveDialog()`, `dialogCalls()`, `dialogPaths()`, `waitForDialogCount()`), the notices (`recordNotices()`, `notices()`, `waitForNotice()`, `doneToast()`, `failedToast()`), **Show in folder** replaced by a recorder (`recordShowInFolder()`, `shownInFolder()`, `showInFolderButton()`), and what is left on disk (`downloadsDir()`, `leftovers()`, `waitForNoLeftovers()`) |
| `BrowserProfileFolder` (`browser-profile.page.ts`) | The project's `.erfana/browser/` folder read and planted from the test side – `at()`, `exists()`, `gitignore()`, `birthTimes()`, `setAsideFolders()`, `createFolder()`, `plantLink()`, `gitStatusUnderBrowser()`; plus `userDataProfileFolder()` / `chromiumProfileDir()` (the project's Chromium folder under `<userData>/browser-profiles/`, found by its `project.json`), `entriesOf()`, `refusalToast()` / `waitForRefusal()` (the refused-tab toast) and `REFUSED_TAB_TITLE` |
| `html-preview-bounds.harness.ts` (in `e2e/`) | Not a page object: the shared harness of the two bounds specs (#124, part 1) – a `bounds` fixture (`BoundsHarness`: the native view read main-side in DIP against its placeholder in CSS px, the layout moves the specs share, `sashNear(x)`), `LogTrail` (the drop-reason lines a test produced) and the seeded page. "Settled" means two reads 100 ms apart agree |

> `ImageViewerPage` is **not** exposed as a composed fixture – the specs that use it construct it directly (the export specs go through `openImage()` in `e2e/utils/image-export-helpers.ts`, which is the same thing plus the export budget), because one of them needs its own launch environment. Three conventions in it are worth copying. Panel locators are scoped **inside** `[data-testid="image-viewer-panel"]`, so the full-screen portal (which renders the same test ids into `#portal-root`) can never satisfy a panel assertion — the deliberate exceptions are the `fullScreen*` locators, which scope to the overlay instead. Freshness is asserted on the **decoded** bytes via a `data-marker` attribute embedded in the SVG, not by diffing two multi-kilobyte data URLs — a failing assertion then names which version is on screen instead of dumping base64. And busy is `aria-disabled`, never `disabled`, so `clickExport()` arms a `MutationObserver` before the click rather than polling: a stubbed save dialog can settle inside one poll interval, so the busy transition has to be recorded, not sampled.

### Composed fixtures

Import `test` from `e2e/fixtures/index.ts` to get POM instances as fixtures:

```typescript
import { test, expect } from '../fixtures'

test('terminal sends command', async ({ terminalPage }) => {
  await terminalPage.waitForPrompt()
  await terminalPage.sendCommand('echo hello')
  await terminalPage.waitForOutput('hello')
})
```

Available fixtures:

| Fixture | Scope | Description |
|---------|-------|-------------|
| `userDataDir` | Worker | Isolated Electron user data directory |
| `homeDir` | Worker | Sandbox home (`HOME` / `USERPROFILE`); `~/.erfana` and its logs live inside it |
| `extraLaunchArgs` | Test (option) | Extra Chromium/Electron switches appended to the launch args of `app`, `appWithProject` and `appWithTestProject`; default `[]` |
| `resetRendererStorage` | Test (option) | Deletes the renderer's persisted `localStorage` / `sessionStorage` before launch; default `true`, because the storage folder lives as long as the worker and a test would otherwise inherit the previous test's saved layout. Opt out (`false`) only from a spec that checks state saved by an earlier launch in the same worker |
| `app` | Test | Electron application instance |
| `window` | Test | First window page |
| `keyboardHelper` | Test | Platform-aware keyboard shortcuts |
| `terminalPage` | Test | Terminal POM instance |
| `monacoPage` | Test | Monaco editor POM instance |
| `mermaidPage` | Test | Mermaid diagram POM instance |
| `projectTreePage` | Test | Project tree POM instance |

### Project and setup fixtures

Additional fixtures for tests that need a project directory, settings, or an open file:

| Fixture | Scope | Description |
|---------|-------|-------------|
| `appWithProject` | Test | Launches Electron with the repo's default test project (`DEFAULT_TEST_PROJECT`) already loaded |
| `windowWithProject` | Test | First window page from `appWithProject`, waited for the project tree |
| `testProject` | Test | Creates an isolated temp directory with configurable seed files; auto-cleanup on teardown |
| `withSettings` | Test | Writes `.erfana/settings.json` into the project (no teardown – testProject owns cleanup) |
| `withOpenFile` | Test | Opens a file in the editor, waits for Monaco readiness, provides a `MonacoPage` |
| `appWithTestProject` | Test | Launches Electron with **no** project argument, then opens `testProject` over IPC (`window.api.file.openProjectByPath`). The main process does not parse a project path from argv, so the older argv form silently fell back to electron-store's last-opened project |
| `windowWithTestProject` | Test | First window page from `appWithTestProject` |
| `localServer` | Test | Ephemeral loopback HTTP server (`http://127.0.0.1:<port>`) serving a probe script and recording every request; closed on teardown. Composed in `e2e/fixtures/localServer.ts`, not in `fixtures/index.ts` — import `test` from there to use it |
| `browserServers` | Worker | The built-in browser's fixture servers: every sample app over HTTP and HTTPS on OS-assigned ports, the expired / mismatch / self-signed certificate servers, held responses and the request log. Composed in `e2e/fixtures/browser/serve.ts` (also exports `startBrowserFixtureServers()` and `BROWSER_CHROMIUM_ARGS`, the sealed-network `--host-resolver-rules`); what each app holds is in `e2e/fixtures/browser/README.md` |
| `browserTabs` | Test | A `BrowserTabPage` on `appWithTestProject` / `windowWithTestProject`, its state recorder installed. Composed in `e2e/fixtures/browserHarness.ts`, whose `test` also sets `extraLaunchArgs` to `BROWSER_CHROMIUM_ARGS` and adds `browserServers`; the file also exports `launchBrowserApp()` (a launch of the spec's own, for a restart) |

Configure via option fixtures with `test.use()`:

```typescript
import { test, expect } from '../fixtures'

test.use({
  testProjectFiles: { 'notes.md': '# Notes\n\nSeed content.' },
  openFilePath: 'notes.md'
})

test('editor opens seed file', async ({ withOpenFile }) => {
  const content = await withOpenFile!.getContent()
  expect(content).toContain('Seed content')
})
```

### Wait helpers

Located in `e2e/utils/wait-helpers.ts`:

| Helper | Purpose |
|--------|---------|
| `waitForIpcComplete` | Race-safe IPC wait – uses `Promise.all` to observe a UI state change triggered by an async operation |

```typescript
import { waitForIpcComplete } from '../utils/wait-helpers'

await waitForIpcComplete({
  locator: byTestId(page, 'title-bar'),
  expectedState: 'visible',
  trigger: () => keyboard.save()
})
```

### Holding a tab's autosave

Autosave writes 2 s after the last keystroke. A test of what happens to an edit autosave has **not** written must not race it: on a slow computer the way to the step under test takes longer. `insertTextWithAutosaveHeld(page, text)` (`e2e/utils/autosave.ts`) inserts the text into the source tab in front and holds that tab's autosave in the page itself, in the same turn in which the tab shows as unsaved; it returns the panel id. `holdAutosave(page, panelId, false)` lets it go, with the full delay ahead. A held tab cannot be typed in; a project switch or close still saves it.

### Backward compatibility

The `e2e/utils/helpers.ts` adapter provides backward compatibility – existing tests using namespace helpers (e.g., `monaco.focus(page)`) continue to work. The adapter uses WeakMap-based caching to delegate calls to POM instances internally.

### Fixture dependency graph

```
Worker: userDataDir, homeDir
Test:   app → window → POM fixtures (keyboardHelper, terminalPage, monacoPage, ...)
        appWithProject → windowWithProject
        testProject → appWithTestProject → windowWithTestProject
                    → withSettings (side effect)
                                           → withOpenFile (provides MonacoPage)
```

### Fixture selection guide

| Scenario | Fixtures to use |
|----------|----------------|
| Basic app launch, no project | `app`, `window`, POM fixtures |
| Existing project directory | `appWithProject`, `windowWithProject` |
| Isolated temp project (default seed) | `testProject`, `appWithTestProject`, `windowWithTestProject` |
| Custom seed files | `test.use({ testProjectFiles: { ... } })` + above |
| Project settings | `test.use({ projectSettings: { ... } })` + `withSettings` |
| Open a file in editor | `test.use({ openFilePath: 'file.md' })` + `withOpenFile` |

> **Note**: `withOpenFile` uses `clickFileByName` (basename match). This works for flat projects with unique filenames. For nested projects with duplicate basenames, instantiate `ProjectTreePage` and use `clickFileInTree()` directly.

### Condition-based waits

Prefer condition-based waits over `waitForTimeout`:

| Instead of | Use |
|------------|-----|
| `waitForTimeout(1000)` after terminal init | `terminalPage.waitForPrompt()` |
| `waitForTimeout(500)` after command | `terminalPage.waitForOutput(expected)` |
| `waitForTimeout(N)` for element | Playwright auto-waiting (`toBeVisible()`, `toBeAttached()`) |

When a timeout is truly necessary (e.g., animation settling), annotate it with `// KNOWN_WAIT: <reason>`.

### Shared locator utilities

Located in `e2e/utils/locators.ts`:

```typescript
import { byTestId, byDynamicTestId, waitForTestId, waitForTestIdHidden } from '../utils/locators'

// Static testid
const btn = byTestId(page, 'activity-bar-btn-files')

// Dynamic testid (with path hash)
const node = byDynamicTestId(page, 'project-tree-node', filePath)

// Wait for visibility
await waitForTestId(page, 'terminal-instance')
await waitForTestIdHidden(page, 'dialog-overlay')
```

---

### The app tooltip

Located in `e2e/utils/appTooltip.ts` (#530). Toolbar buttons that opted into the app tooltip carry their text in `data-tip`, not a native `title`, and the bubble is one `.erf-tooltip--floating` element in `#portal-root` that carries `data-open` once placed. `appTooltip(page)` is the open bubble; `expectAppTooltipFor(page, trigger, text)` asserts a control uses it (its `data-tip`, no `title`, and the bubble's text) after the caller has focused or hovered it. Do not assert a `title` attribute on a control that moved to the app tooltip.

### Test-data isolation: user data, home and environment

Every fixture launch is isolated three ways (`e2e/fixtures/isolation.ts`):

- **`--user-data-dir`** isolates electron-store data (recent projects, project filter mode) and the renderer's `localStorage`.
- **A per-worker sandbox home (`homeDir` fixture).** `GlobalSettingsService`, `ApiKeyService` and `LoggingService` derive `~/.erfana/` from `os.homedir()`, and the Claude Code status reader uses `~/.claude`, so the app is launched with `HOME` / `USERPROFILE` (plus `APPDATA`, `LOCALAPPDATA` and the `XDG_*` folders) pointing inside `.e2e-temp/home-<worker>-*`. The developer's real home is never read or written, and two workers never share it. `LogTail` / `LogTrail` read the log under `appLogsDir(homeDir)` – pass the fixture's `homeDir`, never `os.homedir()`.
- **A minimal environment.** `buildAppEnv({ homeDir })` builds the app's environment from an allowlist (PATH, locale, display and Windows basics, plus `ERFANA_*`; no `ELECTRON_*`), not from `...process.env`, so runner secrets do not reach the app or the shells its terminal spawns. `OPENAI_API_KEY` is dropped from the runner in `playwright.config.ts` unless `ERFANA_E2E_TRANSCRIPTION=1`, and only the transcription spec passes it on (`buildAppEnv({ extra })`).
  - **To let one more variable through:** a name that every program needs goes in `scripts/lib/system-env.mjs`, which the manual test and [`ui-driver`](ui-driver.md) use too. A name that only one of them needs goes in the second argument that this program gives to `systemEnv`. Never let a whole prefix through that the project does not own, such as `LC_`: people carry tokens in such names. A change to the shared list needs a security review ([trust boundaries](../../CODE_REVIEW.md#trust-boundaries)).

Every launch – fixture or a spec's own `electron.launch` – also appends `E2E_CHROMIUM_ARGS` from the same file. On Windows it is `--disable-features=CalculateNativeWinOcclusion`: Chromium stops rendering a window that another one covers, and with two workers the app windows overlap, so the covered app froze mid-test (no frames, no ResizeObserver, no `requestAnimationFrame`). A new launch site must append it too ([known flakes](../windows/known-flakes.md)).

The home is per **worker**, so tests in one worker still share it; a spec that CHANGES a global setting and needs a clean slate per launch gives that launch its own home, as `settings-persistence.e2e.ts` does (`HOME` / `USERPROFILE` on top of `buildAppEnv()`).

**A failed test carries the app's logs.** The worker's home – and its logs – is deleted when the worker ends, so the launch fixtures (`app`, `appWithProject`, `appWithTestProject`) mark the end of `main.log` and `renderer.log` before the launch and, after the app has closed, attach what that launch appended as `app-main.log` and `app-renderer.log` when the test did not end as expected (`e2e/fixtures/failureLogs.ts`; each cut to its last 2,097,152 characters). They show in the list reporter's output, the HTML report and the Linux job's uploaded artifact. A spec's own `electron.launch` (including `launchBrowserApp` restarts) and the visual fixtures do not attach them.

**Reading the whole log of a CI failure.** The job log (`gh run view --job <job-id> --log`) prints only the start of each attachment. For the whole `app-main.log`, download the failing shard's report artifact: `gh run download <run-id> -n e2e-linux-report-shard-<N> -D <folder>`, where `<N>` is the shard in the job name (`shard N/20`); the artifacts are kept for 7 days. The logs are inside the HTML report, not separate files: open it with `npx playwright show-report <folder>/playwright-report` and pick the failed test. (The report keeps them base64-encoded in a zip inside `index.html`, the `playwrightReportBase64` element, if you need them without a browser.) Look for `warn` and `error` lines near the failure time: the `UnknownVizError` rows in the [flake ledger](flake-ledger.md) were found that way.

### OS keyboard focus: the focus lock

Only one window on the machine is the OS key window, and every test launches its own Erfana, whose `mainWindow.show()` activates the new app. With two workers each launch took the key window from the other worker's app, so a test whose subject is native focus – pick mode, key routing, focus moving into a page's `WebContentsView` – saw its page blur with its window and never get focus back (wrong pick banner, "main hears toolbar focus", a capture no longer held, a note ending after a few hundred ms). Playwright's focus emulation covers the DOM only; main hears the real `blur`.

`e2e/fixtures/osFocusLock.ts` is a machine-wide readers–writer lock on OS focus, held by the auto fixture `osFocusLock` for the whole test:

- **Shared** for every test by default, so tests that do not care about focus still run two at a time.
- **Exclusive** for a test that needs focus: `test.use({ needsOsFocus: true })` on a file or describe, or `{ tag: OS_FOCUS_TAG }` (`@os-focus`) on one test. No other e2e app runs while it holds the lease, and the `window`, `windowWithProject` and `windowWithTestProject` fixtures (and `launchBrowserApp({ needsOsFocus })`) make the window key and wait for `BrowserWindow.isFocused()` before the test starts; when the OS refuses – a locked screen, an inactive session, another application holding the front – the fixture fails saying so.
- **Writers win.** Once an exclusive request is queued no new shared lease is granted, so a focus test is not starved by a stream of short parallel tests.

Every launch fixture depends on `osFocusLock`, so the lease is taken before the app starts and released after it has closed. The lock lives in `os.tmpdir()/erfana-e2e-os-focus` (not `.e2e-temp`), because focus is per session: two checkouts running the suite at once contend too. Entries are files named after the worker's PID; a dead holder's entry, or a mutex a dead process left, is removed by the next process that looks, so a crashed worker cannot deadlock the run. Waiting has its own fixture timeout (`OS_FOCUS_LOCK_FIXTURE_TIMEOUT_MS`), so it does not eat the test's 60 s, and fails naming the holders. `e2e/os-focus-lock.e2e.ts` tests the lock itself.

The lock covers only tests built on the fixtures' `test`, so a spec that calls `electron.launch` itself imports `test` from `./fixtures/index` (not from `@playwright/test`) to be covered. A new test that reads native focus – `isFocused()`, a page's `focus` / `blur`, `bringAppToFront`, the built-in browser's routing state – needs the exclusive lease; one that only drives the DOM does not. Every spec that drives the built-in browser's pick, send or key routing through `PickFlow`, `PickDriver` or `BrowserSendUi` carries it file-wide (`browser-capture*.e2e.ts`, `browser-keys`, `browser-pick`, `browser-pick-frames`, `-freeze`, `-freeze-pause`, `-menu`, `-mode`, `-pointer`, `browser-send`, `-send-guard`, `-send-keys` and `browser-hostile-terminal`), `menu-layer.e2e.ts` (the layer rightly closes its menu when the window blurs, so another worker's launch closed it mid-test: 2 of 5 failed with two workers on one xvfb display, #530), plus the four HTML preview comment tests and the zoom test that call `bringAppToFront` (tag). The rule came from runs, not reading: under two workers each of those files failed on focus or on the first-click rule ("the focusing click picked nothing") and passed 81 of 81 with the lease held, alongside a shared file. The `visual` project's fixtures (`visualTest`) do not take the lock; they need no focus and run as their own command.

**In the Linux container every worker has its own X display** (#530). One window per X display holds the keyboard, so on one shared xvfb display every worker's launch took focus from the others – and the menu layer rightly closes its menu when its window loses focus. `e2e/docker/run-under-xvfb.sh` therefore starts one more Xvfb, with its own openbox and its pointer parked, for each worker after the first (the count comes from `--workers=N`, `--workers N` or `-j N`, else the config's 2), and passes the list as `ERFANA_E2E_DISPLAYS`. `playwright.config.ts`, which every worker loads first, points that worker's `DISPLAY` at its own display by `TEST_PARALLEL_INDEX` (`e2e/fixtures/workerDisplay.ts`) – so a spec's own `electron.launch` with `...process.env` lands there too – and the focus lock is then taken shared even for a `needsOsFocus` test: nothing can take its focus. The test still gets its window focused. CI runs the same script, so its shards get a display per worker as well. On macOS and Windows nothing changes.

### The system clipboard: the clipboard lease

There is one system clipboard per session – one X `CLIPBOARD` selection on the Linux job's single xvfb display – and every worker's app writes it. `test.describe.serial` orders one file's tests on one worker only, so two files' clipboard tests still ran side by side, and one worker's clear or copy landed between the other's export and its read-back (run 49550783008, [flake ledger](flake-ledger.md)). A test that writes or reads the system clipboard therefore holds the clipboard lease: `test.use({ needsClipboard: true })` on a file or describe, or `{ tag: CLIPBOARD_TAG }` (`@clipboard`) on one test. The auto fixture `clipboardLock` (`e2e/fixtures/clipboardLock.ts`) takes it before the app launches – the OS-focus lock's file lock in its own directory, `os.tmpdir()/erfana-e2e-clipboard`, exclusive only – and always before the OS-focus lock, so the two never wait on each other in a cycle. Tests without it take nothing. `e2e/clipboard-lock.e2e.ts` tests the lease and its wiring.

**The mouse pointer is input too.** Wherever the real pointer rests, the view under it gets real mouse events once the app is in front. Every launch opens its window at the same centred spot, so a pointer parked there gave every built-in browser test a hover it never sent: pick mode highlighted `html` "before the mouse reached the page" and a hover meant for `span#save-label` landed on `div.row` (seen 2026-11-03 on a 3440×1440 display with the pointer at 1509,741, deterministic once the screen was unlocked). The `window*` fixtures and `launchBrowserApp` therefore call `movePointerOffWindow`. On Linux with an X display it first moves the pointer itself, with `xdotool mousemove`, to a screen corner outside the window: real clicks there (xdotool) leave the pointer near the screen centre, which a large window covers from every corner, and the window-move fallback then put part of the window off screen, so a test that checks the window is on a display failed with "off every display". Otherwise, or when no corner is free, it moves the window – position only, never size – to a work-area corner that does not contain the pointer, or partly off screen beside it on a small screen. For a test holding the exclusive lease it is required and fails, asking you to park the pointer at a screen corner, when nothing avoids it; for the rest it is best effort. Moving the mouse over the test window while the suite runs still disturbs it.

**A locked screen fails every exclusive test at once,** in the fixture, with `the OS would not make Erfana the key window` – no window is key on a locked screen. Run the suite on an unlocked, awake screen – on macOS in the VM by default ([macOS in a virtual machine](#macos-in-a-virtual-machine-tart)). The fixture does not read the lock state; to check it by hand on macOS, `ioreg -n Root -d1 | grep CGSSessionScreenIsLocked` prints a line only while the screen is locked.

Teardown (#134): the `app` fixtures wait for the Electron process to exit (`closeAppAndWait`) before the dependent temp folders go, and folders are removed with `removeDirWithRetry` (`fs.rm` with `maxRetries` / `retryDelay`), which covers Windows keeping handles open for a moment. Specs that still call `electron.launch` themselves with `...process.env` have not moved to the allowlist yet.

### Reading editor content: `getContent()` vs `visibleText()`

`MonacoPage.getContent()` reads the whole document from the Monaco **model**
of the editor its locator resolves, through the app's e2e test hook
(`window.__erfanaTest.editorValue(container)`, registered in
`CodeEditor` by `registerTestEditor`). Like the terminal hook it is
installed only for an unpackaged app launched with `ERFANA_E2E_TEST_HOOKS=1`,
which `buildAppEnv()` sets for every fixture launch. It does not touch focus,
selection or the clipboard. It used to select all, copy and read the
clipboard, which is machine-wide and could return the PREVIOUS copy, so an
assertion could pass against a stale buffer (lens review finding 37). It throws
while no editor has mounted in the container, so pair it with `expect.poll`
when the content is still changing.

`MonacoPage.visibleText()` reads Monaco's own `.view-lines` DOM – what the user
sees. The trade-off is virtualization: only lines near the viewport are in the
DOM, so it fits a phrase in a short fixture, not a whole long document. Pair it
with `expect.poll`, since `waitForReady()` only proves the editor is attached
and Monaco paints its lines a frame or two later.

### Script calls into a page: bounded `executeJavaScript`

`webContents.executeJavaScript` and `WebFrameMain.executeJavaScript` have no
timeout, and neither has `ElectronApplication.evaluate`. A call whose document
is replaced under it (a link just followed, a frame navigating, a view being
evicted) can stay pending forever and stall the caller's poll past its own
deadline (#255). So every such call goes through `e2e/utils/bounded-exec.ts`:
`await installBoundedExec(app)` first (once per app, idempotent), then, inside
the `app.evaluate` callback,
`(globalThis as unknown as BoundedExecGlobal).__erfanaE2eExec(target, code, capMs, label)`.
A call that misses its cap rejects with a `BoundedExecTimeout`
(`<label>: executeJavaScript did not settle within <n> ms`); every other
rejection is re-raised as an `Error` prefixed with the label. Reads
(`EXEC_READ_CAP_MS`) tolerate only the timeout and a target that was destroyed
or disposed under them (`__erfanaE2eTolerable`): they report "nothing yet" and
the caller polls again. A script error (Electron reports a `webContents` one as
`Script failed to execute …`, a frame one as the bare error text) is rethrown
and fails the test. The read helpers remember the last failure they tolerated,
and `HtmlPreviewPage.withReadError(poll)` adds it to a failing poll's message.
Actions (`EXEC_ACTION_CAP_MS`) catch nothing. A click that navigates its own
frame is queued in the page (`clickInFrame`), so the call answers before the
document goes; `true` then means only "queued", and the test must assert an
effect of the click.

A direct `executeJavaScript` call anywhere under `e2e/` other than that file is
a lint error (`no-restricted-syntax` in `eslint.config.mjs`). The rule bans the
reference, not just the call, so an alias, `.call` / `.bind` and a destructure
are caught too. The one other
copy is the bench driver `e2e/fixtures/terminalHiddenFloodDriver.cjs`, which
runs outside Playwright and bounds its own calls.

### Main-process test hooks and the test clock

Some tests need to reach into the main process – for example, to move time
forward instead of waiting 500 ms for a guard to expire. Those hooks live in
`src/main/testHooks/` and are locked twice:

- **Build time** – they are compiled in only by `npm run build:e2e`
  (`electron-vite build --mode e2e`), which sets `__ERFANA_TEST_HOOKS__` to
  `true`. `npm run test:e2e -- --show` (and `npm run test:e2e:headed`) build this way, and so do the Docker and VM runs. Every
  other build sets the flag to `false`, so the hooks are dropped from the
  bundle entirely.
- **Run time** – an unpackaged app launched with `ERFANA_E2E_TEST_HOOKS=1`,
  which `buildAppEnv()` sets for every fixture launch.

A test reads them through `app.evaluate` on `globalThis.__erfanaTestHooks` –
never through IPC, so a web page cannot reach them even in a test build:

```typescript
await app.evaluate(async () => {
  await (globalThis as any).__erfanaTestHooks.clock.advance(500)
})
```

**Every hook call is async and runs off the inspector interrupt (#547).**
`app.evaluate` reaches main through the Node inspector, which runs the callback
as a V8 interrupt – in the middle of whatever JavaScript main was running,
possibly inside Node's own timer loop. App code that sets or clears a timer
there (moving `mainClock`, a click that starts an input guard) can clear the
very timer Node is about to fire; Node then throws
`timer._onTimeout is not a function` and main freezes behind Electron's error
dialog. So the registry (`src/main/testHooks/index.ts`) installs each hook
through `offInterrupt` (`src/main/testHooks/offInterrupt.ts`): every method
returns a promise at once and runs the hook body after a `setImmediate`, on a
clean turn of the event loop. That is the one place hooks are deferred – a
hook module does not defer itself. Two consequences for tests:

- Read every hook result with `await`, even from a hook that is synchronous in
  its module (`(await hooks.browser.tabs()).find(…)`, not
  `hooks.browser.tabs().find(…)`).
- An `app.evaluate` callback that does not go through a hook but **itself**
  calls an Electron API that synchronously runs app code in main –
  `webContents.sendInputEvent` (`before-input-event`), `BrowserWindow`
  `close()` / `destroy()` / `setSize()` / `setContentSize()` / `focus()`,
  `app.quit()`, `new BrowserWindow(…)`, `loadURL`, a menu item's `click()` –
  starts with the same step, before anything else:

  ```typescript
  await app.evaluate(async ({ BrowserWindow }) => {
    await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
    BrowserWindow.getAllWindows()[0]?.close()
  })
  ```

  Reads (`getURL()`, `getBounds()`, `isFocused()`, `clipboard.readText()`),
  replacing a function or handler (`dialog.showSaveDialog = …`,
  `ipcMain.handle`), and anything after the callback's first `await` do not
  need it: none of them runs app code inside the interrupted turn.

`npm run check:no-test-hooks` proves a build is clean: it searches `out/` (or
any folder or `app.asar` you name) for the sentinel string every hook module
carries, `ERFANA_BROWSER_TEST_HOOK_SENTINEL`, and fails if it finds it. Run it
after a normal `npx electron-vite build`; it fails, as it should, after
`npm run build:e2e`.

**The clock.** Code that measures time takes a `Clock` from
`src/shared/clock.ts` instead of calling `Date.now()` and `setTimeout`
directly. Main-process code uses `mainClock` (`src/main/utils/mainClock.ts`),
which is the real clock in production. In an e2e build the hooks replace it at
start-up with an offset clock: real time plus whatever the test has added with
`clock.advance(ms)`, which fires every timer that falls due. Unit tests use
`createManualClock()`, where time moves only when the test calls `advance(ms)`.
A timer due at exactly `t` fires when time reaches `t`, never before – so a
500 ms timer has not fired after `advance(499)` and has after `advance(500)`.
For a step that must land **inside** a short window – an answer within the
500 ms input guard – stop the clock first: after `clock.hold()` real time no
longer counts and only `advance(ms)` moves main's time, so a slow computer
cannot use the window up. `clock.release()` lets real time count again, the
time held included. Hold before the window opens, and release before waiting
for anything that needs main's timers.
Renderer clocks do not follow main's yet; `advance` is async so that can be
added without changing the tests that call it.

## Test structure

### Basic test template

```typescript
import { test, expect, _electron as electron } from '@playwright/test'
import path from 'path'
import { appWindow } from './fixtures/appWindow'

test.describe('Erfana E2E', () => {
  test('should launch app and show activity bar', async () => {
    // Launch Electron app
    const app = await electron.launch({
      args: [path.join(__dirname, '..')],
    })

    // The app's own window. Not firstWindow(): Playwright lists every webContents as a
    // window, and where the menu layer runs its two views can be reported first (#530).
    const window = await appWindow(app)

    // Wait for app to be ready
    await window.waitForLoadState('domcontentloaded')

    // Test: Activity bar should be visible
    const activityBar = window.locator('[data-testid="activity-bar"]')
    await expect(activityBar).toBeVisible()

    // Cleanup
    await app.close()
  })
})
```

### Test with project loaded

The main process does not read a project path from argv, so open the project over IPC – which is what the `appWithTestProject` / `windowWithTestProject` fixtures do for you:

```typescript
import { test, expect } from '../fixtures'

test('should open project and display files', async ({ windowWithTestProject: window }) => {
  // Wait for project tree to populate
  const projectTree = window.locator('[data-testid="project-tree"]')
  await expect(projectTree).toBeVisible()

  // Verify files are shown (not empty state)
  const emptyState = window.locator('[data-testid="project-tree-empty"]')
  await expect(emptyState).not.toBeVisible()
})
```

Outside the fixtures, call `window.api.file.openProjectByPath({ projectPath })` from `page.evaluate`, as `openProject()` in `e2e/utils/helpers.ts` does.

### Test fixture pattern

For reusable app setup, create a fixture:

```typescript
// e2e/fixtures/index.ts
import { test as base, _electron as electron, ElectronApplication, Page } from '@playwright/test'
import path from 'path'
import { appWindow } from './appWindow'

type TestFixtures = {
  app: ElectronApplication
  window: Page
}

export const test = base.extend<TestFixtures>({
  app: async ({}, use) => {
    const app = await electron.launch({
      args: [path.join(__dirname, '..')],
    })
    await use(app)
    await app.close()
  },

  window: async ({ app }, use) => {
    const window = await appWindow(app)
    await window.waitForLoadState('domcontentloaded')
    await use(window)
  },
})

export { expect } from '@playwright/test'
```

Usage:

```typescript
// e2e/activity-bar.e2e.ts
import { test, expect } from './fixtures'

test('activity bar buttons work', async ({ window }) => {
  // Click files button
  await window.locator('[data-testid="activity-bar-btn-files"]').click()

  // Verify project tree is visible
  const projectTree = window.locator('[data-testid="project-tree"]')
  await expect(projectTree).toBeVisible()
})
```

---

## Environment setup

### API key configuration

Some E2E tests require external API credentials:

1. Create `.env` file in project root with your API keys:
   ```bash
   OPENAI_API_KEY=your-key-here
   ```

2. See `.env.example` for all available environment variables

3. Tests requiring API keys will skip gracefully if the variable is not set

### Erfana-specific environment variables

These variables (mostly `ERFANA_E2E_*`) change behaviour for tests. Most are read by the app, so they belong in the environment of the launched Electron process (`ERFANA_E2E_FORCE_CRASH`, `ERFANA_E2E_FAST_SHELL`, `ERFANA_E2E_BROWSER_SEAM`, and `ERFANA_E2E_TEST_HOOKS`, which `buildAppEnv()` sets for every fixture launch); `ERFANA_E2E_TRANSCRIPTION` and `ERFANA_E2E_BENCH` are Playwright project gates read by `playwright.config.ts`, `ERFANA_E2E_SHARD` is read by the Linux run's scripts and `playwright.config.ts`, `ERFANA_E2E_MENU_LAYER` is read by the fixtures (`buildAppEnv()`), and `ERFANA_E2E_LINUX_CONTAINER` is set by `scripts/e2e-linux.sh` and read only by tests:

| Variable | Effect |
|----------|--------|
| `ERFANA_E2E_FORCE_CRASH=1` | Launcher-only crash injection for `root-error-boundary.e2e.ts`: main appends `--erfana-force-crash` to `webPreferences.additionalArguments`, the preload re-exposes it as `window.__ERFANA_FORCE_CRASH__`, and `ForcedCrash` in `App.tsx` throws during render. Gated on `!app.isPackaged`, so packaged builds ignore it; the renderer can never set it |
| `ERFANA_E2E_BROWSER_SEAM=1` | #124: in an unpackaged build only, a function at `globalThis.__erfanaE2eBrowserLaunch` in the main process replaces the real browser launch and receives `{ via, appPath, filePath }` (`browserLauncher.ts`; `app.isPackaged` is checked first). `html-preview-open-in-browser.e2e.ts` sets the variable in `test.beforeAll` (the fixtures' `buildAppEnv()` passes every `ERFANA_*` variable through to the app) and restores the worker's value in `test.afterAll`; each test then arms a recording seam (`armBrowserSeam`), which refuses to arm unless the variable really reached an unpackaged app, and stubs the default-browser lookup, so no test ever starts a browser |
| `ERFANA_E2E_FAST_SHELL=1` | POSIX only: the PTY bootstrap execs `/bin/sh -i` instead of `exec -l "$SHELL" -i`, skipping user rc files so terminal specs start in tens of milliseconds rather than seconds |
| `ERFANA_E2E_TRANSCRIPTION=1` | Enables the `transcription` Playwright project (real, paid OpenAI calls; also needs `OPENAI_API_KEY`). Without it the project matches nothing and the `capability-summary` reporter prints a `SKIPPED CAPABILITIES` line |
| `ERFANA_E2E_TEST_HOOKS=1` | In an unpackaged build only, installs the e2e test hooks – `window.__erfanaTest` (terminal screen, editor value) and main's `globalThis.__erfanaE2eComments`, plus main's `globalThis.__erfanaTestHooks` in an e2e-mode build ([Main-process test hooks and the test clock](#main-process-test-hooks-and-the-test-clock)). Set by `buildAppEnv()` for every fixture launch |
| `ERFANA_E2E_COMMIT` | Set by `scripts/e2e-macos-vm.sh` and `scripts/e2e-windows-vm.ps1`: the commit under test, for the timing records. The VMs have no git data |
| `ERFANA_E2E_BENCH=1` | Enables the `bench` Playwright project (`*.bench.ts`); without it the project matches nothing. `scripts/e2e-linux.sh` forwards it (and `ERFANA_BENCH_LABEL`) into the container: `ERFANA_E2E_BENCH=1 npm run test:e2e:linux -- --project=bench e2e/browser-pick-highlight.bench.ts` |
| `ERFANA_MENU_LAYER=0` / `1` | Not test-only: turns the menu layer (#530) off or on whatever the platform default (on for macOS and Linux, off for Windows; `menuLayerSupport.ts`). The e2e fixtures launch with `0` by default (`buildAppEnv`), so the specs drive the DOM menu over the page's still; `e2e/menu-layer.e2e.ts` turns it on with `test.use({ appEnv: { ERFANA_MENU_LAYER: '1' } })`, and `ERFANA_MENU_LAYER=1 npm run test:e2e -- --show` runs the whole suite with it (technical debt 75) |
| `ERFANA_E2E_MENU_LAYER=1` | The fixtures' default for `ERFANA_MENU_LAYER` (`defaultMenuLayer` in `e2e/fixtures/isolation.ts`): `1` launches every app with the menu layer on wherever neither the environment's `ERFANA_MENU_LAYER` nor a spec's `appEnv` chooses; unset or `0` keeps it off; any other value fails the launch. Unlike `ERFANA_MENU_LAYER`, the runner scripts forward it (`scripts/e2e-linux.sh` into the container, the macOS and Windows VM scripts into their VM), so the layer path – what macOS and Linux users get – runs headless: `ERFANA_E2E_MENU_LAYER=1 npm run test:e2e:linux -- --project=electron e2e/browser-*.e2e.ts` |
| `ERFANA_E2E_SHARD=i/n` | Linux Docker run only: `scripts/e2e-linux.sh` checks the `i/n` form and forwards it, `e2e/docker/run-suite.sh` turns it into Playwright's `--shard=i/n`, and `playwright.config.ts` adds the blob reporter for `playwright merge-reports`. `e2e-linux.yml` sets it to `1/6` … `6/6` ([Sharded runs](#headless-on-linux-in-docker)) |
| `ERFANA_E2E_LINUX_WORKERS=N` | Linux Docker run only, local: the worker count `scripts/e2e-linux.sh` passes as `--workers=N`. Unset: 3 on a Docker machine with 8 or more CPUs, else the config's 2. Ignored when `CI` is set or the arguments name `--workers` / `-j` ([Headless on Linux](#headless-on-linux-in-docker)) |
| `ERFANA_E2E_WINDOWS_VM_WORKERS=N` | Windows VM run only: `scripts/e2e-windows-vm.ps1` passes `--workers=N`; unset keeps the config's 2. Ignored with `CI` set or `--workers` / `-j` in the arguments ([e2e-windows-vm.md § Risks](./e2e-windows-vm.md#risks)) |
| `ERFANA_E2E_WIN_VM=<name>` | Windows VM scripts only: the Hyper-V VM to use (default `erfana-e2e`; [e2e-windows-vm.md](./e2e-windows-vm.md)) |

`ERFANA_TEST_BUILD=true` is a *build*-time variable, not a test-time one – see [Test build vs production build](#test-build-vs-production-build) above. Canonical table: [Testing overview § E2E environment variables](./README.md#e2eui-playwright-electron).

### Test files

`e2e/` holds 176 specs (`ls e2e/*.e2e.ts | wc -l`, counted 2026-12-26). This list describes a part of them. The five `*.bench.ts` files beside them belong to the `bench` project (see the table above) and are not listed here:

- `app-launch.e2e.ts` – Application launch, activity bar, welcome panel visibility
- `file-operations.e2e.ts` – Project tree file management: New File / New Folder from the toolbar, Rename and Delete from the row context menu, Copy + Paste, and the cancel path of each. Every assertion is made twice — against the tree AND against the filesystem — because a tree that disagrees with disk is the failure this file exists to catch. Two named behaviours are pinned rather than assumed: `createFile` appends `.md` when the typed name has no markdown extension, and it refuses to overwrite an existing file (the test asserts the existing bytes survive)
- `tab-lifecycle.e2e.ts` – Editor tabs: open / reuse / switch, the per-panel dirty dot, and the unsaved-changes gate in front of **every** close path (close button, ⌘W, Close Others, Close All). Each "closed a dirty tab" case asserts on disk as well as on screen. Carries the regression guard for the multi-panel keyboard bug — dockview keeps every opened panel mounted, so one ⌘W used to be handled once per open tab and closed them all
- `editor-save.e2e.ts` – Autosave reaching real disk, manual save (⌘S) writing only the ACTIVE file, and the file-changed-on-disk conflict: banner, "Reload from Disk", "Keep My Version", and the absence of a conflict for the app's own save. The reload case also asserts `RootErrorBoundary` is absent — that button used to crash the renderer
- `markdown-toolbar.e2e.ts` – A Markdown file opens as a **preview**, with no Monaco and no formatting buttons; **Open as source** and **Open preview** go between two tabs, never a third; typed text reaches the preview. Then the wrap/heading/list formatting commands against the real editor, and the document statistics footer including selection stats
- `source-code-tab.e2e.ts` – The source code tab: a code file opens in it, saves by itself and has no formatting buttons and no **Open preview**; the tab is as wide as the name and an edit does not widen it; **Wrap lines**; a Markdown file goes from the tree menu to its source, its preview and back in two tabs; an SVG and an HTML preview show a change saved in their source; and for one Markdown file typing reaches the preview, a comment reaches the source, and later typing keeps the comment
- `reading-width-font-and-recents.e2e.ts` – Checks that need a real layout: the **Full width** button widens one Markdown preview while the setting decides how a new tab starts; a larger terminal font size in Settings changes the running terminal (asked with `stty`, skipped on Windows); the Home tab shows more recent projects in a taller window
- `file-menu-project.e2e.ts` – **File > Change project** in the real application menu opens another project, and after the project is closed the item is **Open project**
- `search-bar.e2e.ts` – Find in document: opening via ⌘F (capture phase, so Monaco's own widget never wins) and via the toolbar, match counting, next/prev with wrap-around, the case-sensitivity toggle changing the total, closing, and the query resetting when a different file is opened. Covers both the Monaco and the rendered-preview providers
- `settings-persistence.e2e.ts` – Settings overlay sections and control dependencies, plus four settings asserted across a genuine restart (the app is launched twice against one user-data dir). Owns its launches, and gives each one an isolated `HOME` — see the isolation note below
- `workspace-layout.e2e.ts` – The workspace shell: activity-bar toggles, ⌘B / ⌘J panel shortcuts (and ⌘J being inert with no project), the markdown-only tree filter, the recent-projects list and its remove button, and four empty states

- `third-party-components.e2e.ts` – Monaco editor, xterm.js terminal, Mermaid diagrams
- `directory-watcher.e2e.ts` – Directory watcher pipeline verification
- `audio-transcription.e2e.ts` – Full audio import transcription lifecycle (real OpenAI API; `transcription` project, gated by `ERFANA_E2E_TRANSCRIPTION=1` + `OPENAI_API_KEY`)
- `context-menu-explain.e2e.ts` – Context-menu Explain prompt flow end-to-end in both preview and editor contexts (right-click → Explain → terminal opens)
- `document-import.e2e.ts` – Full LiteParse document-import UI lifecycle: file dialog stub → DocumentImportDialog options → conversion → result on disk
- `welcome-open-toolbar-import.e2e.ts` – Welcome-screen Open/Change Project button (label toggle, real `file:openProject` IPC with the native dialog stubbed) plus the Project Tree toolbar Import button
- `fixture-smoke.e2e.ts` – Smoke tests for the composed Playwright fixtures (`testProject`, `withSettings`, `appWithTestProject`, `windowWithTestProject`, `withOpenFile`)
- `settings-logs.e2e.ts` – Settings overlay "Logs folder" section: path display and the "Open" reveal button
- `git-status.e2e.ts` – Project Tree git decorations: file letter-badges, folder dots, priority bubbling (wiring smoke; the cross-platform separator guard is the `gitStatus.logic.test.ts` unit suite)
- `git-status-on-edit.e2e.ts` – Badge refresh after an in-editor autosave with no manual refresh (keystroke → autosave → chokidar `change` → IPC → store → repaint)
- `terminal-expand.e2e.ts` – Terminal maximize over the editor area (Cmd/Ctrl+Shift+M and header button); covers the AppDockLayout splitview manipulation that has no unit test (dockview is not mocked)
- `terminal-resize.e2e.ts` – Regression guard for the editor/terminal sash drag — simulates a real mouse drag and asserts the editor area actually shrinks (would fail on v0.10.0 unfixed; see [CHANGELOG § 0.10.1](../CHANGELOG.md#0101))
- `dockview-resize.e2e.ts` – Regression guard that dockview drag-to-resize still works after the #211 CSS audit (AC #7)
- `user-select.e2e.ts` – Organic selection coverage for #211 on two surfaces (markdown preview, settings overlay); cross-cutting policy coverage lives in `userSelect.audit.test.ts`
- `camera-mirror.e2e.ts` – Camera preview mirroring default + per-camera toggle, 16:9 `object-fit: contain` framing, native Enter-to-capture (#42), against Chromium's fake capture device
- `root-error-boundary.e2e.ts` – #60: a launcher-injected renderer crash must show the recovery screen (details toggle, Copy / Open logs / Restart), not a blank window, plus a negative case for the flag being unset
- `preview-refresh.e2e.ts` – #70: an open image tab repaints after an in-place rewrite **and** after an atomic replace (`> tmp && mv tmp target`), the "Reloaded from disk" status appears and self-clears, zoom survives a same-size rewrite and resets to fit when the size changes, a delete shows the banner while keeping the last image (with **Reload** recovering), and a `MutationObserver` proves the `<img>` is never unmounted and `src` never blanks. Freshness is asserted on the decoded `data-marker`, not on the `src` attribute alone
- `preview-refresh-terminal.e2e.ts` – #70: clicking an image path in a terminal opens the image viewer, not Monaco. Split out because it needs its own launch environment (`ERFANA_E2E_FAST_SHELL`) and because clicking an xterm link is a geometry problem — the WebGL renderer paints to canvas, so the cell grid is reconstructed from xterm's IME helper textarea and the click is retried across the printed rows (the link provider validates the path over IPC, so the first click can land before the link exists)
- `image-export.e2e.ts` – #73: the BYTES half of PNG / PDF / clipboard export from the image viewer. The only automated coverage of real pixel output —
  all eight extensions exported to PNG, an SVG rasterized at 2x its viewBox, an animated GIF's first frame (asserted on the exported pixel, not just the
  toast), a multi-size ICO's largest entry, single-page PDF geometry checked with the runtime gate's own `verifyPdfGeometry` and tolerance, and alpha
  preserved on PNG but flattened to white on the clipboard. Fixtures are generated at test time from `e2e/fixtures/images/generateImageFixtures.ts` (no
  binary file is committed); the native save dialog is stubbed with `stubDialog`, and the clipboard is read back through the main process, never
  `navigator.clipboard`
- `image-export.behaviour.e2e.ts` – #73: the BEHAVIOUR half of the same feature, split off so both files stay under the 500-line cap. An export is a
  conversion of the file and not a screenshot of the panel (zoom changes nothing; a rewrite between two exports changes everything), all three actions
  run from the full-screen overlay with the result shown in the toast drawn above the overlay, and a cancelled save dialog writes nothing and says nothing. Shares the helpers and the fixture generator with the spec above; each file
  composes its own `exportDir`, so the two can run in parallel
- `image-export.matrix.e2e.ts` – #73: the PDF and clipboard columns of acceptance criterion 1's 3 x 8 grid, pinned per format from the PANEL toolbar (the
  PNG column lives in `image-export.e2e.ts`). Rows are derived from `FORMAT_ROWS` in `e2e/utils/image-export-helpers.ts`, so a ninth supported format
  cannot be added to the fixture table and silently skipped, and the row list itself is asserted. Each clipboard row clears the board main-side first, so
  `empty: false` is evidence this export wrote something (two fixtures deliberately share a pixel size). Also carries the `PDF page-size grid regression`
  case — see the note below
- `image-export.overlay-matrix.e2e.ts` – #73: the same 3 x 8 grid run from the FULL-SCREEN OVERLAY, which AC 1 names as a first-class surface. Asserts
  through overlay-scoped locators and reads the toast drawn above the overlay, including the per-format
  qualifier (GIF frame, ICO size, SVG 2x)
- `image-viewer-narrow.e2e.ts` – #73: the toolbar's narrow-width contract measured in a real Chromium layout, which
  `ImageViewerPanel.toolbarOverflow.test.ts` can only pin as stylesheet text. All eight controls stay hit-testable at a 300 px panel, and Tab scrolls the
  rightmost control into view by scrolling the TOOLBAR — asserting the panel container's `scrollLeft` stays 0 is what distinguishes the fix from the old
  behaviour, where Chromium scrolled the hidden `.container` instead and the rest of the row left the screen
- `html-preview-corpus.e2e.ts` – #74: seeds each fixture under `e2e/fixtures/html-preview-corpus/` into an isolated project and asserts its machine sentinel
  against the REAL native `WebContentsView`, read main-side via `app.evaluate`, not a DOM stand-in. Covers script execution, a runaway loop that must not
  freeze the host, multi-file relative CSS / JS / image resolution, a page that renders while its load diagnostics are badged, an unapproved remote
  subresource being blocked (and then approved from the permission band), and the view being sized on open with no tab switch to prod it
- `html-preview-links.e2e.ts` – sd-074b: link routing inside a previewed page, plus two previews running at once. Synthesised clicks (`clickInPreview`) are
  untrusted, so they drive the `will-navigate` fallback — plain link, `javascript:` link, a path escaping the project, a same-page anchor. The external-link
  case needs `clickTrusted` (a real `webContents.sendInputEvent` gesture, the only thing that may reach the OS browser) and asserts the consent dialog's
  Cancel is logged as the outcome
- `html-preview-perf.e2e.ts` – sd-074b AC24: the save-to-visible-change budget. The clock starts at the `fs.writeFile` that changes a stylesheet and stops
  when the running page's computed background reflects it — 20 samples, P95 under 300 ms, measured with one preview open and again with the live-view budget
  saturated. Local gate only (shared CI runners flake on perf floors)
- `html-preview-approval.e2e.ts` – #111: the whole approval chain end to end against a real server on an ephemeral loopback port. In order: nothing reaches
  the socket before approval, the permission band names the whole origin, Allow → Confirm makes the blocked script actually run inside the page, the server
  records the request, and the grant lands in the project file under `origins`. Uses the `localServer` fixture
- `html-preview-eviction.e2e.ts` – sd-074b D5: the `PREVIEW.MAX_LIVE_VIEWS` live-view budget. Opening one preview more than the budget tears the least
  recently active one down to its still frame and marks it `suspended`; clicking that tab wakes it again. Both halves are asserted against the real
  `erfana-preview://` web contents, because the wake half was seen not to happen on Windows
- `html-preview-bounds.e2e.ts` – #124 part 1: the native page stays on its placeholder. Each test moves the layout one way (squeezing the editor, a tree-splitter slide, the terminal expanded over the editor, a second window's zoom, window resizes and maximize, the find bar, the permission band's list), waits for two reads 100 ms apart to agree, and checks the view's rectangle against the placeholder's, scaled by the host zoom and inset by the find bar. The four symptoms it first reproduced (C1 ×2, C2, C3) ran as `test.fail` until fixed and are now plain regression checks; drop-reason lines are attached per test. Helpers in `html-preview-bounds.harness.ts`
- `html-preview-drag-freeze.e2e.ts` – #124 part 1 §1.5: during a splitter drag the page is hidden until main confirms, moves are held until then, and the page returns after the release; it is never drawn over the toolbar, the tree or the terminal. A window-edge drag is unit-tested (`setSize` fires no `will-resize`), and the page swallowing the `pointerup` stays manual
- `html-preview-frames.e2e.ts` – #124 part 2, on the `frames/` corpus: same-project `src` and `srcdoc` frames run script, CSS and images sealed from their parent, and saving what a frame uses reloads the preview; a host blocked inside a frame reaches the permission band; refused frames are listed on the badge with the layer that wrote each entry (`writerOf`); the depth and count caps, `srcdoc` frames past them shown and listed; a link inside a frame changes only the frame. The symlink `escape.html`, `node_modules/`, `.hidden/` and a `.gitignore` are made in setup, never committed; the expected label for `escape.html` is platform-aware
- `html-preview-open-in-browser.e2e.ts` – #124 part 4: the tree item (second, after "Open as source", then a separator) and the toolbar button hand the file's REAL path to the launch seam; after a same-tab move the button sends the page the tab shows now; `aria-disabled`, never `disabled`, while busy; the fallback's info notice and the failed launch's error toast. Expected paths go through `realpath` (macOS temp folders resolve `/var` → `/private/var`)
- `html-preview-same-tab.e2e.ts` – #124 part 3, on `design-set/`: the link table with the link mode on and off (a plain link follows the mode; `_blank`, Cmd/Ctrl-click and middle-click always open a new tab), mode inheritance, and a moved tab's title, tooltip, close label, `#section`, badge, watcher reloads, Find, PDF name and zoom all following the new page
- `html-preview-same-tab.history.e2e.ts` – #124 part 3 (split from the spec above): one file per tab (a move closes the other tabs showing the page, asking first for an unsaved editor), Back and Forward from the button and from the keys in the page and in the toolbar, a deleted page dropped from history, the failed banner a move caused, and what a page may do to history on its own – a step with no input behind it replaces the current entry, one click buys one entry, `pushState` to another page throws. `extra/page-N.html` and the over-budget `design-set/huge.html` (refused with 413) are made in setup
- `html-preview-keyboard-focus.e2e.ts` – #124 (QG-8 U1, QG-11a H1): Enter on the placeholder gives the page native keyboard focus and Tab reaches its field; Escape in the page hands native focus back to the host window and DOM focus to the band chip. The first test reads native focus main-side, so it needs Erfana to be the OS key window – run it on an unlocked screen; on a locked screen or inactive session it fails in `bringAppToFront`, naming that cause. The second needs no OS focus: it records that the host was told to take focus before Escape was forwarded. Helpers in `html-preview.focus.ts`
- `html-preview-comments-instrument.e2e.ts` – HTML Preview comments P3: a page already carrying comment blocks is served as an instrumented copy, the e2e hook names each block's element token, the file on disk does not change, and in comment mode a trusted click sends a pick carrying exactly that token. Also the real-app check that a document load reaches `protocol.handle` without `user-agent`
- `html-preview-comments-preload.e2e.ts` – HTML Preview comments P4 (ADR 0005): the preload strips every `data-erfana-el` token before any page script can see one, a token a custom element copies is voided, a pre-seeded block gets a pin (checked in the view's pixels, since the overlay lives in a closed shadow root), and a page CSP does not reach the preload
- `html-preview-comments-service.e2e.ts` – HTML Preview comments P5: real main, no stub – save, reload and scroll restore through the real `window.api.previewComments` bridge; no log file holds comment text, an author or the project path (SEC-20); a page cannot `pushState` to another path (SEC-09); a new comment from a pin
- `html-preview-comments.e2e.ts` – HTML Preview comments P6: the reviewer's path through the real UI – comment mode, right-click, Add comment, the first-comment identity step, Save – then the pin on the element and exactly one block inserted before it on disk; plus the keyboard route through the drawer and the comment window (E-018)
- `html-preview-comments.frames.e2e.ts` – HTML Preview comments on script-built pages and frames: the JS slide deck (E-005), a comment inside a same-project frame written into that frame's file (E-006), one file in two previews (E-017) and a Vue-style server-rendered page (E-025)
- `html-preview-comments.perf.e2e.ts` – HTML Preview comments performance records (F-001 – F-003), printed as `HPC-PERF {…}` lines; only F-001, save to pin visible, is gated (P95 < 1,000 ms on macOS and Linux, record only on the emulated Windows host)
- `html-preview-comments.safety.e2e.ts` – HTML Preview comments file safety and hostile pages: an agent editing the file while the window is open, damaged and conflicted blocks under "Needs attention", the still frame behind the menu, "Element not found" with the block kept, 200 comments on one page and the folded-section case
- `html-preview-comments.selection.e2e.ts` – HTML Preview comments on selected words (OD-01, C-16): in comment mode a drag selects and Enter on the Comment button opens the window on the words; outside comment mode, on a page that already has a comment, "Comment on selection" from the right-click menu writes a block whose anchor carries `sel`
- `markdown-preview-comments.e2e.ts` – Markdown Preview comments, end to end: the round trip on disk (comment, reply, resolve, re-open, delete, file back byte for byte), keyboard-only use, the comment tools only in the preview tab, and none with the setting off, pausing on unsaved edits, comments on selected words, the drawer's filter and sort, and the shared overlay rule for icons and underlines
- `markdown-comments.timing.e2e.ts` – Markdown Preview comments large-file timing: about 1 MB with 200 comments, 20 samples, `MD-TIMING {…}` lines; pins P50 and P95 ≤ 500 ms on macOS and Linux; save P50 and P95 ≤ 1,000 ms on macOS, and on Linux P50 ≤ 3,500 ms and P95 ≤ 4,000 ms (#467); record only on Windows
- `context-menu-keyboard.e2e.ts` – #90: context menus work from the keyboard. Shift+F10 on a tree row opens its menu with focus on the first item; the arrows move with wrap, Home / End jump, typing jumps to an item, and Escape closes it and returns focus to the row. On a dock tab, Tab closes the menu and returns focus to the tab
- `deleted-folder-tabs.e2e.ts` – #252: a tab whose file vanishes where the project watcher cannot see it (inside the ignored `dist/`) is marked deleted, and a file brought back by a save (Cmd+S or **Restore file**) is watched again, so a later outside edit reaches the editor
- `file-freshness-*.e2e.ts` – #478, one capability for every tab type (design: [File watching](../file-watching/README.md#following-a-file-the-freshness-capability-478), tests: [Patterns & Testing § File freshness](../file-watching/patterns-and-testing.md#file-freshness-478)). `-gaps` (a failed project open, reload during a save, excluded-folder delete and recreate, a refused restart, path spellings on Windows, wake, the watch cap), `-writers` (in place, temp and rename, stream, a copy that keeps the modified time, `git checkout`; editor, image and HTML preview, visible and hidden), `-content` (empty, too large, binary, encoding, unreadable, rename and move), `-save` (own save, conflict, Dismiss, Restore file), `-safety-net` (focus, shown, wake, limited), `-comments`. They go through `FileFreshnessPage` (`e2e/pages/file-freshness.page.ts`) and the main-process hooks in `src/main/testHooks/freshnessHook.ts`, with condition waits only. `file-freshness-latency.timing.e2e.ts` and `file-freshness-burst.timing.e2e.ts` are the latency and burst gates in the `timing` project (p50 ≤ 250 ms, p95 ≤ 400 ms; Windows, run locally)
- `dialog-focus-and-recents-keyboard.e2e.ts` – #91: a modal dialog keeps Tab inside itself and gives focus back to what opened it, focus returns to the tree after a context-menu dialog, and ([24]) a recent project opens with the keyboard alone. Needs real Chromium tabbing, which jsdom does not do
- `document-import-libreoffice-headless.e2e.ts` – an Office import starts LibreOffice with `--headless` and, on Windows, with no visible window. Skipped when LibreOffice is not installed
- `editor-busy-typing.e2e.ts` – no keystroke is dropped while the renderer is busy: a large file, a deliberately slowed React commit and a burst of typed keys
- `editor-outside-change.e2e.ts` – an outside change to a clean tab (or "Reload from Disk") keeps the cursor, adds one undo step and leaves the tab clean
- `import-tool-status.e2e.ts` – #250: Settings → Import tools shows each format's status before any file is picked, with an install hint only for a missing LibreOffice; Check again re-runs detection (rate-limited) and works from the keyboard; an import refusal opens Settings at Import tools. Host-independent – it stubs LibreOffice as missing rather than relying on what is installed. Uses `ImportToolsPage`
- `escape-topmost-dialog.e2e.ts` – #229: one Escape closes only the topmost dialog or overlay, using real stacked `ConfirmDialog`s raised through the app's `app:dialog` event
- `file-ipc-path-checks.e2e.ts` – the file channels refuse paths outside the open project, and a link inside it that leads out, when called through the real `window.api.file` bridge; the outside folder stays untouched and an ordinary call still works
- `fixture-teardown.e2e.ts` – #63: `closeAppAndWait` does not wait forever on a `close()` that never settles, and on Windows its kill also ends the child processes. Uses a fake app wrapping a real Node process, not Electron
- `os-focus-lock.e2e.ts` – the OS-focus lock (`e2e/fixtures/osFocusLock.ts`): shared leases run together, an exclusive one waits for them and keeps new shared requests out while it waits, a lease or mutex left by an exited process is cleared, and a lease that does not come in time fails naming the holder. Launches no app; a private lock directory per test
- `preview-deferred.e2e.ts` – finding [31]: the Markdown preview follows edits saved from the source code tab (deferred, and debounced for a large document) and ends up showing exactly what was typed, with anchors, link styling, front matter and diagrams
- `preview-images.e2e.ts` – #71: images referenced from Markdown paint in the preview, asserted on decoded pixels (`naturalWidth`), through the real confinement check and directory watcher
- `project-switch-unsaved.e2e.ts` – unsaved tabs are saved before a project switch or close; only a tab that cannot be saved reaches the prompt, and "Switch anyway" leaves it without a late autosave write
- `quit-shutdown.e2e.ts` – #305: both ways of quitting run the shutdown to its last log line, with the terminal service disposed first
- `reduced-motion.e2e.ts` – #96: under `prefers-reduced-motion: reduce` every keyframe animation in the shipped stylesheets runs once and ends at once, while without the preference it still loops
- `save-after-folder-rename.e2e.ts` – a tab whose folder was renamed outside the app is marked deleted; autosave is skipped while the tab is deleted (the edit stays unsaved, #450) and nothing recreates the folder, and a save in the deleted state (Cmd+S or **Restore file**) writes the file back to its original path
- `target-size.e2e.ts` – #96 (WCAG 2.2 SC 2.5.8): pointer targets measure at least 24 x 24 – some in the real UI, the rest as probes styled by the shipped stylesheet
- `terminal-prompt-detection.e2e.ts` – #288: unit-style checks of when `TerminalPage.waitForPrompt()` counts a screen as a drawn prompt, on real xterm screen reads from macOS (zsh) and Windows (Git Bash). No app launch
- `terminal-running-program-windows.e2e.ts` – Windows only, so never on CI: in Git Bash a prompt reaches a running program and a bare prompt is refused (#723), **Restart terminal** asks only while a program runs (#382), and a terminal opens in a folder with `&` in its name in PowerShell, cmd and Git Bash (#404). The Git Bash tests are skipped when Git for Windows is not installed
- `terminal-test-hook.e2e.ts` – the `window.__erfanaTest` hook that `TerminalPage.readScreen()` reads through is installed for the fixtures' launches
- `tree-clipboard-scope.e2e.ts` – [27]: the tree's Cmd/Ctrl+C / X / V act on the tree only when it has focus, so copying text elsewhere after clicking a folder copies the text
- `tree-keyboard.e2e.ts` – #87 / #88 / #89 and [33]: the tree is one Tab stop operated by arrows, Home / End, Enter, type-ahead and Shift+F10, shows the focus ring, mounts only a screenful of rows for a big folder, and still supports drag-and-drop with auto-scroll
- `visual-regression.e2e.ts` – Visual regression for 6 UI states (welcome, editor, terminal, settings, confirm dialog, image viewer toolbar in a narrow
  panel). State (f) uses its own extended test object so the image fixtures it seeds do not change the project tree in states (a)–(e)
- `visual-regression.browser.e2e.ts` – #448: visual regression for the built-in browser's Erfana surfaces – the toolbar, the Select menu over the
  page, the Select menu alone, the instruction dialog and the certificate, load-error and crashed pages (`visual` project; see
  [Playwright configuration](#playwright-configuration) for what keeps them deterministic)

> **Why the PDF geometry tolerance is one CSS pixel (#73).** Chromium's `printToPDF` quantizes a CSS `@page` size onto a 1/300 in grid, and for any
> dimension where `px % 8 === 6` the produced MediaBox comes back **0.54 pt larger** than requested. The gate's tolerance was originally 0.5 pt — tighter
> than Chromium's own output grid can express — so it refused roughly one pixel size in eight per axis, in every format, and the user got "the PDF page came
> out the wrong size, so nothing was written" for an ordinary image. `IMAGE_EXPORT.PDF_MEDIABOX_TOLERANCE_PT` is now **0.75 pt**, exactly one CSS pixel at
> 96 dpi: still far too tight to admit letterboxing, scaling or multi-page output, all of which are off by whole page fractions. The `.jpg`, `.jpeg`
> (22 px tall) and `.bmp` (14 px tall) matrix rows sit on that grid and pass like any other row, on both surfaces; the `image export – PDF page-size grid
> regression` case holds the line with a **PNG** at 60 x 22, so a re-tightened tolerance fails there first.

> **HTML preview e2e notes (#124).**
> - **Toasts are found by `toast-<type>`.** A toast renders its test id as `` `${TEST_IDS.TOAST}-${type}` `` (`ToastNotification.tsx`), never the bare `toast` id; a helper waiting on the bare id never closes anything, and the "Project Opened" toast then covers the preview. Use `dismissAllToasts` / `toastsOf` from `html-preview.browser.ts`.
> - **Real input is in view pixels.** `webContents.sendInputEvent` takes view pixels while `getBoundingClientRect()` gives CSS pixels, so `clickLink` multiplies the point by `wc.getZoomFactor()`; a click that ignores the zoom misses as soon as a test zooms. A same-tab move and a history entry need that real input – `executeJavaScript` clicks are untrusted.
> - **The zoom test needs Erfana in front.** On macOS `app.focus({ steal: true })` is blocked while another app is frontmost, so "should keep the zoom level…" can fail for a reason outside the app (inferred from three failures before any move; seen again in a full macOS run on 2026-10-01 as `the preview could not take focus`, then 5/5 green with `--repeat-each=5 --workers=1`). It now carries the `@os-focus` tag, so the other worker's app can no longer be that frontmost app ([the focus lock](#os-keyboard-focus-the-focus-lock)); another application still can.
> - **A `.md` opens as a preview, with no Monaco.** Use **Open as source** (`EditorPanelPage.openAsSource()`, or the tree menu for one tab only) before driving Monaco. To reach a file's end in Monaco on macOS press `Cmd+Down` – `Cmd+End` does not get there.
> - **Type-checking e2e files.** `tsconfig.e2e.json` covers `e2e/**/*.ts` and `playwright.config.ts`; run `npm run typecheck:test:e2e` (it is also part of `npm run typecheck`, so the required `Typecheck` job checks every spec, #109).

> **Why `root-error-boundary.e2e.ts` bypasses the composed fixtures**: it needs a per-launch environment (`ERFANA_E2E_FORCE_CRASH` set for the positive case, and explicitly *deleted* from `process.env` for the negative one, so a developer's shell cannot make the negative test pass for the wrong reason). The shared `app` fixture owns its own launch and takes no env, so the spec calls `electron.launch()` directly and pairs it with `createTempUserDataDir()` from `e2e/utils/helpers.ts` to keep the per-test user-data isolation the `userDataDir` fixture would otherwise provide. Use the fixtures unless a spec genuinely needs a custom launch environment.

---

## Key concepts

### Testid naming convention

Pattern: `{component}-{element}-{identifier?}` with `-btn-` for buttons

```typescript
// Static testids
'activity-bar'           // Container
'activity-bar-btn-files' // Button within activity bar

// Dynamic testids (with path hash)
'project-tree-node-a1b2c3d4'  // Tree node for specific file
'tab-item-f3e2d1c0'           // Tab for specific file
```

### Third-party components

Monaco, xterm.js, and Mermaid have internal DOM that can't have testids. Use wrapper elements and keyboard input. See [E2E Third-Party](./e2e-third-party.md).

### Portal elements

Dialogs, context menus, and toasts render in React portals. Query them globally, not as children of other elements. See [E2E Helpers](./e2e-helpers.md).

### Dialog handling

The `closeApp()` helper handles quit confirmation dialogs properly by:
1. Triggering quit via `window.close()` (exercises real quit flow)
2. Using retry loop for race conditions
3. Wrapping operations in try-catch (page invalidation is expected)

See [E2E Helpers](./e2e-helpers.md) for implementation.

---

## References

- [Playwright Electron documentation](https://playwright.dev/docs/api/class-electron)
- [Playwright locators](https://playwright.dev/docs/locators)
- Spec #011 (archived)
- [Test ID constants](../../src/renderer/src/constants/testids.ts)
- [Erfana security documentation](../security.md)
