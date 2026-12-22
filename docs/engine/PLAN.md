# Master plan v2 – Erfana's browser tab on Surface Embed, shipped on erfana-engine

Date: 2026-12-19 · Version 2 (replaces version 1, not kept) · Status: accepted plan, in progress (owner decisions of 2026-12-19 and 2026-12-20 applied) · Nothing was built, installed, committed or published to write it.

Tags: **MEASURED** = checked in a named file or by a command. **SOURCED** = public page. **INFERRED** = reasoning. Every machine time below is an **estimate** unless tagged MEASURED. This plan contains no person-days and no human-work calendar: the work is done by AI agents in parallel on the owner's three machines, and it is planned by work streams, dependencies and machine time.

**What overrides what.** This file wins over `plan/01`–`07` and their § 0 blocks wherever they conflict. The sections stay valid as the detailed design (task text, test IDs G-01…G-32, K/W rows, lock schema). Owner decisions are in [owner-decisions.md](owner-decisions.md).

---

## 1. One-page summary (plain English)

**What we are doing.** Today the web page in Erfana's browser tab floats as a separate layer on top of Erfana's window, so Erfana's menus, find bar and Select outline cannot be drawn over it; Erfana fakes it with helper windows and still pictures. We move the page *into* Erfana's own screen using Chromium's new "Surface Embed" technology. Stock Electron cannot do that yet, so Erfana ships on **its own build of Electron ("erfana-engine")** – Electron 46 plus the upstream Surface Embed change and our own fixes.

**How it is done.** Like a big, heavy, fast train: seven work streams run at the same time, carried by AI agents on your three machines (Mac, Windows, Linux). When a problem shows up, we fix it – in Erfana's code or by patching our own Electron/Chromium. There are no stop points and no go/no-go meetings. What stays is **measured proof**: every stream ends with checks that produce numbers or logs, never "most likely".

**What changed from version 1, because of your decisions.**
- No person-day totals, no month-by-month human calendar – streams, dependencies and machine hours instead.
- No "kill probes" and no stop rules. The early tests still run first, because their results steer the design, but they do not stop anything.
- The first new-engine release ships on **erfana-engine 46** with all our fixes. Moving to 48 and later 50 is a normal "rebase" stream (re-applying our changes on a newer Electron).
- No separate stock-Electron releases (no 44.x, no stock 46, no stock 48). Erfana stays on stock 44.9.3 until the first new-engine release.
- The stock-Electron safety net stays **only as a switch in code**, because it is cheap (§ 5).
- Legal: you carry it. The lawyer, legal gates and legal tasks are removed. Kept: generating the licence-notices file, source tags, and naming of the binary and the repo.
- Signing keys: kept as today (owner decision D-08).
- The build repo is renamed `qodeca/erfana-electron` → `qodeca/erfana-engine`; the old "Latest" test release is relabelled after a private copy is taken.

**The seven streams** (detail in § 3):

| Stream | In one line | Runs where |
|---|---|---|
| E – Engine build ×3 OS | Build, harden, name and publish erfana-engine 46 for macOS, Windows, Linux | All three machines (nights) |
| A – App migration | Rework Erfana's browser tab to use the new engine, keep the old engine as a switch | Agents anywhere; checks on Linux CI |
| S – Security gate | The lock that keeps web pages away from Erfana's own powers, and the 32 attack tests | Agents anywhere; attack runs on all 3 OS |
| M – Measurements | Asian-language input (IME), keys and focus, Windows, smoothness, memory – measured against today | Physical Mac and Windows; Linux recorded only |
| T – Tests on 3 headless runners | Linux CI, macOS VM, Windows VM run the full test suite on both engines | GitHub runner + Linux box, Mac (Tart VM), Windows (Hyper-V VM) |
| P – Packaging and distribution | Get our engine into Erfana builds, installers and releases safely | Agents; release dry run on GitHub |
| U – Rebase and update automation | Watchers, nightly checks, unattended builds, weekly security release, move to 48 | GitHub runner + all three machines |

**Machine time on the critical path (estimate).** About **3–5 nights** of build-machine time (first 46 builds, one or two series rebuilds, the clean release build, release verification), plus however many fix-and-rebuild loops the agents need. The calendar length is set by those agent loops, not by a human work estimate. A full build cycle is planned at **6–10 h per OS**; measured beta.5 cycles were 3–5 h on the clean path and ~11 h on the Mac with hot fixes (MEASURED, `research/build-pipeline.md`, `research/testing.md`).

