# Review – completeness of the engine-switch plan (2026-12-19)

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular: no user setting for a classic engine, no in-app security-update notice, no person-days, no kill probes and no go/no-go stops, no lawyer and no legal gates, the first release goes out on erfana-engine 46, the build repo is renamed `qodeca/erfana-engine`, and work lands on develop. This review is a record from 2026-12-19 and is kept as written, apart from redactions for the public repo (machine detail and where signing keys are kept). Signing keys: kept as today (owner decision D-08).

Scope: the seven sections in `plan/01…07-*.md`, read against `decisions.md` and the `research/` folder. Lens: what is missing – steps, owner decisions, measurements, rollbacks, doc/ADR/spec updates, contradictions between sections, and claims with no basis.

Tags: MEASURED = read in the named plan file or command output today. SOURCED = public URL. INFERRED = my reasoning.

Bottom line: each section is thorough on its own. The plan as a whole is not finished. It has no overview: no single timeline, no total effort, no de-duplicated task list and no full list of owner decisions. Five design points disagree between sections: engine identity, lock-file shape, remount arming, test IDs, and the security gate on the weekly path. The ship date and ship line are worked out from the app work alone, so they are not supported. Several cheap "kill" probes run late, although they could end or reshape the programme in its first week.

Counts: 10 high, 14 medium, 9 low.

---

## High

### H1 – No integrated plan: no master timeline, no total effort, tasks counted several times

