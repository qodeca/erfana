# Contributing to Windows enablement

> **Note**: issue and PR numbers, commit SHAs, release tags and CI run links below predate the 2026-06 open-source migration and no longer resolve on `qodeca/erfana`; they are retained as provenance.

Workflow for contributors working on Windows parity (Phases 0–6). Environment setup lives in [`../build/windows.md`](../build/windows.md); this file is workflow only.

> **Fresh setup just works.** As of [#213](https://github.com/qodeca/erfana/issues/213), `git clone && npm ci` completes on a default-hardened Windows 11 box with no manual `node_modules` recovery. The committed `patches/node-pty+1.1.0.patch` (applied via `patch-package` in `postinstall`) fixes the two `node-pty` build failures that previously broke a clean install — see [`../build/windows.md` § node-pty build failures on Windows 11](../build/windows.md#node-pty-build-failures-on-windows-11). Do not hand-edit anything under `node_modules`; if you bump `node-pty`, regenerate the patch instead (procedure in [`../build/README.md`](../build/README.md#install-dependencies)). **Also re-verify the Windows kill shim on any `node-pty` upgrade**: `src/main/services/nodePtyWindowsShim.ts` replaces `WindowsPtyAgent._getConsoleProcessList` so a terminal kill never calls `child_process.fork` (which throws when the `RunAsNode` fuse is off, #296). It logs a warning at start-up when the installed version is not 1.1.x; check the method still exists with the same shape, and run the fused-build restart, tab-close and window-close check from #303.

---

## Which branch?

Phases 0–2 shipped in v0.9.3 on `develop` (2026-04-22); the historical `windows` integration branch was deleted after the merge. All remaining Windows work branches off `develop`:

| Situation | Branch |
|---|---|
| Phase 3–6 work | Fork from `develop`, name branch `feature/windows-phase-<N>-<slug>`, PR back to `develop` |
| Phase 0–2 bugfix follow-up | Fork from `develop`, name branch `fix/windows-<issue>-<slug>`, PR back to `develop` |

**One open branch per folder, and no git worktrees.** The rule is in [AGENTS.md](../../AGENTS.md) § One folder, one branch, one pull request.

---

## Issue-first

Every Windows change lands under a tracked issue. Open issues live with label `windows`:

```bash
gh issue list --repo qodeca/erfana --label windows --state open
```

Phase umbrellas (filed post-Phase-2):

| Phase | Issue | Scope |
|---|---|---|
| Phase 3 | [#164](https://github.com/qodeca/erfana/issues/164) | Screenshot capture parity (`desktopCapturer`, area-select overlay) |
| Phase 4 | [#165](https://github.com/qodeca/erfana/issues/165) | Local Whisper Windows binary — **shipped v0.9.4** (`110f1b9`, 2026-04-23) |
| Phase 5 | [#166](https://github.com/qodeca/erfana/issues/166) | NSIS UX tweaks (`oneClick`, `perMachine`); auto-updater + Windows signing already shipped via #174 in v0.9.5 |
| Phase 6 | [#167](https://github.com/qodeca/erfana/issues/167) | Polish, Windows CI guard, visual baselines |
| Deferred | [#168](https://github.com/qodeca/erfana/issues/168) | D1–D8 deferred items from Phase 2 review |
| Security | [#169](https://github.com/qodeca/erfana/issues/169) | Dependabot triage — production `npm audit` clean as of v0.11.2 per CHANGELOG; issue closure pending re-verification |
| Reputation | [#177](https://github.com/qodeca/erfana/issues/177) | SmartScreen reputation monitoring during initial Azure Artifact Signing ramp |

Pick an issue (or open one) before cutting a branch. A one-line comment claiming the issue is enough – no assignment handshake required.

---

## Commit scope

Conventional Commits with `windows` as the scope when the change is Windows-specific:

```
feat(windows): add markerDetector handshake for cmd.exe
fix(windows): resolve long-path regression in DirectoryWatcherService
docs(windows): close Phase 2 status snapshot
```

Cross-platform refactors that happen to also fix a Windows path use the affected area's scope instead (e.g. `fix(terminal): ...`, `fix(main): ...`).

---

## Testing expectations

Windows-targeted CI is **live**: `.github/workflows/e2e-nightly.yml` runs a `windows-checks` job on `windows-latest` (typecheck + `npm run design -- --check` + `npm run test:main`, `shell: bash`) each night on `develop`. Run it for a risky change with `gh workflow run e2e-nightly.yml --ref <branch> -f part=windows`. It does not block a merge; a release needs it green. Running the full test set on a Windows host before opening a PR therefore remains the contributor's responsibility; the CI job is a safety net, not a gate.

### Before every Windows PR

On a Windows host:

```bash
npm run lint
npm run lint:css
npm run design -- --check
npm run typecheck
npm run test:cov         # every unit test once, plus the coverage floors the Coverage job enforces
npx electron-vite build
npm run test:e2e         # headless in the Hyper-V VM (one-time setup: ../testing/e2e-windows-vm.md); -- --show on the desktop
```

These are the local equivalents of the required CI checks — the root [`CLAUDE.md`](../../CLAUDE.md) and [`CONTRIBUTING.md`](../../CONTRIBUTING.md) ask for all of them, and `lint:css` plus the design-sync check are steps inside the required `Lint` job, so skipping them locally just moves the failure to CI. `npm run test:e2e` matters more here than elsewhere: CI runs e2e on Linux only (the macOS workflow is disabled), so a local Windows run is the only Windows coverage Electron-specific paths get. To run the Linux e2e in Docker from Windows, and what not to run beside it: [e2e-testing.md § From a Windows host](../testing/e2e-testing.md#from-a-windows-host).

**`npm run test:cov` passes on a Windows host** (since 2026-09-30) – run it rather than `test:ci` or the three `test:main` / `test:renderer` / `test:preload` scripts, since it runs the same suite once and also checks the coverage floors. For a quick loop while you work, `npm run test:main` alone is still the fastest Windows signal (it is what the nightly `windows-checks` job runs). History in [`known-flakes.md` § `npm run test:cov` cannot pass on a Windows host](known-flakes.md#npm-run-testcov-cannot-pass-on-a-windows-host).

**A clone made before `a68f16b6` keeps CRLF prompt templates.** That commit ("fix(build): pin the prompt templates to LF so Windows builds send LF prompts") pins `src/renderer/src/prompts/templates/*.md` to LF in `.gitattributes`, because Vite bundles them byte for byte. Git does not rewrite files that are already checked out. So an older Windows clone keeps them as CRLF, and about ten renderer template tests fail in `npm run test:cov`. A Windows build from that clone also sends its prompts with `\r\n` line ends. To check, run `git ls-files --eol -- src/renderer/src/prompts/templates`: every line must show `w/lf`. A line that shows `w/crlf` needs this fix, in Git Bash:

```bash
sed -i 's/\r$//' src/renderer/src/prompts/templates/*.md
git add -- src/renderer/src/prompts/templates   # stages nothing; it only clears the stale "modified" status
```

Then `git status -- src/renderer/src/prompts/templates` must show no changes, and `git diff --cached -- src/renderer/src/prompts/templates` must print nothing.

If the PR touches platform-branched code (`process.platform === 'win32'`, `path.sep`, shell detection, etc.), also run on macOS:

```bash
npm run test:cov
npm run build:mac
```

Cross-platform workflow (stashing diffs, host switching) is documented in [`implementation-plan.md`](implementation-plan.md) § *Multi-session cross-platform workflow*.

### When `flakeGuard` fires in CI output

`tests/setup/flakeGuard.ts` is installed by the setup file of each vitest project (`main`, `renderer`, `preload`). It prints `[flakeGuard:<scope>] UNHANDLED REJECTION (#<n>):` or `[flakeGuard:<scope>] UNCAUGHT EXCEPTION (#<n>):` to stderr, followed by the stack, where `<scope>` is the project name and `<n>` counts the firings in that worker. If you see one, **fix the source** – do not retry. The guard only reports: it does not fail the run, and nothing reads the counters it keeps on `globalThis.__flakeGuardCount__` yet, so a green run can still carry a firing. A firing is a real unhandled rejection or uncaught exception, usually a post-teardown leak (dangling timer, unresolved promise, unclosed watcher). Pattern: track the handle, cancel it on unmount, mirror the fix from [#159](https://github.com/qodeca/erfana/issues/159).

### Cross-platform path fixtures

Hardcoded `/tmp/...` or `/path/to/...` strings break Windows `PATH_TRAVERSAL` validation (see [#157](https://github.com/qodeca/erfana/issues/157)). Use:

```ts
import path from 'node:path'
import os from 'node:os'

const fixtureDir = path.join(os.tmpdir(), 'erfana-test', 'my-scope')
```

**Resolve a temp fixture with `realpathSync.native`, not `realpathSync`.** On Windows, `os.tmpdir()` comes back as an 8.3 short name (`C:\Users\MARCIN~1\AppData\Local\Temp`). `fs.realpathSync` does **not** expand it; `fs.realpathSync.native` and `fs/promises.realpath` both do. So a fixture root built with the plain form, compared against a production path resolved by `fsPromises.realpath`, lands in a different namespace: `relative()` returns a `..`-prefixed path and every confinement check refuses.

```ts
// wrong on Windows — root stays MARCIN~1 while the target expands
const root = realpathSync(mkdtempSync(join(tmpdir(), 'erfana-x-')))
// right — same namespace as the production resolver
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'erfana-x-')))
```

This is not theoretical: it broke six #124 suites, 28 tests, on the first Windows CI run and was fixed in #128. The full explanation lives at `src/main/services/preview/PreviewProtocolHandler.test.ts`, and `previewPathResolve.win32ShortName.test.ts` covers the behaviour directly.

**Never assert an absolute count of persisted app state.** `userDataDir` is **worker**-scoped while the app fixtures are **test**-scoped, so anything the app stores — recent projects above all — carries over from every earlier test in that worker. Assert the change you caused, not the total. A test that expected exactly one recent project passed only when it happened to run first, and failed on Windows where it ran fifth (#129).

In **renderer** runtime code (not just fixtures), never derive a basename, dirname, or relative path with `filePath.split('/')` / `lastIndexOf('/')` — the main process passes native separators across IPC, so a path can contain `\` on Windows. Use the cross-platform helpers in [`src/renderer/src/utils/fileUtils.ts`](../../src/renderer/src/utils/fileUtils.ts) (`getBasename`, `getDirname`, `getDisplayRelativePath`, `isPathInside`, `isStrictDescendant`); a renderer-scoped ESLint `no-restricted-syntax` rule enforces this. These helpers are display/parse-only — filesystem confinement stays main-side in `ExternalFileService` via `realpath` ([#238](https://github.com/qodeca/erfana/issues/238)).

### Platform overrides in tests

Override `process.platform` per-test rather than gating the whole test with `describe.runIf`:

```ts
beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true })
})
```

`describe.runIf` gates on the *host* platform – which silently skips the case on the `ubuntu-latest` runners of the required checks (and on a macOS dev machine) and hides regressions. A reference for the per-test override is `src/main/utils/spawnNewInstance.test.ts`. Keep a host gate (`it.skipIf`) only where the test needs the real host, such as real symlinks or a `pwsh` on `PATH` (`src/main/utils/projectConfinement.test.ts`, `src/shared/powershellQuote.test.ts`).

---

## node-pty patch (#305)

`patches/node-pty+1.1.0.patch` carries, besides the two Windows build fixes, the change from [microsoft/node-pty#922](https://github.com/microsoft/node-pty/pull/922) (a mutex around the process-wide `ptyHandles` vector in `src/win/conpty.cc`; without it, quitting with many terminals crashes the main process, [#305](https://github.com/qodeca/erfana/issues/305)). It also makes `node-pty/scripts/prebuild.js` refuse the bundled prebuild on `win32`, so `npm rebuild node-pty` compiles the patched source instead of accepting `prebuilds/win32-*`. **`listProcesses` in `src/win/conpty.cc` is Erfana's own** ([#698](https://github.com/qodeca/erfana/issues/698), [ADR 0016](../adrs/0016-windows-running-program-from-node-ptys-addon.md)): a list of the running processes without PowerShell, for the read of the program in a terminal. Without it Erfana falls back to PowerShell, which is too slow on a slow PC, and writes one warning in the log. node-pty falls back to the prebuild whenever `build/Release` is absent **or fails to load**, so two more guards exist: the `afterPack` step in `scripts/fuses.js` (`ensurePatchedConptyBuild`) fails a Windows build when `build/Release/conpty.node` is not packed and deletes the prebuild's `conpty.node` / `conpty_console_list.node`, and the main process logs once at start-up which `conpty.node` was loaded (`node-pty native binding loaded`).

The patch fixes two separate exit crashes, both seen on Windows with the big case (2 restarts + 32 terminals, close the window):

1. **Data race on `ptyHandles`** (the #922 lock above): exit-watcher threads erased from the shared vector at the same time.
2. **Exit callback fired during Electron teardown**: `node::FreeEnvironment` runs `uv_run`, a shell that exits then fires the `SetupExitCallback` ThreadSafeFunction when JS can no longer run, node-addon-api (7.1.1, nested under `node-pty/node_modules`) throws from the callback and `std::terminate` ends the process (`0xc0000409`). The patch adds `'defines': [ 'NODE_API_SWALLOW_UNTHROWABLE_EXCEPTIONS' ]` to the `conpty` target in `binding.gyp`; the macro makes node-addon-api return quietly only when the environment is shutting down, real `onExit` errors still propagate. Windows measured 4 crashes in 10 quits before and 0 in 16 after.

Leftover console hosts ([microsoft/node-pty#965](https://github.com/microsoft/node-pty/issues/965): a shell that exits on its own never got `ClosePseudoConsole`, so one `conhost.exe` stayed per pty) are handled twice:

3. **Upstream [#990](https://github.com/microsoft/node-pty/pull/990)** is carried in the patch (unmerged upstream at the time of writing). The exit watcher copies `hpc` under the lock, erases the baton, queues the exit code, then calls `ClosePseudoConsole` on its own thread outside the lock, so the main thread never waits for it (before Windows 11 24H2 the call blocks until the host exits). Unlike upstream it is NOT skipped when the environment is closing (`napi_closing`): the host does not go away with the process while the main thread is joining a conout worker that waits on that host's pipe, so skipping hangs the quit (found on the Windows matrix). `PtyKill` nulls `hpc` after closing so a later exit does not close twice. The only adaptation to #990's lines: `PtyKill`'s `const pty_baton* handle` became `pty_baton* handle` (the #922 text made it const, and #990 assigns `hpc`).
4. **A quit-time helper that does not depend on node-pty**: `src/main/services/conptyHostReaper.ts`, started first in the quit sequence (outside the 2 s dispose race, which is why an earlier version chained after `dispose()` rarely ran). How it is started (Windows rounds 5 and 6): the app spawns a short **launcher** PowerShell (`windowsHide`, `stdio: 'ignore'`, `unref()`, **not** `detached`) that runs `Start-Process -WindowStyle Hidden` on the same `powershell.exe` with `-Command &([scriptblock]::Create($env:ERFANA_QUIT_HELPER))` – the helper text travels in the `ERFANA_QUIT_HELPER` environment variable, not as a long `-EncodedCommand`, which EDR tools flag (T1027 / T1059.001) – writes `launcher started helper pid=<n>` to the trace and exits. Until `Start-Process` returns the launcher is inside libuv's job, so the last quit step before `app.exit(0)` waits for the launcher to exit, at most 3 s (`App quit: quit helper launcher wait {settled, waitedMs}`); only the launcher is waited for, never the helper. Why: a detached `powershell.exe` gets no console and exits 0 without running `-Command` ([nodejs/node#51018](https://github.com/nodejs/node/issues/51018); round 5: 0 of 20 quits ran the script); a non-detached child is put by libuv (`uv__init_global_job_handle`, `src/win/process.c`) into one job object with `KILL_ON_JOB_CLOSE`, which kills it when the app exits (round 6: the trace stopped after `helper started`). That job also has `SILENT_BREAKAWAY_OK`, so the helper the launcher starts is outside it and outlives the app; `Start-Process` gives it its own hidden console. The shell table travels in `ERFANA_QUIT_SHELLS` (`pid:a:b` integer triples, re-checked in the script), so the command lines do not grow with the shell count: at 512 shells the launcher's command line is about 660 characters and the helper's about 150; the shell variable is about 14,300 characters and the helper text about 8,300, and the whole environment block about 22,900, under Windows' 32,767 per variable. Still in any job the app itself was started in: a launcher or terminal that runs Erfana in a kill-on-close job without breakaway ends the helper with the app (Node exposes no `CREATE_BREAKAWAY_FROM_JOB`; not worked around), which the trace shows as `helper started` / `learned` with no `app exited` after them. **Handed-over members (round 7)**: the two PowerShell cold starts take 2–4 s, so the helper usually starts after the app is gone (`app already exited` in 18 of 20 Windows quits) and learns nothing live. The shells passed in are therefore members from the start: a process whose parent pid is such a shell counts if it was created within the shell's known life, even if the shell itself has ended. That life (round 7b) runs from 50 ms before `Date.now()` taken just before `pty.spawn` to 50 ms after the earliest of the quit moment, the moment TerminalService asked the shell to end (tree or pty kill) and node-pty's native exit callback (recorded by wrapping `WindowsPtyAgent._$onProcessExit` in `nodePtyWindowsShim.ts`, since node-pty reports the exit to JavaScript up to a second later); a different process seen holding the pid caps it at that process's creation time, so children of the pid's previous or next holder are never taken for ours. If the app's pid is unreadable but listed as created after the quit moment it was reused, and the helper sweeps at once; a host whose parent is our pid needs no handover (parent pid + creation window). The trace's `learned N (handed M, seen K)` counts both. An app still listed while its start time cannot be read is still exiting: the helper looks again every 100 ms for up to 1 s (`app exited while being checked`) before it calls the start time unreadable, and the fallback wait says `app exited (not verified)` when it sees the app gone rather than `waited out the grace period`. **Forcing a leftover for a test**: start a **dev build** (`npm run dev`; a packaged build ignores the variable silently, so a stray environment variable cannot change quit cleanup) with `ERFANA_DIAG_SKIP_TREE_KILL=1` (diagnostics only, logged as `Tree kill skipped`), so the quit and window-close tree kill is skipped and only the helper can end what a terminal started. The helper is told the tree kill was skipped, and then it never says `clean`: a quiet end is `helper done result=unverified members-left=<n> ended=<n>` (`ended` = processes the helper ended). The tree kill is what ends the processes the helper cannot link to us, so in this mode **only a process check from outside after the quit counts as a pass** (for example `Get-CimInstance Win32_Process` for the sleepers and their `conhost.exe`), not the trace. **The handed pid is the user's shell (round 8)**: the PowerShell bootstrap used to end with `& '<shell>' -NoLogo`, so the pid node-pty reported was a bootstrap PowerShell and the interactive shell was its child. On quit both ended with the console, and a program the user had started in its own console (round 7b: `Start-Process -WindowStyle Hidden powershell.exe …`) was left with a parent pid the helper had never been told about, so it stayed and the trace still said `clean`. The bootstrap is now one process (`-NoLogo -NoProfile -NoExit -Command`, with the profiles dot-sourced at the end of the script, after the cwd is set). cmd.exe was already one process (`/D /K`). **Known gap – Git Bash:** the user's shell is not the pid node-pty reports. Git for Windows' `bin\bash.exe` is a launcher that starts `usr\bin\bash.exe`, which runs the bootstrap and then `exec -l bash -i`; under MSYS `exec` starts yet another Windows process and keeps the old one as a stub (inferred from how Cygwin emulates `exec`, not measured). So the chain is `bin\bash.exe` (handed over) → `usr\bin\bash.exe` → exec stub → interactive bash. The tree kill ends the whole chain while it runs; with the tree kill skipped, a program started from Git Bash in its own console can be missed once the chain has ended, which skip mode reports as `unverified`, never `clean`. The helper: (a) while our process runs, lists the processes every second and learns our terminal tree by pid and creation time – `conhost.exe` / `OpenConsole.exe` whose parent is our pid, the shells we pass (`TerminalService.getLiveShells()`: pid plus spawn time; a shell counts only if its creation time is within 5 s of that spawn time, so a pid later reused by a program opened from the app does not match), and every process below them, so an orphan whose shell ended first is still known; (b) force-ends our process if it is still alive after 15 s (a hung teardown), only when its start time – read after a handle is opened on it – is before the quit moment; if no handle can be opened, the start time cannot be read or the check fails, it never ends the app and waits out the 15 s instead (or until it sees the app gone). The sweeps then run even if the app is still alive, because that could not be told; a listing error during the wait does not end the wait, so a verified hung app is still force-ended; (c) then sweeps: ends every tree member still alive and repeats every 500 ms until two sweeps in a row find none (at most 10). A list that came back empty or with any error counts as unavailable, never as a quiet sweep; each phase and each sweep catches its own errors, so one error is traced and the next step still runs. One sweep was not enough: on Windows 2 hosts survived 1 quit in 10 (fused build), and a failed or timed-out query left no trace. Each member is ended through a handle opened at kill time (a process with no handle is skipped), and only if the start time read through it matches the recorded creation time (1 ms tolerance); a pid reused between the list and the kill is skipped. Our direct children must be created between our start and the quit moment plus 250 ms, compared in UTC. A process below a member may be newer only while that member is alive: it counts when the member is in the same list, or when it was created no later than the last snapshot that saw the member alive – the snapshot time is taken before the query starts, so a slow query cannot make a child of a reused pid look like ours. A program opened from the app (`shell.openPath`) is our child but not a member, so it is never touched. `TerminalService.beginShutdown()` runs at the quit moment, so no terminal is created after it. PowerShell gets a minimal environment, `-NoProfile -NonInteractive`, and `-OperationTimeoutSec 5` on each query. Under Constrained Language Mode / AppLocker its date guard stops it before anything is ended. It is quit-only: on a window close the other windows' terminals are alive and their hosts have the same parent, so they cannot be told apart. **Trace**: the helper writes `quit-cleanup.log` in the log folder (`~/.erfana/logs`), replaced at every quit – pids, parent pids, PowerShell error ids (`FullyQualifiedErrorId`; for a plain `throw` that is its message, so an id can carry a message), and image names only for console hosts and our shells (every other process is written as `other`). A clean quit ends with `helper done result=clean members-left=0` (`members-left` = tree members alive in the last list that could be read, `unknown` if none could) and `helper exit errors=none` (the expected ids `NoProcessFoundForGivenId` and `ProcessNotTerminated` are left out). A file with only the `app starting quit helper` line means the launcher never ran; `launcher failed error=<id>` (and `app: quit launcher failed code=1`, also logged as `Quit cleanup launcher failed`) means it could not start the helper; `launcher started helper pid=<n>` without `helper started` means the helper was started but did not run its script. Our own `conpty.cc` additions (not upstream): resize and clear skip a closed pseudoconsole, `hShell` starts as null, and kill checks it before `TerminateProcess`.

5. **The quit sequence has to run to its end** (`src/main/utils/quitGuard.ts`). The quit-confirm handler destroys the window, `window-all-closed` calls `app.quit()`, and Electron then emits a second `before-quit`; if that one is not prevented the app quits 1 ms after the shutdown started and no disposer finishes (terminals, ConPTY workers and console hosts are then torn down by Node, which is where the `JoinThread` hang and the earlier `0xC0000409` came from). Every `before-quit` is now prevented, only the first starts the shutdown, `window-all-closed` does nothing while it runs, and `app.exit(0)` is the only way out (`e2e/quit-shutdown.e2e.ts` closes the window from the main process and checks that every `before-quit` was prevented plus the closing log lines; it fails with the old guard on macOS too). The steps run through `runQuitSequence` (`utils/quitSequence.ts`): `app.exit(0)` is in a `finally`, and an 8 s last-resort timer exits the app if a step never settles, because the guard blocks every later quit. The quit helper is started first in the sequence, and a Dock `activate` during shutdown no longer opens a window. The `napi_closing` change to #990 above is kept as a harmless safety net for an exit that still races teardown. **A terminal that exited before the quit (round 8)**: node-pty 1.1.0 starts one `worker_threads` Worker per terminal to relay the console output (`ConoutConnection`) and ends it only from `WindowsPtyAgent.kill()`. A shell that exits on its own (`exit 7`) is never killed – TerminalService drops it on `onExit` – so its worker ran until the app's teardown, and on Windows 2 of 6 such quits then hung for about 17 s until the quit helper force-ended the app (exit code 4294967295). The worker is now ended on every shell exit, killed or not: `installConoutWorkerRelease` (`nodePtyWindowsShim.ts`) wraps `WindowsPtyAgent.prototype._cleanUpProcess`, which node-pty runs about a second after the last output once the shell has exited, when it destroys the output socket (so no output is lost; the terminal's own `exit` event is not used, because node-pty wires it only after the data pipe is ready). It also destroys the input socket node-pty leaves open (microsoft/node-pty#947). The main log shows `Conout worker released {released, exitToReleaseMs}`, `Conout worker exited {exited, code, releaseToExitMs}` and, at quit, `Conout workers released before quit {released, exited}` – counts and times only – so a Windows run can confirm the cause. That the live worker caused the hang is inferred from the code and from the pattern (only quits after a self-exited terminal hung), not measured.

When #990 (or an equivalent) ships in a stable node-pty, drop the #990 part of the patch; keep the backstop as long as the matrix shows leftovers without it.

- **On every node-pty upgrade**, re-check the patch (`npx patch-package --error-on-fail` fails loudly if it no longer applies).
- **Keep `listProcesses`, the `prebuild.js` part and their tests** at every upgrade: upstream has no such function, and only a source build carries it.
- **Drop the #922 lock in `conpty.cc`** (and its cases in `scripts/node-pty-patch.test.mjs`) once a stable node-pty >= 1.2 ships #922; it first appeared in 1.2.0-beta.13.
- To regenerate: edit under `node_modules/node-pty`, then `npx patch-package node-pty --exclude 'package\.json$|^build/'` (without `--exclude` the build output ends up in the patch).
- To prove the loaded binary on Windows: `build\Release\conpty.node` must exist and be the one loaded, as the start-up log line shows (node-pty tries `build/Release`, then `build/Debug`, then `prebuilds/<platform>-<arch>`, and moves on when a load throws, not only when the file is missing).

---

## Reviewer checklist (for Windows PRs)

- [ ] Issue linked and scope matches the phase
- [ ] Commit scope is `windows` (or area-specific with Windows mention in body)
- [ ] Platform-branched code has a test case per platform branch
- [ ] No hardcoded Unix paths in fixtures
- [ ] `flakeGuard` stderr lines are absent from test output
- [ ] Manual verification on both Windows 11 + macOS documented in PR body if the change touches platform-specific code

---

## Amendment discipline for deferred items

When a deferred-work item's promotion criteria are met (or demonstrably no longer apply), **amend the ledger entry rather than silently drop it**. The 2026-04-21 D1 update in [`deferred-work.md`](deferred-work.md) is the template: the item's original "third caller triggers promotion" rule was narrowed to "third probe-style caller" when Phase 4 (whisper) turned out not to be a probe-style caller. The entry stays in the ledger with a dated amendment note and revised promotion criteria.

**Why amendment-not-drop**:
- **Audit trail** — future reviewers asking "why didn't Phase 4 trigger D1?" find the answer inline instead of discovering the omission during a code audit.
- **Legitimises the design** — the amendment documents that we considered promotion and consciously rejected it with reasoning; silent drop reads as oversight.
- **Preserves promotion criteria** — the item isn't "done", it's "still valid under a narrower rule". A future probe-style caller (e.g. a second Pandoc / Tesseract detection) correctly re-triggers.

**How to amend**:

```markdown
### 2026-MM-DD amendment — <what changed>

<1-2 sentences explaining the real-world observation>

**Promotion rule updated:** <new rule text in one sentence>
```

Apply amendments to any D-entry where the original promotion criteria turn out to be either too narrow or too broad. Don't rewrite the original "Why deferred" / "Cost when promoted" sections — layer the amendment on top so the thread of reasoning is preserved.

---

## Test-file split policy

Default: **one test file per source file** matching the `<Source>.test.ts` pattern. This is the baseline used for ~95% of tests in the codebase.

**Split into a second file** when:

1. **Mock infrastructure diverges**. The existing file established a specific mocking layer (e.g. global `fetch`, a process-spawn helper) that the new tests cannot reuse without breaking the existing ones.
2. **The new tests target a code path the existing file hasn't covered** and the existing file is already large (>500 lines — the same cap as doc files).
3. **The split aligns with a code review boundary**. If the new tests are "regression tests for finding X from audit Y", keeping them in a named file (`<Source>.<concern>.test.ts`) aids future reviewer discoverability.

**Reference implementations**:
- `src/main/services/WhisperModelManager.downgrade.test.ts` sits alongside `WhisperModelManager.test.ts`. The older file uses `mockFetch` at global level (pre-Phase-4 code path); the new file mocks at `secureDownloader` + `verifyManifest` module boundaries. Merging would require rewriting either side, which wasn't the scope of the Phase 4 audit fix. The split is tracked as [D12 in `deferred-work-phase4.md`](deferred-work-phase4.md#d12--rewrite-remaining-5-skip-tests-in-whispermodelmanagertestts---resolved-2026-04-23).
- `src/main/services/FileService.copyItem.limit.test.ts` sits alongside `FileService.copyItem.test.ts`. The older file exercises real disk I/O via `mkdtemp`/`writeFile` in each test — appropriate for happy-path conflict resolution. The `.limit.test.ts` file mocks `fs/promises` at module level to test the `MAX_COPY_ATTEMPTS` safety guard without creating 1001 real files (25+ s on NTFS + Defender). Landed as part of the Windows flake remediation pool (#172).

**Naming**: `<Source>.test.ts` for baseline, `<Source>.<concern>.test.ts` for splits. The `<concern>` should be the narrowest label that makes the split obvious at `ls` time (`downgrade`, `limit`, `timeout`, `e2e`, etc.).

**Decision rule (added 2026-04-23 during flake remediation)**: split into a new file when the mock setup must hoist to module scope (e.g. `vi.mock('fs/promises')`, `vi.mock('node:crypto')`). Keep in-file when the fakes are per-describe-scoped (e.g. `vi.useFakeTimers()` inside one describe block) — splitting for per-describe fakes creates avoidable fragmentation.

---

## `src/main/utils/` tier rules

The `src/main/utils/` directory holds main-process-only helpers that:

- Are **pure or near-pure functions** (no Electron API dependencies, no IPC).
- Are **narrow in scope** (one responsibility per module; SRP).
- May have **1 direct external dependency** each (e.g. `tar`, `yauzl`, `@noble/ed25519`) plus transitives.
- Are **consumed by services in `src/main/services/`** — not directly by the renderer (that would go through IPC).

**Examples (Phase 4, B1)**:
- `zipArchive.ts` + `tarArchive.ts` — split by archive format (SRP); unified `archive.ts` was rejected because zip-slip and tar-slip validators differ.
- `secureDownloader.ts` — hostname allowlist, manual redirect, streaming SHA-256. Pure except for `fetch`.
- `verifyManifest.ts` — minisign Ed25519 verifier. Pure.

**Where NOT to put things**:
- Requires `app.getPath(...)` or `BrowserWindow` → belongs in `services/`.
- Wraps an IPC handler → belongs in `ipc/`.
- Shared between main + renderer → belongs in `src/shared/`.

When a new utility module is a real peer to one of these, add a short JSDoc header explaining what it's a peer of and why it's not inside the service it serves. `verifyManifest.ts` is a good example — it's a peer of `secureDownloader.ts`, not a method of `WhisperModelManager.ts`, because manifest verification is reusable outside the whisper flow.

---

## See also

- [`README.md`](README.md) – document map and status pointer
- [`implementation-plan.md`](implementation-plan.md) – canonical phase status, verification log, multi-session workflow
- [`gap-analysis.md`](gap-analysis.md) – B/M/m-rated inventory referenced by phase descriptions
- [`deferred-work.md`](deferred-work.md) – D1–D8 ledger (Phase 2 origin); [`deferred-work-phase4.md`](deferred-work-phase4.md) – D9–D12 ledger (Phase 4 origin). Amendment discipline in both files follows the template from this doc's "Amendment discipline" section.
- [`whisper-trust-chain.md`](whisper-trust-chain.md) – 4-layer architecture referenced by test-split reasoning
- [`whisper-support-runbook.md`](whisper-support-runbook.md) – operator playbook for Phase 4 error codes
- [`../build/windows.md`](../build/windows.md) – environment setup (Node 24, Python 3.12, VS 2022 Build Tools, Developer Mode, long paths)
- [`../adrs/README.md`](../adrs/README.md) – ADR index + format
- [Glossary](../glossary.md#windows-parity-phase-2) – Phase 2 terms (`flakeGuard`, `WindowsBootstrapBuilder`, `INVALID_FILENAME_MARKER`, …)
