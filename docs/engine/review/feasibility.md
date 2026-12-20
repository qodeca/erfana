# Review – feasibility of the engine-switch plan (2026-12-19)

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular: no person-days, no go/no-go stops, no lawyer and no legal gates, screen-reader support is dropped, the first release goes out on erfana-engine 46, and work lands on develop. This review is a record from 2026-12-19 and is kept as written, apart from redactions for the public repo (machine detail and where signing keys are kept). Signing keys: kept as today (owner decision D-08).

**Lens.** Can one owner, with AI agents, on three own machines, actually do what `plan/01`–`07` describe, in the order and time they claim? Where will it stall?

**Read.** `plan/01-engine-and-build.md` … `plan/07-packaging-legal.md` in full; `decisions.md` in full; `.local/erfana-electron-backup/build/COORDINATOR.md` and `.local/electron-port/port-check.sh` (spot checks). Research files used as background only. No builds, no installs, no GitHub writes.

**Tags.** MEASURED = read in a named file or computed from numbers in it. SOURCED = public URL. INFERRED = my reasoning. All effort numbers below come from the plan files, so they are the plan's estimates. My sums of them are arithmetic (MEASURED from the files). My judgement on what is realistic is INFERRED.

---

## 1. Verdict in short

- **Each section on its own is doable.** The tasks are concrete, small, and mostly scripted. The plan is honest about unknowns, and it marks them well.
- **The plan as a whole is not doable on the dates it gives.** The sections add up to about **247–392 person-days (pd)** before de-duplication, and about **190–310 pd** after removing obvious overlaps (INFERRED). The release date ("mid-April to late June 2027") was worked out from the app section alone (72–126 pd).
- **The plan has no single schedule.** Seven sections each have their own task IDs, their own order and their own estimates. The same work appears in two or three sections. Some designs disagree with each other (engine identity, signing keys, pass bars).
- **The real limit is the owner's time, and nobody added it up.** Owner hours for manual test rows, reviews, approvals, a weekly release train, a 14-day dogfood and about 50 open decisions are spread across sections. Code review of ~200 pd of agent work is not counted anywhere.
- **Risky unknowns are tested late.** The cheap probes that could change the design (page-host re-attach, which `webContents` gets the keys, Windows screen reader, Playwright on Electron 46) sit behind 19–32 pd of seam and gate work.
- **Main stall points (INFERRED):** January (too many parallel starts over the holidays), the Windows lane (PR #583 not ready), the lawyer (not booked, but a release blocker), the owner's manual sessions at three physical desks, and a ship line that moves if the date slips.

## 2. Effort roll-up (from the plan files)

| Section | Plan's own total | Owner time named | Overlap with other sections (INFERRED) |
|---|---|---|---|
| 01 engine and build | 18–28 pd | ~0.5 h + approvals | Provenance, keys, canary, unattended starts also in 02 and 07 |
| 02 update and security SLA | 23–40 pd (+5–10 for T03) | ~2–3 days + 1.4–2.2 pd/month routine | T03 = 03's P0; T10/T11/T15 = 01 T2/T5, 07 P-4/P-6–P-9 |
| 03 app migration | 72–126 pd | not stated | Contains P10 (14–20 pd) shared with 04 and 06 |
| 04 security | 34–57 pd (39–67 with options) | not stated | S3–S7, S12 overlap 03 P2 and P10; S11 overlaps 01/07 |
| 05 quality, a11y, IME | ~31 agent-days | ~26 h | Q9–Q11 overlap 03 |
| 06 test and rollout | 40–65 pd | ~16 h + 14-day dogfood | "12–18 pd already in pkg 10"; T10 = 04 S12; T9/T20 = 05 Q6/Q7/Q10 |
| 07 packaging and legal | 29–45 pd | short decisions | P-7–P-9 = 06 T3/T4 = 02 T15 |
| **Raw sum** | **247–392 pd** | **≥ 42 h + dogfood + routine** | De-duplicated about **190–310 pd** (INFERRED) |

Time available (INFERRED arithmetic): 2026-12-21 → 2027-04-27 (Electron 48 stable, itself INFERRED) is 91 weekdays, about 85 after holidays.

---

## 3. Findings

### High

**H1 – The release date was derived from one section, not from the whole plan.**
- File: `plan/03-app-migration.md` § 1.
- Quote: "About **72–126 person-days** of app work before the first release … At one developer that puts the first release in **mid-April to late June 2027**".
- Why it stalls: sections 01, 02, 04, 05, 06 and 07 add another ~120–190 pd after overlap (§ 2 above, INFERRED). They are not "parallel for free": many are release gates (RG-1 to RG-15 in `06` § 4.11). The plan never says how many agents work in parallel, or how much owner review each pd needs.
- Fix: build one master schedule across all seven sections (one task ID space, one critical path). State the parallelism assumption ("N agent streams, owner reviews X pd of output per day"). Re-derive the date from it. Re-estimate at M1, as `03` § 6 already proposes, using measured velocity from P0/P1.

**H2 – "Mid-April" contradicts the ship-line rule and the post-stable gate steps.**
- Files: `plan/03-app-migration.md` § 6 "Order and milestones"; `plan/06-test-and-rollout.md` § 4.10–4.11; `decisions.md` Q1.
- Quote (`03`): "Release | Default engine per OS from the stop rows, on the newest stable line on ship day (likely 48) | mid-April to late June 2027".
- Why it is not feasible: 48 is stable ~2027-04-27 (INFERRED in the plan). On a mid-April ship day the newest stable line is **47**, not 48. And after the ship line's stable tag, the plan still needs: a three-OS release build, the release pass (`05` Q13: 4 agent-days + ~10 owner-hours), the packaging dry run (`07` P-13), the drill (`06` RG-12) and a **14-day dogfood on a stable-tag build** (`06` R1). So the earliest ship on 48 is about late May to early June, even if all app work is done (INFERRED).
- Second problem: "newest stable on ship day" is a moving target. 49 is stable ~2027-06-22 (8-week rhythm, INFERRED). A slip past that date flips the line to 49 and forces the release pass and dogfood again.
- Fix: fix the line, not the day. Recommended: "ship line = the line chosen when dogfood starts (target 48)". Put the earliest-date arithmetic in the plan: 48 stable + build + release pass + 14-day dogfood.

**H3 – Owner time is the bottleneck and is not budgeted in one place.**
- Files: `plan/05` § 5 ("about 26 owner-hours"), `plan/06` § 5 ("~16 owner-h + 14-day dogfood"), `plan/02` § 4.13 ("~1.4–2.2 pd a month … Per weekly train ~1.5 h"), `plan/02` § 7 risk 1.
- Quote (`02` § 7): "Owner cannot keep a weekly train (history: 42 days since last release; ~5 months on unsupported Electron 39 – MEASURED) | High / high".
- Why it stalls: the owner must (a) answer ~12 owner questions, ~5 security sub-questions and ~50 section-level open items; (b) review and merge ~200+ pd of agent code (not counted anywhere); (c) sit at three physical desks for screen-reader and IME rows; (d) run a 14-day dogfood; (e) approve every promotion and run a weekly release train once shipped. The manual-row hours also look low: `05` K1 alone is 10 compositions × 3 fields × 3 IMEs × 3 OSes × 2 configs = **540 compositions** per full pass (arithmetic from `05` § 3.5 and § 4.2), plus K2–K7, A5–A7, W4, W6, W8.
- Fix: add one owner-time budget table (per month, per phase), including code review. Cut manual scope where the plan already allows it: Linux rows record-only (decided), run C3 manual rows once (baseline) rather than at every pass, JAWS out. Batch all owner decisions into one session now (most January tasks need Q4, Q5, Q9, Q10).

**H4 – The probes that can change the design run late.**
- Files: `plan/03` § 3.3 and § 6 (P3 "Depends on: P1, P2"); `plan/05` § 4.2 K0; `plan/06` OI-2, OI-7, OI-8; `plan/04` O6, O8.
- Quote (`03`): "**Decided by probe P-1 before any page-host code** (task T3.1)" – but T3.1 sits in P3, which "Depends on: P1, P2" (19–32 pd earlier).
- Why it stalls: five unknowns can each force a redesign: ancestor `display:none` re-attach (P-1 / O-2), which `webContents` gets page keys on 160 (K0 / OI-8 – "If the guest sees no keys, the router design must change"), shadow root present before attach (O-3), Windows "unavailable" container with real NVDA (A6), and Playwright 1.64.1 on Electron 46 (T2 / OI-7). All five can run on the existing spike branch and the beta.5 build in days. If one fails after the seam and gate are built, P2–P4 estimates are wrong.
- Fix: add a "probe sprint" as the first block (about 1–2 weeks, INFERRED): P-1, K0, O-3 self-check, `alert`/`confirm` seen by a person, `06` T2 Playwright smoke, `05` Q8 (A3 + a 15-minute NVDA spot check on the probe app). Re-plan after it.

**H5 – Signing keys.**
- Signing keys: kept as today (owner decision D-08).

### Medium

**M1 – January is overloaded and falls over the holidays.**
- Files: `plan/02` § 5 Phase 0–1 (T01 "within 7 days of approval", T05/T06/T08 due 2027-01-31, T09 2027-02-15); `plan/01` § 4 Phase C ("When `v46.0.0` exists (2027-01-05†)", needs T2–T7, T5, T16); `plan/03` M0 ("before 2027-03-02"); `plan/07` § 5 "Now: P-1, P-2, P-3, P-6, P-16"; `plan/05` Q1–Q7.
- Why it stalls: about 40–70 pd of "now" work (sum of the named tasks, INFERRED grouping) starts in the same weeks, with the owner-gated parts (release T01, key rotation, repo rename, legal) all needing the owner during the holidays. The Phase C clean build on `v46.0.0` is only a rehearsal (ship is on 48), but it is wired as if it gated things.
- Fix: order January by deadline: (1) T01 newest 44.x release; (2) P0 stock-46 app move (hard deadline 2027-02-16); (3) probe sprint (H4); (4) canary + watcher. Move Phase C to "any 46.0.x tag in February".

**M2 – The Windows lane depends on PR #583, which is not ready.**
- Files: `plan/06` § 4.5 (R-W "**Not ready** (PR #583)"), § 4.10 R0 exit, § 4.11 RG-7.
- Quote: "R0 … Exit | L1 + L3 green on C1 on R-L, R-M and R-W for **5 nights in a row**".
- Why it stalls: R0 and RG-7 cannot pass without R-W, even if Windows ships on the old engine (Q12). T8 is 3–6 pd and is outside the app estimate.
- Fix: make R-W a gate only for an OS that ships C1. If Windows stays on the native view, R0/RG-7 need R-L and R-M only. Track PR #583 as an explicit external dependency with a date.

**M3 – The lawyer is a release blocker but is scheduled last.**
- Files: `plan/07` § 5 order ("4. Before first release: P-16 review done"); `plan/06` RG-14; `plan/07` § 6 ("Lawyer … Not booked").
- Why it stalls: ten questions over licensing, codecs, trademark, CRA and export. Answers can force new build work (codec-free build, host a 4–5 GB archive per release, rebrand the binary). Arriving late, they hit the release.
- Fix: book the lawyer now. Send the brief with today's state; do not wait for P-1–P-3. Keep P-5 (archive script) and P-15 (codec-free fallback) as "build anyway" so a late answer does not block.

**M4 – Unattended builds driven by an agent are a fragile base for a 3-day limit.**
- Files: `plan/02` § 4.1 ("systemd timer + Claude Code agent"), § 4.4 trip wires; `plan/01` T15.
- Why it stalls: the happy path should not need an agent at all. An agent session per build adds permission prompts, token use and failure modes, and it holds a release-writing `gh` token on the machine. Also `01` T15 (3–5 pd) and `02` T09 (2–4 pd) describe the same work twice.
- Fix: the timer runs the build script directly; an agent is started only on a red step. Count T15/T09 once.

**M5 – Four different engine-identity designs.**
- Files: `plan/03` § 3.2 (`resources/erfana-engine.json` marker + per-OS table + renderer self-check); `plan/04` § 4.10 (constant inside `app.asar` + `process.versions` check); `plan/06` § 4.3 (I1 marker, I2 shadow-root probe, I3 features; "packaged app cannot use I1"); `plan/07` § 4.3 (package-time unpacked-tree hash). The lock file is also named twice (`electron-engine.lock.json` in `02`/`06`, `engine.lock.json` in `07`).
- Why it stalls: three tasks (`03` T1.3, `04` S10, `06` T4, `07` P-9) would build overlapping checks, then need rework.
- Fix: one short design note picks one identity design and one lock-file name before P1 starts.

**M6 – Pass bars disagree, and one is stricter than today.**
- Files: `plan/05` § 4.4 P1 ("0 frames off (> 1 device px) at ≥ 60 Hz"); `plan/06` § 4.8 ("0 frames off in a 5 s drag"); `plan/03` AC-9 ("≤ stock native view on the same machine").
- Why it stalls: today's native view is 13 of 329 frames off on Linux X11 (MEASURED in `decisions.md` fact 11), and the in-app spike was 3 of 24 steps off. An absolute "0" STOP bar can block the release over one frame, while the plan's stated goal is "no worse than today".
- Fix: one bar everywhere: "≤ C3 on the same machine and day, and no frame more than N px off" (owner sets N).

**M7 – The weekly release train and the first line hop start together, right after first ship.**
- Files: `plan/02` § 4.2 and § 4.8; `plan/03` § 7 (preview move 20–35 pd).
- Why it stalls: with a ship on 48 in ~June, 50's alpha is ~2027-06-22 and the hop must be released by ~2027-09-28 (48 end − 14 days; INFERRED dates from `02` § 4.8). In the same months come the weekly train, the preview move, native-engine deletion work, and repeating the manual A/K rows at the hop (`05` Q15). The routine cost (1.4–2.2 pd/month) has no measured basis (`02` says so).
- Fix: add a "first 6 months after ship" load table. Defer the preview move until after the first hop. Measure the real cycle cost over the first 4 trains before committing to more work.

**M8 – Machine contention, mostly on the Mac.**
- Files: `plan/01` § 3.4 (Mac = this host; builds 2–4 h+, 410 min when it slept), `plan/06` § 4.5 (R-M Tart VM nightly on the Mac), `plan/05` § 3.2 (Mac is the physical a11y/perf machine), `plan/02` § 4.6 (Linux: release builds + weekly testing build + R-L2 Docker).
- Why it stalls: the Mac is the owner's daily machine, the coordinator, a build machine, the nightly macOS e2e host and the timing reference. Builds about twice a week plus a nightly VM suite do not fit in one night. The Linux box carries release builds, a separate testing (DCHECK) build output and Docker e2e; its free disk was never checked (`02` O9).
- Fix: a simple weekly machine calendar (which job runs where, which night). Check Linux and Windows disk and schedulers before T09.

**M9 – The Chromium source archive per release is not in the weekly cycle.**
- Files: `plan/07` § 4.8 and P-5 ("~1 h machine time per version"); `plan/01` O3; `plan/02` § 6 ("adds a step to § 4.3").
- Why it stalls: at ~1.6–2.4 Chromium-carrying releases a week, this is about 7–11 GB a week to make and upload from owner machines, inside the 3-day window (INFERRED from 4.4 GB per archive). The weekly cycle table in `02` § 4.3 has no row for it.
- Fix: add the step and its time to `02` § 4.3, or get the lawyer's answer (Q1) first.

**M10 – Measurement tooling is research-grade, but budgeted as routine.**
- Files: `plan/05` § 3.6 and Q2–Q3 (1.5 + 2 agent-days).
- Quote: "Full-rate screen capture at the display's refresh rate: macOS `ffmpeg -f avfoundation` …, Windows … `ddagrab` …, GNOME Wayland via PipeWire … Tool choice per OS is INFERRED".
- Why it stalls: frame-exact capture with a ≥ 95 % validity check on three OSes (one of them Wayland), plus an analyzer and a 240 fps phone cross-check, often takes longer than planned. P1–P4 are STOP rows, so a tool problem blocks the release.
- Fix: time-box Q2 to a go/no-go per OS. If capture fails on an OS, fall back to the phone method there.

### Low

**L1 – Linux X11 + Wayland stop rows for a platform Erfana does not ship.** `plan/04` AC-S1 ("passes on macOS arm64, Windows x64, Linux x64 X11 and Wayland") vs `plan/06` § 1 ("Linux x64 is a test target only"). Fix: Linux security rows run in CI on X11; Wayland is record-only.

**L2 – The first Mac build time looks optimistic.** `plan/01` § 4: "→ **~2–4 h**, unmeasured on a clean run", while `02` § 3 says the only cycle "took ~650 min on the Mac". Fix: plan for a full night; record the real figure (T9 already does).

**L3 – 2026-12-23 deadline over the holidays.** `plan/01` O8 / `06` T1 / OI-5. Copies already exist in the backup release (`01` § 3.7), so the only safe action is to not delete them. Fix: state "no action needed unless an A/B run is wanted".

**L4 – The hosted canary looks feasible.** `port-check.sh` fetches only the Chromium files the patches touch, via Gitiles (MEASURED, `.local/electron-port/port-check.sh` lines 10–16), so a free GitHub runner can run it. The `lib/` type-check on a hosted runner is still unproven (`02` O7). Gitiles rate limits on a daily schedule are untested (INFERRED). No change needed beyond T06's proof step.

**L5 – Owner questions block January tasks.** Q4, Q5, Q9 and Q10 gate `01` T4/T5/T14/T15, `02` T05/T06/T09/T11 and `07` P-1–P-3/P-6. Fix: put these four to the owner first, in one batch.

---

## 4. Suggested order (INFERRED)

1. **Week 0–1:** owner decision batch (Q1, Q2, Q4, Q5, Q9, Q10, plus H5 and the pass bar in M6); book the lawyer; T01 newest 44.x release.
2. **Weeks 1–3:** probe sprint (H4) on the spike branch and the beta.5 build; Phase A Mac compile; canary + watcher.
3. **Weeks 2–8:** P0 stock-46 app move (hard date 2027-02-16); P1 seam; one engine-identity design (M5); build-pipeline provenance fixes, counted once.
4. **Re-plan at the end of week 8** with measured velocity and probe results. Fix the ship line (H2) and publish one master schedule (H1) with an owner-time budget (H3).
5. Then P2–P10, the Linux and macOS lanes, packaging, the release pass, dogfood, release.

## 5. What is solid

- Each section separates MEASURED, SOURCED and INFERRED claims carefully, and lists its open items.
- The build pipeline already exists and has compiled once on all three OSes. The remaining build work is mostly script hardening, with small tasks.
- The seam-first approach (`03` P1, no behaviour change) is the right first coding step. It is useful even if the switch is cancelled.
- Re-estimating at M1/M2 (`03` R14) and measuring the real update cost (`02` § 4.13) are the right tools to correct the estimates. They need to be scheduled, not just named.