**Fixed outside dates** (Electron's schedule, SOURCED https://releases.electronjs.org/schedule, tentative):
- Electron 46 stable **2027-01-05**; 44 (Erfana today) loses support **2027-03-02**; 46 loses support **2027-06-22**.
- Consequence: the **48 rebase must ship before 2027-06-22** (target 2027-06-08). An aim for the first new-engine release – a target, not an estimate – is **before 2027-03-02**, so Erfana is never long on unsupported Electron.

**What still needs you** (§ 8): no open decisions – all 7 were answered 2026-12-19 15:02 and 15:11 ([owner-decisions.md](owner-decisions.md) § Owner answers); short IME confirmation sessions; using the release candidate day to day; pressing "publish".

**Biggest risks now** (§ 9): Electron 44 support ends before we may ship (accepted by you); a security release needs you to publish, except that an agent may publish an all-green one after 48 h without your answer (Q-3).

---

## 2. Owner decisions applied

| Decision | Effect on the plan |
|---|---|
| D-01 ship on erfana-engine 46 | Ship line is fixed: newest **46.0.x** stable tag when the release candidate is cut. Old ship-line rule (49/50) withdrawn. 48 and 50 come through stream U (rebase). |
| 2026-12-20 drop screen-reader support | All screen-reader rows (VoiceOver, NVDA, Narrator) and M7 removed; the Windows fallback to C2 now covers only failing K (keys/IME) rows |
| 2026-12-20 publish test pre-releases | E2b approved: series builds go out as "test build, not for use" pre-releases on `erfana-engine` |
| D-02 no separate stock-Electron releases | Old tasks `02` T01 (44.x release), `03` P0-as-release, `02` T27 (stock 46/48 releases) and the stock-release milestones removed. `03` P0 code (Electron 46 changes) stays, but ships inside the engine release. |
| D-03 (closed) | "Engine and Electron major never in one release" cannot hold, since the first release changes both. Replacement: the same binary runs both engines (C1 new, C2 old – § 5), so every test compares C1 vs C2 (engine effect) and C2 vs C0 (Electron 44 → 46 effect). |
| D-04 no kill probes, no stop points | Phase 0 becomes task A0 "early measurements" – first in stream A, feeds the design, stops nothing. Kill rule (`03` Z3), re-plan checkpoints and go/no-go reports removed. |
| D-08 keys as today | `01` X2 (key store, script-only signer), T21, D-22 re-key withdrawn. Hash pins in the lock file stay the trust anchor. Signing keys: kept as today (owner decision D-08). |
| D-12 owner takes legal responsibility | Lawyer, RG-14 legal part, `07` P-16/P-17/P-18, CRA step (`02` Y7), Chromium source archive hosting (`07` P-5, `02` Y6) and the codec-free fallback (`07` P-15) removed. Kept: licence-notices file (E7), source tags (E8), binary and repo naming (E5, E6). |
| D-17 relabel "Latest" after a private copy | Task E5 step 1–2. |
| D-23/D-37 rename to `qodeca/erfana-engine` | Task E5 step 3–5. |
| In-flight Mac build | Another agent is building `46-x-y` on the Mac now (port-check resolver fix for the #56378 backport first). This plan does **not** touch that agent's engine clone; that run is task E0. |

---

## 3. Work streams

Format per task: what · **needs** (dependencies) · **runs on** (agent and machine) · **done when** (measurable check). Old IDs in brackets map to `plan/01`–`07`. Tasks inside a stream run in the order listed unless "parallel" is said.

Agent roles: **build agent** (one Claude Code session per build machine), **coordinator** (Mac, merges results, owns the lock file), **app agents** (Erfana repo, on the machine the step's **Runs on** names – see "Who does what" below – several in parallel, each on a `feature/<name>` branch), **review agent** (one final review per change – the owner's "avoid review spirals" rule).

### Who does what – by machine (owner 2026-12-20)

Owner, 2026-12-20: "tests for linux should be written by erfana-linux and tests for windows should be written and tested by erfana-windows … revise the entire plan so those agents are taking care of the work which supposed to be done by them because their environment better suites those tasks."

A step goes to the machine whose environment proves it. The **Runs on** column below names that machine.

| Machine | Owns |
|---|---|
| **Linux host** (`erfana-linux`, x64) | Every step proven by own-engine e2e on Linux: the `<webview>` page host and everything built on it (A3–A10, S4–S6), Linux CI lanes (T3, T4, T9), Linux builds and Testing builds (E2, E4, U5, U6). It writes and runs all Linux tests. It may run several app agents in parallel, each in its own worktree. |
| **Windows host** (`erfana-windows`, x64) | Every Windows test and every Windows-only change: Windows parts of A1, A4, A7, A9, A10, S6, M4, M5; the Hyper-V lane (T6); IME, DPI and timing on the physical box (M2, M6, M8, M9, M11); the soak (M12); rebuild-and-compare in a Hyper-V Linux guest (E12); Windows builds. It writes and runs all Windows tests. |
| **Mac** (coordinator + Mac agents) | Coordination: PRs, merge queue, lock file, owner questions. macOS tests in the Tart VM on our engine (`ERFANA_ENGINE=own npm run test:e2e`); macOS builds; platform-free work proven by unit tests (scripts, schema, packaging P1–P9, docs S10/A14, design cards A11, identity S3/T2). |

Rules for the coordinator:
- A cross-OS feature is built where its engine path runs (Linux for `<webview>`); each other OS host then writes and runs that feature's tests on its own OS.
- The Mac does not write or run Linux or Windows tests, and does not emulate another OS (no `linux-x64` under Rosetta, no own-engine Linux runs in Docker on the Mac).
- Docker on the Mac (Colima) is used only for quick stock-engine checks of Mac-made changes.
- A machine that is idle gets the next step it owns; work is not moved to the Mac because the Mac is free.

### Stream E – Engine build (erfana-engine, three OS)

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| E0 | **Done 2026-12-19** (v46.0.0-beta.6-erfana.0 built on all 3 OS, no upload). Port-check resolver fix for the #56378 backport; no-upload compile of `46-x-y` head on the Mac | – | Mac, 6–10 h | Report on branch `reports/macos-arm64-46xy-0`: G0 and G7 pass, G1 0 unexplained failures, measured compile time, hardware read by script (`sysctl`, `sw_vers`) |
| E1 | Inspect the Windows and Linux build hosts: free disk, scheduler, desktop session, GPU, toolchain; fix the beta.5 report's wrong hardware line [01-T1, X-MCH] | – | Windows + Linux build agents, < 1 h | One host-facts file per machine with raw command output; ≥ 250 GB free for a new root, or a named clean-up list |
| E2 | No-upload compile of `46-x-y` on Windows and Linux, in parallel | E0's resolver commit pushed; E1 | Windows + Linux, 6–10 h each | Same checks as E0, per OS |
| E2b | **Test pre-release of the series** (added 2026-12-20 by the soundness check: before this, only E9 published a build, so T4/T5/T6 and every "green on CI with C1" check had no engine to download until the release candidate): publish the newest series build per OS as a pre-release on `erfana-engine`, titled "test build, not for use", never "Latest"; repeat after each E13 patch loop that A/S/M/T need on CI | E2 (later: each E13 loop); E7 for the notices file once it exists | Build agents, < 1 h upload per OS | `gh release view` lists 3 OS zips with SHA-256; P2 can install it by tag |
| E3 | Script hardening [01-T2, T3, T7, R-L3]: clean checkout of a pushed source tag, BUILD-INFO written only by script, no `--clobber` on a promoted release, publish refuses a non-pre-release, licence-file check, `--clean-out`, `--drop`, `caffeinate`, cache-token fail, explicit `--version` | – (parallel with E0–E2; lands after E0 finishes) | Build agent, small | One forced-failure run per guard shows the expected refusal; a hand-edited BUILD-INFO is rejected |
| E4 | Series quality [01-T10, T11]: test commits for fixes 1, 2, 4, 5 and 9; run the fix 4/5 Chromium tests; chase the fix 5 DCHECK race (2 of 5 runs failed – MEASURED, `decisions.md` fact 9) | E2 (a build tree) | Linux (Testing build, DCHECKs on), 2–4 h | Tests are in the series; fix 5 shows 0 DCHECK failures in 20 runs |
| E5 | Repo rename, in order: (1) private copy of every asset of release `pr54314-ci-builds-2026-12-17` with SHA-256 list; (2) relabel it – not "Latest", title and body say "upstream PR CI test build, sample credits, not for use"; (3) rename `qodeca/erfana-electron` → `qodeca/erfana-engine`; (4) add licence file and "not official Electron" note; release titles no longer read like official Electron; (5) update the remote URL in the local clone and scripts **only after E0 has finished** [07 P-1–P-3 technical part, 01-T14] | Step 1 soon: the upstream PR test files expire 2026-12-23 20:38 UTC (MEASURED, `decisions.md` fact 12), the release holds the only other copy | Coordinator, < 1 h + upload/download time | Private copy hashes equal the release's; `gh repo view qodeca/erfana-engine` works; the old URL redirects (GitHub keeps redirects after a rename – SOURCED https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository); "Latest" is not the PR build |
| E6 | Binary naming [07 P-14, 01-T19]: the shipped app never shows "Electron" as its name; visible `-erfana.N` suffix in About and the `ENGINE:` line, while `process.versions.electron` stays the upstream text (G7 needs it) **Done 2026-12-22:** packed from the own engine (erfana.2, macOS, unsigned `--dir`), Info.plist reads CFBundleName/DisplayName/Executable `Erfana`, CFBundleIdentifier `com.erfana.app`, icon `icon.icns` (Erfana's, not `electron.icns`), helpers `Erfana Helper…`; the About and `ENGINE:` lines carry `-erfana.N` (A13). Added: `afterExtract` drops Electron's demo app `default_app.asar`, which electron-builder keeps for a custom `electronDist`; afterPack refuses a bundle named Electron (`scripts/packagedName.js`). `Electron Framework.framework` keeps its upstream name (internal, never shown). | E2, P3 | Build agent + app agent | Packaged Erfana shows Erfana name, bundle id and icon (read from `Info.plist` / file properties); G7 green |
| E7 | Licence-notices file: generate the real Chromium credits (not sample credits) from each build tree; ship it in every zip; publish refuses a zip without it [07 P-12 technical part] | E3 | Build agents | File present in each zip, made by script, non-empty, entry count recorded; forced missing-file test refused |
| E8 | Source tags [01-T16]: source fork of `electron/electron` with our series; publish pushes `v46.0.x-erfana.N` pointing at the exact tree built | E3 | Coordinator | For each published build, tag exists and its tree hash equals BUILD-INFO's |
| E9 | **Release candidate build**: clean build of the newest `v46.0.x` tag on all three OS, signed with today's keys, verified with minisign 2.x `-x`, published as pre-release on `erfana-engine`, source tag pushed [01-T13] | E2–E8; series frozen for this candidate (the E13 fixes merged so far; a fix found by this candidate's own security, keyboard and soak checks goes into the next candidate, so E9 repeats) | All three machines in parallel, 6–10 h (Mac usually last) | Every row of `01` § 5 "done" on 3 OS; SHA-256 per zip recorded for the lock file |
| E10 | Repeat-build measurement [01-T9, 02-T12] | E2 | All three, one night | Measured repeat-build time per OS in the report |
| E11 | Record PGO and toolchain hashes; keep debug symbols privately for every shipped build [01-T12, T17] | E9 | Build agents | Hashes in BUILD-INFO; symbols stored, location recorded |
| E12 | Rebuild-and-compare [01-T20]: rebuild Linux x64 of the candidate on a second machine – an Ubuntu x64 guest in Hyper-V on the Windows box, not WSL2 (feasibility checked 2026-12-22: [e12-rebuild-feasibility.md](e12-rebuild-feasibility.md)) – and compare tree hash + `diffoscope` of the zip | E9 | Windows box (Hyper-V Linux guest), 6–10 h | Record of byte-equal, or the list of difference classes with a written explanation |
| E13 | **Fix slot – patch our distro.** Problems found by streams A, S, M, T that sit in Chromium or Electron become patches here (likely first candidates: `inert`/focus hand-back still broken in 160 – MEASURED, `decisions.md` fact 15; touch leak). Patched: a cross-site frame under device emulation laid out at its box divided by the emulated pixel ratio (upstream CL 8459645) – `erfana_keep_compositor_dsf_in_remote_frame_screen_infos.patch` in `qodeca/erfana-engine` (Linux build proven). Noted, not patched: the same pattern in `components/surface_embed/renderer/surface_embed_web_plugin.cc` for a `<webview>` inside an emulated page, which Erfana never has | Findings | Build agent; incremental rebuild 2–8 min for Electron-side changes (MEASURED), Chromium-side est. 0.5–3 h per OS | Each patch has a test in the series, passes port-check, and its finding's check turns green |

### Stream A – App migration (Erfana repo)

Design detail: `plan/03`. Work lands on `develop` (Q-1, owner 2026-12-19 15:02: "Take the fastest approach … of course you can't compromise quality"; confirmed 2026-12-20: on `develop`).

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| A0 | **Early measurements** (was Phase 0 / kill probes; now design input only): attach count when a tab is hidden or its dockview group moves (P-1); which `webContents` gets the keys (K0); shadow root present before attach (O-3); `alert`/`confirm` really seen; fix 2 on Chromium 160 | The existing `v46.0.0-beta.5-erfana.1` builds (all 3 OS, MEASURED fact 6) – **no wait for E0** | App agent; Mac + Windows + Linux, < 1 night each | Numbers in `docs/testing/engine-switch/probes/`; any result that changes the design is written into A3/A4 before they start |
| A1 | Electron 46 app changes [03-P0]: async `safeStorage` in `lockHmac.ts` and `ApiKeyService.ts:216-218`, `utilityProcess.kill()` escalation, node-pty for Node 26 / ABI 154, 45/46 breaking-change checklist | E2b, P2 (for the e2e check on C2) | **Linux host** (Linux e2e on C1) + **Windows host** (`safeStorage`, node-pty, Windows e2e) + **Mac** (macOS e2e in the Tart VM) | Unit + e2e green on erfana-engine 46 (C2) |
| A2 | `BrowserSurface` seam, native back end only; ESLint rule; engine selector reading the `ENGINE` constant (S3) [03-P1] | – | App agent | Merged; full e2e unchanged (AC-1, no behaviour change) |
| A3 | Page host (body-level or in-panel, chosen by A0), overlay portals, drag click-through [03-P3] | A0, A2, S4 | **Linux host** | `03` AC for P3 green on Linux CI with C1 |
| A4 | KeyGuard, `claimFocus`, focus hand-back, mouse router; main-side key guard **and** fix 2 [03-P4] | A3; fix 2 result (A0/E13) | **Linux host** (code, Linux tests) + **Windows host** (Windows key and focus tests) + **Mac** (macOS tests) | G-16, G-17, K9 green |
| A5 | Device mode; touch emulation off in phone/tablet presets until fix 5 is measured [03-P5] | A3, E4 | **Linux host** | `03` P5 checks green |
| A6 | Select outline client: feature-detect, CDP allow-list (S5) [03-P6]; the screen-reader path is dropped (owner 2026-12-20) | A3; fix 4 tests (E4) | **Linux host** | G-24 green; outline drawn by Chromium on C1 |
| A7 | Menus, find bar, suggestions as DOM over the page; still pictures bypassed; 500 ms pointer guard [03-P7] | A3 | **Linux host** (code, Linux tests) + **Windows host** and **Mac** (their OS tests) | G-28 green; menus match the layer menus elsewhere (one UI convention) |
| A8 | Page-opened tabs and pop-ups: run G-20/G-21 on both engines first, change the design only if the risk is confirmed [03-P8] | S4 | **Linux host** | G-20, G-21 green |
| A9 | Behaviour checks: dialogs, zoom, fullscreen (fix 6), downloads, permissions, drag types [03-P9] | A3 | **Linux host** (code, Linux tests) + **Windows host** and **Mac** (their OS tests) | G-18, G-27 recorded; each check has a test |
| A10 | Close the four spike defects with tests: touch leak, misplaced right-click menu, tab drag blocked, `alert`/`confirm` returning at once (RG-10) | A3–A9 | **Linux host** + **Windows host** and **Mac** (their OS tests) | Four tests green on C1 |
| A11 | Per-OS default table behind the internal engine switch – **no user setting** (Q-5, owner 2026-12-19 15:11: "No settings"); design-system `proposed` cards for the page-region label and the host-drawn bubble; one-UI-convention check [03-P12] | A2 | **Mac** + `erfana:design` | `npm run design -- --check` green; cards exist |
| A12 | **Dropped** (owner 2026-12-20: "Do we really need any protection? noone is using browser in erfana right now"). Was: start-up check that refuses to open a profile written by a newer Chromium and offers a copy (R-L4). More important now: the first release moves profiles from Chromium 152 to 160 | A1 | App agent | Test: a 160 profile opened by a 152-based Erfana build is refused with a copy offer, no data loss |
| A13 | `ENGINE:` line in About box and logs; first-run and release-note text explaining the new engine (v1 § 10 items 9, 17) | S3 | **Mac** + `erfana:ux-writer` | Line present in About and log; text reviewed |
| A14 | Docs per landing: CLAUDE.md (version, Node, required checks, Menu layer invariant), `docs/ci.md`, `docs/testing/e2e-testing.md`, `docs/windows/implementation-plan.md`, AGENTS.md, CHANGELOG; **one ADR 0014 revision** recording all owner decisions of 2026-12-19 [03-P11, X-ADR] | each landing | Docs agent | `npm run lint` and design check green; ADR lists D-01…D-37 outcomes |
| A15 | **Electron pin flip**: `electron` exact 46.0.x in `package.json` + lock `own` for all OS; from here every build of the branch is the new engine | E9, P1, P2, T4 | Coordinator | Required checks green on the flipped branch with `ENGINE: own` in every run |

### Stream S – Security gate

Design detail: `plan/04` (test register G-01…G-32 in § 6; identity in § 4.10).

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| S1 | Threat model into `docs/security.md`, incl. T26 (Surface Embed has no consumer in Chrome – watch and fuzz) [04-S1] | – | Security agent | Doc merged; the row with its controls |
| S2 | Main-window hardening: CSP `frame-src 'none'` and explicit `object-src 'self'`, refusals, sanitizer guard [04-S2]. Works on stock 44 too, so it can land first | – | **Windows host** (done) | G-12, G-14 green |
| S3 | **Engine identity, one design** [04-S10, § 4.10]: build-time `ENGINE` constant inside `app.asar`; hash checks at install, test and package time; fail-closed shadow-root self-test before the first attach – on stock it forces the native view | P1 | **Mac** | G-30 green; G-15 green with every setting/env/switch combination |
| S4 | Attach gate, tickets, guest shield, event strip, lifetime, sender-gated `browser-tab:armRemount` [03-P2 code; 04-S3–S7 reviewed by the security agent] | A2, S3 | **Linux host** + security review agent | G-01…G-11, G-13, G-19 green (unit on stock; e2e on C1) |
| S5 | CDP allow-list for the three outline commands, `-32601` detection [04-S9] | S4 | **Linux host** | G-24 green |
| S6 | Attack suite G-01…G-32 in the repo [04-S12]; the e2e forms of G-01, G-06, G-09, G-10 run on **every** Electron bump on Linux, fast path included | S4 | **Linux host** (Linux rows and CI wiring) + **Windows host** (Windows rows in the Hyper-V VM) | All rows implemented; Linux CI lane runs them per PR |
| S7 | **Script done 2026-12-22** (`scripts/release-supply-chain.mjs`; a tampered zip hash and an unpinned Electron each fail a dry run – unit tests and a live dry run against erfana.1). **Open:** the `release.yml` `prepare` step that runs it – the agent token cannot push workflow files (no `workflow` scope). Note: erfana.2 (macOS) was built from series `1adc0579`, which the rebase-merge of erfana-engine #6 left off `main` – rebuild from `main` or merge engine PRs with a merge commit before an own-engine release. Supply-chain checks in `release.yml` `prepare`: lock hash, source-tag provenance, pinned fuse wire [04-S11] | P1, P4 | **Mac** | A tampered zip hash and an unpinned version each fail `prepare` in a dry run |
| S8 | First three-OS security run on the release candidate [04-S13]: Linux X11 in CI; macOS on Tart VM + physical; Windows on Hyper-V VM + physical; Wayland recorded only | E9, S6, T5, T6 | All three machines, est. 2–4 h each | Results per OS in `docs/testing/engine-switch/<tag>/security/`; every blocking row green |
| S9 | Release security audit [04-S16] | S8 | `erfana:security-auditor` | 0 high or critical findings open |
| S10 | Spec 025 and `docs/security.md` updated with the gate code, not at release [04-S15] | S4 | **Mac** (docs agent) | Spec and doc merged in the same PR series as S4 |
| S11 | Trusted Types assessment; code only if worth it [04-S17] | S2 | **Mac** (assessment, done) + **Windows host** (frame removal) | Written assessment; code merged or reason recorded |

### Stream M – Measurements (IME, keys and focus, Windows, smoothness, memory)

**Owner 2026-12-20: "Completely drop the screen reader support from Erfana. We don't need it for our audience / users".** All screen-reader rows (VoiceOver, NVDA, Narrator, the accessibility-tree dumps, the Windows "unavailable" page) are removed from this plan; the key, focus and IME rows (K, W) stay.

Design detail: `plan/05` (owns every pass bar). Baselines change: "today" is **C0** (stock 44, what users have) and **C2** (our 46, old engine). There is no C3 baseline release any more.

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| M1 | Fixture pages and result schema with an identity block [05-Q1] | – | **Mac** | Schema validated by a unit test |
| M2 | Full-rate screen capture per OS; where it does not work, the 240 fps phone method is used automatically [05-Q2] | – | Mac, Windows; needs a ≥ 60 Hz display (the Mac monitor ran at 30 Hz – MEASURED) | Capture validity ≥ 95 % per OS, or phone method recorded for that OS |
| M3 | Frame analyzer [05-Q3] | M2 | **Mac** | Analyzer reproduces a known recording's count |
| M4 | Focus, key and pointer injection scripts (screen-reader capture and accessibility-tree dumps dropped – owner 2026-12-20) [05-Q4] | – | **Mac** (macOS scripts) + **Windows host** (Windows scripts) | Scripts produce K0, K8–K9, W1–W3 results unattended |
| M5 | Memory and CPU harness; record C1 vs C0 with 10 tabs; over +10 % becomes a fix task, not a stop [05-Q5] | – | **Mac** (macOS) + **Windows host** (Windows) + **Linux host** (Linux) | Numbers recorded per OS |
| M6 | Baseline on C0 and C2, scripted, plus one short confirmation by you [05-Q6, Q7] | M1–M5, E2 | Physical Mac and Windows, est. 2–4 h machine per OS | Baseline files in the evidence tree |
| M7 | **Removed** (owner 2026-12-20: screen-reader support dropped) | – | – | – |
| M8 | Scripted rehearsal in Erfana on C1; triage – Erfana bugs go to stream A, Chromium/Electron bugs to E13 [05-Q9, Q11] | A3, A4 | Mac, Windows | Every failing row has an owner task |
| M9 | Your confirmation session on C1: K1/K2/K5 for Japanese, Chinese (Simplified), Korean [05-Q10] | M8 | Physical Mac and Windows | Signed per-OS table |
| M10 | Scriptable rows into CI and into build gate G3 [05-Q12] | M4 | **Linux host** (CI rows) + **Windows host** (build gate G3 on Windows) | Rows run per PR (Linux) and per own build. Linux CI rows: K10 is `e2e/browser-ime-composition.e2e.ts` – it runs on every PR on stock (`E2E (Linux, xvfb)`), and on our build's native view and `<webview>` host (`E2E (Linux, Own Engine)`). A16 is the `browser-toolbar.e2e.ts` toolbar keyboard test: it runs per PR on stock and on the native view, but on C1 it is still in `e2e/engine/webview-pending.json` (Tab reach fails on the `<webview>` host). The G3 rows (K0, K8–K9, W1–W3, P1–P4) wait for the M4 scripts |
| M11 | Release pass on the candidate + per-OS result table + re-run triggers [05-Q13–Q15] | E9, M9 | Physical Mac and Windows | Table complete; evidence from this candidate's series |
| M12 | **Windows soak** (replaces "7 days of owner use on Windows"): agent-driven daily-use script on the physical Windows box | E9 | Windows physical, est. 4–8 h | Soak log with 0 crashes and 0 open stop-row failures |

Pass bars (from `05` § 0): smoothness – frames off ≤ C0 on the same machine and day, no frame more than 2 device px off, at ≥ 60 Hz; K1, K2, K5, K9 block on macOS and Windows (screen-reader rows dropped – no screen-reader support); all Linux K rows recorded only. **If Windows fails** its rows, Windows ships the same binary with the old engine as its default (C2) while E13 patches the cause – the release is not held.

### Stream T – Tests on the three headless runners

Design detail: `plan/06` § 4.4–4.5. Runners: **R-L** = GitHub `ubuntu-latest` + Docker + xvfb (per PR), with **R-L2** = Docker on the Linux box for local runs; **R-M** = Tart VM on the Mac; **R-W** = Hyper-V VM on the Windows box.

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| T1 | Playwright smoke on our 46 build [06-T2] – part of the early measurements | beta.5 build | R-L2, R-M | Smoke green, or the Playwright problem filed as an E13/T task |
| T2 | Identity fixture; every run prints `ENGINE: …` and fails when the set-up differs [06-T4] | S3 | **Mac** | A wrong-engine run fails in a test |
| T3 | Engine tags, `electron-webview` / `electron-view` projects, visual baselines per engine; migrate ~15 specs [06-T5] | A2 | **Linux host** | Both projects run; tagged specs counted. Projects `electron-webview` / `electron-view` and the `@engine:` tags are in `playwright.config.ts` (11 describes tagged webview-only, 1 view-only); `e2e/engine/webview-pending.json` lists the browser tests not yet migrated to the `<webview>` host (198 at first count), each with its reason. Visual baselines per engine are still open |
| T4 | R-L lane on our Linux x64 build: C1 every PR (sharded), C2 smoke nightly, **C3 (stock 46) nightly** – the cheap safety net, § 5 [06-T6] | P1, P2, E2b (before the candidate) or E9 Linux pre-release | GitHub runner; est. 30–40 min unsharded per engine (MEASURED for today's suite), ~10–15 min with 6 shards | 10 green runs in a row on `develop`, then promoted to required. `e2e-linux-engine.yml` runs `electron` + `electron-webview` (C1) per PR in 6 shards, and nightly C2 (`electron-view`) and C3 (stock Electron of the lock's line via `ERFANA_E2E_STOCK_ELECTRON`); promotion is the owner's branch-protection change |
| T5 | R-M Tart lane, nightly, both engines; copy step for the fetched zip [06-T7] | E2b/E9 macOS zip, P2 | Mac, est. 1–2 h per night | 10 green nights in a row |
| T6 | R-W Hyper-V lane: PR #583 merged 2026-12-20, then nightly [06-T8] – the nightly script and ledger: [e2e-windows-vm.md § Nightly lane](../testing/e2e-windows-vm.md#nightly-lane-r-w-engine-plan-t6) | E2b/E9 Windows zip, P2 | Windows, est. 2–3 h per night | 10 green nights in a row |
| T7 | Probe G3 automated on Linux; W1 on Windows [06-T11] | E2 | R-L2, Windows | Runs on every own build |
| T8 | Timing harness on physical screens [06-T12] | M2, M3 | Mac, Windows | P1–P4 measured on C0, C2, C1 |
| T9 | Engine-switch e2e: profile round trip C1→C2→C1 (and C1→C3→C1 on the nightly lane) with cookies, local storage, IndexedDB, permissions, zoom, saved site settings, tab restore [06-T13] | S3, A2 | **Linux host** | Round trip loses nothing in the listed data. C1→C2→C1 is `e2e/browser-engine-switch.e2e.ts`: the Linux lane proves cookies, local storage, IndexedDB and tab restore; it has no signing key (`basic_text`), so the zoom and permission files are proven only on macOS and Windows runs. C1→C3→C1 waits for the T4 stock lane |
| T10 | Packaged smoke on clean macOS and Windows installs [06-T15] | P6, P7 | Mac (fresh VM), Windows (fresh VM) | Signed app starts, terminal works, tab loads a page, identity correct |
| T11 | Evidence checker over the release checklist (§ 6) [06-T18] | – | **Mac** | Checker lists every row with a link or "missing" |

Lane rule: a new lane starts advisory and becomes required after 10 green runs in a row; branch protection lives on GitHub, so the flip is your action (or an agent with your approval).

### Stream P – Packaging and distribution

Design detail: `plan/07` § 4.

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| P1 | Per-OS lock file `electron-engine.lock.json`, validator, pin-update script; unit test that `46.0.1-erfana.1` is not read as a beta (C-L6); unit test that a Windows-only change leaves macOS entries byte-identical [07 P-7] | – | **Mac** | Tests green |
| P2 | `scripts/install-engine.mjs`: download by tag from `qodeca/erfana-engine` (never "latest"), SHA-256 check against the lock, unpack into `node_modules/electron/dist`; wired into `postinstall` and `setup-node-with-retry`; `stock` entry falls back to the normal Electron download [07 P-8] | P1, E5 (new repo name) | **Mac** + each host checks its own OS install | Fresh `npm ci` gets our engine on all 3 OS; a wrong hash fails the install |
| P3 | electron-builder integration: `electronDist`, remove `default_app.asar`, exact version pin [07 P-10] | P2 | **Mac** | Built package contains no `default_app.asar`; version equals the lock |
| P4 | `release.yml`: `prepare` job skeleton (S7 then adds its checks to it), build, e2e, release-notes block with engine version and source-tag link [07 P-11, 06-T14] | P3 | **Mac** | Dry run passes (the broken-lock refusal is S7's check) |
| P5 | Notices in Erfana: "modified Electron" entry in `THIRD-PARTY-LICENSES.md`; the Chromium notices file from E7 included in the package [07 P-12 technical] | E7 | **Mac** | Package contains the file; entry present |
| P6 | First own-engine `release.yml` dry run: signed and notarized `.dmg`, signed `.exe`, fuse and integrity checks [07 P-13] | P4, E9 | GitHub release workflow, est. 1–2 h (notarization queue not measured) | Artifacts produced and verified; nothing published |
| P7 | OS-support check: minimum macOS and Windows versions of Electron 46 vs Erfana's stated support – the first release may raise them; repeat per hop [07 P-23] | – | **Mac** | Result in release notes and README |
| P8 | **Removed** (Q-2, owner 2026-12-19 15:02: "User group is extremely small for now, I will inform them. The auto update is something I plan later") | – | – | – |
| P9 | Build docs; monthly clean-up of old pre-releases on `erfana-engine` [07 P-19, P-21] | E9 | **Mac** | Docs merged; clean-up job dry-run listed |

Removed by D-12: lawyer brief and answers (P-16, P-17), CRA note (P-18), Chromium source archive (P-5, P-22), codec-free fallback (P-15).

### Stream U – Rebase and update automation

Design detail: `plan/02`.

| ID | Task | Needs | Runs on | Done when |
|---|---|---|---|---|
| U1 | `lines.json`; one tools source; retire the `.local/electron-port` copy [01-T4, 02-T04] | E5 | Coordinator | One copy of the tools; scripts read lines from the file |
| U2 | Tier-0 canary, daily, on a free GitHub-hosted runner in `erfana-engine`: port-check on the shipped line, the next line and `main`, plus `lib/` type-check (it missed TS2769 before – MEASURED) [02-T06, T07] | U1 | GitHub runner | 14 days of daily runs; a forced failure opens an issue within 24 h |
| U3 | Watcher: Electron `releases.json`, Chrome stable posts, Electron GHSA, commits and security bugs under Chromium `components/surface_embed/`; weekly digest states "watcher alive" (R-L2) [02-T05] | U1 | GitHub runner | A new 46.0.x tag opens a clock issue; digest arrives weekly |
| U4 | Unattended builds: a timer on each machine runs the build script for the newest tag of the shipped line; an agent session starts only when a step is red [02-T09] | E3, E9 | All three machines | One unattended run per machine end to end, up to a pre-release |
| U5 | Tier-1 weekly Testing (DCHECK) build on Linux with an Erfana smoke run and the G-29/G-31 fuzz [02-T13, 06-T16] | E4 | Linux, est. 6–10 h weekly | 4 weekly runs recorded |
| U6 | "Minus fix N" variants (fix 4; fixes 5 and 6) built and tested once, kept in the tier-1 canary, so a fix can be dropped under a security deadline [02-T28] | E9 | Linux | Each variant passes the gate suite on Linux |
| U7 | Weekly security train: release template, security-release runbook, hop runbook, security log automation, spec 025 wording: weekly train, 7-day limit (Q-4, owner 2026-12-19 15:02); an agent may publish an all-green security release after 48 h without an owner answer (Q-3, same answers) [02-T14, T17, T18] | – | Agent | Runbooks merged; template used once |
| U8 | Fire drill: from a fake clock issue to a green release candidate, timed; also a fresh agent session doing it only from the runbooks [02-T23, T24] | U4, U7, P6 | All machines | Timed record; time from new tag to candidate measured |
| U9 | **Rebase to 48** (Chromium 168): port the series from the 48 alpha/beta; app changes for 47 and 48; node-pty ABI; Chromium 162+ hardening patch (message validation + token filter, G-29); OS-support check [02-T25, T27 for 48, 04-S14] | U2 shows the series on 48 – starts at the 48 alpha, in parallel (risk 2); ships after the first release | All streams, same tasks as for 46 | Erfana on erfana-engine 48 published **before 2027-06-22** (target 2027-06-08) |
| U10 | Patch ledger and exit rule in the ADR: per patch "fixed upstream or loss accepted"; review at Electron 50 stable + 14 days [02-T19] | A14 | Docs agent | Ledger in the ADR |

### Cross-cutting – programme set-up

| ID | Task | Needs | Done when |
|---|---|---|---|
| X1 | One GitHub epic, one issue per stream task group, filed per `docs/claude-code/github-issues-protocol.md`; branch: `develop` (Q-1) | Plan approved | Issues exist and link the epic |
| X2 | Machine calendar (§ 7) in the build repo docs | E1 | Calendar file merged |

---

## 4. Critical path

```
NOW ──┬─ E0 Mac 46-x-y build (other agent, 6–10 h) ─┐
      │                                              ├─ E2 Win + Linux builds (6–10 h, parallel)
      │                                              │        │
      ├─ A0 early measurements on beta.5 builds ─────┼────────┼─► design notes for A3/A4
      ├─ E1 host checks · E3 script hardening · E5 rename · E7 notices · E8 tags
      ├─ A1 Electron 46 app changes ─┐
      ├─ A2 seam ─► S3 identity ─► S4 attach gate ─► A3 page host ─► A4 keys/focus ─► A5…A10 (parallel)
      ├─ P1 lock ─► P2 installer ─► T4 Linux CI lane on our build ─┐                        │
      ├─ M1–M6 measurement tools + C0/C2 baselines ─────────────────┼─► M8 scripted run on C1 ┤
      ├─ T5 Tart lane · T6 Hyper-V lane (PR #583)                   │                        │
      └─ U1–U3 canary + watcher                                     │                        ▼
                                                                    └──► E9 release-candidate build on v46.0.x, 3 OS (6–10 h)
                                                                              │
                     ┌────────────────────────────────────────────────────────┤
                     ▼                    ▼                    ▼               ▼
              S8 3-OS security run   M9/M11 IME+keys pass     T5/T6/T10 e2e +   P6 release.yml
                (2–4 h per OS)       (+ your session)       packaged smoke    dry run (1–2 h)
                     └────────────────────┴────────────────────┴──────────────┘
                                                  ▼
                                A15 pin flip · T11 evidence checklist green
                                                  ▼
                                     you publish the first release
                                                  ▼
                       U4/U7 weekly security train · U9 rebase to 48 (ship before 2027-06-22)
```

**The longest chain** is stream A + S code: A2 → S3 → S4 → A3 → A4 → A5–A10, then the candidate build and its checks. The build chain (E0 → E2 → E9) runs alongside and is shorter. Every finding that needs a Chromium patch (E13) adds one rebuild loop to the chain.

**Machine-time estimates on the critical path** (all estimates):

| Step | Machine time | Note |
|---|---|---|
| E0 + E2 first 46 builds | 6–10 h per OS, parallel → one night | Measured beta.5: 3–5 h clean path, ~11 h on Mac with hot fixes |
| E13 patch loops | 2–8 min (Electron side, MEASURED) to 0.5–3 h (Chromium side) per OS per loop | Number of loops unknown |
| E9 candidate build | 6–10 h, parallel → one night | Repeat for each new candidate |
| Linux CI per PR, both engines | ~20–30 min wall with shards | Today's suite: 30–40 min unsharded (MEASURED) |
| Tart + Hyper-V nightly | 1–2 h (Mac), 2–3 h (Windows) | Not measured yet |
| S8 + M11 + T10 on the candidate | 2–4 h per OS, + your session | Physical machines |
| P6 dry run | 1–2 h | Notarization queue not measured |
| E12 rebuild-and-compare | 6–10 h | Off the critical path if run in parallel with S8 |
| **Total for one candidate** | **≈ 3–5 nights** of build-machine time | Plus agent coding loops (not estimated) |

---

## 5. The stock-Electron safety net – kept as a code switch, because it is cheap

| Set-up | What it is | Status in v2 |
|---|---|---|
| C1 | erfana-engine + new engine (Surface Embed) | What ships |
| C2 | Same erfana-engine binary + old engine (native view) | Ships too, behind the internal switch only (no user setting – Q-5): per-OS default (Windows if its rows fail), and the A/B baseline for "Electron 46 vs engine" |
| C3 | Stock Electron 46 + old engine | **Code switch only**: the lock file's `stock` entry plus the identity check that forces the old engine on stock |
| C0 | Stock 44 + old engine | Today's app; the "no worse than today" baseline |

**Why it is cheap (INFERRED from the design):** the old engine's code must stay anyway (it is C2); the identity check that forces the native view on stock is required for security anyway (S3, G-15, G-30); the `stock` lock entry is a few lines in P2. The only running cost is one **nightly** Linux CI job on stock 46 (T4, ~30–40 min machine time per night). What is dropped: separate stock releases, timed fallback drills to a release, a yearly real fallback publish, and C3 on every PR. If erfana-engine ever cannot be built in time for a critical security fix, flipping the lock to `stock` gives a release on stock Electron 46 with the old engine – untested end to end until that day, which is the accepted cost.

**Rollback levels now:** (no L-0 – there is no user setting, Q-5) L-1 a release that flips the per-OS default through the internal switch; L-2 a release on stock 46 through the lock (above); L-3 users reinstall an older Erfana (A12 protects the profile).

---

## 6. Release evidence checklist (no gates – proof you look at before you press publish)

From `06` § 4.11 and U-X4, cut to the new decisions. T11 checks it: the proof links live in [release-evidence.md](release-evidence.md), and `node scripts/check-release-evidence.mjs` lists every row with its link or "missing" (`--strict` exits 1 while a row is missing).

| Row | Evidence | Change from v1 |
|---|---|---|
| RG-1 | Lock names our build from a **stable 46.0.x** tag | Line fixed to 46 |
| RG-2 | Clean provenance (E3, E8) | – |
| RG-3 | Build gates G0, G7, G1 (vs per-host baseline), G2, G3 on 3 OS | – |
| RG-4 | Identity: `ENGINE:` matches the lock in every run and in the package | – |
| RG-5 | Security suite (S8): Linux X11 CI, macOS, Windows; Wayland recorded | – |
| RG-6 | Hostile-page suite green on C1 for the last 10 merges | C3 per-PR dropped (nightly) |
| RG-7 | Full e2e on R-L and R-M; R-W if Windows ships C1 | – |
| RG-8 | K/W rows per OS (M11); Windows on C2 if its rows fail | C2 instead of C3; screen-reader rows dropped |
| RG-9 | Performance and memory recorded vs C0 (M5, T8) | Memory recorded, not a gate |
| RG-10 | Four spike defects closed (A10) | – |
| RG-11 | Packaged smoke (T10, P6) | – |
| RG-12 | C3 nightly lane green in the last 7 nights | Replaces the timed drill |
| RG-13 | Your daily use of the candidate, logged (days used, issues found) | No fixed 14-day wait |
| RG-14 | Notices file, source tag, naming (E5–E8, P5) | Legal review removed |
| RG-15 | Spec 025 and `docs/security.md` current (S10) | – |
| RG-16 | Security audit 0 high/critical (S9) | – |
| RG-17 | Fire drill timed (U8) | Owner-absence tabletop dropped |
| RG-18 | Both engines tested on the last 20 `develop` pushes | Was "4 weeks" |
| RG-19 | K evidence from this candidate's series | Was "≤ 8 weeks" |
| RG-20 | – | Stock-line release first: **removed** (D-02) |
| RG-21 | – | Removed (Q-2 = no) |
| RG-22 | Rebuild-and-compare record (E12) | – |
| RG-23 | G-30, G-31, G-32 green | – |

---

## 7. Machines

| Machine | Jobs | Disk and limits |
|---|---|---|
| Mac (Apple Silicon; this host) | Your daily machine; coordinator; macOS builds (E0, E9, U4); Tart lane (T5); physical IME and timing (M, T8); dogfood | Room for new build roots after the beta.5 root was deleted on 2026-12-20 (MEASURED, `df`); a build root takes 125–180 GB (MEASURED, fact 20). Old beta.5 root was 172 GB (Q-7). Builds keep the Mac awake (`caffeinate`) – G1 took 410 min when it slept (MEASURED) |
| Windows x64 (Intel Xeon) | **All Windows tests and Windows-only changes** (§ 3 "Who does what"); Windows builds; Hyper-V lane (T6); rebuild-and-compare in a Hyper-V Linux guest (E12); physical IME/DPI (M); Windows soak (M12) | Inspected and used for the 46 build (E1/E2 done 2026-12-19) |
| Linux x64 (Intel Core i7) | Linux builds; tier-1 weekly Testing build (U5); R-L2 Docker e2e; **all own-engine Linux app work and tests** (A3–A10, S4–S6, T3, T9 – see § 3 "Who does what") | Inspected and used for the 46 build (E1/E2 done 2026-12-19); two roots + a Testing build output need ~300–360 GB (INFERRED) |
| GitHub runners | R-L per PR; tier-0 canary and watcher (U2, U3) | Free hosted minutes; scheduled workflows on a quiet repo are disabled after 60 days – U3's digest watches for it |

Night rule: release and candidate builds first; VM lanes run only on nights with no build queued; nothing heavy on the Mac during your confirmation sessions.

---

## 8. What needs you

- **Decisions** – none open; all 7 answered 2026-12-19 ([owner-decisions.md](owner-decisions.md) § Owner answers).
- **Confirmation sessions** (M6 once on C0/C2, M9/M11 on C1): agents script and record everything they can (M4), you type the IME test words. Estimate: a few hours per session, not measured.
- **Daily use** of the release candidate on the Mac (RG-13).
- **Publishing** releases and the weekly security train (an agent may publish an all-green security release after 48 h without your answer – Q-3); flipping lanes to required in branch protection.
- Assumption (state it if wrong): agents review and merge agent code through the `develop` merge queue with one review-agent pass; you do acceptance on the running app, not code review.

---

## 9. Risks that remain

| # | Risk | Handling |
|---|---|---|
| 1 | Erfana stays on stock 44.9.3, 17 releases behind and missing the GHSA-296p ASAR-integrity fix (MEASURED, fact 4), and 44 loses support 2027-03-02 | Accepted (D-02). Aim the first release before that date |
| 2 | 46 loses support 2027-06-22; if the first release is late, there is little 46 life left | U9 starts as soon as the 48 alpha exists, in parallel; if the first release slips close to 48 stable, it may ship directly on 48 – a normal rebase, no new decision |
| 3 | – | Removed: screen-reader support dropped (owner 2026-12-20) |
| 4 | Signing keys: kept as today (owner decision D-08) | Independent check: E12 rebuild-and-compare; lock-file hash pins reviewed |
| 5 | Every security release needs you to publish; users get it only when they download (no auto-update – MEASURED) | You inform users yourself (Q-2 = no notice); an agent may publish an all-green release after 48 h (Q-3) |
| 6 | Surface Embed has no consumer in Chrome; upstream security attention may be lower (INFERRED) | U3 watches `components/surface_embed/`; U5 fuzz weekly |
| 7 | The upstream PR #54314 commit conflicts again on Electron updates (twice in 2 days – MEASURED) | U2 daily canary; scripted resolvers; E13 |
| 8 | First release changes Electron 44 → 46 and the engine at once | C1 vs C2 vs C0 on the same machine in every check; A12 profile guard |
| 9 | Machine contention and disk | E1 first; night rule § 7 |

**Still unknown (not decisions, just gaps):** repeat-build time (E10); Electron 48–50 dates are inferred from the 8-week rhythm (re-check monthly); Chromium 164+ changes to Surface Embed before the 48 rebase; Voice Access/Dragon recorded only, no bar; the HTML preview move is not in the first release (it starts right after it, as its own stream).

---

## 10. Review findings – where each one went

| Finding | Status in v2 |
|---|---|
| C-H1, F-H1, R-H4 – no master plan, effort 2–3× | Replaced by streams + machine time (owner: no person-days); kill rule dropped (D-04) |
| C-H2, F-H2 – ship line | Closed: erfana-engine 46 (D-01) |
| C-H3, R-M1 – app on ship line; major hop bundled | P0 work is A1; bundling accepted, split by C1/C2/C0 comparisons (§ 5); 47/48 in U9 |
| C-H4, F-M5, R-M2 – four identity designs | Applies: S3, one design |
| C-H5 – lock file | Applies: P1 |
| C-H6 – remount arming | Applies: S4 |
| C-H7, F-H4 – late probes | Applies as A0 first, without go/no-go |
| C-H8 – release gate union | Applies as the evidence checklist § 6 |
| C-H9, R-H2, R-M6 – weekly path | Applies: class-of-change fast path (`02` Y3), S6 attack subset on every bump, U6 drop variants, no-flapping rule |
| C-H10, R-M5, F-M3 – lawyer, CRA | Removed (D-12) |
| F-H3 – owner time | § 8; agent automation of manual rows (M4) |
| F-H5, C-M1, R-H3 – keys, token, injection | Signing keys: kept as today (owner decision D-08); "pre-release-only token" claim stays withdrawn (not possible – SOURCED GitHub docs); E12 |
| R-H1, C-M10 – owner absence, update notice | Q-2 = no notice; Q-3 = agent after 48 h |
| R-H5 – no Chrome consumer | Applies: U3, U5, S1 T26 |
| C-M2, F-M6 – pass bars | Applies: `05` bars, C0 baseline |
| C-M3, F-L1 – Linux role | Routine default: Linux X11 CI blocks, physical Linux recorded only |
| C-M4, R-M4 – Windows fallback | Windows fails → C2 on the same binary; M12 soak replaces 7-day owner use |
| C-M5, F-L3 – PR #54314 copies | E5 steps 1–2 |
| C-M6 – duplicate tasks | One owner per task in § 3 |
| C-M7, F-M8, R-L1 – machines, disk | § 7, E1 |
| C-M8 – docs, ADR | A14 |
| C-M9 – design system | A11 |
| C-M11 – decisions in one list | owner-decisions.md |
| C-M12 – OS support | P7 |
| C-M13 – rebuild-and-compare | E12 |
| C-M14 – programme set-up | X1, Q-1 |
| F-M1 – January overload | Moot: streams run by dependency |
| F-M2 – Windows lane PR #583 | T6; blocks only if Windows ships C1 |
| F-M4 – agent-driven builds | U4: timer runs the script, agent only on red |
| F-M7 – first months after ship | U4/U7 train + U9 rebase; preview move right after first release as its own stream |
| F-M9, R-M7 – source archive | Removed (D-12); source tags kept (E8) |
| F-M10 – capture tooling | M2 with automatic phone fallback |
| R-M3 – fallback rot | C3 nightly lane (RG-12) |
| Lows: R-L2, R-L3, R-L4, C-L6 | U3 digest, E3 `--version`, A12, P1 test |

---

## 11. Files

- Sections (detailed design, still valid where this file does not override): [plan/01](plan/01-engine-and-build.md) · [plan/02](plan/02-update-and-security-sla.md) · [plan/03](plan/03-app-migration.md) · [plan/04](plan/04-security.md) · [plan/05](plan/05-quality-a11y-ime.md) · [plan/06](plan/06-test-and-rollout.md) · [plan/07](plan/07-packaging-legal.md)
- Owner decisions: [owner-decisions.md](owner-decisions.md) · ADR re-check: [decisions.md](decisions.md) · Previous plan: version 1, not kept
- Reviews: [completeness](review/completeness.md) · [feasibility](review/feasibility.md) · [risk](review/risk.md)
- Research: `research/*.md` (12 reports)
