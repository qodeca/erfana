# Owner decisions – engine switch (Surface Embed on erfana-engine)

Date: 2026-12-19 (version 2, after the owner answers below). Master plan: PLAN.md; version 1 of the plan: not kept. The **recommended option is first**.

## Owner answers (2026-12-19)

- D-02 (move today's app to newest 44.x / stock 46 / stock 48 as separate releases): **Wait for the engine.** No separate stock-Electron update releases.
- D-04 (kill probes and stop points): **Rejected as framed.** Owner: do not plan in human person-days; AI agents deliver; be ambitious about completeness and speed; solve issues as they come, using our own Electron/Chromium distro; push forward "like a big, heavy and fast train". No formal stop points.
- D-01 (ship line): **Ship on our own build with all our fixes built in** (the build repo was then `erfana-electron`, now `erfana-engine`) – the first new-engine release uses our own distro (the 46 line we build now), not "newest stable on trial day".
- D-08 (signing keys): **Keep as today.** Signing keys: kept as today (owner decision D-08); trust rests on hashes pinned in Erfana.
- D-12 (lawyer): **Owner takes the legal responsibility.** Agents work on the tech only; no legal gates in the plan.
- D-17 (old "Latest" release): **Relabel, keep a private copy first.**
- D-23/D-37 (rename): **Rename to qodeca/erfana-engine**, add a licence file and a "not official Electron" note.

## Owner answers to Q-1…Q-7 (2026-12-19 15:02 and 15:11; this file was written after them and missed them – corrected 2026-12-20)

- Q-1 (where the work lands): "Take the fastest approach engine swap is currently the only work you will be doing so I believe you can go full steam ahead with it. of course you can't compromise quality". Confirmed 2026-12-20: **on `develop`**.
- Q-2 (update notice): "User group is extremely small for now, I will inform them. The auto update is something I plan later" – **no notice**; P8 and RG-21 removed.
- Q-3 (publish when away): **Agent after 48 h**.
- Q-4 (security rhythm): **Weekly, 7-day limit**.
- Q-5 (classic engine setting): "No settings, it's my decision to go with the edge solution so we can bring to users more new functionality without being limited by of the shelf engines" – **no user setting**; the old engine stays only behind the internal switch.
- Q-6 (report 2 Chromium bugs): **No, keep it private**.
- Q-7 (beta.5 root): "Yes, after checks". Re-confirmed 2026-12-20 and done: the 172 GB beta.5 build root (`v46.0.0-beta.5-erfana.1`) on the Mac was removed; the 46 build root was kept; beta.5 zips stay on the GitHub release.

## Owner answers from the soundness check (2026-12-20)

- Windows fallback / screen readers: "Completely drop the screen reader support from Erfana. We don't need it for our audience / users". All screen-reader rows leave the plan; the Windows fallback to the old engine (C2, internal switch, no user setting) now covers only failing key/IME rows (coordinator call, routine).
- Test pre-releases (new task E2b): **Yes, publish them** – "test build, not for use", never "Latest".

## Owner answers on page-opened tabs (A8, 2026-12-21)

Asked after G-20 and G-21 were measured on both engines (D-24 "test first"; results in 04-security.md § 6, design in 03-app-migration.md § P8).

- A8-Q1 (T13 – the context menu's **Open link / Open image in new tab** is a fresh main load, so the victim gets its `SameSite=Strict` cookie and `Sec-Fetch-Site: none`, both engines): **accept and record the risk; fix later** (option (c) of security plan § 4.9 step 3). Recorded in `docs/security.md` § Risks knowingly accepted; the G-20 context-menu test stays marked `test.fail`.
- A8-Q2 (how a `<webview>` page opens a tab – T8.1): **let guest pop-ups through and adopt Chromium's `webContents`, as on the native view** (option (i)). The gate writes `disablePopups: false`; the tab's window-open handler decides (allowed → adopted tab or popup window, refused → "Pop-up blocked"). The adopted tab is a native view inside the `<webview>` window, as the context menu's tab already is. Not the plan's "deny + fresh tab", which a mutation showed would fail G-20.
- A8-Q3 (G-21 – the context menu's new tab on a served local folder's address was stopped only by the folder's request gate): **yes, refuse it up front** in `BrowserTabService.openLinkTab`, as `BrowserTab.navigateForPage` does for page-opened tabs.

## Former open decisions (all answered above – table kept for the option text)

| ID | Decision | Option 1 (recommended) | Option 2 | Context in one line | Blocks |
|---|---|---|---|---|---|
| Q-1 (was D-38) | Where the engine work lands | On `develop`: behaviour-neutral work merges as it is ready; the Electron pin flips to erfana-engine 46 on `develop` when the release candidate is green – from then on every `develop` release is a new-engine release | A long-lived `engine` integration branch (like `graph`), merged into `develop` at release time | Many agents work in parallel; small merges to `develop` avoid one huge late merge, but `develop` cannot ship a stock-44 feature release after the flip | X1, A1 timing, A15 |
| Q-2 (was D-10) | In-app "security update available" notice in the first new-engine release | Yes – Erfana checks the GitHub releases page and shows a notice; no auto-update | No – users find updates themselves | Erfana has no auto-update (MEASURED), so a security release reaches users only when they download it; the check is an outbound call to GitHub | P8, RG-21 |
| Q-3 (was D-11) | Who may publish a security release when you are away | A coordinator agent may publish an already-green release if you have not answered within 48 h of a security deadline | Only you; the plan states that the 7-day security limit assumes you are present | Every security release needs a publish; your last release was 42 days ago at the time of the review (MEASURED) | U7, runbooks |
| Q-4 (was D-06, D-26, D-27) | Security release rhythm | One 7-day limit from each new stable 46.0.x tag; a fixed weekly train on Thursday; a fix for an exploited-in-the-wild bug within 2 days | Keep spec 025's 3/7/14-day tiers | Electron's release notes carry no severity (MEASURED), so the tiers cannot be applied reliably | U7, spec 025 wording |
| Q-5 (was D-16) | A user setting "Use the classic browser engine" | Yes – visible, switches only back to the old engine | No – developer switch only | It is the cheapest rollback (no release needed), but users will see it | A11, rollback L-0 |
| Q-6 (was D-21) | Report the two generic Chromium bugs behind fixes 1 and 2 upstream | Bug reports only (no code), under Qodeca's name | Nothing upstream | Without reports our patch set only grows; reports are public | U10 |
| Q-7 (was D-36) | Delete the 172 GB beta.5 build root on this Mac | Yes – after the first clean 46 build is verified and the other agent's run is finished | Keep it | Disk: two build roots at once need ~300–360 GB (INFERRED); deletion cannot be undone | Mac disk for E9 |

## Closed questions

**Closed by owner decision** – made moot by the answers above:

| ID | Question | Why closed |
|---|---|---|
| D-01 | Ship line | Answered: erfana-engine 46 |
| D-02 | Separate stock-Electron releases | Answered: no |
| D-03 | Never change Electron major and engine in one release | Closed by D-01 + D-02: the first release changes both; the same binary carries the old engine (C2) to separate the two effects (PLAN § 5) |
| D-04 | Kill probes and stop points | Answered: none |
| D-07 | Unattended builds | Closed by D-04 (agents deliver): a timer runs the build script, an agent starts only on a red step (PLAN U4) |
| D-08 | Key storage | Answered: as today |
| D-12 | Lawyer | Answered: owner takes legal responsibility |
| D-17 | Old "Latest" release | Answered: relabel after a private copy |
| D-19 | Form of the safety net | Closed by D-02: stock Electron stays only as a cheap code switch, nightly CI (PLAN § 5) |
| D-22 | Re-key to Ed25519 | Closed by D-08: keys stay; the lock file pins SHA-256, minisign 2.x with `-x` is used when the lock is updated |
| D-23 | Legal clean-up of the build repo | Answered: rename, licence file, "not official Electron" note; nothing else |
| D-25 | Own-build time limit in days | Closed by D-04: no day limits; repeat-build time is measured (E10) |
| D-28 | Line rhythm | Closed by D-01 ("48/50 later is a normal rebase"): every second line, 46 → 48 → 50 |
| D-29 | 14-day owner trial | Closed by D-04: no fixed waiting period; your daily use is logged as evidence (RG-13) |
| D-34 | Who runs manual test sessions | Closed by D-04: agents automate what they can; you do short confirmation sessions |
| D-37 | New build-repo name | Answered: `qodeca/erfana-engine` |
| D-45 | Patches that may be dropped under a deadline | Closed by D-04: all "minus fix N" variants are built and tested (U6), so any of fixes 4, 5, 6 may be dropped |
| D-46 | Debug symbols | Closed by D-04 (completeness): kept privately per shipped build (E11) |
| D-47 | Windows VM lane date | Closed by D-04: PR #583 is finished as task T6; it blocks only if Windows ships the new engine |

**Routine defaults** – technical calls the plan now makes itself (object if you disagree):

| ID | Default in the plan |
|---|---|
| D-05 | Security fast path by class of change: Chromium-only bump runs the Linux attack suite + VM scripted rows; full three-OS run only when our patches or the gate change |
| D-09 | Rebuild-and-compare once before first ship (Linux x64) and at every line hop |
| D-13 | Linux X11 CI rows block; physical Linux rows are recorded only |
| D-14 | A Windows IME or key failure: Windows ships the same erfana-engine binary with the old engine as default while we patch (no stock Electron) (changed 2026-12-20: screen-reader support dropped, so a screen-reader failure no longer counts) |
| D-15 | Smoothness bar: no worse than today on the same machine and day, no frame more than 2 device px off |
| D-18 | Daily no-compile canary on a free GitHub runner; weekly compile canary on the Linux machine |
| D-20 | Exit rule: outcome-based, per-patch ledger, review at Electron 50 stable + 14 days |
| D-24 | Page-opened tabs: test G-20/G-21 first, change the design only if confirmed (measured in A8; answers A8-Q1 … A8-Q3 above) |
| D-30 | No public pre-release channel for the Erfana app (test pre-releases of the engine series are still published on `erfana-engine` – task E2b, owner 2026-12-20) |
| D-31 | Memory recorded vs today; over +10 % becomes a fix task |
| D-32 | Removed (changed 2026-12-20: screen-reader support dropped, so no JAWS, NVDA or Narrator scope) |
| D-33 | IME scope: Japanese, Chinese (Simplified), Korean |
| D-35 | No Linux arm64 build; Linux tests run on x64 |
| D-39 | HTML preview move starts right after the first release, as its own stream |
| D-40 | Trusted Types: assess first |
| D-41 | Keep the 500 ms pointer guard on Erfana menus over the page |
| D-42 | Carry the Chromium 162+ hardening patch from the 48 rebase on (46 is Chromium 160) |
| D-43 | Update spec 025 and `docs/security.md` together with the gate code |
| D-44 | Ship Chromium fix 2 and the main-side key guard |

Other routine defaults unchanged from version 1: no beta Electron in a published release; the first release keeps the "…" bubble drawn by Erfana; touch emulation off in phone/tablet presets until fix 5 is measured (measured 2026-12-24 on macOS with `v46.0.0-beta.7-erfana.1`: the page takes touch, Erfana's window stays mouse; touch is on since then); Windows DLL signing decided at the first dry run; one evidence folder per release under `docs/testing/engine-switch/<tag>/`.

Former IDs D-06, D-10, D-11, D-16, D-21, D-26, D-27, D-36 and D-38 are now Q-1 … Q-7 above.
- Q-1 (where the work lands): owner: "Take the fastest approach – engine swap is currently the only work… go full steam ahead… of course you can't compromise quality." The coordinator's earlier `engine`-branch call is **replaced** by the owner's 2026-12-20 answer: **on `develop`**.
- Q-2 (update notice): **No.** The user group is tiny; the owner informs them. Auto-update comes later.
- Q-3 (publish when away): **Agent may publish an already-green security release after 48 h without an answer.**
- Q-4 (security rhythm): **Weekly Thursday train, 7-day limit, 2 days for an exploited bug.**
- Q-5 (classic engine user setting): **No.** Owner: "it's my decision to go with the edge solution so we can bring to users more new functionality without being limited by off-the-shelf engines." No user-facing engine switch.
- Q-6 (report Chromium bugs upstream): **No, keep it private.**
- Q-7 (delete the 172 GB beta.5 build root): **Yes, after the new 46 build passes its checks.**

## 2026-12-24 – the switch

Owner: "I completely switch to the new engine. completely drop the old one and focus on making Erfana with new engine robust as that was the goal." So Erfana installs, tests and packages only its own build, every browser tab the user opens runs in a `<webview>`, and the test lanes for stock Electron and for native page views are gone. 

Same day, on the rule "no beta Electron in a published release" above – owner: "from our perspective erfana-engine is not in beta. Yes underlying Electron is beta but we fixed some stuff which was important for us and released our own library so for us its not beta." So a release may ship an Erfana engine build on an upstream **beta**. The release check still refuses an engine build that GitHub marks as a pre-release (a test build, 027-FR-022) and one on an upstream alpha or nightly.
