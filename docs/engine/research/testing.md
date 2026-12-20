# Test and rollout strategy – Surface Embed on an Erfana-built Electron 46

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo.

**Date:** 2026-12-19 · **Area:** verification (unit, e2e, perf, both engines, canary, dogfooding, release gate) · **Status:** plan, read-only research. Nothing was built, installed or run against the app.

**Tags.** MEASURED = I ran a command or read a file and give the source. SOURCED = an official web page, URL given. INFERRED = my reasoning; treat as a proposal, not a fact.

---

## 1. Summary in plain words

- **The test plan has to answer one question per release: "is this binary the engine we think it is, and does the browser tab behave at least as well as today on the two systems we ship?"** Today nothing in the app or the test suite can tell a custom Electron from a stock one, nothing can switch engines, and nothing can run the suite on a custom binary in CI. Those three gaps come first.
- **Good news (MEASURED):** an Erfana-built Electron `v46.0.0-beta.5-erfana.1` already exists for all three targets, with Electron's own `<webview>` tests passing (macOS 966 passed; Windows 958 passed, 1 accepted failure; Linux 970 passed, 2 accepted failures) – `.local/erfana-electron-backup/build/reports/*.md`. The port report saying "nothing was compiled" is stale.
- **Bad news (MEASURED):** none of Erfana's own tests have run on that build. The Erfana spike that ran the real browser tab on Surface Embed used an earlier PR build (Chromium 155), not ours, and its display was a 30 Hz virtual screen. Windows has had zero Surface Embed runs of any kind.
- **The plan:** five test layers (unit → engine-identity check → Playwright e2e on both engines → perf/frame budgets on real screens → manual three-OS checks), run on three kinds of machine (GitHub-hosted Linux x64, the owner's machines, VMs on them), plus a release ladder: nightly build → canary channel → owner dogfooding → release, with a rehearsed stock fallback.
- **Biggest owner calls** (section 11): whether Linux e2e on our build may only run on x64 (so not in Docker on the Mac), whether to drop the "no shadow mode" stance to at least one internal dogfood period, and which machine is the "reference machine" for the timing budgets.

---

## 2. What exists today (re-checked from zero)

| Item | Finding | Tag / source |
|---|---|---|
| Electron in the app | `"electron": "^44.9.0"` | MEASURED – `package.json:129` |
| How e2e launches Electron | `electron.launch({ args, env })` with no `executablePath`, so Playwright uses `node_modules/electron` | MEASURED – `e2e/fixtures/index.ts:140`, `e2e/fixtures/browserHarness.ts:60` |
| Override hook in the `electron` npm package | `ELECTRON_OVERRIDE_DIST_PATH` replaces the binary folder | MEASURED – `node_modules/electron/index.js:30-31` |
| Checksum pin in the `electron` npm package | Install checks the download against a bundled `checksums.json` unless `electron_use_remote_checksums` is set | MEASURED – `node_modules/electron/install.js` (the `checksums:` option) |
| Our build's checksum file name | `SHASUMS256-<platform>.txt` + `.minisig`, not upstream's single `SHASUMS256.txt` | MEASURED – build reports, `FILES` / `SIGNATURE` lines |
| Playwright Electron support | `executablePath` option exists; Electron v32+ supported | SOURCED – https://playwright.dev/docs/api/class-electron |
| Playwright projects | `electron`, `timing`, `perf`, `browser-isolation`, `transcription`, `bench`, `guide`, `visual`; `retries: 0` everywhere; 2 workers | MEASURED – `playwright.config.ts` |
| Browser e2e size | 55 browser-related spec files, 17,611 lines in `e2e/browser-*.e2e.ts` | MEASURED – `ls e2e`, `wc` |
| Engine switch | **Does not exist.** No `ERFANA_BROWSER_ENGINE`, no `BrowserSurface`; `webviewTag` appears only in other windows' preference files (PDF, preview, rasterize, menu layer, browser prefs) | MEASURED – `grep -rln` over `src` |
| Linux headless runner | Docker + xvfb, `scripts/e2e-linux.sh`; **image is built for the host's architecture (arm64 on Apple Silicon)** | MEASURED – `e2e/docker/Dockerfile` header |
| macOS headless runner | Tart VM, `scripts/e2e-macos-vm.sh`, Cirrus `macos-tahoe-base`, 6 CPU / 16 GB / 1920×1200 | MEASURED – script lines 26-45 |
| Windows headless runner | **Not ready.** `WINDOWS_VM_READY = false`; `scripts/e2e-windows-vm.ps1` is named but not present in the headless branch | MEASURED – `.claude/worktrees/agent-a41e5c2db6f563630/scripts/e2e.mjs:30`, `ls scripts` there |
| CI e2e | `E2E (Linux, xvfb)` on `ubuntu-latest` (x64), sharded; `Browser isolation` job; nightly `timing`+`perf`; macOS e2e workflow disabled; `Windows checks` advisory and runs no e2e | MEASURED – `.github/workflows/*.yml`, `docs/ci.md:26,52` |
| Build-repo test gates | G0 patches apply, G7 versions match upstream, G1 Electron spec subset are automatic; G3 probe is manual; G4–G6 "Erfana's CI, not part of this runbook" | MEASURED – `.local/erfana-electron-backup/build/BUILD.md` § 5 |
| G3 probe on our build | "not run (manual)" on all three platforms | MEASURED – build reports `TESTS:` lines |
| Highlight latency baseline (025-NFR-004) | Linux Docker arm64, Electron 44.9.3: p95 25.6 ms over 600 moves, budget 50 ms; macOS not taken with today's band | MEASURED – `docs/performance/browser-025-highlight.md` |
| Release workflow "engine switch" | `release.yml` lines 21-27 hold only a `dry-run` input. The `engine: "stock"` lock file that the update-process note relies on does not exist yet | MEASURED – `.github/workflows/release.yml:21-27`; `grep electronDist` finds nothing in `electron-builder.yml` |

---

## 3. Corrections to the existing material

| Claim | Where | Verdict | Why |
|---|---|---|---|
| "Ported … Nothing was compiled" | `electron-port/PORT-REPORT.md` header | **Stale** | Built and published on all three targets for `v46.0.0-beta.5-erfana.1` (MEASURED – build reports, 2026-12-18) |
| "Shadow mode first … ≥ 4 weeks", B3 phase | `surface-embed-plan.md` § 3, open decision 5 | **Overruled** | ADR 0014 decision 9: no shadow-mode gate (MEASURED – ADR text). The plan needs a different safety device; see § 9 |
| "Rented x64 machine", "paid GitHub runners", USD 500–700 a month | `surface-embed-plan.md` § 3, § 6 decisions 3–4 | **Overruled** | ADR 0014 decision 13: nothing bought or rented; builds on the owner's three machines (MEASURED – ADR text) |
| "Stock-Electron fallback release … `release.yml` has the switch (lines 21-27)" | `own-electron-update-process.md` § 3.3 | **Wrong** | Lines 21-27 are the `dry-run` input. No engine or Electron-source switch exists in `release.yml` or `electron-builder.yml` (MEASURED) |
| "G4 – Erfana's e2e on Linux on our build, through the bump PR, GitHub-hosted" | update-process § 4 | **Not yet possible** | `npm ci` will refuse our zip (checksum pin) and our checksum file name differs from upstream's (MEASURED). Needs a fetch step (§ 5.2) |
| Linux "0 of 355 / 0 of 566 frames off" supports the ADR's smoothness claim | ADR 0014 context table | **True but narrow** | Linux runs were arm64 Docker, software drawing, Weston (not GNOME/KDE), no OS sandbox (MEASURED – `surface-embed-linux-test.md:33-35,136-138`). Linux x64 was never run (emulator crashed – same file :56). Not evidence for shipped targets |
| macOS smoothness evidence | ADR 0014 context table | **True but narrow** | 30 Hz monitor (macOS test) and a 30 Hz Screen Sharing virtual display (Erfana spike). 60 Hz "NOT PROVEN" (MEASURED – `surface-embed-macos-test.md:3`, `surface-embed-erfana-test.md:17,122`) |
| Erfana spike shows the real browser tab works | spike report | **True for the PR build (Chromium 155) only** | Not re-run on our 46 build (MEASURED – no Erfana run in build reports). Tablet-mode DCHECK crash in a testing build; release-build behaviour "not measured" (same report :87) |
| Fixes 1 and 2 "have no in-tree test" | update-process § 1.2 rule 8 | **Still true** as far as I found | I did not find a test file for them in the series list (INFERRED from that note; not re-read patch by patch) |
| Electron 46 stable 2027-01-05, EOL 2027-06-22; Electron 44 EOL 2027-03-02; 47 stable 2027-03-02 | plan § 4 | **Confirmed (tentative dates)** | SOURCED – https://releases.electronjs.org/schedule |
| PR #54314 idle since 2026-09-24, draft, no reviews | ADR 0014 | **Confirmed** | SOURCED – https://github.com/electron/electron/pull/54314 (fetched 2026-12-19) |

---

## 4. Test layers

| Layer | What it proves | Runs where | Engines |
|---|---|---|---|
| L0 – Build gates (G0, G7, G1, G2) | Patches apply; versions equal upstream; Electron's `<webview>` / web-contents / debugger / session specs pass vs a baseline | Each build machine (existing scripts) | Our build |
| L1 – Engine-identity check (new) | The binary under test is the one we pinned, and it has Surface Embed and (if present) the outline CDP commands | Every e2e launch; every packaged smoke | Both |
| L2 – Unit tests (Vitest) | Attach gate, frozen guest prefs, registry attach slot, method shadowing, engine-switch parsing, CDP-command detection | GitHub-hosted (existing `Unit tests`, `Coverage`) | Engine-independent (mocks) |
| L3 – Playwright e2e | Browser tab behaviour, security (hostile pages), visual baselines | Linux CI + VMs + owner machines | Both, see § 6 |
| L4 – Probe (G3) | The 12+ Surface Embed checks at the Electron level | All three machines | Our build |
| L5 – Perf and frame budgets | 025-NFR-004/005, panel-resize gaps, Select-outline lag (G5) | Physical screens only | Both |
| L6 – Manual three-OS checks | Screen readers, real IME, DPI moves, GPU loss | Owner + agent sessions on real machines | Our build (A10 compares with today) |
| L7 – Packaged smoke (G6) | Signed, notarized app starts; terminal works; fuses set; browser tab opens a page | `release.yml` dry run + clean-machine install | Our build and the stock fallback |

### 4.1 L1 – the engine-identity check (new, must-have)

Why: our build keeps the upstream version text (`process.versions` equals upstream – G7, MEASURED in BUILD.md). So a test log saying "Electron 46.0.0" cannot tell stock from ours. A suite that silently ran on stock would pass a release on the wrong engine (INFERRED).

Design (INFERRED – proposal):

1. The fetch step (§ 5.2) writes `.local/electron-dist/<platform>/ENGINE.json`: tag (`v46.0.0-beta.5-erfana.1`), zip SHA-256, minisign key id.
2. An e2e fixture reads, at launch: `process.versions`, the engine the app chose (`webview` or `view`), whether `<embed type="application/x-chromium-surface-embed">` is in use under the tab's `<webview>`, and whether the Erfana outline CDP command answers. It attaches these to every test result.
3. A one-line reporter line, like `capability-summary`: `ENGINE: erfana-electron v46.0.0-beta.5-erfana.1 (sha …) · tab engine webview · outline CDP present`. A run whose expected engine differs from the measured one fails.

---

## 5. Running Playwright on a custom Electron binary

### 5.1 Two ways in

| Way | How | Pros | Cons |
|---|---|---|---|
| A – `ELECTRON_OVERRIDE_DIST_PATH` | Set the env var to the unzipped folder before `playwright test` | No change to any fixture; works for `npm run dev` too | Process-wide; easy to forget; must be in the allowlist of `buildAppEnv` only for the runner, not the app (INFERRED) |
| B – `executablePath` in `electron.launch` | One helper returns the path; all 5 launch sites use it | Explicit; the identity check can live in the same helper | Touches `index.ts`, `browserHarness.ts`, `git-project.ts` and any spec that launches by hand |

**Recommendation (INFERRED):** B, with the helper reading `ERFANA_ELECTRON_DIST` and falling back to `node_modules/electron`. Explicit is safer for a security-relevant engine choice. Source for both hooks: MEASURED (`node_modules/electron/index.js`) and SOURCED (Playwright docs above).

### 5.2 Getting the binary onto a test machine

`npm ci` with a bumped `electron` version would download the **stock** zip and verify it against stock checksums (MEASURED – `install.js`). So:

1. Keep `electron` in `package.json` at the **same upstream version** as our build (for headers, typings and `install-app-deps`; the update-process note says the stock headers stay valid – INFERRED there, to be verified once with `scripts/native-smoke.cjs`).
2. Add `scripts/fetch-erfana-electron.mjs` (new): downloads `electron-v<ver>-<platform>.zip`, `SHASUMS256-<platform>.txt` and `.minisig` from the `qodeca/erfana-electron` release, verifies the minisign signature against a public key committed in Erfana, compares the zip hash with a hash pinned in a lock file (for example `electron-engine.lock.json`), unzips to `.local/electron-dist/<platform>/`. Any mismatch stops the run.
3. Packaging uses the same folder through electron-builder's `electronDist` (not present today – MEASURED).
4. The lock file also holds `engine: "erfana" | "stock"`. That is the fallback switch the update-process note assumed already existed.

### 5.3 Per-runner plan

| Runner | Arch | Our build available? | Use for | Gaps |
|---|---|---|---|---|
| GitHub `ubuntu-latest` (`E2E (Linux, xvfb)`, `Browser isolation`, nightly) | x64 | Yes – Linux x64 is built (decision 5) | Required gate on every PR; full browser set on the default engine, smoke set on the other | Software drawing, no GPU, xvfb (MEASURED for the Docker image; INFERRED for the hosted runner); frame numbers are not budgets |
| Docker on the owner's Mac (`npm run test:e2e:linux`) | **arm64** | **No** – only Linux x64 is built (MEASURED – decision 5 and Dockerfile) | Stock-engine runs only | An x64 container under QEMU crashed at start-up (MEASURED – `surface-embed-linux-test.md:56`). Rosetta-in-Colima untested. **Owner question 1** |
| Docker on the owner's Linux x64 machine (Fedora, Intel Core i7) | x64 | Yes | Local own-build Linux e2e; compile canary host | Same software-drawing caveat inside Docker |
| Tart VM on the Mac (`npm run test:e2e:macos-vm`) | arm64 | Yes | Full macOS suite, both engines, while the screen is locked | Virtual GPU and virtual display: fine for behaviour, **not** for frame or latency budgets (INFERRED). The fetched zip must be streamed into the VM, since the script streams only git-tracked files (MEASURED – script header) |
| Hyper-V VM on the Windows x64 machine | x64 | Yes | Windows e2e, both engines – the first Windows Surface Embed coverage ever | Runner not finished (MEASURED). A Hyper-V guest without GPU partitioning draws in software (INFERRED); Erfana's menu layer is off on Windows, so the "DOM menu over a live page" check matters most there (MEASURED – `windows-test-handoff.md`) |
| Owner's physical screens (Mac + Windows + Linux desktop) | – | Yes | L5 budgets, L6 manual checks, dogfooding | Need a real 60 Hz (or faster) screen; the measured Mac monitor is 30 Hz (MEASURED – macOS test header) |

---

## 6. Both engines tested (the safety net, decisions 7 and 12)

**Prerequisite:** the switch itself. Proposed in the migration map: `ERFANA_BROWSER_ENGINE=view|webview`, read at window creation, `webviewTag: true` only when `webview` (MEASURED – `surface-embed-migration-map.md:218`). Not built (MEASURED).

There are really **three** configurations, not two (INFERRED):

| Config | Electron | Tab engine | Why it must be tested |
|---|---|---|---|
| C1 – target | Erfana build | `webview` (Surface Embed) | What ships |
| C2 – same binary, old engine | Erfana build | `view` | The in-app fallback for a browser bug, no new release needed |
| C3 – stock fallback | Stock Electron, same or newer version | `view` | The security fallback of decision 6; must also keep the profile readable (update-process § 3.3 rule) |

### 6.1 Test matrix

| Suite | C1 | C2 | C3 |
|---|---|---|---|
| Unit (L2) | engine-independent, every PR | – | – |
| `browser-isolation` (hostile pages) | **every PR, required** | nightly | every PR (it is today's required set) |
| Full `electron` project, browser files | every PR (Linux), nightly (macOS VM, Windows VM) | nightly smoke (~15 specs) | every PR until C1 is default; then nightly |
| Non-browser e2e | every PR on the default config only | – | weekly |
| `visual` (browser baselines) | separate baseline set per engine (`{platform}-{engine}`) | – | existing baselines |
| `timing`, `perf`, `bench` | nightly + on physical screen per release | per release | per release |
| Engine-switch tests (new) | profile survives C1 → C2 → C1 and C1 → C3 → C1 | – | – |

The 2-engine "full on default, smoke on the other" split is from the migration map (MEASURED – `:222`). I add: hostile pages run on **every** shipping engine on every PR, because 025-NFR-001's measure is "every hostile-page test passes on each PR" (MEASURED – spec 025 NFR table).

### 6.2 Spec changes the matrix needs

- A `test.describe` tag `@engine:view-only` / `@engine:webview-only` for the ~15 specs the migration map lists as "rewrite" (MEASURED – map § 6), plus a Playwright project per engine (`electron-webview`, `electron-view`) that greps by tag. Default untagged specs run on both. (INFERRED design.)
- New specs from the map and security review: attach-gate hostile test, host-reload guest leak, keep-alive across tab switch and split move, focus hand-back (S12), guest-method shadowing (S5), no guest-to-host channel (S6), `src` gate (S3), event data shown as text (S18) (MEASURED list – `surface-embed-security-a11y-ime.md` § 5.1, map § 6).
- Test hooks: `sendInputEvent` on the host never reaches the guest (MEASURED – macOS test check 3); hooks must target the guest `webContents` or use CDP.

### 6.3 The stock-fallback drill

Keep the update-process drill (§ 3.3) with two fixes: build the switch it assumed (§ 5.2 lock file), and turn step 3 ("profile survives the switch") from "not tested – inferred" into an automated e2e (C1 → C3 → C1 with a signed-in cookie). Run it before the first release and at every line hop (MEASURED – the note's own schedule). Pass: decision → published stock release in under 24 hours.

---

## 7. Perf and timing budgets

| Budget | Bar | Today's evidence | Where it must be measured |
|---|---|---|---|
| 025-NFR-004 highlight | p95 ≤ 50 ms | Linux arm64 Docker, today's engine: 25.6 ms (MEASURED). macOS: none with today's band | `bench` project on C1 and C2, Linux CI (relative only) and physical Mac and Windows (absolute) |
| 025-NFR-005 confirm to menu / Explain to terminal | ≤ 500 ms / ≤ 2 s p95 | `browser-pick-send.bench.ts` exists (MEASURED – file list) | Same |
| Panel-resize gap | 0 frames off in a 5 s drag at ≥ 60 Hz | 0 frames off at 30 Hz (Mac) and software 60 Hz (arm64 Linux) – MEASURED | **New** e2e/bench on a physical 60 Hz+ screen, macOS and Windows (ADR decision 18) |
| Select-outline lag (G5) | ≥ 99 % of moving frames within 1 px, idle and busy page, four scroll kinds | Patch not built (MEASURED – ADR decision 8 status) | Physical 60 Hz Mac; quick in-app check every build (update-process § 4) |
| Cold start | today's packaged-start budget pattern: ≤ 150 ms growth (025-NFR-010) | Not measured on our build | Packaged C1 vs packaged previous release, median of 10 (INFERRED: reuse 025-NFR-010's method) |
| Memory per tab, 10 tabs | No budget today | None | **Proposal:** C1 no worse than C2 by more than 10 % (INFERRED threshold – owner question 3) |

Rules (INFERRED, from this repo's own practice): budgets run alone (`timing`/`perf` projects already run with one worker, MEASURED); a VM or xvfb run is a relative regression check, never the absolute pass; each absolute measurement goes into `docs/performance/` with machine, display Hz, GPU status and raw JSON, as the highlight record does today.

---

## 8. Manual and three-OS checks (L6)

Use the security review's lists as the release checklist (MEASURED – `surface-embed-security-a11y-ime.md` § 5): S1–S18, A1–A10, K1–K8, P1–P8, with its **stop** rows (S2 session pinning, S7 main window locked down, S16 debugger teardown, A10 screen reader no worse than today, K5 CJK input) as hard release blockers. None of A3/A5/A7 (real screen readers), K5 (real IME) or P1 (Windows) has run yet (MEASURED – the same report and the plan § 2).

Additions (INFERRED):
- P9: Tablet/Phone touch emulation does not turn Erfana's own clicks into touch and does not crash, on a **release** build (spike finding, MEASURED in a testing build only).
- P10: Hyper-V VM and physical Windows both, because the VM may draw in software.
- Each manual run writes a dated record under `docs/testing/` with the build tag from L1.

---

## 9. Rollout: canary, dogfooding, release gate

### 9.1 Build-side canaries (from the update-process note, kept)

| Tier | When | What | Verdict |
|---|---|---|---|
| 0 – apply check | Every 6 h + new tag | Patches apply on live lines, `main`, nightly; reverse-apply detects upstream fixes | Keep; no machine needed (MEASURED design, not yet running) |
| 1 – compile canary | Weekly on Electron `main` | Testing build, patch tests, `<webview>` spec, probe | Keep; host = Linux x64 machine (decision 13). **Add:** Erfana's browser-isolation + browser smoke on that build (INFERRED) |
| 2 – release build | Every stable tag of the shipping line | All three machines, G0–G7 | Keep; make G3 (probe) automatic at least on Linux before the first release – today it is manual and was not run (MEASURED) |

### 9.2 App-side channel ladder (new – replaces the dropped shadow mode)

Decision 9 removes a shadow period before the first release. A safety device is still needed between "built" and "users have it" (INFERRED). Proposed ladder, all within the existing release flow:

| Step | Who runs it | Entry | Exit |
|---|---|---|---|
| R0 – nightly app build on our Electron | Agent on the Mac / Windows machine | Merge to `develop` | L1 + L3 green on C1 in Linux CI, macOS VM, Windows VM |
| R1 – owner dogfooding | Owner, daily work, C1 default, C2 one restart away | R0 green for 5 days in a row | 2 weeks with no high-severity browser bug; every crash triaged; A10 and K5 manual runs done |
| R2 – pre-release | Public pre-release tag on `qodeca/erfana` (the release workflow rejects suffixed tags today – MEASURED, `release.yml` header – so this needs either a change there or a separate channel; owner question 2) | R1 exit | One week, no high-severity report |
| R3 – release | Existing `releasing-erfana` flow | All gates in § 9.3 | – |

The dogfood period is not a shadow mode: users get the engine as soon as the browser work is done **and** the gates pass. Whether two weeks of owner use is acceptable under decision 9 is owner question 4.

### 9.3 Release gate (first release and every release after)

| # | Gate | Source | Blocks release |
|---|---|---|---|
| 1 | Our Electron build has G0, G7, G1 (vs recorded baseline), G2, G3 green on all three | BUILD.md § 5 | Yes |
| 2 | L1 identity matches the lock file on every e2e run and the packaged app | new | Yes |
| 3 | `browser-isolation` green on C1 and C3, Linux CI | 025-NFR-001 | Yes |
| 4 | Full browser e2e green on C1: Linux CI, macOS VM, Windows VM; smoke green on C2 | migration map § 6 + this plan | Yes |
| 5 | Security stop rows S2, S7, S16 green; S1–S18 green | security review § 5.1 | Yes |
| 6 | A10 and K5 manual stop rows pass on macOS and Windows | security review § 5.2–5.3 | Yes |
| 7 | Perf budgets of § 7 measured on physical Mac and Windows; records committed | ADR decision 18 | Yes |
| 8 | Packaged smoke G6 (signed, notarized, terminal, browser tab loads a page) on clean macOS and Windows | update-process § 4 | Yes |
| 9 | Stock fallback drill passed within 8 weeks; profile round-trip e2e green | ADR decision 6/7 | Yes (first release); then per line hop |
| 10 | Legal review done (decision 14) | ADR | First release only |
| 11 | No open flake-ledger entry on a browser spec | `docs/testing/flake-ledger.md` practice | Yes |

### 9.4 Security-release fast path

When an upstream security release lands, gates 1, 2, 3, 4 (Linux only), 8 run; 5–7 and 9 are skipped unless the patch series changed (INFERRED – fits the 3/7-day limits of decision 6; the update-process runbook already budgets "one night" per build, MEASURED there as design, the real build times were 3.4 h Linux, ~4 h Windows, ~11 h macOS with hot-fixes – MEASURED, build reports TIMINGS).

---

## 10. Risks found in this area

| Risk | Tag | Mitigation |
|---|---|---|
| A test run on stock Electron passes while the team believes it ran on ours (same version text) | INFERRED from MEASURED rule 13 / G7 | L1 identity check |
| No local Linux e2e on our build from the Mac (arm64 Docker, x64-only build) | MEASURED | Run own-build Linux e2e on GitHub x64 and the Linux machine; or add a linux-arm64 test build (changes decision 5) |
| `npm ci` cannot install our zip (checksum pin) | MEASURED | Fetch script + `ELECTRON_OVERRIDE_DIST_PATH`/`executablePath` + `electronDist` |
| Smoothness evidence only at 30 Hz or software drawing; Windows never tested | MEASURED | § 7 budgets on physical screens; Windows VM + physical runs before release |
| macOS 30 Hz build-time numbers mislead: macOS build took ~650 min with hot-fixes | MEASURED (report) | Time the clean path once; the 3-day limit has slack only if builds start on day 0 |
| Testing-build crashes (input_handler DCHECK, host_resolver DCHECK) may or may not hit release builds | MEASURED (spike), release unknown | P9 on a release build; run e2e on the release build, not a testing build |
| Two engines double e2e minutes on a 2-worker suite | INFERRED | Full on default, smoke on the other; hostile set on both |
| Hyper-V runner not ready; first Windows evidence depends on it | MEASURED | Finish PR #583's Windows VM work first; physical-machine fallback |
| Visual baselines become engine-specific | INFERRED | `{platform}-{engine}` snapshot template |

---

## 11. Owner questions

1. Linux e2e on our build runs only on x64 (GitHub and your Linux machine), not in Docker on the Mac – OK? (Alternative: add a Linux arm64 test-only build, which changes decision 5.)
2. Do you want a public pre-release channel for Erfana (needs a `release.yml` change; suffixed tags are refused today), or owner dogfooding only before release?
3. Which physical machine and screen is the reference for absolute perf budgets – the Mac (Apple Silicon) with which monitor (the measured one ran at 30 Hz), and the Windows Xeon workstation?
4. Is a two-week owner-dogfooding period before the first release compatible with decision 9 ("ships as soon as the browser work is done"), or should the release go out the day the gates pass?
5. Memory budget: accept "Surface Embed tab no worse than 10 % over today's engine" as a gate, or no memory gate?

---

## 12. Sources read

ADR 0014 (origin/develop), `playwright.config.ts`, `docs/testing/e2e-testing.md`, `e2e/fixtures/index.ts`, `e2e/fixtures/browserHarness.ts`, `e2e/docker/Dockerfile`, `scripts/e2e-macos-vm.sh`, headless-branch `scripts/e2e.mjs`, `node_modules/electron/{index,install}.js`, `.github/workflows/{release,e2e-linux,e2e-nightly,browser-isolation}.yml`, `docs/ci.md`, spec 025 NFR table, `docs/performance/browser-025-highlight.md`, `.local/browser-tab-direction/{surface-embed-plan,surface-embed-migration-map,surface-embed-security-a11y-ime,own-electron-update-process,surface-embed-macos-test,surface-embed-linux-test,surface-embed-erfana-test,windows-test-handoff}.md`, `.local/electron-port/PORT-REPORT.md`, `.local/erfana-electron-backup/build/{BUILD.md,tests/run.sh,reports/*.md}`. Web: https://playwright.dev/docs/api/class-electron, https://github.com/electron/electron/pull/54314, https://releases.electronjs.org/schedule, https://www.electronjs.org/docs/latest/tutorial/automated-testing.

---

## Challenge review

**Reviewer:** adversarial pass, 2026-12-19. Read only; every check below was re-run from zero. Tags as above.

### Verdicts per key claim

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Our `v46.0.0-beta.5-erfana.1` exists for macOS arm64, Windows x64, Linux x64; G0, G7, G1 pass; G3 not run | **Confirmed, wording too kind on Linux** | MEASURED – `build/reports/*.md` lines 13-17. The Linux report says "G1 spec subset: **FAIL, accepted by the coordinator** (2 failed, 970 passed)". Windows passed only with `ALLOW_TEST_FAILURES=1`. Say "accepted failure", not "pass". |
| 2 | e2e launches without `executablePath`, so it **always** uses `node_modules/electron` | **Weak – "always" is wrong** | MEASURED – Playwright 1.64.1 `node_modules/playwright-core/lib/coreBundle.js`: with no `executablePath` it runs `require("electron/index.js")`, and that file returns `ELECTRON_OVERRIDE_DIST_PATH/<exe>` when the variable is set (`node_modules/electron/index.js:30-31`). So the runner's environment already redirects every launch with no code change. The variable is read in the **test-runner process**, not the app, so the § 5.1 note about the `buildAppEnv` allowlist is beside the point. |
| 3 | `electron` npm package pins a bundled `checksums.json`; `ELECTRON_OVERRIDE_DIST_PATH` replaces the binary folder | **Confirmed** | MEASURED – `install.js:45-48` (`checksums` option), `:71`, `:84`; `index.js:30-31`. Nuance: `npm ci` does not "refuse our zip" – it never sees it; it downloads the stock zip. The real gap is that nothing fetches ours. |
| 4 | Playwright supports `executablePath`; Electron v32+ | **Confirmed** | SOURCED – https://playwright.dev/docs/api/class-electron ("Supported Electron versions are: v32+"; default is the Electron installed in the package). Not shown anywhere: that Playwright 1.64.1 works with Electron 46 / Chromium 160. Not tested (INFERRED gap). |
| 5 | No engine switch in `src` | **Confirmed** | MEASURED – `grep -rn "ERFANA_BROWSER_ENGINE\|BrowserSurface\|surface-embed" src` returns nothing. |
| 6 | `release.yml:21-27` is only a `dry-run` input; no `electronDist` | **Confirmed** | MEASURED – `sed -n 15,35p .github/workflows/release.yml`; `grep electronDist electron-builder.yml package.json` returns nothing. |
| 7 | Linux Docker image is built for the host's architecture | **Confirmed** | MEASURED – `e2e/docker/Dockerfile` line 5. |
| 8 | Hyper-V Windows runner not ready (`WINDOWS_VM_READY=false`, script absent) | **Weak – right conclusion, wrong source** | MEASURED – the cited file is in a temporary agent worktree on the **unmerged** branch `feature/e2e-headless`. `git show origin/develop:scripts/e2e.mjs` fails: on `develop` the dispatcher itself does not exist. `scripts/e2e-windows-vm.ps1` is absent on `origin/feature/e2e-headless` too. State it as "not on develop; the in-flight PR still has it switched off". |
| 9 | Smoothness evidence is 30 Hz Mac and software-drawn arm64 Linux; **Linux x64 and Windows were never run** | **Weak – "never run" is too broad** | Smoothness part confirmed (MEASURED – `surface-embed-macos-test.md:3`, `surface-embed-linux-test.md:30-36,56,134-139`). But our build's G1 ran Electron's own `webview.spec.ts` on Windows x64 ("All webview.spec.ts tests passed (129 tests, 12 skipped)" – Windows report line 16) and on Linux x64 (970 passed). In our build **every** `<webview>` is Surface Embed: PR patch 0001 "Replaces the iframe + AttachInnerWebContents() attachment … with Chromium's new Surface Embed", and "kSurfaceEmbed is force-enabled" (MEASURED – `series/electron/pr54314-backup/0001-*.patch` header). So Surface Embed **has** run on Windows x64 and Linux x64 at the Electron-spec level. What has never run there: the probe, the gate-attack suite, Erfana, and any frame measurement. |
| 10 | Electron 46 stable 2027-01-05, EOL 2027-06-22; Electron 44 EOL 2027-03-02 (tentative) | **Confirmed** | SOURCED – https://releases.electronjs.org/schedule (fetched 2026-12-19): 46 stable and EOL marked †tentative; 44 EOL †tentative; 46 = M160, Node v26.15.0. |
| 11 | PR #54314 still draft, last active 2026-09-24, no reviews | **Confirmed** | SOURCED – `gh pr view 54314 -R electron/electron`: `isDraft:true`, `state:OPEN`, `updatedAt:2026-09-24T20:55:50Z`, last commit 2026-09-24T20:55:46Z, 0 reviews. |
| 12 | Without an identity check e2e cannot tell stock from ours (same version text) | **Confirmed as INFERRED, slightly overstated** | G7 does require identical `process.versions` (MEASURED – reports line 14). But a cheap, already-possible check exists: open a `<webview>` and look for the `<embed type="application/x-chromium-surface-embed">` in its shadow root, or hash the binary. "Cannot tell" is true only of today's suite, not of the version text plus one DOM probe. |

### Errors elsewhere in the report

- **Summary bullet 3 is wrong:** "Windows has had zero Surface Embed runs of any kind." See claim 9 – 129 `webview.spec.ts` tests ran on our Surface-Embed-backed `<webview>` on Windows x64 (MEASURED).
- **§ 5.1 underestimates Way B:** "all 5 launch sites". MEASURED – `grep -rn "electron.launch(" e2e` finds **33 calls in 26 files** (including `e2e/fixtures/launch-helpers.ts`, `git-project.ts`, guide tasks, benches and about 18 spec files). Way A (environment variable) needs no edit to any of them; Way B needs a lint rule to stop new raw launches. This changes the recommendation's cost, maybe the recommendation itself.
- **§ 3, "Fixes 1 and 2 have no in-tree test":** fix 3 does ship a spec test (`erfana-fix-3-guest-lifetime-on-embedder-reload.diff` edits `spec/webview.spec.ts`, MEASURED). Fixes 1 and 2 are Chromium patches (`series/chromium/`); not re-checked one by one here.

### Missed by the report

1. **Our build is a beta.** v46.0.0-beta.5; 46 stable is 2027-01-05 (tentative, SOURCED). Every gate (G0–G7, the full matrix) must re-run on a rebuild from the stable tag before release; the beta evidence does not carry over automatically (INFERRED). Electron 44 EOL 2027-03-02 leaves about 10 weeks from 46 stable (SOURCED dates; arithmetic).
2. **Node jump 24 → 26.** Electron 46 bundles Node 26.15.0 (SOURCED – schedule; MEASURED – G7 lines) while Erfana's CI and CLAUDE.md assume Node 24. Native modules (node-pty, etc.) need an ABI rebuild and a smoke test on our build; the plan only mentions `native-smoke.cjs` in passing.
3. **Two-major jump (44 → 46).** The whole app, not only the browser tab, moves two Chromium/Electron majors. Non-browser e2e "on the default config only" must be on the **new** binary on every PR, and breaking-change notes for 45 and 46 should be a checklist item (INFERRED).
4. **Gate-attack suite as a named release gate.** `surface-embed-gate-attack-tests.md` found a real cross-window hijack (A10: "window B's signed-in page appeared in window A") on the PR build, and says "Windows and Linux runs of this suite are still to do" (MEASURED – lines 58, 13). The release gate (§ 9.3) should list that suite (T1–T13) by name on all three systems.
5. **Playwright ↔ Electron 46 compatibility** is unverified (see claim 4). A one-spec smoke on our build should precede any CI wiring.
6. **Linux x64 Surface Embed binary is already on disk** (`run/linux_x64/` per `surface-embed-linux-test.md:56`) and GitHub's `ubuntu-latest` is x64 – the probe could run there now without waiting for anything (INFERRED, cheap first step).

### Bottom line

Most facts check out. Two must change before the plan is used: the "zero Windows runs" statement (wrong) and the "5 launch sites" cost (wrong by a factor of six). The Windows-runner claim cites an unmerged scratch branch; restate it against `develop`.