- **Files:** all seven; most visible in `plan/03-app-migration.md` § 1.
- **Quoted:** 03: "About **72–126 person-days** of app work … At one developer that puts the first release in **mid-April to late June 2027** (INFERRED)". 01: "**Total (estimate): ~18–28 pd**". 02: "**Total, T01–T25:** about **28–50 pd**". 04: "about 34–57 person-days". 05: "about 31 agent-days". 06: "≈ 40–65 pd". 07: "Total 29–45 pd".
- **Problem:** the section totals add up to about **252–402 pd** (MEASURED, my sum of the plan's own figures, with 02 counted including T03). Each section notes some overlap, but nobody measured it ("the overlap was not measured, so count them once when adding sections" – 04 § 5). The only first-ship date in the plan comes from the app work (72–126 pd) alone. No section gives a critical path across sections. So the plan's ship date, and therefore its ship line, has no basis (INFERRED).
- **Fix:** add `plan/00-overview.md` with (a) one de-duplicated task list, each task with a single owning section (see M6), (b) one summed estimate, (c) one dependency graph and critical path across sections, (d) a dated timeline with the Electron dates on it, and (e) the resulting first-ship window, marked INFERRED.

### H2 – The ship-line logic ignores Electron 49, which is the newest stable line in part of the plan's own ship window

- **Files:** `plan/03-app-migration.md` § 1 and § 6 "Order and milestones"; `plan/01-engine-and-build.md` § 3.1; `plan/02-update-and-security-sla.md` § 4.8.
- **Quoted:** 03: "first release in mid-April to late June 2027 … so on Electron 48 or later". 01: "Every second line from the first shipping line (48 → 50 …)". 02 § 4.8: "the rhythm is 48 → 50 → 52".
- **Problem:** the Electron schedule shows 46 reaching end of life on 2027-06-22, and 45 reaching end of life on 2027-04-27, the day 48 goes stable (SOURCED https://releases.electronjs.org/schedule, read today). So 49 goes stable around **2027-06-22** (INFERRED, from the same pattern). A "late June" ship under "newest stable line on ship day" therefore lands on 49, not 48. Electron 49 appears in none of the seven sections (MEASURED, `grep`). If H1 pushes the ship past 2027-08-17, the line is 50. R5 (the hop rehearsal), T25, S14 and the dates of the "48 → 50" rhythm all assume 48.
- **Fix:** state a ship-line rule that depends on the date: "ship line = newest stable on the release-gate date; a new line that goes stable within N weeks of the gate is skipped". Add a date table for 48, 49 and 50 to the overview. Make R5 and T25 refer to "the ship line", not to 48.

### H3 – No task moves the app and the stock fallback to the ship line (47/48 changes), only to 46

- **Files:** `plan/02-update-and-security-sla.md` § 4.9 rule 1 and rule 5; `plan/03-app-migration.md` P0 and M0; `plan/07-packaging-legal.md` § 6.
- **Quoted:** 02: "**Same line, same or newer version** than the last own build" and "**Prerequisite:** Erfana on stock 46 (or newer)". 03: "M0 | P0 shipped on stock 46".
- **Problem:** if the first own build ships on 48 (or 49), the fallback must run on stock 48 (or 49) at first ship. That means the app must pass the 47 and 48 breaking-change lists, native modules must be built for that line's Node, and the fallback must be drilled on that line. The § 4.8 hop runbook covers this only for hops after the first ship. P0 (T0.6) covers only "45 + 46 breaking-change checklist". Stock 46 itself reaches end of life on 2027-06-22 (SOURCED schedule), so a slip leaves today's app on a dead line.
- **Fix:** add a task "app + fallback on stock <ship line>" before the release gate: 47/48(/49) breaking-change review, node-pty ABI for that line, full e2e on stock, and the fallback drill on that line. Count it in the overview.

### H4 – Four different engine-identity designs; one puts the security marker outside the ASAR integrity check

- **Files:** `plan/03-app-migration.md` § 3.2; `plan/04-security.md` § 4.10 and O7; `plan/06-test-and-rollout.md` § 4.3; `plan/07-packaging-legal.md` § 4.3; `plan/02-update-and-security-sla.md` § 4.9 rule 3.
- **Quoted:** 03: "The packaged app carries `resources/erfana-engine.json` written by the packaging step" plus a "Renderer self-check before the first attach". 04: "writes `ENGINE = 'own' | 'stock'` plus the zip hash into a build-info constant inside `app.asar`" and "**O7 (design):** a run-time self-test … no mechanism chosen yet". 06: "The packaged app cannot use I1 (code signing rewrites the binary – INFERRED), so packaged smoke uses I2 + I3". 07: "the release job hashes the unpacked engine folder against a per-platform 'unpacked tree hash'". 02: "packaging compares the packaged framework's hash with the hash recorded from the verified zip".
- **Problem:** this control decides whether `webviewTag` turns on (threats T15/T16 in 04). The sections disagree on where the marker lives, on whether a run-time self-test exists (03 and 06 say yes, 04 says it is still open), and on whether the packaged binary can be hashed (02 says compare hashes, 06 says signing makes that impossible). A file under `resources/` sits outside `app.asar`, so ASAR integrity does not cover it (INFERRED – the integrity fuse checks `app.asar`; not measured on the own build).
- **Fix:** make one section (04) own the identity design. Decide on: a build-time constant inside `app.asar`, plus a version match, plus the shadow-root self-test (I2) at run time. Then remove the other variants from 02, 03, 06 and 07, and close 04 O7.

### H5 – Lock-file name and schema disagree, and 07's schema cannot express the per-OS engine that Q12 needs

- **Files:** `plan/07-packaging-legal.md` § 4.1; `plan/06-test-and-rollout.md` § 4.2 and § 4.12; `plan/02-update-and-security-sla.md` § 4.3, T15 and O13.
- **Quoted:** 07: "`engine.lock.json` at the Erfana repo root" with a single top-level `"engine": "own"`. 06: "**Lock file** `electron-engine.lock.json` in Erfana: per OS `engine` (`own` / `stock`)" and "The lock carries one entry per OS, so a Windows-only rollback does not touch macOS". 02 O13: "Q12 per-OS switch means the lock file and the train can carry different engines per OS; confirm before T15".
- **Problem:** the lock file is the trust anchor and the rollback switch (L-1/L-2). The section that designs it (07) has one engine and one `electronVersion` for all OSes. That shape cannot express "macOS on own 48, Windows on stock 48", which is the recommended answer to Q12. Its packaging gates (`prepare`) are written against that single-engine shape too.
- **Fix:** one file name. A per-OS schema (`engine`, upstream version and hashes per OS). Make 07 § 4.1, § 4.7 and the acceptance criteria per-OS. Add a test that a Windows-only flip leaves the macOS entries untouched.

### H6 – Remount arming contradicts itself: main-only in 03, renderer-requested in 04

- **Files:** `plan/03-app-migration.md` § 3.3 and § 3.4; `plan/04-security.md` § 4.3.
- **Quoted:** 03: "L11 = 'attach once per ticket, unless main armed a remount ticket for this tab id'. A renderer cannot arm it." and "remount tickets armed only by main". 04: "the renderer calls a sender-gated `browserTab:armRemount(tabId)` before it re-shows or moves a tab".
- **Problem:** this is a gate rule that guards against token hijack (threat T7). The two sections give opposite trust rules, and 03's § 3.6 IPC table has no `armRemount` channel. Either the IPC table is incomplete or the security design is.
- **Fix:** decide which (04's reasoning, "no cross-window gain", is the only argued one). Add the channel, its schema and test G-11 to 03 § 3.6. Mark it in 04 as an accepted residual risk.

### H7 – The cheap "kill" probes are scheduled weeks into the work; there is no early go/no-go point for the programme

- **Files:** `plan/03-app-migration.md` P3/T3.1 and P4; `plan/05-quality-a11y-ime.md` Q8 and K0; `plan/04-security.md` O6 and O8.
- **Quoted:** 03 P3: "Depends on: P1, P2; own build for P-1." 05: "Q8 is the cheapest early signal on the Windows 'unavailable' risk and the key hook point; run it first among the C1 work". 04 O8: "does the guest's `before-input-event` fire under Surface Embed input routing on 160".
- **Problem:** four unknowns can each force a redesign or end the idea on one OS: (1) whether dockview's ancestor `display:none` or a group move re-attaches the guest, (2) which `webContents` gets keys (K0), (3) whether NVDA skips page content in the "unavailable" container, and (4) whether fix 2 works on 160. All four can run on the existing beta.5 build or the probe app (INFERRED). In 03's order they run after the seam and the gate, about 19–32 pd in (P1 7–12 + P2 12–20, MEASURED from 03). The only stop rules in the plan (02 § 4.12) apply after shipping. None sets a stop point before about 250+ pd are spent.
- **Fix:** add a "Phase 0 – kill probes" of about 1–2 weeks, before P1: P-1 (attach count on hide and group move), K0, a Windows NVDA and Narrator spot-check (A3 + short A6), and fix 2 on 160. End it with an owner go/no-go per OS. Add a programme stop rule before the ship, e.g. "re-plan if M2 actuals exceed the estimate by 50 %".

### H8 – The release gate (06 § 4.11) is not the union of the gates the other sections require; test IDs also disagree

- **Files:** `plan/06-test-and-rollout.md` § 4.6, § 4.11 and T10; `plan/04-security.md` § 6 and AC-S11; `plan/02-update-and-security-sla.md` § 4.10 and AC9; `plan/05-quality-a11y-ime.md` § 8.
- **Quoted:** 06 T10: "Security gate suite § 4.6 as tests in the repo (G-1…G-29)". 04 S12: "(G-01–G-32)". 06 § 4.6: "G-13 CSP has `frame-src 'none'`", but 04: "G-13 | Other windows" (the CSP check is G-12 in 04). 04: "AC-S11 | Release security audit: 0 high or critical findings".
- **Problem:** the RG-1…RG-15 list leaves out the following, each of which another section calls "before first ship":
  - 04: the release security audit (AC-S11/S16), G-30 (engine identity), G-31 (patch fuzz) and G-32 (untrusted text);
  - 02: R1 (fire drill), R3 (fresh-session run) and AC9 ("Both engines tested on every `develop` push for 4 weeks before first ship");
  - 05: the 8-week freshness rule and the owner-signed per-OS table.

  The numbering in 06 for G-12/G-13 differs from 04's, so a "green G-13" means different things in different sections.
- **Fix:** make 04 § 6 the single test-ID register and point 06 at it. Rebuild RG as the union of the "before first ship" rows from 01 § 5, 02 § 4.10/AC, 04 § 10, 05 § 8 and 07 § 9. The T18 checker then checks that union.

### H9 – The weekly security path skips the three-OS attack suite, but 04 requires it on every release that changes the own build

- **Files:** `plan/06-test-and-rollout.md` § 4.11 "Security fast path"; `plan/04-security.md` § 7.1 (NFR-001 measurement).
- **Quoted:** 06: "RG-5, RG-8, RG-9 are skipped unless the series changed". 04: "the attack suite G-01–G-32 on every PR (Linux) and on all three OSes before each release that changes the own build or the gate".
- **Problem:** every clock release changes the own build (new Chromium), so 04's rule asks for a three-OS run about weekly. The Windows lane R-W does not exist yet (06: "**Not ready** (PR #583)"). As written, the spec wording 04 proposes would put every weekly release out of compliance with the spec, or the weekly train cannot meet 7 days. The owner has to choose.
- **Fix:** add an owner decision with two options: (a) on a Chromium-only bump, the Linux suite plus automated G-rows on the macOS and Windows VMs are enough, and the 3-OS physical run happens only on a series or gate change; (b) a full 3-OS run every release, which then has to fit inside the 7 days. Make 04's NFR-001 text and 06's fast path match the answer.

### H10 – The lawyer is on the critical path with no booking, date or budget; the CRA may already apply

- **Files:** `plan/07-packaging-legal.md` § 6, § 4.11, P-16; `plan/06-test-and-rollout.md` RG-14.
- **Quoted:** 07 § 6: "Lawyer | Q1–Q9 in § 7 | Not booked". 07 § 4.11: "reporting of actively exploited vulnerabilities applies to manufacturers since 2026-09-11 … no tooling until the lawyer answers". 06: "RG-14 | Legal and notices | Lawyer review done (decision 14)".
- **Problem:**
  - Every first release is blocked by RG-14, yet no section gives a lawyer booking date, a cost or a turnaround time.
  - Three of the answers change engineering work: hosting the Chromium archive (~4–5 GB per Chromium version), the codec-free build, and rebranding the binary.
  - If Erfana counts as a "manufacturer" under the CRA, reporting duties already apply today, separate from the engine (07 cites the Commission page; whether they apply is INFERRED). Waiting on the lawyer leaves an unknown, possibly current, duty open.
  - The owner question list does not include "book the lawyer by date X".
- **Fix:** add an owner decision and task: lawyer booked by a fixed date, a budget line, and an answer needed by M2 (03). Run CRA question Q8 first, because it may apply now and outside the engine work.

---

## Medium

### M1 – Signing keys

- Signing keys: kept as today (owner decision D-08).

### M2 – Pass bars disagree between sections (resize, Orca, Linux IME)

- **Files:** `plan/03-app-migration.md` AC-9 and AC-16; `plan/05-quality-a11y-ime.md` P1, K1/K5 and O7; `plan/06-test-and-rollout.md` § 4.7 and § 4.8.
- **Quoted:** 03 AC-9: "frames with the page off by > 1 px ≤ stock native view on the same machine (reference: 13 of 329 X11…)". 05 P1: "0 frames off (> 1 device px) at ≥ 60 Hz". 03 AC-16: "A5, A6, A7, A9 … 'no worse than today' per OS" (A9 is Orca). 05/06: "Linux rows A9 and the Linux K rows are record-only". 05: K1 and K5 are "**STOP**" on "all 3", but O7 says "Linux IME K1/K5 also record-only".
- **Fix:** one bar per row, owned by 05 and quoted from there by 03 and 06. Decide whether the resize bar is "≤ C3" or "0 frames".

### M3 – Linux is not shipped, yet Linux results block the release; this needs an owner call

- **Files:** `plan/07-packaging-legal.md` § 3 ("No Linux artefact", MEASURED); `plan/06-test-and-rollout.md` § 1 ("Linux x64 is a test target only"); `plan/04-security.md` AC-S1 ("Linux x64 X11 and Wayland"); `plan/06` RG-5; `plan/03` § 3.2 (`ENGINE_DEFAULT = { darwin, win32, linux }`).
- **Problem:** physical Wayland and X11 security runs gate a release that has no Linux artefact. That costs owner and machine time each pass. The plan does not say why.
- **Fix:** owner decision: Linux rows are (a) a CI-only proxy (the release is not blocked by the Wayland physical run) or (b) blocking, because Linux CI is the per-PR lane. Write the reason down.

### M4 – On a Windows a11y failure, "C2 or C3" is left open; it decides whether a Windows own build is needed at all

- **Files:** `plan/06-test-and-rollout.md` § 4.7 ("keep Windows on C2 (or C3)"); `plan/05-quality-a11y-ime.md` § 8; `plan/02-update-and-security-sla.md` O13.
- **Problem:** if Windows stays on stock (C3), no Windows own build is needed for shipping. That removes about 2 builds a week from the Windows box and cuts the clock load (INFERRED). If Windows uses C2 (own binary, native view), the full Windows build duty stays.
- **Fix:** add this choice to the owner list together with Q12, and show the load difference.

### M5 – PR #54314 reference builds: three different answers, and the legal clean-up may delete them; deadline 2026-12-23 20:38 UTC

- **Files:** `plan/01-engine-and-build.md` O8; `plan/06-test-and-rollout.md` T1; `plan/07-packaging-legal.md` § 4.9 and P-1.
- **Quoted:** 01: "Copies already exist in the build repo's `pr54314-ci-builds-2026-12-17` release; deciding to relabel that release must not delete them". 06 T1: "download a reference copy of PR #54314's test builds". 07: "Take down or relabel the sample-credits releases now (`pr54314-ci-builds-2026-12-17` 'Latest' …)".
- **Problem:** 07's "take down" removes exactly the copies 01 relies on. Those copies also ship sample credits, so keeping them public conflicts with 07's goal 4. The deadline is 4 days away, and the item is not in the owner's question list as a dated item.
- **Fix:** one dated owner question this week: keep a private copy (off GitHub releases) and then take the public release down, or drop the A/B baseline.

### M6 – The same task is planned in up to four sections, with no single owner

- **Files:** all sections.
- **Problem (MEASURED, by task name):**

| Work item | Planned in |
|---|---|
| Stock 46 move | 02 T03; 03 P0; 04 S0/T01; 07 "shared" |
| Lock file + install script | 02 T15; 06 T3; 07 P-7/P-8 |
| Engine identity | 03 T1.3/T10.1; 04 S10; 06 T4; 07 P-9 |
| Gate attack suite | 03 T10.3; 04 S12; 06 T10 |
| Provenance fixes | 01 T2; 02 T10; 07 P-4 |
| Re-key | 01 T5; 02 T11; 07 P-6 |
| Canary | 01 T4; 02 T06 |
| Clean rebuild | 01 T13; 02 T21 |
| Fallback drill | 02 T22; 06 T13/T19; 07 P-20 |
| Own-build dry run | 06 T14; 07 P-13 |
| Spec/ADR/docs | 01 T6; 02 T14/T19; 03 P11; 04 S15; 07 P-19 |

  02 O12 already asks "Who owns T03". The other rows have no such question.
- **Fix:** in the overview (H1), give each item one owning section and reference it from the others.

### M7 – Machine contention and disk are not planned across sections

- **Files:** `plan/01` § 3.4; `plan/05` § 3.2; `plan/06` § 4.5.
- **Problem:** each machine has several jobs:
  - The Windows x64 box is the release builder (2–4 builds a week during hops), the nightly Hyper-V e2e host (R-W) and the physical a11y/IME/DPI machine (M-win).
  - The Linux box is the release builder, the weekly compile canary, the R-L2 Docker host and the Wayland/X11 a11y machine.
  - The Mac is the coordinator, the macOS builder, the Tart VM host, the owner's daily machine and the dogfood machine. "Two lines at once" needs ~300–360 GB on it, plus a Tart VM.

  No section schedules these jobs against each other, or checks free disk on the Windows and Linux boxes (02 O9: "never inspected").
- **Fix:** add a per-machine calendar (nightly slots, build windows, manual-session days) and disk checks to the overview. Treat a clash between a build and a manual session as a known risk.

### M8 – Docs, ADR and CLAUDE.md updates are spread out and incomplete; ADR 0014 has no single rewrite task

- **Files:** `plan/03` P11; `plan/04` S15; `plan/02` T19; `plan/07` P-19; `plan/01` T6.
- **Problem:** five sections each "amend ADR 0014" for different decisions (2, 4, 6, 7, 9, 10, 11, 13, 14, 17, 19). No task owns one consistent revision, or decides between amending the ADR and writing a superseding one. The decision-18 correction of the ADR context table is in decisions.md but in no task. Not listed anywhere:
  - CLAUDE.md's version and Node lines ("Electron 44 bundles Node.js 24.22.0");
  - its required-checks list, if new lanes become required (06 OI-6);
  - its "Menu layer" invariant;
  - `docs/ci.md`, `docs/testing/e2e-testing.md` (engine tags, identity fixture), `docs/windows/implementation-plan.md`, AGENTS.md and CHANGELOG.
- **Fix:** add one documentation task per milestone (seam, first C1 merge, first release) with this file list, and one "ADR 0014 revision" task owned by a single section.

### M9 – The design system is not part of the plan, although the switch changes UI

- **Files:** `plan/03-app-migration.md` § 3.2, § 3.3, § 4.4, P7; `plan/05` A11.
- **Problem:** CLAUDE.md makes the design-system cards mandatory before any UI change. The plan changes UI in several places:
  - DOM menus, find bar and toasts drawn over the page (new on Windows);
  - overlay portals above the host layer;
  - a "Use the classic browser engine" user setting;
  - a page-region label;
  - the host-drawn bubble.

  Only 04 mentions design tokens, for outline colours (MEASURED, `grep`). Until the preview moves, the browser tab would use DOM menus while the preview uses layer menus. The owner's "one UI convention" rule (all menus look and behave the same on every surface) is not checked.
- **Fix:** add a design task: read the relevant cards, write `proposed` cards for the new pieces (classic-engine setting, page-region label), and check that DOM and layer menus look and behave the same until the preview moves.

### M10 – Auto-update, or a "new version" notice, is pushed out of scope but is not in the owner decision list

- **Files:** `plan/02` O6 and risk 13; `plan/07` open item 15; `plan/06` § 4.12.
- **Problem:** with its own Chromium, Erfana is the only party that can deliver Chromium fixes. Every limit ends at "published". 06 notes that rollback reaches users "only when they download". This decides whether the 7-day clock protects anyone, but it is not among decisions.md's 12 owner questions.
- **Fix:** add it to the owner list, with options: (a) an in-app "update available" notice (small), (b) auto-update, (c) out of scope, with the risk recorded.

### M11 – Owner decisions created inside the sections are not in one list

- **Files:** all; `decisions.md` "Owner questions (de-duplicated, 12)".
- **Problem (MEASURED, by reading):** the sections add about 25 decisions that the owner list does not carry:
  - 02: O3 interim 5-day limit, O4 train weekday, O5 exploited-fix 2-day path, O8 which patches are optional, O10 every line vs every second line;
  - 03: the classic-engine user setting (it calls this "routine", but users see it), O-4 how page-opened tabs open;
  - 04: S-Q2…S-Q5, the O1 options (a/b/c);
  - 05: O1 bar type, O5 memory gate, O6 IME scope, O8 outside tester;
  - 06: O-1 Linux arm64, O-3 dogfood, R2 pre-release channel;
  - 01: O11 delete the 172 GB root, O6 symbol store, the repo name;
  - fix 6 can be dropped only "with owner OK" (02 § 4.5);
  - plus M4, M5, M10 and H10 above.
- **Fix:** one owner-decision register in the overview, each entry with context, a recommended option, a deadline and the tasks it blocks. Put the ones that affect the critical path first.

### M12 – Platform support changes over 44 → 46 → 48 are not checked

- **Files:** none – not covered (MEASURED, `grep` for "minimum" or OS versions in `plan/`).
- **Problem:** moving several Electron lines can raise the minimum macOS and Windows versions that users need (INFERRED – Chromium drops old OS versions over time; not checked for 160–168). Node 26 inside Electron, and the tooling's Node, can also differ from CLAUDE.md's "Node 24+". That is a change users see, and it should be in the release notes.
- **Fix:** add a check task for each line hop: the line's breaking changes and supported OS versions against Erfana's stated support, and the outcome in the release notes and the README.

### M13 – Rebuild-and-compare (04) has no task in 01 and may not be possible for macOS

- **Files:** `plan/04-security.md` § 4.8; `plan/01-engine-and-build.md` (no matching task).
- **Quoted:** 04: "One rebuild-and-compare on a second machine for at least one target before the first ship (hash or `diffoscope` report)". It also says "reproducibility not measured".
- **Problem:** there is only one macOS arm64 builder. PGO official builds on different hardware may not match byte for byte (INFERRED). No section has the task or its pass bar.
- **Fix:** add the task to 01 with a defined bar. Either "same patched tree hash plus diffoscope report reviewed", or name the target (Linux x64 on a second machine or a GitHub runner, compile only, no publish).

### M14 – No programme set-up: issue tracking, branch model, re-plan checkpoints

- **Files:** all – nothing found (MEASURED, `grep` for "issue", "branch", "feature/").
- **Problem:** this is months of work with two engines in parallel. The plan does not say:
  - how tasks become GitHub issues (the repo's issues protocol);
  - which branch it lands on (develop, behind the flag, or a long-lived integration branch like `graph`);
  - whether spec 025 is changed through the spec process or a new spec;
  - how the plan itself is updated when probes change the design. Only 03 has "re-estimate at M1 and M2".
- **Fix:** add a short "how this runs" section: epic and issue mapping, branch choice (develop + flag recommended – INFERRED, because the seam is behaviour-neutral), and re-plan points after Phase 0 (H7), M1, M2 and each owner decision.

---

## Low

- **L1 – Owner-hour totals overlap and are never summed.** 05 has about 26 h, 06 about 16 h plus a 14-day dogfood, and 02 has 2–3 owner days plus about 1.5 h a week. 05 Q13 and 06 T20 look like the same manual runs (INFERRED). 05 Q15 repeats the full manual set every line hop (about 3 a year). *Fix:* one owner-time budget in the overview, per year as well as before the first ship.
- **L2 – GuestShield read-only allow-list differs.** 03 § 3.4 lists `getURL, getTitle, isLoading*, canGo*, isCrashed, getZoom*, isAudioMuted, isCurrentlyAudible, isDevTools*`. 04 § 4.4 adds `getUserAgent`, `isWaitingForResponse`, `canGoToOffset` and six property reads; AC-S3 says "17 read-only names". *Fix:* 04 is the source of the list, and 03 references it.
- **L3 – CSP: 03 adds only `frame-src 'none'`, but 04 G-12 also requires an explicit `object-src 'self'`.** 03: "Add `frame-src 'none'`; never `object-src 'none'`". 04: "Write `object-src 'self'` explicitly". 06 § 4.6: "`object-src` is already covered". *Fix:* align 03 T2.5 with 04.
- **L4 – The compile canary is two different builds.** 01 § 3.3: "`--rev 0 --no-upload` on `origin/main`" (a release build). 02 § 4.6 tier 1: "Testing build (DCHECKs on)" with tests. *Fix:* pick one, or name both.
- **L5 – Stock-46 due date differs.** 02 T03 is due "2027-02-16 (44 end − 14 days)". 03 M0 says "before 2027-03-02". *Fix:* use 02's 14-day margin everywhere.
- **L6 – `-erfana.N` is a semver pre-release, and the install script "refuses … a beta version".** 01 § 3.1 notes the semver point. 07 § 4.2 must not treat `-erfana.N` as a pre-release by mistake. *Fix:* one parsing rule with a unit test.
- **L7 – Storage and cost of the per-release Chromium archive are not estimated.** 01 O3 mentions storage. At about 4–5 GB × about 2 releases a week (INFERRED from 01/07), that is about 0.4–0.5 TB a year on GitHub releases. *Fix:* a cost and limit check (SOURCED GitHub limits) before P-5.
- **L8 – Evidence folders and the machine story differ between sections.** Evidence goes to 04 `docs/security/runs/`, 05 `docs/testing/engine-switch/` + `docs/performance/`, 06 `docs/testing/`. 05 § 3.2 says the 30 Hz monitor was "on another Mac", while 01 R10 says the report's machine text describes this host wrongly. *Fix:* one evidence tree; settle 01 O9 before quoting machine data.
- **L9 – Browser state across an engine flip.** Saved tab state, zoom store, permissions and download history when a user flips C1 ↔ C2 (L-0) or C1 → C3 (L-2) are not tested. 06 has a cookie round trip only. *Fix:* extend the engine-switch e2e (06 T13) with tab restore, zoom and permission state.

---

## What was checked

- All of `plan/01…07`, and `decisions.md` in full.
- `grep` over `plan/*.md` for: "design system", "49", "minimum" / OS versions, "issue" / "branch" / "feature/", "audit".
- The Electron schedule at https://releases.electronjs.org/schedule (read 2026-12-19): 45 EOL 2027-04-27, 46 EOL 2027-06-22, 47 stable 2027-03-02 and EOL 2027-08-17 – all marked tentative there.
- Not checked: the `research/*.md` bodies beyond what the plan quotes, the app code, and the build repo. Findings rest on the plan text, except where marked SOURCED.
