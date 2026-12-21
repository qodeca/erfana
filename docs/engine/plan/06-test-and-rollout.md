# 06 – Test, rollout and release gate

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)". The release checklist that applies is PLAN.md § 6 (evidence, not gates); tasks T1–T20 map to PLAN stream T.

Date: 2026-12-19. Part of the engine-switch plan: the browser tab moves from today's native view (`WebContentsView`) to Surface Embed under `<webview>`, in an Erfana-built Electron.
Status: accepted plan, in progress.
Inputs: `research/testing.md`, `research/distribution.md`, `research/security.md`, `research/a11y-ime-windows.md`, `research/update-process.md`, `research/app-migration.md` (each read with its challenge review – refuted claims are not used), `decisions.md`, and the corrected-facts list of this run.

Tags. **MEASURED** = a command I ran or a file I read (source named). **SOURCED** = official web page (URL named). **INFERRED** = my reasoning; treat as a proposal. (changed 2026-12-20: person-day estimates removed – no person-days, owner decision D-04.)

---

## 0. Review fixes applied (2026-12-19, binding over older text below)

From `review/completeness.md` (C), `review/feasibility.md` (F), `review/risk.md` (R). Overview: `../PLAN.md`.

| Fix | Finding | Change |
|---|---|---|
| U-X1 | C-H4, R-M2 | § 4.3 identity follows `04` § 4.10. I1 works in dev/CI and at package time **before signing** (unpacked tree hash); after signing, the packaged app relies on the `app.asar` constant + I2 self-test (fail-closed). |
| U-X2 | C-H5 | Lock file = `electron-engine.lock.json`, per-OS schema owned by `07` § 4.1. A unit test proves a Windows-only flip leaves the macOS entries byte-identical. |
| U-X3 | C-H8 | **Test IDs:** `04` § 6 is the register (G-01…G-32). § 4.6 "Others" row: the CSP check is **G-12** (with no sub-frames), and G-13 is "other windows refuse attach". T10 builds G-01…G-32. |
| U-X4 | C-H8 | **Release evidence = PLAN.md § 6** (RG-1…RG-23, no gates – proof the owner looks at before publishing). Changes from the first union: RG-17 is the timed fire drill (U8) without the owner-absence tabletop; RG-18 is both engines tested on the last 20 `develop` pushes; RG-19 is K evidence from this candidate's series; RG-20 (stock-line release first) and RG-21 (update notice) are removed. T18's checker checks that list. (changed 2026-12-20: D-02, Q-2, D-04, PLAN § 6) |
| U-X5 | C-H9, R-H2 | **Fast path** follows the class rule in `02` § 0 Y3; RG-5's Linux attack e2e (incl. G-01 e2e, G-06, G-09, G-10) is **never** skipped on a bump. |
| U-X6 | R-M3 | C3 browser e2e runs **nightly** on R-L (PLAN T4); no timed fallback drills to a release and no yearly fallback publish (PLAN § 5). T13 round trip covers cookies, local storage, IndexedDB, permissions, zoom, saved site settings and tab restore. (changed 2026-12-20: PLAN § 5) |
| U-X7 | F-M2, C-M4 | R0 and RG-7 need R-W only for an OS that ships C1. PR #583 merged 2026-12-20 (PLAN T6). Windows that fails its stop rows ships **C2** on the same binary (D-14). (changed 2026-12-20: D-14, PLAN T6) |
| U-X8 | C-M3 | Linux X11 CI rows block (per-PR lane); physical Wayland/X11 rows are record-only (D-13). |
| U-X9 | C-M5, F-L3 | T1 (PR #54314 test builds): take a private copy of the build repo's backup release before it is relabelled (PLAN E5 steps 1–2, D-17). (changed 2026-12-20: D-17) |
| U-X10 | F-H3 | T20 is the same session as `05` Q13 (counted there); this section keeps only the evidence check. |

---

## 1. Goal

Each Erfana release that carries the new engine must answer two questions with evidence, not belief:

1. **Is this binary the engine we think it is?** (Our build, the pinned version, with Surface Embed.)
2. **Does the browser tab behave at least as well as today, and is it at least as safe, on the systems we ship?** (macOS arm64 and Windows x64; Linux x64 is a test target only.)

And if the answer turns out to be "no" after release, there must be a way back that reaches users within the security time limit.

## 2. Bottom line (plain words)

- **Three gaps come first, before any browser work is tested:** nothing can install our Electron for tests (the `electron` npm package always fetches stock), nothing can tell our Electron from stock at run time (same version text), and nothing can switch between the two engines. All three are small and block everything else. (changed 2026-12-20: person-day estimate removed – D-04)
- **We test three set-ups, plus today's app:** C1 = our Electron + Surface Embed (what ships), C2 = our Electron + today's native view (the in-app fallback, internal switch), C3 = stock Electron 46 + today's native view (the code-switch safety net, nightly), C0 = today's app (the baseline). Hostile-page tests run on C1 on every pull request. (changed 2026-12-20: PLAN § 5)
- **Three headless runners carry the e2e load:** Linux x64 in Docker on GitHub (required, every PR), macOS in the Tart VM on the Mac (nightly), Windows x64 in the Hyper-V VM on the Windows machine (nightly; PR #583 merged 2026-12-20). Physical screens are needed for timing and for Asian-language typing (IME) checks. (changed 2026-12-20: screen-reader checks dropped)
- **No beta goes to users.** All evidence gathered on 46 beta.5 is practice. The real checks run on a rebuild from a stable 46.0.x tag – the first release ships on erfana-engine 46 (D-01). (changed 2026-12-20: D-01)
- **Rollout is a short ladder, not shadow mode:** nightly app builds on our Electron → owner daily use of the release candidate, logged (no fixed waiting period) → release. Decision 9 ("no shadow mode") stays. (changed 2026-12-20: D-29, RG-13)
- **Rollback has three levels**, from "a release that flips the per-OS default" to "users reinstall an older Erfana". There is no user setting (Q-5). The stock-Electron release exists only as a code switch with a nightly CI lane (PLAN § 5). (changed 2026-12-20: Q-5, PLAN § 5)
- (changed 2026-12-20: effort, owner-hour and dogfood-period figures removed – D-04, D-29.)

## 3. Starting point (re-checked)

| Item | Finding | Tag / source |
|---|---|---|
| Erfana's Electron | `"electron": "^44.9.0"` on `develop` (`bbde3cd4`); lockfile 44.9.3, 17 releases behind 44.13.3 | MEASURED `git show origin/develop:package.json` line 129; corrected facts |
| Playwright | `@playwright/test ^1.64.1`; `retries: 0`; 2 workers; projects `electron`, `timing`, `perf`, `browser-isolation`, `transcription`, `bench`, `guide`, `visual` | MEASURED `playwright.config.ts` |
| Raw launch sites | 33 `electron.launch(` calls in 26 files under `e2e/` | MEASURED `git grep -n "electron.launch(" origin/develop -- e2e` |
| Browser e2e files | 50 files match `e2e/browser-*.e2e.ts` | MEASURED `git ls-tree` on `origin/develop` (the testing report said 55 "browser-related"; different rule) |
| How e2e finds Electron | No `executablePath`; Playwright requires `electron/index.js`, which uses `node_modules/electron/dist` unless `ELECTRON_OVERRIDE_DIST_PATH` is set in the test-runner process | MEASURED (testing challenge review, claim 2; `node_modules/electron/index.js:30-31`) |
| Install of our zip | `npm ci` downloads stock and checks it against bundled stock checksums; our release has no combined `SHASUMS256.txt`, so the remote-checksum route 404s | MEASURED (distribution § 5.1) |
| Linux e2e on CI | `E2E (Linux, xvfb)` on `ubuntu-latest` (x64), Docker image, 6 shards; one unsharded run took 30–40 min; installs Electron with `npx --no-install install-electron` in the shared setup action | MEASURED `.github/workflows/e2e-linux.yml` lines 17-18, 65, 139; `.github/actions/setup-node-with-retry/action.yml:71` |
| Browser isolation job | `Browser Isolation` workflow runs on push, pull request and merge queue | MEASURED `.github/workflows/browser-isolation.yml` |
| macOS e2e on CI | Workflow disabled; local Tart VM script exists | MEASURED `docs/ci.md`; testing § 2 |
| Windows headless runner | Not on `develop` at the time of writing. PR #583 (`feature/e2e-headless`) had `WINDOWS_VM_READY = false`; merged 2026-12-20 (PLAN T6) | MEASURED `gh pr view 583`; `git show origin/feature/e2e-headless:scripts/e2e.mjs` line 30 |
| Release workflow | Tags must match `v[0-9]+.[0-9]+.[0-9]+` – suffixed (`-rc`, `-beta`) tags are refused; `workflow_dispatch` has only a `dry-run` input; no engine switch, no `electronDist` | MEASURED `release.yml` lines 14-27 |
| Auto-update | None (`publish: null`); I did not find an in-app "new version" notice in `src` (grep for update-available wording) | MEASURED; absence is "not found in files checked" |
| Flake ledger | `docs/testing/flake-ledger.md` exists | MEASURED |
| Our build | `v46.0.0-beta.5-erfana.1` for macOS arm64, Windows x64, Linux x64, Chromium 160.0.8195.20; all three reports name tree `d78af046` = `erfana/46-x-y` tip `a7248f7215`; local tag points at an older commit | MEASURED (corrected facts 6) |
| Electron spec run on our build | Every `<webview>` in our build is Surface Embed. `webview.spec.ts`: macOS clean; Linux 970 passed, 2 accepted failures; Windows 129 passed with `ALLOW_TEST_FAILURES=1` | MEASURED (build reports; corrected facts 10) |
| Never run on Chromium 160 | Probe G3, gate attacks, IME, Erfana itself; fixes 1, 2, 4, 5 unmeasured; fix 4/5 Chromium tests never run; fix 5 DCHECK race 2 of 5 runs | MEASURED (corrected facts 9, 10) |
| Gate attack evidence | 29 of 31 stopped – Chromium 155, unpatched, macOS only; code and results gone | MEASURED (corrected facts 14). By decision 18 this does not count |
| "Today" smoothness numbers | Stock 44.9.3 native view: 13 of 329 frames off (Linux X11), 0 of 41 (macOS); stock `<webview>` 0 of 464 (X11), 17 of 39 (macOS); Erfana spike 3 of 24 resize steps 8 px off. The ADR's "today's native view" numbers came from the Surface Embed test build | MEASURED (corrected facts 11) |
| Evidence quality | macOS runs on a 30 Hz monitor or 30 Hz virtual display; Linux runs software-drawn arm64 Docker; 60 Hz never measured | MEASURED (testing § 3) |
| Dates | 46 stable 2027-01-05, EOL 2027-06-22; 44 EOL and 47 stable 2027-03-02 (all tentative); 48 stable ~2027-04-27 | SOURCED https://releases.electronjs.org/schedule; 48 INFERRED |

## 4. Design

### 4.1 Engine set-ups

| Set-up | Electron | Tab engine | Purpose | Exists today? |
|---|---|---|---|---|
| **C1 – target** | Ours (pinned in the lock) | `<webview>` + Surface Embed | What ships | No (spike only, on Chromium 155) |
| **C2 – same binary, old engine** | Ours | Native view | In-app fallback behind the internal switch (no user setting – Q-5); Windows default if its rows fail; A/B baseline for "Electron 46 vs engine" | No (needs the engine switch) |
| **C3 – stock fallback** | Stock 46, **same or newer line** than our last shipped build | Native view; `webviewTag` forced off whatever settings say | Code switch only (lock's `stock` entry), nightly CI lane (PLAN § 5) (changed 2026-12-20: PLAN § 5) | No |
| C0 – today | Stock 44.x | Native view | Baseline for "no worse than today" | Yes |

Dependencies:
- C2 and C3 need **package 0** of the app work (Electron 46 breaking changes: sync `safeStorage` in `lockHmac.ts` and `ApiKeyService.ts:216-218`, `utilityProcess.kill()`, node-pty on Node 26 / ABI 154). It ships inside the engine release (PLAN A1, D-02). (changed 2026-12-20: D-02)
- All of C1/C2/C3 need the **seam** (`BrowserSurface`, app package 1) and an engine switch that is a **build-capability check**: Surface Embed only when the running binary proves it is ours (§ 4.3), never on stock.
- The engine choice is per OS through the internal switch, so Windows can stay on C2 while macOS ships C1 (D-14). (changed 2026-12-20: D-14)

### 4.2 Getting our Electron onto every test machine

Design follows the distribution report (§ 5.1, § 7), which the challenge review confirmed:

1. **Lock file** `electron-engine.lock.json` in Erfana: per OS `engine` (`own` / `stock`), upstream version, our release tag, SHA-256 of each platform zip. Changed only in reviewed pull requests. It is the trust anchor (decision 13 as amended).
2. **`scripts/install-engine.mjs`** replaces `install-electron` locally (`postinstall`) and in `setup-node-with-retry`. For `own`: download by **tag** (never "latest" – the repo's "Latest" release is the upstream PR CI build `pr54314-ci-builds-2026-12-17`, MEASURED in distribution review), check SHA-256 against the lock, unpack into `node_modules/electron/dist`, write `path.txt`, `dist/version` and a marker `erfana-engine.json` holding the zip hash. `install.js` then sees Electron as installed and downloads nothing (MEASURED mechanism, `install.js:57-74`).
3. **No minisign in CI.** The minisign check runs once, when a person or agent updates the lock, with minisign ≥ 2 and `-x` (two of three keys are SLH-DSA; Ubuntu's apt minisign cannot read them – MEASURED/SOURCED). Keys stay as today (D-08), so this stays out of CI. (changed 2026-12-20: D-08, D-22)
4. **Exact version pin**: `electron` in `package.json` exact and equal to the lock's upstream version; a unit test fails otherwise, so a lone Dependabot bump goes red.
5. **Why not only `ELECTRON_OVERRIDE_DIST_PATH`:** any process that misses the variable silently runs stock (MEASURED `index.js`). Unpacking into `dist` makes every process pick ours. The variable stays useful for one-off runs against a local build.

### 4.3 Engine-identity check (new, must-have)

Our build keeps the upstream version text (G7 requires it – MEASURED `build/BUILD.md` § 5), so a log line saying "46.0.0" proves nothing. Rebranding (PLAN E6) changes the app name and bundle id, not `process.versions`.

Three independent signals (INFERRED design):

| Signal | Where | Proves |
|---|---|---|
| I1 – marker hash equals lock hash | e2e global setup; unit test | The unpacked binary came from the pinned zip |
| I2 – a `<webview>` shadow root holds `<embed type="application/x-chromium-surface-embed">` | e2e fixture at launch; packaged smoke | PR #54314 code is present (stock 46 builds `<webview>` from an iframe + `AttachInnerWebContents`, MEASURED in the decisions review) |
| I3 – optional features answer: fix 6 internal fullscreen event present; `Overlay.setPersistentOutline` answers (only if fix 4 ships – fix 4 is droppable) | e2e fixture | Which Erfana fixes are in this binary |

Every e2e run prints one line, for example `ENGINE: own v46.0.x-erfana.N (sha …) · tab engine webview · SE yes · outline CDP yes`, and **fails** when the expected set-up differs from the measured one. The packaged app cannot use I1 (code signing rewrites the binary – INFERRED), so packaged smoke uses I2 + I3. The same check makes C3 safe: on stock, I2 is false, so the switch forces the native view.

### 4.4 Test layers

| Layer | What it proves | Runs where | Set-ups |
|---|---|---|---|
| L0 – build gates G0, G7, G1, G2 | Series applies, versions match upstream, Electron's own spec subset vs a **recorded per-host baseline** (today each build needed a coordinator call on failures – MEASURED) | Each build machine | Ours |
| L1 – identity | § 4.3 | Every e2e launch, every packaged smoke | All |
| L2 – unit (Vitest) | Gate logic (G-1…G-5, G-12…G-15, G-24 of § 4.6), engine switch, lock/version pin, shadow list vs Electron's `web-view-methods.ts` | GitHub (`Unit tests`, `Coverage`) | Engine-independent |
| L3 – Playwright e2e | Browser-tab behaviour, hostile pages, gate attacks, visual baselines | Three headless runners (§ 4.5) | C1, C2, C3 |
| L4 – probe G3 | Surface Embed checks at Electron level | Linux CI automated; macOS and Windows on the machines | Ours |
| L5 – timing and perf | Budgets of § 4.8 | Physical screens for absolute numbers; VMs and xvfb only relative | C1 vs C2/C0 |
| L6 – manual three-OS checks | Real IME, DPI moves, Windows extras (§ 4.7) (changed 2026-12-20: screen readers dropped) | Owner + agent on physical machines | C1 vs baseline |
| L7 – packaged smoke (G6) | Signed, notarized app starts; fuses; ASAR integrity; terminal; tab loads a page; identity | `release.yml` dry run + clean macOS and Windows installs | C1 |

### 4.5 Test matrix

**Runners.**

| Runner | Arch | Our build usable? | Role | Limits |
|---|---|---|---|---|
| R-L: GitHub `ubuntu-latest` + Docker + xvfb (`E2E (Linux, xvfb)`, `Browser Isolation`, nightly) | x64 | Yes (Linux x64 is built) | The only lane that runs on every PR | Software drawing; frame numbers are relative only |
| R-L2: Docker on the owner's Linux x64 machine (Fedora) | x64 | Yes | Local own-build Linux runs; compile-canary host | Same software-drawing caveat |
| R-M: Tart VM on the Mac (`scripts/e2e-macos-vm.sh`) | arm64 | Yes | Nightly full macOS suite, both engines, with the screen locked | Virtual GPU and display: behaviour only. The script streams only git-tracked files, so the fetched zip needs its own copy step (MEASURED, testing § 5.3) |
| R-W: Hyper-V VM on the Windows x64 machine | x64 | Yes | Nightly full Windows suite, both engines – the first Erfana-level Windows Surface Embed coverage | PR #583 merged 2026-12-20 (PLAN T6). A Hyper-V guest likely draws in software (INFERRED) |
| Docker on the Mac (`npm run test:e2e:linux`) | arm64 | **No** – no Linux arm64 build; x64 under QEMU crashed (MEASURED) | Stock-engine runs only | D-35: no Linux arm64 build |
| Physical screens (Mac, Windows workstation, Linux desktop) | – | Yes | L5 absolute numbers, L6, daily use | Need a 60 Hz+ display; the measured Mac monitor ran at 30 Hz (MEASURED) |

**Suites × set-ups × runners** (target state, from the first C1 merge to `develop`):

| Suite | C1 (target) | C2 (same binary, native) | C3 (stock fallback) |
|---|---|---|---|
| Unit (L2) | every PR (engine-independent) | – | – |
| Identity (L1) | every run | every run | every run (must report "stock, SE no") |
| `browser-isolation` + gate attacks (G-22) | **every PR, R-L, required**; nightly R-M, R-W | nightly R-L | nightly R-L (changed 2026-12-20: PLAN § 5, T4) |
| Browser e2e (50 `browser-*` specs + new specs) | every PR on R-L (sharded); nightly R-M, R-W | nightly smoke (~15 specs) on R-L, R-M, R-W | nightly on R-L (changed 2026-12-20: PLAN § 5, T4) |
| Non-browser e2e | every PR on R-L on the shipped default binary | – | weekly |
| `visual` | own baselines per engine (`{platform}-{engine}` snapshot path) | – | existing baselines |
| `timing`, `perf`, `bench` | nightly R-L (relative); per release on physical screens | per release (baseline) | – |
| Engine-switch e2e (profile round trip C1→C2→C1, and C1→C3→C1 on the nightly lane, with cookies, local storage, IndexedDB, permissions, zoom, saved site settings, tab restore) | nightly R-L; per release on R-M, R-W | – | – |
| Probe G3 | every own build on R-L2; per release on Mac and Windows | – | – |

Tagging: specs that only make sense on one engine get `@engine:webview-only` / `@engine:view-only`; Playwright projects `electron-webview` and `electron-view` select by tag; untagged specs run on both. The migration map lists about 15 specs to rewrite (testing § 6.2, MEASURED there).

**Lane promotion rule** (INFERRED, follows the repo's existing practice): a new lane starts **advisory**. It becomes **required** after 10 consecutive green runs on `develop` with no flake-ledger entry. Branch protection matches check names and lives on GitHub, so each promotion is an owner action (open item OI-6).

**CI time** (INFERRED): adding C1 doubles the browser part of the Linux lane on each PR. Keep the shard count at 6 and keep C2 and C3 nightly to stay near today's wall time. Measure after the first week and record it in `docs/ci.md`.

### 4.6 Security gate suite (release blocker)

Rebuilt **in the Erfana repo** (the old gate code and results are gone – MEASURED). Source list: `research/security.md` § 6, with the challenge review's corrections applied. Runs on macOS arm64, Windows x64 and Linux x64 (X11; Wayland recorded), on our build with all fixes, OS sandbox on, inside Erfana.

| Group | Tests | Kind | Notes from the challenge reviews |
|---|---|---|---|
| Attach gate | G-1 gate output equals literal; G-2 ticket rules; G-3 `src` rules; G-4 unarmed guest closed; G-12 no sub-frames + null-frame check; G-14 main-window prefs | unit + e2e | G-1 must assert guest `webviewTag: false` **by name** (the `webpreferences` attribute has no allow-list – MEASURED); G-12 covers the null `embedderFrame` skip |
| Method shadowing | G-5 shadow list = Electron's full list minus allow-list (reads `web-view-methods.ts` at each bump); G-6 all 72 names refused from the host; G-7 early-call race; G-8 main path works, no flag leak | unit + e2e | The "34 call sites" count is not reproducible; G-5 is the real control |
| Event stripping | G-9 host receives **none of the 34** `webViewEvents` nor `will-frame-navigate` / `-ipc-message-host` beyond the allow-list; fullscreen still works | e2e | Count corrected from 36 to 34 (security challenge review) |
| Token hijack | G-10 raw `<embed>` with another tab's or window's token drives nothing | e2e | |
| Remount | G-11 tab switch, split move, **whole-group move**, page show/hide keep the page alive and pass attach-once | e2e | Ancestor `display:none` re-attach is unmeasured; group moves detach the element (MEASURED dockview code). Measure first (open item OI-2) |
| Keys and focus | G-16 keys after script focus (real OS keys via `xdotool` on Linux, `SendInput` on Windows, `CGEvent` on macOS); G-17 page cannot pull focus | e2e | Which `webContents` receives `before-input-event`: measured inside Erfana on macOS (T4.2, [probe](../../testing/engine-switch/probes/a4-macos-arm64-keys.md)) – the side that holds focus |
| Page-opened tabs | G-20 `SameSite=Strict` cookie and `Sec-Fetch-Site`; G-21 local-file provenance | e2e (two `*.test` hosts) | D-24 (test first). Covers today's "Open link in new tab" path too, on both engines |
| Robustness | G-19 host reload / renderer kill leaves 0 guests; G-23 50 debugger close cycles | e2e | |
| Fallback | G-15 on stock, `webviewTag` false and the native engine runs whatever settings say | unit + packaged smoke | |
| CDP | G-24 `Overlay.setPersistentOutline`, `clearPersistentOutlines`, `setPersistentOutlinesHidden` only with pinned params; fallback when absent | unit | All three are missing from `cdpAllowList.ts` today (MEASURED) |
| Others | G-12 CSP has `frame-src 'none'` and explicit `object-src 'self'` (IDs per `04` § 6; G-13 = other windows refuse attach); G-18 fullscreen; G-22 hostile pages on both engines; G-25 session pinning; G-26 fuses + ASAR integrity on our build; G-27 drag types; G-28 pointer guard | unit / e2e / packaging | `object-src` is already covered by `default-src 'self'` |
| Compromised host (own build, 162+) | G-29 malformed attach kills the renderer, not the app | Chromium browser test | On 160 two renderer-reachable CHECKs (`AttachConnector`, `SetSurfaceEmbed`) can crash the browser process. 160 ships in the first release with this accepted (needs a renderer exploit first – `04` § 4.11); G-29 is required from the 48 rebase (162+) on (changed 2026-12-20: D-01) |

### 4.7 IME, keyboard and Windows rows

From `research/a11y-ime-windows.md` § 6, with its review applied. Screen-reader support is dropped (owner 2026-12-20); its rows are removed. (changed 2026-12-20)

- **Baseline first.** The same K steps on today's engine (C0, and C2 once it exists), same machine, same day. (changed 2026-12-20: screen-reader baseline removed)
- **Common rules:** screen unlocked and Erfana in front (recorded in every result – earlier runs were invalid because of a locked screen); one fixed fixture page in `e2e/fixtures/`; build tag from L1 in every record; arm64 Windows and Linux-in-Docker results do not count for shipping.
- **Stop rows (per-OS default, not a release stop):** K1/K2 Japanese, Chinese, Korean per OS, K5 focus hand-back with IME, K9 modal key guard. **The Linux K rows are record-only** (D-13). (changed 2026-12-20: A5–A9 removed – screen-reader support dropped)
- **Windows rows W1–W8:** W1 probe + gate suite, W2 menus over a live page (menu layer is off on Windows today), W3 60 Hz resize, W4 DPI moves, W5 video overlay, W6 drag/drop, W7 sandbox/integrity, W8 Defender and SmartScreen on a clean install.
- **Scriptable rows** (K8–K10, W1–W3) run on every own build as an extension of G3. Manual rows re-run on (a) the release candidate, (b) every line hop, (c) any change to fix 2, the key guard or the outline patch. (changed 2026-12-20: A1, A3, A4, A11 removed)
- **Per-OS outcome** (D-14): if a Windows stop row fails and macOS passes, ship C1 on macOS and keep Windows on C2 through the internal switch. (changed 2026-12-20: D-14)

### 4.8 Timing and performance budgets

| Budget | Bar | Today's evidence | Where it counts |
|---|---|---|---|
| 025-NFR-004 highlight latency | p95 ≤ 50 ms | 25.6 ms on Linux arm64 Docker, 44.9.3, today's engine (MEASURED `docs/performance/browser-025-highlight.md`) | `bench` on C1 vs C2; physical Mac and Windows |
| 025-NFR-005 confirm → menu / Explain → terminal | ≤ 500 ms / ≤ 2 s p95 | Bench file exists | Same |
| Panel-resize gap | Frames off ≤ C0 on the same machine and day, no frame more than 2 device px off, at ≥ 60 Hz, from real screen captures (`05` P1) (changed 2026-12-20: `05` Q-X1 bar) | Only 30 Hz or software drawing so far | **New** harness on a physical 60 Hz+ screen, macOS and Windows |
| Select outline lag (only if fix 4 ships) | ≥ 99 % of moving frames within 1 px; idle and busy page; four scroll kinds | 0 of 1,103 frames on Chromium 155, 30 Hz; hover outline and bubble never measured | Physical 60 Hz Mac and Windows; first release keeps the bubble host-drawn unless measured |
| Cold start | ≤ 150 ms growth vs the previous release (025-NFR-010 method), median of 10 | Not measured on our build | Packaged C1 vs packaged previous release |
| Memory, 10 tabs | Recorded vs C0 and C2; over +10 % becomes a fix task (D-31) (changed 2026-12-20) | None | `05` P9 |
| Accessibility-on cost | Removed (changed 2026-12-20: screen-reader support dropped) | – | – |

Rules: timing projects run alone (they already use one worker – MEASURED); VM and xvfb results are relative only; every absolute result goes to `docs/performance/` with machine, display Hz, GPU state, build tag and raw JSON.

### 4.9 Build-side canaries (feed the test plan)

Owned by the build-pipeline section; listed here because the test plan depends on them.

| Tier | When | What | Status |
|---|---|---|---|
| T0 – apply check | Daily on a free GitHub-hosted runner of the public build repo (D-18) + on each new tag | Patches apply on our line, the next line and `main`; **plus a `lib/` type-check** (the canary missed TS2769, which stopped the first macOS and Linux release builds – MEASURED) | Not scheduled anywhere (MEASURED) |
| T1 – compile canary | Weekly on the Linux x64 machine | Testing build; patch tests; `webview.spec.ts`; probe G3; **plus Erfana's `browser-isolation` and browser smoke on that binary** (new) | Not running |
| T2 – release build | Every stable tag of the shipping line | All three machines, G0–G7 against recorded per-host baselines | Ran once, on beta.5, with hand decisions |
| Watches | Daily | PR #54314 activity; `kGuestViewMPArch` default; callers of `AttachInnerWebContents` | Not running |

### 4.10 Rollout ladder

Decision 9 stays: no shadow mode, ship when done. A short ladder still sits between "built" and "users have it" (INFERRED).

| Step | Who | Entry | Exit (measurable) |
|---|---|---|---|
| R0 – nightly app build on our Electron | Agent | Merge to `develop` | L1 + L3 green on C1 on R-L, R-M and R-W for **5 nights in a row** |
| R1 – owner daily use | Owner, daily work, C1 default | R0 exit; packaged release candidate from a **stable** Electron tag | Days used and issues found logged (RG-13), no fixed waiting period; every crash triaged in a dated log; stop rows K1, K2, K5, K9 recorded (changed 2026-12-20: D-29, Q-5, screen-reader rows dropped) |
| R2 – public pre-release | Removed: no public pre-release channel for the app (D-30); test pre-releases of the engine series are published on `erfana-engine` (PLAN E2b) (changed 2026-12-20: D-30) | – | – |
| R3 – release | `releasing-erfana` flow | PLAN § 6 evidence complete | – |

### 4.11 Release evidence checklist

(changed 2026-12-20: the gate table of this section is replaced by **PLAN.md § 6**, which lists RG-1…RG-23 as evidence the owner looks at before pressing publish. The rows below are kept as the detailed definitions; where they differ, PLAN.md § 6 wins.)

**First new-engine release.** Evidence for each row is a dated record under `docs/testing/` (or `docs/performance/`) that names the build tag from L1.

| # | Row | Evidence |
|---|---|---|
| RG-1 | Stable Electron only | The lock names an own build from a **stable 46.0.x** tag (no beta), not a pre-release; `release.yml` `prepare` refuses otherwise (changed 2026-12-20: D-01) |
| RG-2 | Clean provenance | Build came from a clean checkout of a pushed source tag, script-only BUILD-INFO, no `--clobber` on a promoted release, one clean rebuild done (build-pipeline section) |
| RG-3 | Build gates | G0, G7 green; G1 equal to or better than the recorded per-host baseline on all three; G2 green; G3 probe green on all three |
| RG-4 | Identity | L1 matches the lock on every e2e run and in the packaged app (I2 + I3) |
| RG-5 | Security suite | § 4.6 green on macOS arm64, Windows x64, Linux x64 X11; Wayland recorded (G-29 from the 48 rebase on) (changed 2026-12-20: D-13, D-01) |
| RG-6 | Hostile pages | `browser-isolation` green on C1 for the last 10 merges; C3 nightly (changed 2026-12-20: PLAN § 6) |
| RG-7 | Full e2e | Browser e2e green on C1 on R-L, R-M, and R-W if Windows ships C1; C2 smoke green; non-browser e2e green on the shipped binary; 0 open flake-ledger entries on browser specs |
| RG-8 | IME, keys and Windows | K/W stop rows per OS (§ 4.7). A Windows-only failure → Windows on C2 (D-14) (changed 2026-12-20: screen-reader rows dropped) |
| RG-9 | Performance | § 4.8 budgets measured on physical Mac and Windows at ≥ 60 Hz; memory recorded vs C0, not a gate; records committed (changed 2026-12-20: PLAN RG-9) |
| RG-10 | Four spike defects closed | Touch leak, misplaced right-click menu, tab drag blocked, `alert`/`confirm` returning at once – each with a test (Linux: `e2e/browser-webview-defects.e2e.ts`, [03 § 10 "As built (A10)"](03-app-migration.md#10-acceptance-criteria-measurable); Windows and macOS: their own tests) |
| RG-11 | Packaged smoke | Signed and notarized `.dmg`, signed `.exe`; fuse and integrity checks green; no `default_app.asar` in the package; terminal works; tab loads a page; clean macOS and Windows install (W8) |
| RG-12 | Fallback lane | C3 nightly lane green in the last 7 nights (changed 2026-12-20: replaces the timed drill – PLAN § 5) |
| RG-13 | Daily use | The owner's daily use of the candidate, logged (days used, issues found) (changed 2026-12-20: D-29) |
| RG-14 | Notices and naming | Notices file, source tag, naming (PLAN E5–E8, P5); build repo renamed and licensed, sample-credits release relabelled after a private copy, source line in release notes, modified-Electron entry in `THIRD-PARTY-LICENSES.md` (changed 2026-12-20: lawyer review removed – D-12) |
| RG-15 | Docs | Spec 025 NFR-001/002 and `docs/security.md` updated to the new engine |
| RG-16 … RG-23 | See PLAN.md § 6 | Audit, fire drill, both engines on the last 20 pushes, K evidence from this candidate's series, rebuild-compare, G-30/31/32 (RG-20 and RG-21 removed) (changed 2026-12-20: PLAN § 6) |

**Every later release** (no engine or series change): RG-1, RG-2, RG-3, RG-4, RG-6, RG-7 (Linux every PR, VMs nightly), RG-11, RG-12 (nightly lane), plus manual rows only if their re-run trigger fired (§ 4.7).

**Security fast path** (Q-4: one 7-day limit, weekly release train, 2 days for exploited bugs): new stable tag of our line → build (T2) → RG-1, RG-2, RG-3, RG-4, RG-6, RG-7 on R-L only, RG-11 → release. RG-8 and RG-9 and the 3-OS part of RG-5 are skipped unless the series changed semantically or the gate changed (class rule, `02` § 0 Y3); the Linux attack e2e of RG-5 always runs. Target: build start to "ready to publish" within 2 days (INFERRED; repeat-build time is unmeasured – measured first builds took 3.4 h Linux, ~4 h Windows, ~11 h macOS with hot-fixes). If our build cannot make the limit, use rollback level L-2 (stock fallback release). (changed 2026-12-20: Q-4)

### 4.12 Rollback path

| Level | What | Trigger | Reaches users | Time target |
|---|---|---|---|---|
| L-0 | Removed: no user setting (changed 2026-12-20: Q-5) | – | – | – |
| L-1 – default flip release | Erfana release with the per-OS lock `engine` unchanged but tab default `view` (C2) on the affected OS, through the internal switch | Browser-tab bug in the field, binary is fine | Next download | Normal release (≤ 1 day, INFERRED) |
| L-2 – stock fallback release | Lock `engine: stock` for the affected OS; stock Electron of the **same or newer line**; native view; `webviewTag` forced off | Our build cannot meet the security limit, or the binary itself is faulty | Next download | Untested end to end until that day – the accepted cost (PLAN § 5) (changed 2026-12-20: no drill target) |
| L-3 – previous Erfana release | Users reinstall the older version (A12 protects the profile) | Last resort only | Manual | – |

Notes:
- **Profile risk.** An older Chromium opening a newer profile reads it "to the extent possible" and may lose site data (SOURCED https://chromium.googlesource.com/chromium/src/+/HEAD/docs/user_data_storage.md). Electron partitions were not measured. Hence "same or newer line" for L-2, the A12 profile guard, and a warning in L-3 notes.
- **No auto-update.** Every level reaches a user only when they download (the owner informs users – Q-2). Rollback notes go in the release notes and on the download page. (changed 2026-12-20: Q-2)
- **Drill:** removed – the nightly C3 lane (RG-12) is the evidence (PLAN § 5). (changed 2026-12-20)
- **Per OS.** The lock carries one entry per OS, so a Windows-only rollback does not touch macOS.

## 5. Tasks

(changed 2026-12-20: the person-day effort column, the "In 62–110?" column and the totals are removed – D-04.)

| # | Task | Depends on |
|---|---|---|
| T1 | Private copy of the PR #54314 test builds held in the build repo's `pr54314-ci-builds-2026-12-17` release before it is relabelled (PLAN E5 step 1; the upstream artifacts expire 2026-12-23 20:38 UTC) (changed 2026-12-20: D-17) | – |
| T2 | One-spec Playwright smoke on our Linux x64 build (Playwright 1.64.1 with Electron 46 is unproven) | none |
| T3 | Lock file + `install-engine.mjs` + setup-action change + exact version pin and its unit test | none |
| T4 | Identity check I1–I3: global setup, fixture, reporter line, packaged-smoke hook | T3 |
| T5 | Engine tags and per-engine Playwright projects; visual baselines per engine | app pkg 1 (seam) |
| T6 | Linux lane on our build: `e2e-linux.yml` and `browser-isolation.yml` for C1 every PR, C2 and C3 nightly, advisory first (changed 2026-12-20: PLAN T4) | T3, T4 |
| T7 | macOS Tart VM lane: copy fetched zip into the VM; nightly C1 + C2 | T3, T4 |
| T8 | Windows Hyper-V lane: PR #583 merged 2026-12-20; add C1 + C2 nightly | PR #583 |
| T9 | Fixture page + baseline K runs on today's engine (C0) and C2 on all three OSes (changed 2026-12-20: screen-reader rows dropped) | none |
| T10 | Security gate suite § 4.6 as tests in the repo (G-01…G-32) | app pkg 2 (gate code) |
| T11 | Probe G3 automated on Linux (R-L2) and run W1 on Windows | our build |
| T12 | Timing harness on physical 60 Hz+ screens (panel resize, outline), plus cold start and memory runs | T4 |
| T13 | Engine-switch e2e (profile round trips) (changed 2026-12-20: fallback drill script removed – PLAN § 5) | package 0, seam, T3 |
| T14 | `release.yml` changes: `prepare` checks lock (not beta, not pre-release, hashes), cleaned `electronDist` (remove `default_app.asar` and Windows `version`), source line in notes; own-build dry run | T3 |
| T15 | Packaged smoke G6 on clean macOS and Windows, incl. W8 | T14 |
| T16 | Erfana smoke hooked into the weekly compile canary (T1 tier) | build-pipeline canary |
| T17 | Daily-use kit: install script for the owner build, crash/bug log template, daily check | T14 |
| T18 | Release evidence checker: machine-readable checklist + script that lists every PLAN § 6 row with a link or "missing", and flags a record that names another build tag (PLAN T11) (changed 2026-12-20: PLAN § 6) | T4 |
| T19 | Security fast-path runbook + one timed rehearsal | T14, build pipeline |
| T20 | Manual K/W runs on the release candidate (C1), scored against T9 (changed 2026-12-20: screen-reader rows dropped) | release candidate, app work done |

**Order (INFERRED):**
1. Now (independent of app work): T1 (deadline), T2, T3, T4, T9, T11.
2. With app packages 0–2: T5, T6, T7, T13, T10 (grows with the gate).
3. Parallel: T8.
4. Once the release candidate exists: T12, T14, T15, T16, T18, T19, T20.
5. Then owner daily use of the candidate (logged) → evidence check → release. (changed 2026-12-20: D-29)

## 6. Dependencies

| Dependency | Needed by | Owner question / section |
|---|---|---|
| App package 0 (Electron 46 breaking changes, node-pty on Node 26) | C2, C3 on 46+, T13 | Answered: ships inside the engine release (D-02) (changed 2026-12-20) |
| Seam and engine switch (app package 1) | T5, T13, all C2 runs | App migration section |
| Gate code (app package 2) | T10 | Security section |
| Release candidate on erfana-engine 46 | T12, T14, T15, T20, RG-1 | Answered: erfana-engine 46 (D-01) (changed 2026-12-20) |
| Per-host G1 baselines, clean-rebuild provenance, canary schedule | RG-2, RG-3, T16, T19 | Build-pipeline section; D-07, D-18 |
| PR #583 Windows runner | T8, RG-7 on Windows | Merged 2026-12-20 |
| Signing keys | Lock update script | Answered: as today, minisign 2.x with `-x` (D-08) (changed 2026-12-20) |
| Repo rename and notices | RG-14 | Answered: rename, licence file, "not official Electron" note; no lawyer (D-12, D-23/D-37) (changed 2026-12-20) |
| Security clock | Fast path timing | Answered (Q-4) |
| Per-OS ship on a Windows failure | RG-8, lock format | Answered (D-14) |

## 7. Risks and mitigations

| Risk | Tag | Mitigation |
|---|---|---|
| A run on stock passes while everyone believes it ran on ours | INFERRED (same version text – MEASURED) | L1 identity check on every run; release fails on mismatch |
| Beta evidence mistaken for release evidence | INFERRED | RG-1; every record names the build tag; T18 checker rejects records from another tag |
| Windows runner not ready, so Windows gets no Erfana-level coverage | MEASURED (PR #583 had it off; merged 2026-12-20) | T8 early; physical Windows machine as stop-gap; per-OS default |
| Timing evidence only at 30 Hz or in software | MEASURED | T12 on physical 60 Hz+ screens; VM numbers relative only |
| Remount (attach-once) breaks on tab switch or group move | INFERRED (re-attach unmeasured) | Measure first (OI-2); G-11 covers whole-group moves |
| Chromium 160 browser-process CHECKs reachable from a compromised host | SOURCED in code | Accepted on 160 (needs a renderer exploit); G-29 required from the 48 rebase (162+) (changed 2026-12-20: D-01) |
| CI time doubles | INFERRED | C2 and C3 nightly only; measure after week one |
| Testing-build DCHECK crashes may or may not appear in release builds | MEASURED in testing builds only | Gate on release builds only; P9 touch check on a release build |
| Fix 5 DCHECK race (2 of 5) | MEASURED | Run fix 5's Chromium tests once; touch emulation off in device presets until measured (secondary call) |
| Security fast path too slow (repeat-build time unknown) | MEASURED gap | Time a repeat build early (build section); L-2 stock fallback if a limit would be missed |
| Profile data loss on rollback to an older Chromium | SOURCED (soft) / unmeasured for Electron partitions | Same-or-newer-line rule; T13 round-trip test; A12 profile guard; warning in L-3 notes |
| Owner time becomes the bottleneck | INFERRED | Agent prepares, records and scores; owner presses keys only for IME; batch per OS (changed 2026-12-20: owner-hour and dogfood figures removed) |
| Visual baselines churn | INFERRED | Separate `{platform}-{engine}` baselines |

## 8. Acceptance criteria (for this section's work)

1. `npm ci` on a clean checkout with the lock set to `own` puts our zip in `node_modules/electron/dist`; the marker hash equals the lock hash (command output recorded).
2. A deliberately swapped stock binary makes the e2e run fail in global setup with an identity error (negative test in CI).
3. `E2E (Linux, xvfb)` and `Browser Isolation` run C1 on every PR and C3 nightly; each run prints the `ENGINE:` line; 10 consecutive green runs on `develop` before promotion to required. (changed 2026-12-20: PLAN T4)
4. R-M and R-W nightly runs complete C1 full + C2 smoke for 5 nights in a row (R0 exit).
5. All rows of § 4.6 exist as tests in the Erfana repo and pass on three OSes on the release candidate; the result file names the build tag.
6. Stop rows of § 4.7 have dated records per OS with baseline vs C1 scores.
7. § 4.8 budgets have committed records from physical 60 Hz+ screens on macOS and Windows.
8. A `release.yml` dry run with `engine: own` produces a signed, notarized `.dmg` and a signed `.exe` with no `default_app.asar`, all fuse and integrity checks green.
9. The nightly C3 lane is green for the last 7 nights before a release (RG-12). (changed 2026-12-20: replaces the fallback drill – PLAN § 5)
10. The T18 checker reports every PLAN § 6 row with evidence for the release candidate's build tag before the release tag is pushed. (changed 2026-12-20: PLAN § 6)

## 9. Open items

| # | Item | Why open |
|---|---|---|
| OI-1 | Closed: Linux e2e on our build only on x64; no Linux arm64 build (D-35) (changed 2026-12-20) | – |
| OI-2 | Does dockview's ancestor `display:none` cause a guest re-attach on our build? | Unmeasured; decides the page-host design and G-11 |
| OI-3 | Closed: no fixed dogfood period (D-29, RG-13); no public pre-release channel for the app (D-30) (changed 2026-12-20) | – |
| OI-4 | Memory: closed – recorded, over +10 % is a fix task (D-31). Which machine and monitor are the reference for absolute budgets? (changed 2026-12-20) | The measured Mac monitor was 30 Hz |
| OI-5 | Closed: private copy before relabelling (PLAN E5, D-17) (changed 2026-12-20) | – |
| OI-6 | Each lane promotion to a required check is a GitHub-side branch-protection change | Owner action |
| OI-7 | Playwright 1.64.1 with Electron 46 / Chromium 160 is untested | T2 answers it |
| OI-8 | Which `webContents` receives `before-input-event` for page keys on 160 | Every key and IME rule depends on it |
| OI-9 | Removed: Windows "unavailable" container for screen readers (changed 2026-12-20: screen-reader support dropped) | – |
| OI-10 | Repeat-build time per machine | Decides whether the security fast path fits the 7-day limit |
| OI-11 | Closed: all owner questions answered 2026-12-19/20 – see `../owner-decisions.md` (changed 2026-12-20) | – |
