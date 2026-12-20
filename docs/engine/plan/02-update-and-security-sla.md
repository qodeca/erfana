# 02 – Update, rebase and security process

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)".

**Plan section** for the switch of the browser tab to Surface Embed in an Erfana-built Electron. **Date:** 2026-12-19. **Status:** design, accepted with the owner decisions applied (PLAN.md § 2).

**Tags.** MEASURED = read from a file or command output (named). SOURCED = read from a web page (URL named). INFERRED = reasoning or an estimate, not a fact. (changed 2026-12-20: person-day estimates removed – no person-days, owner decision D-04.)

**Inputs.** `research/update-process.md`, `research/electron-lines.md`, `research/upstream-surface-embed.md`, `research/build-pipeline.md` (each read with its challenge review; refuted claims are not used), `decisions.md`, ADR 0014 on `origin/develop`, local working notes on the own-Electron update process (not in the repo), the build repo's `build/UPDATE.md` and `build/COORDINATOR.md`, spec 025 (025-NFR-002, 025-FR-041), `docs/build/electron-security-log.md`.

**Owner calls this section rests on** (answered 2026-12-19/20 – [owner-decisions.md](../owner-decisions.md); each is marked **[Qn]** where the design depends on it): Q1 first ship on erfana-engine 46 (D-01); Q2 no separate stock-Electron releases (D-02); Q3 one 7-day limit, clock on every stable release, weekly train, 2 days for an exploited bug (Q-4); Q4 unattended builds (D-07); Q5 GitHub-hosted no-compile canary (D-18); Q6 stock Electron only as a code switch with a nightly CI lane (PLAN § 5); Q7 outcome-based exit (D-20); Q8 nothing upstream (Q-6); Q9 keys as today plus pinned hashes (D-08); Q12 per-OS default through the internal switch (D-14). (changed 2026-12-20: owner answers replace the assumed options)

---

## 0. Review fixes applied (2026-12-19, binding over older text below)

Findings from `review/completeness.md` (C), `review/feasibility.md` (F) and `review/risk.md` (R). Overview and owner decisions D-nn: `../PLAN.md`, `../owner-decisions.md`.

| Fix | Finding | Change |
|---|---|---|
| Y1 | C-H2, F-H2, R-M1 | **Ship line** = erfana-engine 46; 48 and 50 follow as rebases. "48 → 50" in § 4.8 reads "46 → 48 → 50". T25 targets the 48 rebase (PLAN U9). The first release changes the Electron major and the engine at once; the same binary runs both engines (C1, C2), so every test compares C1 vs C2 and C2 vs C0 (D-03 closed). (changed 2026-12-20: D-01, D-02, D-03) |
| Y2 | C-H3 | Removed: no separate stock release on the ship line. The 45/46 app changes ship inside the engine release (PLAN A1). (changed 2026-12-20: D-02) |
| Y3 | C-H9, R-H2, R-M6 | **Security fast path by class of change** (owner decision D-05). (a) Chromium-only bump, series unchanged: Linux full attack e2e on the real binary (incl. the e2e form of G-01, G-06, G-09, G-10 that prove L3/L7) + scripted G-rows on the macOS VM and, once ready, the Windows VM; no physical 3-OS run. (b) Mechanical resolver (diff only in context lines): same as (a). (c) Optional-patch drop: only pre-built, pre-tested "minus fix N" variants may ship (each built and tested once before first ship and kept in the tier-1 canary). (d) Semantic series change or gate change: full 3-OS gates, or ship the fallback. **No-flapping rule:** once an OS ships the fallback, it stays on it for at least 4 weeks or until a full gate pass. 04's NFR-001 wording and 06's fast path are aligned to this. |
| Y4 | R-H1, C-M10 | **Owner absence.** No in-app update notice (Q-2: the owner informs users). An agent may publish an already all-green security release if the owner has not answered within 48 h (Q-3); the rule goes into the security-release runbook (PLAN U7). No owner-absence tabletop drill. (changed 2026-12-20: Q-2, Q-3; PLAN RG-17) |
| Y5 | C-M1, R-H3 | Signing keys: kept as today (owner decision D-08). § 4.11's "pre-release-only token" claim is **withdrawn** (not possible with fine-grained tokens – SOURCED GitHub docs). (changed 2026-12-20: D-08) |
| Y6 | F-M9, R-M7 | Removed: no Chromium source archive step (changed 2026-12-20: D-12 owner takes legal responsibility). |
| Y7 | R-M5, C-H10 | Removed: no CRA step in the clock (changed 2026-12-20: D-12). |
| Y8 | R-M3 | **Fallback kept cheap:** stock Electron stays only as the lock file's `stock` entry plus a **nightly** Linux CI lane on stock 46 (PLAN T4, RG-12). No timed fallback drills to a release, no yearly real fallback publish, no C3 on every PR. Profile round-trip data: cookies, local storage, IndexedDB, permissions, zoom, saved site settings, tab restore (PLAN T9). (changed 2026-12-20: D-02, D-19, PLAN § 5) |
| Y9 | F-M4 | T09 = the only unattended-start task (01 T15 merged into it). The timer runs the build script; an agent starts only on a red step. |
| Y10 | C-H5 | Lock file name everywhere: `electron-engine.lock.json`, **per-OS** schema (owned by `07` § 4.1). O13 is closed by that schema. |
| Y11 | C-H4 | Engine identity: § 4.9 rule 3 is replaced by the single design in `04` § 4.10. |
| Y12 | C-L5 | Removed: no stock-46 release and no stock-46 due date. T03's app changes are PLAN task A1 and ship inside the engine release. (changed 2026-12-20: D-02) |
| Y13 | F-M7 | First months after ship: the HTML preview move starts right after the first release, as its own stream (D-39); real cycle cost is measured over the first 4 trains. (changed 2026-12-20: D-39) |

---

## 1. Goal

Keep Erfana's own Electron build and the Erfana app patched on a supported Electron line, every week, for as long as the browser runs on the own build – and always have a way back to stock Electron in code.

Concretely, the process must:

1. Notice every upstream Electron stable release of the line Erfana ships, without anyone watching a feed.
2. Turn it into a verified own build and an Erfana release inside fixed time limits.
3. Keep the patch series working on the next lines (and on Electron `main`) before Erfana needs them.
4. Keep a stock-Electron fallback in code (the lock's `stock` entry, tested nightly) for the day a limit will be missed. (changed 2026-12-20: PLAN § 5, no rehearsed fallback release)
5. Leave the own build cleanly when stock Electron can do the job (the exit).

It must be run by one owner plus AI agents on three machines (macOS arm64, Windows x64, Linux x64). The owner approves; agents and scheduled jobs do the work.

## 2. Bottom line

- **Today none of the recurring process runs by itself.** The canary is a script run by hand (last run 2026-12-18; 0 workflows in the build repo – MEASURED in `research/update-process.md` § 1). Each build starts with the owner pasting a prompt on two machines (MEASURED, `COORDINATOR.md` § 1). Nothing watches Electron releases: Dependabot is configured for it but has never opened an Electron pull request (MEASURED, `decisions.md` § 6).
- **Erfana already misses its own security rule on stock Electron.** It ships Electron 44.9.3, 17 releases behind 44.13.3, and lacks the fix for GHSA-296p-m29w-w257 while the ASAR-integrity fuse is on (MEASURED, `decisions.md` facts 4). The owner accepts this until the first new-engine release; there is no separate 44.x release (D-02). (changed 2026-12-20: D-02)
- **The 3/7/14-day limits of ADR 0014 decision 6 cannot be judged as written.** Electron notes carry no severity and name no CVEs on lines 44–45; nearly every Chromium update has a High or Critical fix (MEASURED/SOURCED, `research/update-process.md` § 3 and challenge item 3). This plan replaces them with one clock that starts on every stable release (§ 4.2).
- **The 7-day Erfana limit is a release rhythm, not a build problem.** It means a fixed weekly security release train while the browser ships (INFERRED). Erfana's last release was 42 days ago (MEASURED).
- **The safety net is the lock's `stock` entry plus a nightly CI lane on stock 46.** It needs the Electron 46 app changes (sync `safeStorage` removed, node-pty ABI 154), the engine switch and the identity check – all of which the engine release needs anyway (PLAN § 5). (changed 2026-12-20: D-02, D-19)
- (changed 2026-12-20: person-day effort and running-cost figures removed – D-04.)

## 3. What the inputs got wrong or stale (re-check)

| Claim | Where | Now | Basis |
|---|---|---|---|
| Limits 3 days / 7 days (high or critical) / 14 days (other) | ADR 0014 decision 6 | The 14-day tier almost never applies; "high or critical" has no source in Electron notes; clock start and newer-tag rule undefined | MEASURED notes (0 CVEs on 44/45); SOURCED Chrome Extended Stable feed – `research/update-process.md` challenge item 3 |
| "A security release is one whose notes list a Chromium security backport or a CVE"; 14 days | spec 025-NFR-002; `docs/build/electron-security-log.md` | Unworkable trigger: no CVE text, some notes empty at publish (44.13.3, 43.10.1), advisories lag 2–44 days | MEASURED, `research/electron-lines.md` § 4.2 and challenge |
| "Dependabot opens an `electron` PR daily … the owner's trigger" | 025-FR-041; security log; update-process notes § 2.6 | Never opened one; the npm block sits at its 10-PR limit (cause INFERRED) | MEASURED `gh pr list` |
| "Each build is started by hand" + "automated routine updates" as the risk mitigation | ADR 0014 decision 13 and Risks table | Contradict each other; nothing is automated | MEASURED, ADR text |
| "A weekly canary … reports any that no longer apply **or build**" | ADR 0014 decision 3 | No compile canary exists, and decision 13 bans CI runners, so the "build" half has no host unless the Linux machine runs it on a timer | MEASURED; `research/build-pipeline.md` challenge, missed item 4 |
| One `SHASUMS256.txt` + its minisign signature | ADR 0014 decision 13 | Three `SHASUMS256-<platform>.txt`, three machine keys, two algorithms; Windows/Linux keys need minisign 2.x and `-x` | MEASURED `research/build-pipeline.md` |
| "Your machines … hold no signing keys" | update-process notes § Summary, § 2.1 | Signing keys: kept as today (owner decision D-08); each machine has a `gh` login that can write releases (changed 2026-12-20: key detail removed for the public repo) | MEASURED BUILD.md |
| Line policy "every line" and fallback drill "every 8 weeks" | update-process notes § 0, § 3.3 | ADR chose every second line: hops every ~16 weeks | MEASURED ADR text; INFERRED cadence |
| "A normal update is one night of machine time and half an hour of your attention" | update-process notes Summary | No repeat build after a Chromium bump has ever been timed; the only cycle (beta.5) took ~650 min on the Mac and coordinator work on 2 of 3 machines | MEASURED build reports |
| "No Electron patch touches the same Chromium files as ours" | update-process notes § 1.7 | 3 Electron patches touch `render_widget_host_impl.cc`, which our fix 5 patches; one of them matches a security advisory by name (INFERRED) | MEASURED canary log; challenge item 7 |
| Outline patch "775 lines" | update-process notes § 1.6 | Fix 4 is +1,280 lines, ~78% of 991 carried Chromium product lines | MEASURED numstat |
| `qodeca/erfana-electron` is private | update-process notes § 0 | Public | MEASURED `gh api` |
| Coordinator accepts host test failures with `ALLOW_TEST_FAILURES=1` case by case | `COORDINATOR.md` § 2 | Works, but each case stalls a build on a person; needs a stored baseline | MEASURED reports |
| Exit "when stock ships Surface Embed **and** patches no longer needed" | ADR 0014 decision 19 | May never fire: fix 4 is Erfana-only; fixes 1–2 unreported upstream | MEASURED/INFERRED, `decisions.md` § 19 |
| 50 ends ~2027-12-14 | `research/electron-lines.md` § 3.2 | ~2028-02 (refuted in its challenge review) | INFERRED from SOURCED chromiumdash |

## 4. Design

### 4.1 Who does what

| Actor | Runs where | Does | Never does |
|---|---|---|---|
| **Watcher** (scheduled GitHub workflow) | GitHub-hosted runner, public build repo, no secrets except the job token | Polls Electron releases, rates them, opens a "clock" issue per release, runs the no-compile canary, watches upstream signals | Compile, sign, publish |
| **Build agent – Linux** (systemd timer + Claude Code agent) | Owner's Linux x64 (Fedora 45) | Release builds; the weekly compile canary (testing build) | Promote, merge into `main` |
| **Build agent – Windows** (Task Scheduler + agent) | Owner's Windows x64 | Release builds | Promote, merge into `main` |
| **Coordinator agent** | Owner's main Mac session | macOS build; collects reports; independent verify (`COORDINATOR.md` § 3); conflict triage on a branch; opens the Erfana bump pull request; may publish an all-green security release after 48 h without an owner answer (Q-3) | Promote (changed 2026-12-20: Q-3) |
| **Erfana CI** | GitHub-hosted | Bump pull request checks, `E2E (Linux, xvfb)` on the own build, both-engine browser smoke, `release.yml` dry run | Download anything not pinned by hash |
| **Owner** | Anywhere | Approves: promote a pre-release; merge the bump; publish the Erfana release; the call to ship the stock fallback; class D–E triage calls (changed 2026-12-20: no go/no-go stop points – D-04) | Paste prompts on remote machines (once T09 lands) |

Rule: a build machine is never a runner attached to the public repo (GitHub warns against self-hosted runners on public repositories; update-process notes § 2.2, not re-checked here). Machines **pull** a tag name from Electron's own `releases.json`, not from our repo's issues, so a stranger cannot start a build (INFERRED design).

### 4.2 The security clock (replaces decision 6 tiers) – [Q3]

| Term | Definition |
|---|---|
| **Shipping line** | The Electron major that the newest published Erfana release uses |
| **Clock release** | Every stable release of the shipping line (tag `vN.x.y`, not pre-release), whatever its notes say |
| **T0** | The release's `date` in `https://releases.electronjs.org/releases.json` (SOURCED feed; used by the research) |
| **Deadline** | Set by the **oldest** open clock release: own build promoted by T0 + 3 days, Erfana published by T0 + 7 days |
| **Newest tag wins** | Any later tag of the same line closes all older open clocks when it ships. It does **not** move the deadline – the oldest open T0 still sets it. (Fixes the "three tags in three days" trap without allowing endless deferral) |
| **Exploited fix** | A Chrome Extended Stable post for the Chromium in that release, or an Electron advisory, says an exploit exists in the wild → Erfana publishes within 2 days on whichever engine is ready first (stock fallback if the own build is not promoted) |
| **Severity** | Recorded only, from the Chrome **Extended Stable** post for that Chromium version plus Electron GHSA advisories (SOURCED feed `https://chromereleases.googleblog.com/feeds/posts/default/-/Extended%20Stable%20updates`). Not used to relax the limit. Releases that carry only cherry-picks ("Backported fixes …") have no matching post; they keep the clock anyway |
| **Supported line** | Erfana never publishes on a line past its end of life; the line hop finishes ≥ 14 days before the old line ends |
| **What "done" means** | Published Erfana release. Erfana has no auto-update (MEASURED `publish: null`), so users are patched only when they install. This limit is about publishing, not exposure |

**Why one 7-day limit:** with ~1.6–2.4 Chromium-carrying stable releases a week per line (MEASURED, `decisions.md` fact 25), a 7-day limit already implies one Erfana release a week; a 14-day tier would never be used (INFERRED).

**The 3-day own-build limit is conditional.** It holds only after unattended starts (T09) and the G1 baseline (T08) work and repeat-build time is measured (T12). Until then the design uses an **interim 5-day own-build limit** (INFERRED proposal – open item O3). The 7-day Erfana limit applies from the first new-engine release either way.

**Weekly security release train.** Thursday (owner answer Q-4). Cut-off: everything promoted by Wednesday 23:59 UTC. A clock release on a Thursday evening reaches the next Thursday train on day 7 at the latest. If no clock release arrived that week, the train is skipped. (changed 2026-12-20: Q-4 weekday decided)

### 4.3 The weekly cycle (normal path)

Day 0 = T0 of the oldest open clock release.

| When | Step | Who | Gate / output |
|---|---|---|---|
| Day 0, ≤ 6 h | Watcher sees the tag, rates it, opens issue `clock: vN.x.y` with both deadlines; runs tier-0 canary on that tag | Watcher | Issue; canary green/red |
| Day 0, evening | Each machine's timer finds a newer tag than its last build and starts `build-<os> --ref <tag> --rev 1` on the pushed series commit | Build agents (unattended) | Started, or alert at Day 0 + 12 h |
| Day 1 | Builds finish G0, G1 (against baseline), G7 version check; publish as **pre-release** only | Build agents | Three reports on `reports/*` branches |
| Day 1 | Independent verify from the Mac (signature with the **pinned** key, `shasum -c`, sizes, BUILD-INFO from the script, never hand-edited); smoke-run | Coordinator | Verify record |
| Day 1–2 | Coordinator opens the Erfana bump pull request: `electron` package + `electron-engine.lock.json` with the new per-zip hashes. CI runs `E2E (Linux, xvfb)` on the own build and the both-engine smoke | Coordinator, CI | Green PR |
| Day 1–3 | Owner reads one summary (clock issue), promotes the pre-release, merges the bump | Owner (~15 min) | Own-build limit met |
| By the train day (≤ day 7) | Erfana security release through `releasing-erfana` (develop → main → dry run → signed tag → approval → verify → publish); an agent may publish an all-green release after 48 h without an owner answer (Q-3) | Owner + coordinator (~1.5 h, unmeasured) | Erfana limit met; log row closed (changed 2026-12-20: Q-3) |

The security log (`docs/build/electron-security-log.md`) gains columns: Electron version, T0, own build promoted, Erfana release, days, engine used (own / stock fallback), patches dropped. The watcher appends the first half of each row; the release flow fills in the rest (T14).

### 4.4 Trip wires (when something goes wrong)

| Situation | At | Action | Who |
|---|---|---|---|
| A machine did not start | Day 0 + 12 h | Alert in the clock issue; coordinator starts it by one command over the existing session, or the owner does | Coordinator |
| Tier-0 canary red on the clock tag | Day 0 | Triage per class (§ 4.6), time-boxed to end of day 2 | Coordinator → owner for D/E |
| An **optional** patch fails to apply, build or test | Day 0–2 | Rebuild without it (degrade level 1, § 4.5); note it in BUILD-INFO and the release note | Coordinator |
| A **required** patch fails | Day 0–2 | Triage and patch (PLAN E13); in parallel prepare the lock flip to `stock` on a branch | Coordinator, owner informed (changed 2026-12-20: no fallback dry-run drill – PLAN § 5) |
| Own build not promoted | End of day 3 (limit missed) | Log the miss; the `stock` lock-flip branch must be green on CI by day 4 | Coordinator (changed 2026-12-20: PLAN § 5) |
| Still not promoted | **Day 5, 12:00** | Owner decides whether to ship the stock fallback on the train; without an answer for 48 h an agent may publish an all-green release (Q-3) | Owner (changed 2026-12-20: no go/no-go stop point – D-04; Q-3) |
| Exploited fix | Day 0 | Do not wait for the own build; stock fallback release within 2 days unless the own build is already promoted | Owner |

### 4.5 Degrade ladder

| Level | What ships | When | Status of the evidence |
|---|---|---|---|
| 0 | Full series | Normal | Series compiled once on 160.0.8195.20 (MEASURED) |
| 1 | Series minus optional patches | An optional patch breaks during a clock | Fix 4 droppable is a recommended default (decisions.md "Secondary calls"); app falls back to the in-page mark by run-time detection (ADR decision 8). Fix 5 (touch) droppable only if touch emulation is off in phone/tablet presets (INFERRED from the secondary calls). Fix 6 (fullscreen mirror) droppable with a feature loss. All "minus fix N" variants are built and tested once (D-45, PLAN U6) (changed 2026-12-20: D-45) |
| 2 | Stock Electron, same line, native-view engine (the fallback) | Required patch breaks, or the owner's call on day 5, or exploited fix | Code switch only, nightly CI lane on stock 46 (PLAN § 5) (changed 2026-12-20: PLAN § 5) |

Required patches (INFERRED until measured): the two PR #54314 commits, fix 1, fix 2, fix 3. A dropped patch must be visible to the app at run time, without a new Electron API: BUILD-INFO in the zip lists the patches; the install script copies that list into the app's build metadata (design – part of T15).

### 4.6 Rebase and canary tiers – [Q5]

| Tier | Trigger | Where | What | Output |
|---|---|---|---|---|
| **0 – apply check** | Daily + on every new tag of the shipping line or the next line | GitHub-hosted runner, public build repo | `port-check.sh` on: newest tag of the shipping line, its `NN-x-y` tip, the next line's branch once it exists, `main`. Adds: a `lib/` type-check step (the gap that missed TS2769 – feasibility without a Chromium checkout is unproven, open item O7); reverse-apply each patch (if it reverse-applies, upstream fixed it); symbol check | Issue on red; weekly digest on green |
| **0w – upstream watch** | Daily | Same | PR #54314 and issue #55248 activity; `kGuestViewMPArch` default; production callers of `AttachInnerWebContents`; `components/guest_contents` removal; commits to watched paths (update-process notes § 1.5 list) with "remove / deprecate / rename / MPArch" in the title | High-priority issue or weekly digest |
| **1 – compile canary** | Weekly, Sunday night | Linux machine (systemd timer) | Testing build (DCHECKs on) of `main` or the next line; `spec/webview.spec.ts`; fix 4's 13 unit tests and protocol test; fix 5's tests (never run so far – MEASURED gap); the G3 probe under a virtual screen | Report in the build repo; issue on red |
| **2 – release build** | Every clock release; monthly on the next line's newest beta | All three machines | Full release build and gates (BUILD.md § 5) | Pre-release |

Rules carried over from `UPDATE.md` and the update-process notes § 1.4 (still valid): fix on `main` first, then carry to the line; every triage gets a log line (date, upstream commit, class A–E, time spent); one source for the tools (the public repo – the two local copies have drifted, MEASURED).

**A scheduled workflow in a public repo is switched off after 60 days without repository activity** ("In a public repository, scheduled workflows are automatically disabled when no repository activity has occurred in 60 days" – SOURCED https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows). The watcher therefore commits its state file (last seen tags, open clocks) to the default branch at least weekly. That this counts as activity is INFERRED; T07 checks that the workflow is still enabled each week from the Linux timer.

### 4.7 Moving to a new Electron version

| Kind | Example | Process | Expected effort |
|---|---|---|---|
| **Patch or minor on the shipping line** | 46.0.1 → 46.0.2 | The weekly cycle (§ 4.3). Same `REV` rules as `UPDATE.md` § 3 | Owner ~0.5–1 h per green build, unmeasured (INFERRED) |
| **Our series changes on the same Electron** | fix refresh | New `REV`; all three machines rebuild (`COORDINATOR.md` § 4); counts as a normal train item, no clock | One rebuild cycle per OS |
| **Beta → stable of a line we are proving on** | 46.0.0-beta.6 → 46.0.0 (2027-01-05, tentative) | Rebuild on the stable tag; never publish an Erfana release on a beta Electron (decisions.md secondary call). The first 46 build with #56378 is also the first compile of the #56291 resolver (MEASURED gap) | 1 cycle |
| **Line hop (every second line)** – [Q1] | 46 → 48 | See § 4.8 | Measured on the first hop (changed 2026-12-20: D-01; person-day estimate removed – D-04) |

### 4.8 Line hop runbook

Dates (INFERRED except where marked): with the first ship on erfana-engine 46 [Q1], the rhythm is 46 → 48 → 50. 46 ends 2027-06-22 (SOURCED, tentative); 48 stable ~2027-04-27, 48 end ~2027-10-12; 50 stable ~2027-08-17, end ~2028-02. The 48 rebase must ship before 2027-06-22 (target 2027-06-08, PLAN U9). Hard window per hop: ~8 weeks (new line stable → old line end); real working window ~16 weeks (new line alpha → old line end). (changed 2026-12-20: D-01)

| Week (relative to new line's stable) | Step | Who |
|---|---|---|
| −8 (alpha, branch exists) | Tier 0 and the compile canary switch to the new `NN-x-y` branch; record new toolchain needs (VS, Windows SDK, macOS SDK) | Watcher, Linux agent |
| −8 to −1 | Monthly three-OS build of the newest beta; G1 baseline for the new line; Erfana app checks the new line's breaking-changes list (both engines) | Agents |
| 0 (stable) | First release build on the stable tag; both lines get clock builds from now on (load doubles, ~4 builds a week – INFERRED) | Agents |
| 0 to +4 | Erfana moves its app, native modules (node-pty ABI), the lock's `stock` entry and the own build to the new line in one release; nightly stock lane moves to the new line (changed 2026-12-20: no fallback drill – PLAN § 5) | Coordinator, owner |
| **+6 at the latest** | Hop released (= old line end − 14 days). If not, the old line keeps clocks until its end, then the fallback on the new line ships | Owner's call (changed 2026-12-20: no go/no-go stop point – D-04) |

Disk: two lines at once need ~300–360 GB per machine (INFERRED, `decisions.md` fact 20). The hop start checks free space first.

### 4.9 Stock-Electron fallback release – [Q6]

What it is: a normal Erfana release with `engine: "stock"` in `electron-engine.lock.json` and the browser tab on the native-view engine. It exists only as a code switch until the day it is needed (PLAN § 5). Design rules:

1. **Same line, same or newer version** than the last own build, so the browser profile is never opened by an older Chromium (Chromium reads newer data only "to the extent possible" – SOURCED in `decisions.md` § 7; Electron partitions not measured).
2. **`webviewTag` is forced off on stock** – the app checks a build capability, not a setting. The old `<webview>` plumbing was never gate-tested (MEASURED gap).
3. **Engine-identity check.** The version text of the own build equals stock (MEASURED, `decisions.md` fact 21). The single design is `04` § 4.10 (constant inside `app.asar`, install/test/package hash checks, fail-closed run-time self-test). (Old text compared the packaged framework hash, which signing changes – withdrawn.)
4. **Kept alive by CI.** A **nightly** Linux lane runs on stock 46 (C3, PLAN T4); RG-12 asks for 7 green nights before a release. (changed 2026-12-20: PLAN § 5 – C3 nightly, not every push)
5. **Prerequisite:** the Electron 46 app changes – async `safeStorage` in `src/main/utils/lockHmac.ts` (app-wide project locking) and `src/main/services/ApiKeyService.ts:216-218`, `utilityProcess.kill()` no longer escalates to SIGKILL, node-pty for ABI 154 (MEASURED/SOURCED, `decisions.md` § 7). They ship inside the engine release (PLAN A1). (changed 2026-12-20: D-02)

**Drill:** removed. No timed fallback drill to a release and no yearly fallback publish; the nightly lane is the evidence (RG-12). If the fallback is ever needed, it is untested end to end until that day – the accepted cost (PLAN § 5). (changed 2026-12-20: PLAN § 5)

### 4.10 Rehearsals

| Rehearsal | What | When | Pass |
|---|---|---|---|
| R1 – security fire drill | Run a real clock release end to end (watcher → unattended builds → verify → bump PR → Erfana release dry run), timed, without publishing to users (PLAN U8) | After T06–T09, T15; before first ship | Own build promoted ≤ 3 days from T0 with only the defined owner approvals |
| R2 – fallback drill | Removed (changed 2026-12-20: PLAN § 5) | – | – |
| R3 – fresh-session run | A new agent session with only the runbooks in the public repo performs one update (PLAN U8) | Before first ship, then yearly | Done without the coordinator's prior context; every gap found becomes a runbook fix |
| R4 – clean rebuild | From-zero build of the series commit on all three machines, no hot patches (PLAN E9) | Before first ship; after any build-script change | Same tree hash as recorded; BUILD-INFO written only by the script |
| R5 – hop rehearsal | The 48 rebase from its alpha (PLAN U9) | ~2027-03-04 → 2027-04-27 (INFERRED) | Three-OS build and gates green on the new line's first stable tag (changed 2026-12-20: D-01) |

(ADR 0014's older idea of "a second person does one update" is replaced by R3: this is a one-person project with AI agents.)

### 4.11 Pipeline security (process view only)

These keep the update process from becoming an attack path. Detailed design belongs to the build-pipeline section; this section only depends on them.

- Trust anchor: per-zip SHA-256 hashes and the public keys committed in Erfana's lock file, reviewed in the bump pull request. A build machine can no longer bring its own key (closes the key-bootstrap path, `research/build-pipeline.md` challenge item 5). [Q9]
- Signing keys: kept as today (owner decision D-08); verification uses minisign 2.x with `-x` everywhere. (changed 2026-12-20: D-08, D-22)
- Scripts refuse `--clobber` on a promoted release; write `series_repo_commit` from the checkout; fixed committer date; release builds force `--remote-build none` (SOURCED build-tools `e-init.ts` at `ed66b881`).
- Each machine's `gh` credential is a fine-grained token scoped to the build repo only. It **cannot** be limited to pre-releases (both create and edit need `Contents: write` – SOURCED https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens); the publish script refuses a non-pre-release instead. Promotion stays an owner action. (changed 2026-12-20: split-duty rule withdrawn – D-08)
- Record hashes of the Windows toolchain and PGO inputs from `dev-cdn-experimental.electronjs.org` in BUILD-INFO; mirror them only for shipped builds.

### 4.12 Exit to stock Electron – [Q7]

**Trigger (outcome-based):** a stock Electron stable line passes the same measured checks that gate our build (security gate suite on three OSes, key/IME rows, probe, Erfana browser e2e) with `<webview>` on Surface Embed. (changed 2026-12-20: screen-reader rows dropped)

**Per-patch rule:** each patch is "fixed upstream" or "loss accepted with a measured fallback". Kept in a patch ledger in the build repo (patch, size, status, evidence link). Fix 4 is Erfana-only; it either becomes "loss accepted, in-page mark" or keeps the own build alive by itself – an owner call recorded in the ledger.

**Watch signals** (tier 0w): PR #54314 or a successor moving; `kGuestViewMPArch` on by default (then Electron is the last production caller of `AttachInnerWebContents` – SOURCED/INFERRED, `research/upstream-surface-embed.md` challenge item 6); Electron breaking-changes entries about `<webview>`.

**Review date:** Electron 50 stable (~2027-08-17, INFERRED) + 14 days, if upstream has merged nothing; then every hop. Review signals (owner review, from the update-process notes § 1.6, updated): patch stack > 2,500 non-test lines (today ~1,000 – INFERRED); two clocks in a row met only by the fallback; conflict work two months running (from the triage log). (changed 2026-12-20: person-day threshold removed – D-04)

**Exit steps:** (1) A/B the stock line against the own build with the full gate set; (2) flip the lock file to stock with `<webview>` on – the attach gate and method shadowing stay (same trust direction on stock); (3) one train on stock with the own build kept buildable; (4) stop the timers and the watcher's build triggers; archive the build repo (source and binaries stay online while old Erfana versions are downloadable – ADR decision 19); (5) delete the native-view engine. (changed 2026-12-20: person-day estimate removed – D-04)

**Exit in the other direction** (abandon Surface Embed): if Chromium removes or restricts Surface Embed, or a review signal fires and the owner decides to leave, the fallback becomes the product: lock to `stock`, native view as default, own build stopped at the end of its last line.

### 4.13 Running cost (estimate)

(changed 2026-12-20: person-day figures removed – D-04; owner minutes and machine time kept.)

| Item | Owner | Agents / machines | Basis |
|---|---|---|---|
| Per clock release, green | ~15–30 min (read summary, promote, merge) | 3 machines × 2–6 h | INFERRED from MEASURED first builds; repeat-build time unmeasured |
| Per weekly train | ~1.5 h | ~2 h CI | INFERRED (1.5 h figure unmeasured) |
| Per month, routine | – | ~8–10 machine-nights per machine | INFERRED (corrected arithmetic, `research/update-process.md` challenge item 13) |
| Per conflict | Class E owner decision | Agent fix loop | Playbook classes |
| Per hop (~3 a year) | Owner's release steps | Agent rebase stream (PLAN U9) | INFERRED |

ADR 0014's "6–12 pd a month" has no measured basis; the triage log (T14) replaces it with a measured figure after three months.

---

## 5. Tasks

(changed 2026-12-20: the person-day estimate column is removed – D-04. Task IDs map to PLAN.md stream U.) "Due" dates follow from SOURCED Electron dates.

| ID | Task | Who | Depends on | Due |
|---|---|---|---|---|
| **Phase 0 – now** |||||
| T01 | Removed: no separate 44.x release (changed 2026-12-20: D-02) | – | – | – |
| T02 | Unblock the Electron Dependabot rule (10-PR limit reached); confirm an `electron` PR opens; keep 025-AC-041's test green | Agent | – | – |
| T03 | Electron 46 app changes (async `safeStorage`, `utilityProcess.kill`, node-pty ABI 154, 45/46 breaking-change list) – owned by PLAN task A1, ships inside the engine release (changed 2026-12-20: D-02) | Agent + owner review | 46 stable (2027-01-05†) | With the first engine release |
| **Phase 1 – automation (January 2027)** |||||
| T04 | One source for the tools in the public build repo; remove the drifted copy and hot-fix deltas from `series/` | Agent | – | Before T06 |
| T05 | Watcher: poll `releases.json` (shipping line, next line, nightlies), join Chrome Extended Stable feed + Electron GHSA, open clock issues with deadlines, "newest tag wins / oldest deadline stays", exploited-fix flag, weekly state commit | Agent | T04, Q3, Q5 | 2027-01-31 |
| T06 | Tier-0 canary + 0w upstream watch, scheduled daily; `lib/` type-check step proven by reproducing TS2769 on the pre-fix commit; reverse-apply check | Agent | T04, Q5 | 2027-01-31 |
| T07 | Canary liveness check from the Linux timer (workflow still enabled, last run < 36 h) | Agent | T06 | With T06 |
| T08 | G1 baseline file per host and line; scripts fail on a new failure, pass on a listed one | Agent | – | 2027-01-31 |
| T09 | Unattended build start on all three machines (launchd / systemd timer / Task Scheduler): newest tag of the shipping line only, from Electron's feed; alerting; disk check. Inspect the Linux and Windows machines first (never checked) | Agents on each machine; owner for admin rights | Q4, T08 | 2027-02-15 |
| T10 | Provenance fixes in `common.sh` and `build-windows.ps1` (no `--clobber` on promoted, script-written BUILD-INFO, fixed committer date, `--remote-build none`, toolchain/PGO hashes) | Agent | – | Before T12 |
| T11 | Removed: keys stay as today; verify with minisign 2.x and `-x` (changed 2026-12-20: D-08, D-22) | – | – | – |
| T12 | Measure repeat-build time on all three machines over the next 2–3 Chromium bumps of 46 (incl. the first compile of the #56291/#56378 resolver) | Agents (machine time) | T09 or by hand, T10 | 2027-02-28 |
| T13 | Weekly compile canary on Linux (testing build, webview spec, fix 4 and fix 5 Chromium tests, G3 under xvfb) | Linux agent | T09 | 2027-02-28 |
| T14 | Security-log columns and automation; triage time log; update 025-NFR-002, the log's rules and 025-FR-041 wording to the new clock | Agent; owner approves spec change | Q3, T05 | 2027-02-28 |
| **Phase 2 – Erfana intake and the fallback switch (February–March 2027)** |||||
| T15 | Erfana intake: `electron-engine.lock.json`, `scripts/install-engine.mjs` (hash + key check), `electronDist` + `electronVersion` in `build_mac.yml`/`build_win.yml`, `ELECTRON_OVERRIDE_DIST_PATH` for e2e, engine-identity check, dropped-patch list into build metadata, bot bump PR | Coordinator | T03 | 2027-03-15 |
| T16 | CI wiring for two engines (full e2e on shipping engine, smoke on the other; nightly stock-46 lane); `webviewTag` forced off on stock by capability | Agent | T15; app `BrowserSurface` seam (other section) | 2027-03-31 |
| T17 | Runbooks in the public build repo: security release (incl. the 48 h agent-publish rule, Q-3), line hop, fallback, exit; update `UPDATE.md` and `COORDINATOR.md` to this design | Agent | T05–T09 | 2027-03-31 |
| T18 | Weekly train: Thursday, short security-release note template, `releasing-erfana` path for a security train | Agent | Q3 | Before first ship |
| T19 | Patch ledger, exit criteria and review signals in the ADR; review date set | Agent; owner approves ADR change | Q7 | 2027-03-31 |
| T20 | Removed: nothing upstream (changed 2026-12-20: Q-6) | – | – | – |
| **Phase 3 – rehearsals (before the first new-engine release)** |||||
| T21 | R4 clean from-zero rebuild on three machines | Agents | T10 | Before first ship |
| T22 | Removed: no fallback drill (changed 2026-12-20: PLAN § 5) | – | – | – |
| T23 | R1 security fire drill on a real clock release | All | T05–T09, T15 | Before first ship |
| T24 | R3 fresh-session update from runbooks only | Agent | T17 | Before first ship |
| T25 | R5: rebase to 48 from its alpha (~2027-03-04 → ~2027-04-27), PLAN U9 (changed 2026-12-20: D-01) | Agents + owner | T06, T13 | Ship before 2027-06-22 |
| T27 | Removed: no separate stock release on the ship line (changed 2026-12-20: D-02) | – | – | – |
| T28 | Build and test each "minus fix N" variant (fix 4, 5, 6) once; add them to the tier-1 canary (§ 0 Y3) | Linux agent | T13 | Before first ship |
| T29 | Removed: no in-app update notice (changed 2026-12-20: Q-2) | – | – | – |
| T30 | Removed: no owner-absence tabletop; the delegated-publish rule is in T17 (changed 2026-12-20: Q-3, PLAN RG-17) | – | – | – |
| **Not scheduled** |||||
| T26 | Exit execution when the trigger fires (switch, one train, archive, delete native engine) | All | T19 trigger | – |

(changed 2026-12-20: person-day totals removed – D-04.)

## 6. Dependencies

| Depends on | What it blocks | Source |
|---|---|---|
| Owner Q1 (first ship line) – answered: erfana-engine 46 (changed 2026-12-20: D-01) | T25 target line; hop dates | owner-decisions.md |
| Owner Q2 (stock 46 now) – answered: no separate release (changed 2026-12-20: D-02) | – | owner-decisions.md |
| Owner Q3 (one 7-day clock) – answered (changed 2026-12-20: Q-4) | T05, T14, T18 | owner-decisions.md |
| Owner Q4 (unattended starts) | T09 → the 3-day limit | owner-decisions.md (D-07) |
| Owner Q5 (GitHub-hosted canary) | T05, T06 | owner-decisions.md (D-18) |
| Owner Q6 (fallback form) – answered: code switch, nightly lane (changed 2026-12-20: PLAN § 5) | T16 | owner-decisions.md (D-19) |
| Owner Q7 (exit rule) | T19, T26 | owner-decisions.md (D-20) |
| Owner Q9 (keys) – answered: as today (changed 2026-12-20: D-08) | T15 | owner-decisions.md |
| Owner Q12 (per-OS switch) | Lock file must allow engine per OS | owner-decisions.md (D-14) |
| App-migration section: `BrowserSurface` engine seam | T16 | decisions.md § 12 |
| Build-pipeline section: provenance work | T10, T21 overlap – count once | research/build-pipeline.md |
| Source tags | Every promoted build also publishes its source tag (PLAN E8) (changed 2026-12-20: D-12, no source archive) | PLAN E8 |
| Electron dates (all tentative) | 46 stable 2027-01-05; 44 end 2027-03-02; 47 stable 2027-03-02; 46 end 2027-06-22 | SOURCED https://releases.electronjs.org/schedule |

## 7. Risks and mitigations

| # | Risk | Likelihood / impact (INFERRED) | Mitigation |
|---|---|---|---|
| 1 | Owner cannot keep a weekly train (history: 42 days since last release; ~5 months on unsupported Electron 39 – MEASURED) | High / high | Fixed weekday; train skipped when no clock is open; release steps pre-staged by agents; an agent may publish an all-green release after 48 h without an answer (Q-3) (changed 2026-12-20: Q-3) |
| 2 | A security release breaks a required patch | Medium / high | Daily tier 0 and weekly compile canary see breaks on `main` weeks earlier; degrade ladder; owner's call on day 5 to the fallback |
| 3 | Electron security fixes land in files we patch (pointer-lock patch overlaps fix 5's file – match by name INFERRED) | Medium / medium | Tier 0 applies Electron's own patches first on every tag; fix 5 is optional |
| 4 | Three tags in three days starve the builds | Medium / medium | Newest tag wins; deadline stays with the oldest open clock |
| 5 | Repeat build is close to a full build and nights collide with the owner's own use | Medium / medium | T12 measures it; interim 5-day limit until measured; builds at night only |
| 6 | Hop late → users on a security-only or dead line | Medium / high | Hop starts at alpha; deadline old-line end − 14 days; fallback on the new line as last resort |
| 7 | Scheduled canary silently disabled after 60 days | Medium / medium | Weekly state commit; liveness check from the Linux timer (T07) |
| 8 | Fallback rots | High / high | Nightly stock-46 lane (RG-12: 7 green nights before a release) (changed 2026-12-20: PLAN § 5) |
| 9 | Profile damage when switching engines | Unknown / medium | Same-or-newer-line rule; profile round-trip e2e (PLAN T9); A12 profile guard |
| 10 | Build machine compromise publishes a bad binary | Low / high | Hashes pinned in Erfana via reviewed PR; pre-release only from machines; owner promotes; no runner on the public repo |
| 11 | Electron's experimental CDN drops toolchain/PGO files; old release can't be rebuilt | Low / medium | Record hashes; mirror for shipped builds |
| 12 | Exit never fires; the build becomes permanent | Medium / medium | Outcome-based trigger; per-patch ledger; review at Electron 50; review signals |
| 13 | No auto-update: users stay exposed after "published" | High / medium | The owner informs users (Q-2); auto-update is planned later (changed 2026-12-20: Q-2) |
| 14 | Upstream ships a different `<webview>` design | Low–medium / high | 0w watch; fallback becomes the bridge while Erfana moves to the shipped API |

## 8. Acceptance criteria (measurable)

| # | Criterion | How measured |
|---|---|---|
| AC1 | Removed: no separate stock release (changed 2026-12-20: D-02) | – |
| AC2 | The watcher opened a clock issue within 6 h of T0 for every stable release of the tracked line over 28 consecutive days | Issue created time vs releases.json date |
| AC3 | Tier-0 canary ran at least daily for 28 consecutive days on ≥ 3 refs; the `lib/` step fails on the pre-fix series commit (TS2769) and passes on the fixed one | Workflow run list; negative-test log |
| AC4 | G1 baseline: a planted new test failure fails the build; a listed known failure passes | Script test output |
| AC5 | Three consecutive release builds on all three machines started with no owner action | Report timestamps vs clock issues |
| AC6 | Repeat-build time recorded for 3 machines × ≥ 2 Chromium bumps | Reports |
| AC7 | Fire drill: T0 → own build promoted ≤ 3 days (≤ 5 days interim); owner actions limited to promote and merge | Drill record |
| AC8 | Fallback: the nightly stock-46 lane is green for the last 7 nights before a release (RG-12) (changed 2026-12-20: PLAN § 5) | CI |
| AC9 | Both engines tested on the last 20 `develop` pushes before first ship (RG-18) (changed 2026-12-20: PLAN RG-18) | CI history |
| AC10 | After first ship: 100% of clock releases have a log row; each closed ≤ 7 days, or via the fallback with a reason | `docs/build/electron-security-log.md` |
| AC11 | No Erfana release ever ships an Electron line past its end of life; each hop is released ≥ 14 days before the old line ends | Tags vs schedule |
| AC12 | Clean rebuild reproduces the recorded tree hash; scripts refuse `--clobber` on a promoted release | R4 record; script test |
| AC13 | A fresh agent session completed one update from the runbooks alone | R3 record |
| AC14 | Exit review held by Electron 50 stable + 14 days with the patch ledger filled in | ADR/ledger commit |

## 9. Open items

| # | Item | Owner of the answer |
|---|---|---|
| O1 | Closed: one 7-day clock on every stable release, weekly train (changed 2026-12-20: Q-4) | – |
| O2 | Closed: unattended builds (D-07) and GitHub-hosted canary (D-18) (changed 2026-12-20) | – |
| O3 | Interim own-build limit of 5 days until T08, T09 and T12 are done (proposed) | Owner |
| O4 | Closed: Thursday (changed 2026-12-20: Q-4) | – |
| O5 | Closed: exploited fix within 2 days (changed 2026-12-20: Q-4) | – |
| O6 | Closed: no in-app notice; auto-update later (changed 2026-12-20: Q-2) | – |
| O7 | Can the `lib/` type-check run without a Chromium checkout on a hosted runner? Unproven | T06 |
| O8 | Which patches are optional (fix 5 and fix 6 drops are untested; fix 4 recommended droppable) – all variants built and tested (U6) | Agents, after measurements |
| O9 | Linux and Windows machines: existing schedulers, free disk for two lines, desktop session for G3 – inspected in PLAN E1 | T09 |
| O10 | Closed: every second line, 46 → 48 → 50 (changed 2026-12-20: D-28) | – |
| O11 | Closed: private copy then relabel (PLAN E5) (changed 2026-12-20: D-17) | – |
| O12 | Closed: T03 is PLAN A1 (changed 2026-12-20: D-02) | – |
| O13 | Q12 per-OS switch means the lock file and the train can carry different engines per OS; closed by the per-OS schema (§ 0 Y10) | – |

## 10. Sources

- `research/update-process.md`, `electron-lines.md`, `upstream-surface-embed.md`, `build-pipeline.md` (with challenge reviews); `decisions.md`
- `git show origin/develop:docs/adrs/0014-browser-tab-on-surface-embed-in-an-erfana-built-electron.md` (decisions 3, 4, 6, 7, 9, 13, 19; Risks table)
- `git show origin/develop:specs/spec-t4-025-built-in-browser/requirements/02-requirements.md` (025-NFR-002, 025-FR-041); `git show origin/develop:docs/build/electron-security-log.md`
- Local working notes on the own-Electron update process (not in the repo); the build repo's `build/UPDATE.md` and `build/COORDINATOR.md`
- https://releases.electronjs.org/schedule · https://releases.electronjs.org/releases.json · https://www.electronjs.org/docs/latest/tutorial/electron-timelines · https://chromereleases.googleblog.com/feeds/posts/default/-/Extended%20Stable%20updates · https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows (read 2026-12-19: 60-day disable rule; schedules run on the default branch only)
