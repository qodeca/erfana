# Rebase/update process and security time limits – re-check

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular: a weekly security release with a 7-day limit (2 days for exploited bugs), an agent may publish an all-green security release after 48 h without an owner answer, no person-days, no separate stock-Electron releases, and the build repo `qodeca/erfana-electron` is renamed `qodeca/erfana-engine`. Signing keys: kept as today (owner decision D-08). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo (machine detail, local paths and where keys are kept).

**Date:** 2026-12-19 · **Area:** how the patch series stays on new Electron/Chromium, the 3/7/14-day limits (ADR 0014 decision 6), the stock-Electron safety net (decision 7), and the effort per security release for a one-person project.
**Rules followed:** read-only. Nothing was built, installed, fetched into a local clone, committed or posted. `port-check.sh` was **not** re-run (it writes into the local clone and scratch folders); upstream drift was checked through read-only GitHub API calls instead.
**Tags:** MEASURED = I ran the command or read the file today (command or path given). SOURCED = read from a web page (URL given). INFERRED = my reasoning or estimate.

## 1. Bottom line

| Question | Answer | Basis |
|---|---|---|
| Does the rebase machinery work? | Yes, on paper. `port-check.sh` replays the series and trial-applies the 4 Chromium patches; it has caught and scripted two real upstream conflicts (#56291 on main, its backport #56378 on 46). | MEASURED – canary logs in `.local/electron-port/scratch/` |
| Is the "weekly canary" of decision 3 running? | **No.** It is a script someone runs by hand. No workflow, no cron, no launch agent. Last run 2026-12-18 07:27. | MEASURED – `gh api repos/qodeca/erfana-electron/actions/workflows` → `0`; `crontab -l` → none; log mtimes |
| How often does a security-relevant Electron release land? | About **2 per week** on the newest stable line. Line 45: 20 stable releases in 58 days, 16 of them carry a Chromium update or backport. Releases bunch: 45.8.0, 45.8.1, 45.8.2 on 16, 17 and 18 December. | MEASURED – GitHub releases API (§ 3.1) |
| Does the 7-day / 14-day split mean anything? | **Hardly.** Every one of the last 6 Chrome desktop stable updates lists at least one Critical fix. So almost every Electron Chromium update is "high or critical", and the 7-day limit is the one that applies. | MEASURED – Chrome Releases feed (§ 3.2) |
| Is the 3-day own-build limit realistic? | **Only with changes.** Machine time fits (a full first compile was 2–3 hours per machine). What does not fit today: each build is started by pasting a prompt into a session on two other machines, test failures need a coordinator decision, and nothing says a newer tag replaces an older one when three land in three days. | MEASURED build reports + INFERRED (§ 4) |
| Is the 7-day Erfana release limit realistic? | **This is the real risk, and it is not technical.** It means an Erfana release at least every week, for as long as the browser ships. Erfana's last release was v0.24.1 on 2026-11-07 (42 days ago), and Erfana shipped on Electron 39 for about 5 months after Electron stopped supporting 39. | MEASURED – `git tag`, `git show <tag>:package.json`, releases.json (§ 5) |
| Is the safety net (decision 7) real today? | **Not yet.** There is no engine switch, no lock file and no install script in Erfana, no CI on two engines, and no record of a fallback drill. Today's engine runs on Electron 44; it has not been run on 46. | MEASURED – `grep` in `src/`, `scripts/`, `package.json` (§ 6) |
| Effort per security release | Machine: about 2–6 hours per machine per build (estimate). Owner: about 0.5–1 hour per green own build plus about 1.5 hours per Erfana release. With weekly batching: about 2–4 owner hours a week when nothing breaks, plus conflict work. | INFERRED from MEASURED build reports (§ 4.3) |

**Verdict.** The 3-day own-build limit is reachable once builds start themselves and a "newest tag wins" rule exists. The 7-day Erfana-release limit is reachable only if the owner commits to a weekly security release train and the fallback is built and rehearsed **before** the first release on the new engine. The 7/14 split should be dropped or redefined, because its "high or critical" test is true for nearly every release.

## 2. How the series is kept rebased today

### 2.1 The pieces

| Piece | What it does | Where | Basis |
|---|---|---|---|
| `tools/port.sh` | Cherry-picks PR #54314 commits 1 and 3 (`18db47f22a`, `d2ebbd30a5`) onto a work tree; always keeps the target's `patches/chromium/.patches`; drops the obsolete `tolerate_…` patch; resolves two known conflicts with `resolve_wc.py` and the #56291 conflict with `resolve_56291.py`; stops on any **unknown** conflict; applies fixes 3 and 6; appends the 4 Chromium patches; runs sanity checks (no markers, patch list consistent, no dangling references) | `.local/electron-port/tools/`, copy in `.local/erfana-electron-backup/tools/` | MEASURED – read the script |
| `tools/chromium-check.sh` | Reads the Chromium version from `DEPS`, downloads only the ~27 touched Chromium files from Gitiles, applies Electron's own patches for those files first, then `git am --3way` ours; checks ~15 Chromium API names | same | MEASURED – read the script and the log |
| `port-check.sh` | Runs both for any ref; exit 0 = ports, 1 = needs a person | same | MEASURED |
| `UPDATE.md` | The human runbook: check → fix → build → test → release; a failure table per step | `.local/erfana-electron-backup/build/UPDATE.md` | MEASURED |

### 2.2 What the canary has proven (and not)

| Run | Chromium | Result | Basis |
|---|---|---|---|
| `origin/46-x-y` at `f540ec4137` (2026-12-17) | 160.0.8195.45 | PASS – includes the backport #56378 of #56291, resolved by script; 3 Electron patches now touch one of our files (`render_widget_host_impl.cc`) and ours still applies after them | MEASURED – `scratch/port-check-f540ec4137.log` |
| `origin/main` at `a433d84d42` (2026-12-18) | 162.0.8220.0 | PASS | MEASURED – `scratch/port-check-a433d84d42.log` |
| `origin/45-x-y` (negative test) | 156.0.8078.157 | FAIL as expected | MEASURED – PORT-REPORT § 6 |

Gaps in the canary itself:

- **It does not type-check `lib/`.** The first three release builds all stopped at `electron_lib_typecheck` (TS2769 in fix 3) after the canary had passed. PORT-REPORT says so itself. MEASURED – PORT-REPORT "Update 2026-12-17 late night"; `grep -n typecheck tools/*.sh` finds nothing.
- **It does not compile.** "Applies" is a text check; compile errors (class C in the update-process playbook) and behaviour changes (class D) are invisible to it. MEASURED – script content.
- **It has not been run on the newest refs.** Since the last run, `46-x-y` gained 2 commits (`93c478cc67` mouse forwarding, Windows-only files; `9001cc02c6` Node bump) and `main` gained 3 commits and moved to Chromium **162.0.8224.0**. None of the changed files is one of PR #54314's 20 files or our Chromium files, so the series very likely still ports – INFERRED, not run. MEASURED – `gh api repos/electron/electron/compare/…`, `contents/DEPS?ref=main`.
- **Electron 46 beta.6 exists** (2026-12-17, Chromium 160.0.8195.45); the only built tag is beta.5. MEASURED – releases.json.
- **Two copies of the tools have drifted.** `.local/electron-port/tools/port.sh` and `chromium-check.sh` differ from the copies in `.local/erfana-electron-backup/tools/`, and `port-check.sh` exists in two forms. MEASURED – `diff -rq`. One must be the single source (the public `qodeca/erfana-electron` repo).
- **Hot-fix delta patches still sit in `series/electron/`** (`hotfix-46-fix3-typings.delta.patch`, `hotfix-46-webview-fullscreen.delta.patch`). They are build-in-progress helpers, not series members. MEASURED – `ls series/electron`.
- **The conflict resolvers are code tied to one upstream shape.** `resolve_wc.py` and `resolve_56291.py` fail loudly when the code stops looking as expected. That is right, but each upstream refactor of `electron_api_web_contents.cc` (26 commits on `main` in 12 weeks per the earlier research) can need a new resolver. INFERRED, churn figure SOURCED from `own-electron-update-process.md` § 1.7 (not re-measured).

## 3. How much security work arrives

### 3.1 Electron release frequency

Command: `curl -s https://releases.electronjs.org/releases.json` and `gh api repos/electron/electron/releases --paginate` (both MEASURED 2026-12-19).

| Line | Stable releases | Span | Per week | Longest gap | Releases with "Updated Chromium" or a backport/CVE/advisory |
|---|---|---|---|---|---|
| 45 (newest stable) | 20 | 58 days | 2.41 | 8 days | 16 |
| 44 | 39 | 116 days | 2.35 | 8 days | 24 |
| 43 | 41 | 171 days | 1.68 | 14 days | 27 |

- Electron's release notes do **not** state severity. They say "Updated Chromium to 156.0.8078.149" or "Backported fixes from upstream ANGLE, Chromium, Dawn, PDFium, Skia and V8". MEASURED – `gh api repos/electron/electron/releases/tags/v45.8.0`.
- So the spec's definition "a release whose notes list a Chromium security backport or a CVE" (025-NFR-002) matches almost every release, but gives no severity. MEASURED – spec text.

### 3.2 Severity of the underlying Chrome fixes

Command: Chrome Releases feed, label "Stable updates", parsed for "] Critical/High/Medium/Low CVE" lines (MEASURED; feed at https://chromereleases.googleblog.com/feeds/posts/default/-/Stable%20updates).

| Chrome desktop post | Fixes | Critical | High |
|---|---|---|---|
| 2026-12-17 | 16 | 1 | 13 |
| 2026-12-15 | 236 | 22 | 196 |
| 2026-12-08 | 273 | 6 | 100 |
| 2026-12-01 | 229 | 21 | 182 |
| 2026-11-23 | 1 | 1 | 0 |
| 2026-11-17 | 204 | 6 | 62 |

Every post has at least one Critical. So under decision 6, nearly every Electron Chromium update is "high or critical" and falls under the 7-day limit. INFERRED from the table.

### 3.3 Electron's own lag behind Chrome

Electron's stable lines follow Chrome's **Extended Stable** channel (even milestones). MEASURED – chromiumdash `fetch_releases?channel=Extended` versions equal Electron's `chrome` field.

| Electron | Electron date | Chromium | Chrome Extended date | Lag (days) |
|---|---|---|---|---|
| 45.3.0 | 2026-11-10 | 156.0.8078.96 | 2026-11-09 | 1 |
| 45.5.0 | 2026-11-24 | 156.0.8078.109 | 2026-11-17 | 7 |
| 45.6.0 | 2026-12-02 | 156.0.8078.114 | 2026-11-23 | 9 |
| 45.8.0 | 2026-12-16 | 156.0.8078.149 | 2026-12-08 | 8 |
| 45.8.1 | 2026-12-17 | 156.0.8078.157 | 2026-12-15 | 2 |
| 44.7.2 | 2026-10-13 | 152.0.7977.149 | 2026-09-29 | 14 |

MEASURED (releases.json joined with chromiumdash). Lag ranges 1–14 days. The decision-6 clocks start at the **Electron** release, so a user's real exposure is "Electron lag + our limit". Stock-Electron apps carry the same lag; ours adds 3 days for the build. INFERRED.

### 3.4 The shape changes late in a line's life

- When a newer even Chrome milestone reaches Extended Stable, the older Electron line stops getting Chromium version bumps and gets **cherry-pick patches** instead. Example: Electron 44 stayed on 152.0.7977.169 from 2026-10-27 while its releases continued to 44.13.3. MEASURED – releases.json.
- Electron's support page: "The latest three stable major versions are supported"; "The oldest supported release line will receive only security fixes directly." SOURCED – https://www.electronjs.org/docs/latest/tutorial/electron-timelines.
- In 9 commits on `46-x-y` since our base, Electron touched 53 `cherry-pick-*.patch` files and 3 of its patches touching `render_widget_host_impl.cc`, a file our fix 5 also patches. MEASURED – `gh api …/compare/bab941f47f…46-x-y`; canary log `INFO|electron-patches-touching-our-files|3`.
- Consequence: under "every second line" (decision 4) the build spends its last ~8 weeks on a line that receives security fixes as Electron-side Chromium patches. Those can collide with ours in a way a Chromium version bump does not. The canary's "apply Electron's patches first" step covers this, but only if it runs on every release tag. INFERRED.

### 3.5 Line dates

| Line | Stable | End of life | Chromium |
|---|---|---|---|
| 44 (Erfana today) | 2026-08-24 | 2027-03-02 † | M152 |
| 45 | 2026-10-20 | 2027-04-27 † | M156 |
| 46 | 2027-01-05 † | 2027-06-22 † | M160 |
| 47 | 2027-03-02 † | 2027-08-17 † | M164 |

† tentative. SOURCED – https://releases.electronjs.org/schedule (rows for 48+ are not published). Electron 48 stable ≈ 2027-04-27 follows from the 8-week cadence – INFERRED. Under decision 4 the 46 → 48 hop window is therefore about 8 weeks (48 stable to 46 end of life) – INFERRED.

## 4. Can the 3-day own-build limit be met?

### 4.1 Measured first builds (v46.0.0-beta.5-erfana.1)

Source: `.local/erfana-electron-backup/build/reports/*.md` (MEASURED – written by the build agents).

| Machine | Sync (min) | Compile (min) | Tests (min) | Total | Notes |
|---|---|---|---|---|---|
| macOS arm64, Apple Silicon | 40 | 121 (failed at typecheck) + 62 + 2 + 2 | 410 first G1 run + 3 | ~650 min | Framework symlinks lost after an incremental build; G7 failed until a stamp file was removed |
| Linux x64, Intel Core i7, Fedora 45 | 53 | 79 (failed) + 57 + 5 | ~3 per run | ~3 h 25 min machine; 21:47 → 08:26 wall clock | Two accepted host test failures; first G1 runs invalid (ran on the live desktop) |
| Windows x64, Intel Xeon | 104 | 68 (failed, 260-char path) + 52 + 8 | 4 | ~245 min | Build root moved to a one-letter folder at the drive root; one accepted test failure (needs admin) |

What this shows:

- A **full** compile is roughly 2–3 hours per machine (sum of the compile runs, not a clean single run). MEASURED, with that caveat.
- **No repeat build has been timed.** Each Chromium version bump (≈ 1–2 a week, § 3.1) changes `chrome/VERSION` and the cherry-picked files; how much recompiles is unknown. INFERRED: closer to full than to small. This is the number that decides how much slack the 3-day limit has.
- **Every first build needed a coordinator decision** on test failures (`ALLOW_TEST_FAILURES=1` on Linux and Windows; 7 failures in the first macOS G1 run). MEASURED – reports. Until G1 has a recorded per-host baseline that the script checks by itself, each build can stall waiting for a person. INFERRED.

### 4.2 The real bottlenecks

| # | Bottleneck | Today | Effect on the 3-day limit | Basis |
|---|---|---|---|---|
| 1 | **Start** | The owner pastes an agent prompt into a fresh session on the Windows and Linux machines (COORDINATOR.md § 1; ADR decision 13 "started by hand") | Each release needs the owner at two machines. With ~2 releases a week, every trip, illness or busy day stops the clock-holder | MEASURED – COORDINATOR.md; INFERRED effect |
| 2 | **No "newest tag wins" rule** | Not in ADR, UPDATE.md or COORDINATOR.md | 45.8.0/45.8.1/45.8.2 landed on three consecutive days. Building each one in turn never catches up | MEASURED dates; I did not find such a rule in the files I checked |
| 3 | **No release watcher** | Dependabot opens an `electron` PR daily in Erfana (`.github/dependabot.yml`). Nothing watches `46-x-y` tags for the build repo, and nothing rates severity | The clock starts silently | MEASURED – dependabot.yml; I did not find a watcher |
| 4 | **Test triage** | G1 failures need a human; G3 probe is manual; G4–G6 "not part of this runbook" | Builds stall overnight | MEASURED – BUILD.md § 5 |
| 5 | **Machine availability** | Personal machines; the Linux G1 once ran on the owner's live desktop; macOS tests need a logged-in desktop | Builds collide with the owner's own use | MEASURED – Linux report WARNINGS |
| 6 | **Repeat-build time unknown** | Never measured | Slack unknown | MEASURED gap |

### 4.3 Effort per security release (estimate)

All INFERRED from the measured timings above, assuming a green series, one tag per cycle, and Erfana releases batched weekly.

| Step | Machine time | Owner time |
|---|---|---|
| Notice the tag, rate it | – | 5–10 min (manual today) |
| Start 3 builds (paste prompts on 2 machines, run 1 locally) | – | 10–15 min |
| Sync + compile + tests, per machine | ~2–6 h | – |
| Read 3 reports, coordinator verify (`minisign -V`, `shasum -c`) | – | 15–30 min |
| Promote pre-release | – | 2 min |
| Erfana bump PR, CI (incl. `E2E (Linux, xvfb)`), merge | ~1 h CI | 10–15 min |
| Erfana release (develop → main → tag → approval → verify → publish) | ~1 h pipeline | ~1.5 h (figure from `own-electron-update-process.md` § 3.1, not re-measured) |
| **Per own-build cycle (green)** | 3 machines × 2–6 h | **~0.5–1 h** |
| **Per week (2 own builds + 1 Erfana release)** | 6 machine-builds | **~2.5–4 h** |
| **Per month, routine only** | – | **~1.5–2.5 person-days** |

- Conflict work comes on top. The update-process playbook estimates class B at 1 h, C at 0.5–1 day, D at 1–3 days (SOURCED – `own-electron-update-process.md` § 1.4; estimates, not measured). Three of the series' changes in the first two days (#56291 resolver, fix 3 typings, fix 6) each cost hours to a day. MEASURED – PORT-REPORT updates.
- ADR 0014's "6–12 person-days a month" running cost is plausible as routine + conflicts + line hops, but it has no measured basis yet. INFERRED. The update-process doc's own advice – log date, upstream commit, class and time for every triage – is the way to turn it into a measured number. No such log exists yet (I did not find one).

### 4.4 Verdict on the 3-day limit

Reachable when: builds start without the owner (a scheduled job on each machine, or one command that reaches all three); the newest tag supersedes older ones; G1 compares against a stored baseline by itself; repeat-build time is measured and fits in one night. Not reachable as a promise today, because the start and the test decisions need the owner at two machines about twice a week. INFERRED.

## 5. Can the 7-day Erfana release limit be met?

- Every recent Chrome update carries a Critical fix (§ 3.2), so the 7-day limit applies to almost every Electron update. INFERRED from MEASURED data.
- It therefore means **one Erfana release a week, every week** while the browser ships (a release can bundle all tags of that week). INFERRED.
- Erfana's measured release history:

| Tag | Date | `electron` in package.json |
|---|---|---|
| v0.24.1 | 2026-11-07 | ^44.9.0 |
| v0.24.0 | 2026-11-02 | ^44.9.0 |
| v0.23.0 / v0.23.1 | 2026-10-28 | ^44.9.0 |
| v0.22.0 | 2026-10-25 | ^44.9.0 |
| v0.20.1 | 2026-10-01 | ^39.8.10 |
| v0.20.0 | 2026-09-16 | ^39.8.10 |
| v0.19.0 | 2026-09-04 | ^39.8.10 |

MEASURED – `git tag --sort=-creatordate`, `git show <tag>:package.json`. Electron 39's last release was 39.8.10 on 2026-05-05 (MEASURED – releases.json), so Erfana shipped on an unsupported Electron for about 5 months, and there has been no Erfana release for 42 days. The browser has not shipped yet, so 025-NFR-002 was not yet in force; the security log has no rows (MEASURED – `docs/build/electron-security-log.md`). This is not a criticism; it is the best evidence of the real release rhythm, and it is far from weekly.
- Ambiguities in decision 6 as written:
  - Is the 7/14-day clock counted from the **Electron** release or from **our build**? The table does not say. INFERRED gap.
  - What source decides "high or critical"? Electron notes carry no severity (§ 3.1). A rule is needed, for example "the highest severity in the Chrome Releases post for that Chromium version, or any Electron GHSA advisory". INFERRED.
  - Does a newer release reset the clock? Decision 6 does not say. INFERRED gap.

## 6. The safety net (decision 7) – is it real?

| Needed for a fallback release | State today | Basis |
|---|---|---|
| An engine switch in the app | I did not find one (`grep -rli "surfaceEmbed|browserEngine|ERFANA_BROWSER_ENGINE" src` finds only unrelated files) | MEASURED |
| `electron-engine.lock.json` + `scripts/install-engine.mjs` (design in update-process § 2.6) | Not present; `postinstall` still runs bare `install-electron` | MEASURED – `package.json:60`, `ls scripts` |
| Today's native-view engine on the **same** Electron line as the own build (46), so the browser profile is never opened by an older Chromium | Erfana is on `^44.9.0`; the native engine has not been run on 46 | MEASURED – `package.json:129`; INFERRED profile risk (SOURCED as a rule in update-process § 3.3) |
| Browser e2e on both engines in CI | Not present | I did not find it in `.github/workflows` |
| A rehearsed fallback release (decision-to-publish under 24 h) | No record of a drill found | I did not find one in the files I checked |
| `release.yml` dry run | Exists (`workflow_dispatch` with `dry-run`) | MEASURED – `release.yml:21-27` |

Verdict: the concept holds and is the only thing that makes decisions 6 and 9 safe. It must be built and drilled **before** the first release on the new engine, because decision 9 removes any shadow period. A further condition: Electron 44 reaches end of life 2027-03-02 (tentative, SOURCED), so today's engine must move to 46 anyway. INFERRED.

## 7. What is stale or wrong in the inputs

| Claim | Where | Now | Basis |
|---|---|---|---|
| `qodeca/erfana-electron` is private | update-process § 0 | **Public** since then | MEASURED – `gh api repos/qodeca/erfana-electron` → `public` |
| "No Electron patch touches the same Chromium files as ours" | update-process § 1.7, PORT-REPORT § 3 | **3 do** (`render_widget_host_impl.cc`, added by fix 5) | MEASURED – canary log |
| "3 Chromium patches + 1 Electron fix" | update-process | 4 Chromium patches + fixes 3 and 6 | MEASURED – `series/chromium/order.txt`, `series/electron/` |
| "Machines hold no signing keys / no upload token" | update-process § 2.1 | Stale. Signing keys: kept as today (owner decision D-08) | MEASURED – BUILD.md § 4, § 3 |
| One `SHASUMS256.txt` + its signature | ADR decision 13 | One `SHASUMS256-<platform>.txt` + `.minisig` per platform, three keys | MEASURED – BUILD.md, release `v46.0.0-beta.5-erfana.1` |
| Line policy "every line" | update-process § 0, decision 3 | ADR decision 4 chose every second line | MEASURED – ADR text |
| Safety net "until the own build has proven itself" | update-process § 1.6 | ADR decision 7 now says until the exit – consistent | MEASURED |
| 46 port checked on `v46.0.0-beta.5` | PORT-REPORT | beta.6 out, Chromium 160.0.8195.45; canary PASS on `f540ec4137` (incl. #56378); 2 newer commits unchecked | MEASURED |
| `main` on Chromium 162.0.8220.0 | PORT-REPORT | 162.0.8224.0 | MEASURED – `gh api …/contents/DEPS?ref=main` |
| Linux build host "Ubuntu 24.04" | `build/agent-prompts/linux-x64.md` | Owner's machine is Fedora 45 (BUILD.md has a Fedora section) | MEASURED |
| "first Erfana release … most likely … a later line" | ADR decision 4 | Not measured; should read "inferred" | MEASURED – ADR text |
| PR #54314 state | ADR context | Still open, draft, `dirty`, last update 2026-09-24, head `d2ebbd30a5` | MEASURED – `gh api repos/electron/electron/pulls/54314` |

## 8. Missing automation, in priority order

| # | Missing | Why it matters for the limits | Size (INFERRED) |
|---|---|---|---|
| 1 | **Release watcher + severity rater**: polls `releases.electronjs.org/releases.json` for the shipping line, joins the Chrome Releases feed for severity, opens an issue in `qodeca/erfana-electron` with the deadline dates | Starts every clock; today nothing does | 1 day |
| 2 | **Scheduled tier-0 canary** on a free GitHub-hosted runner in the public repo (no secrets): every release tag of the shipping line, `46-x-y` tip, `main`; adds the `lib/` type-check that missed TS2769 | Decision 3 is not met until this runs by itself | 1–2 days |
| 3 | **Unattended build start** on each machine (scheduled task / launchd / systemd timer, or a private builder repo with ephemeral runners, never runners on the public repo) that builds the newest tag only | Removes the owner from the 3-day path | 2–4 days |
| 4 | **G1 baseline file** per host, checked by the script, so known host failures pass and new ones fail without a person | Stops overnight stalls | 0.5–1 day |
| 5 | **Erfana intake**: lock file, verifying install script, `electronDist` in `build_mac.yml` / `build_win.yml`, bot PR that bumps `electron` and the lock together | Without it, "own build done" does not become an Erfana release | 2–3 days |
| 6 | **Engine switch + both engines in CI + fallback drill** | The only answer to a missed limit | Part of the app work; drill ~0.5 day each time |
| 7 | **Weekly compile canary** (testing build, DCHECKs on) on the Linux machine | Catches class C/D breaks weeks before a stable tag | 1 day set-up, a night a week |
| 8 | **Security log automation**: append a row per security release to `docs/build/electron-security-log.md` with the three dates | 025-NFR-002 measurement; turns the SLA into evidence | 0.5 day |
| 9 | **Triage time log** | Replaces the 6–12 person-days estimate with a measured cost; feeds the stop rule proposed in update-process § 1.6 | Minutes per event |
| 10 | **One source for the tools** (public repo only), remove hot-fix deltas from `series/` | Two drifting copies will give two answers | 1 hour |
| 11 | **Repeat-build timing** on all three machines over the next 2–3 Chromium bumps | Decides the slack in the 3-day limit | Machine time only |

## 9. Recommended changes to decision 6 (for the owner)

| Change | Why |
|---|---|
| Drop the 7/14 split; use one 7-day Erfana limit for any Chromium security update, and "at once on stock" for a fix known to be exploited | The split never triggers the 14-day tier (§ 3.2) |
| Count all clocks from the Electron release date; a newer tag of the same line satisfies older open clocks | Removes ambiguity and the "three tags in three days" trap |
| Define the severity source (Chrome Releases post for that Chromium version; Electron GHSA advisories) | Electron notes carry no severity |
| Make "fallback drilled and both engines in CI" a release gate for the first new-engine release | Decision 9 removed the shadow period |
| Name the weekly release train (a fixed weekday) as an owner commitment | The 7-day limit is a release rhythm, not a build problem |

## 10. Sources

- ADR 0014: `git show origin/develop:docs/adrs/0014-browser-tab-on-surface-embed-in-an-erfana-built-electron.md`
- `.local/browser-tab-direction/own-electron-update-process.md`; `.local/electron-port/PORT-REPORT.md`, `port-check.sh`, `tools/*.sh`, `scratch/port-check-*.log`
- `.local/erfana-electron-backup/build/{UPDATE,BUILD,COORDINATOR}.md`, `build/reports/*.md`, `build/agent-prompts/linux-x64.md`, `build/lib/common.sh`
- `specs/spec-t4-025-built-in-browser/requirements/02-requirements.md` (025-NFR-002, 025-FR-041); `docs/build/electron-security-log.md`; `.github/dependabot.yml`; `.github/workflows/release.yml`; `package.json`
- https://releases.electronjs.org/releases.json · https://releases.electronjs.org/schedule · https://www.electronjs.org/docs/latest/tutorial/electron-timelines · https://chromiumdash.appspot.com/fetch_releases?channel=Extended&platform=Mac · https://chromereleases.googleblog.com/feeds/posts/default/-/Stable%20updates · `gh api repos/electron/electron/{releases,pulls/54314,compare/…,contents/DEPS}` · `gh api repos/qodeca/erfana-electron{,/releases,/actions/workflows}`

## Challenge review

**Reviewer:** adversarial re-check, 2026-12-19. Read-only. Each finding is tagged MEASURED (command or file given), SOURCED (URL given) or INFERRED.

### Result per key claim

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Line 45: 20 stable releases in 58 days (2.41/week, longest gap 8 days); 16 carry a Chromium update or backport | **Confirmed** | MEASURED – `releases.json`: 45.0.0 (2026-10-21) to 45.8.2 (2026-12-18), 20 releases, max gap 8; `gh api repos/electron/electron/releases --paginate`, regex `Updated Chromium|Backported|CVE|GHSA|advisor` → 16 of 20. Caveat: 45.0.0 is counted (a new major, not a security fix). |
| 2 | Electron release notes give no severity | **Confirmed** | MEASURED – v45.8.0/.1/.2 bodies say only "Updated Chromium to …" and "Backported fixes from upstream …". But Electron's own GHSA advisories do carry severity (MEASURED – `gh api repos/electron/electron/security-advisories`, e.g. GHSA-5q23-9fhh-mfv4 high, 2026-11-30). |
| 3 | Each of the last 6 Chrome desktop stable posts lists ≥ 1 Critical | **Weak – right numbers, wrong source** | MEASURED – the "Stable updates" feed numbers reproduce exactly (12-15: 236 fixes, 22 Critical; 12-17: 16/1; etc.). But those posts are for Chrome **159/158**. Electron 45 runs **M156 Extended Stable**, which has its own posts (label "Extended Stable updates", https://chromereleases.googleblog.com/feeds/posts/default/-/Extended%20Stable%20updates). In that feed 9 of the last 10 posts have a Critical; 156.0.8078.96 (2026-11-09) has 0 Critical and 10 High. The conclusion (nearly every update is "high or critical") still holds, because every Extended post has at least one High. The severity rule in § 9 should name the Extended Stable post, not the desktop Stable post. |
| 4 | Electron lags Chrome Extended Stable by 1–14 days | **Confirmed, with scope** | MEASURED – join of `releases.json` and `chromiumdash fetch_releases?channel=Extended&platform=Mac`, first appearance of each Chromium version on lines 43/44/45: lag 1–14 days. Several Electron Chromium versions (156.0.8078.49, .75; 152.0.7977.78; 150.0.7871.46, .114) are not Extended releases at all, so no lag can be computed for them. Exposure measured from the Chrome **Stable** fix date (when CVEs become public) is not measured. |
| 5 | Weekly canary not scheduled (0 workflows, no crontab, last log 2026-12-18 07:27) | **Confirmed for this Mac only** | MEASURED – `gh api repos/qodeca/erfana-electron/actions/workflows` → 0; repo has no `.github`; `crontab -l` → none; the user LaunchAgents folder has no matching job; last log `port-check-a433d84d42.log` 07:27. Not checked: the Linux and Windows build machines (systemd timers, Task Scheduler). |
| 6 | Canary PASS on 46-x-y f540ec4137 (160.0.8195.45) and main a433d84d42; since then 46-x-y +2 and main +3 commits (162.0.8224.0), none touching the PR's 20 files | **Weak – literally true, misleading** | MEASURED – `gh api …/compare/f540ec4137...46-x-y` (2 commits) and `…/compare/a433d84d42...main` (3 commits), DEPS on main = 162.0.8224.0. But: (a) § 2.2 says main was on 162.0.8220.0 at a433d84d42; the log says **162.0.8222.0** (`port-check-a433d84d42.log` line 15). (b) Main commit `f7895cd80f` (Chromium bump to 8224) rewrote all three Electron patches that apply **before ours on the same file** (`disable_hidden.patch`, `refactor_expose_cursor_changes_to_the_webcontentsobserver.patch`, `fix_plumb_the_requesting_frame_through_pointer_lock_requests.patch`) plus `webview_fullscreen.patch` and `web_contents.patch`. (c) A Chromium bump changes the Chromium source our 4 patches apply to; a file-name filter cannot see that. "Still ports on main" is INFERRED with less support than the report suggests. |
| 7 | 3 Electron patches on 46-x-y touch `render_widget_host_impl.cc`, which fix 5 also patches; earlier "no overlap" claim is stale | **Weak – cause misattributed in § 3.4** | MEASURED – the three patches already existed **at our base** `bab941f47f` and already touched that file (`gh api contents/patches/chromium/<p>?ref=bab941f47f` → 3 hunks each). The base canary log shows `touching-our-files|0` only because our own touch-emulation patch was not yet in the series. The overlap came from **our** series growing, not from upstream activity "in 9 commits since our base" as § 3.4 implies. § 7's attribution ("added by fix 5") is the correct one. |
| 8 | First compile ~2–3 h per machine; totals ~650 min / ~3 h 25 / ~245 min; every platform needed a coordinator decision on tests | **Weak on the last part** | MEASURED – timings match `build/reports/*.md`. But the macOS report shows a clean final G1 (966 passed, CI=1), "QUESTIONS: none", and no `ALLOW_TEST_FAILURES`; its 7 early failures were cleared by a rerun and fix 6. Linux and Windows did need a coordinator to accept failures. So "2 of 3 platforms", not "every". The macOS 650 min is mostly one 410-min G1 run, not build time. |
| 9 | Repeat-build time after a Chromium bump never measured | **Confirmed** | MEASURED – reports record only first builds plus small incremental hotfix rebuilds (2, 5, 8 min) and resumes (52–62 min). None follows a Chromium version change. |
| 10 | Last release v0.24.1 on 2026-11-07; v0.17–v0.20.1 shipped on Electron 39 (last release 2026-05-05) | **Confirmed, and worse than stated** | MEASURED – `git for-each-ref` tag dates; `git show <tag>:package-lock.json`: v0.17.0/v0.18.0 = 39.8.9, v0.19.0/v0.20.1 = 39.8.10. The **lock file**, not the caret range, is what ships: v0.24.1 shipped **44.9.3** (2026-10-21), and `origin/develop` is still on 44.9.3 while line 44 is at **44.13.3** – 13 releases behind on its own line. |
| 11 | No engine switch, lock file or install-engine script; postinstall runs bare `install-electron`; Erfana on ^44.9.0 | **Confirmed** | MEASURED – `package.json:60`, `:129` (same on `origin/develop`); `ls scripts` has no engine script. |
| 12 | Electron 46 stable 2027-01-05, EOL 2027-06-22, 47 stable 2027-03-02 (tentative); three stable majors supported | **Confirmed** | SOURCED – https://releases.electronjs.org/schedule (46: "Jan 5, 2027 † / Jun 22, 2027 †"; 47: "Mar 2, 2027 †"; no 48 row) and https://www.electronjs.org/docs/latest/tutorial/electron-timelines ("The latest three stable major versions are supported"). |
| 13 | Owner effort ≈ 0.5–1 h per green build + ~1.5 h per Erfana release ≈ 2.5–4 h/week ≈ 1.5–2.5 person-days/month | **Weak** | INFERRED, labelled as such, but: (a) 2.5–4 h/week × 4.33 = 10.8–17.3 h ≈ **1.35–2.2** person-days (8-h day), not 1.5–2.5; (b) the only measured cycle (beta.5) took overnight wall-clock time and coordinator work on every machine, so "green, 0.5–1 h" has no measured example yet; (c) the 1.5 h release figure is itself an unmeasured estimate from `own-electron-update-process.md` § 3.1 (line 334). |
| 14 | The 3-day limit is reachable only with unattended starts, newest-tag-wins and a G1 baseline check | **Weak** | INFERRED and labelled, but "only" overstates it: rented or GitHub-hosted builders, or relaxing the limit, are other routes; and the decisive input (repeat-build time) is unmeasured, so "reachable" is not shown either way. |

### Important things the report missed

1. **The existing release watcher is silently blocked.** `.github/dependabot.yml` is meant to open an `electron` PR "the day it appears" (025-FR-041), and § 4.2 row 3 says Dependabot "opens an `electron` PR daily". MEASURED: no Dependabot PR bumping `electron` exists (`gh pr list --author app/dependabot --state all`, title filter → none). The npm block has `open-pull-requests-limit: 10`, and exactly 10 npm Dependabot PRs are open (#64, #217, #244, #246, #421–#424, #502, #504). That the limit is why none opens is INFERRED from Dependabot's documented behaviour. Either way, today nothing starts the security clock, and `develop` sits 13 releases behind on line 44.
2. **No auto-update in Erfana.** I did not find `electron-updater` or `autoUpdater` in `package.json` or `src/main`. MEASURED (grep). So a 7-day Erfana *release* does not mean users are patched in 7 days; each user must download by hand. The SLA covers publishing, not exposure. INFERRED consequence.
3. **One overlapping Electron patch is itself a security fix.** `fix_plumb_the_requesting_frame_through_pointer_lock_requests.patch` matches GHSA-x562-297c-g43g ("Pointer lock permission requests can be attributed to the wrong frame", medium, 2026-10-15). The match is by name – INFERRED. Electron security fixes therefore land in the same file as our patch, so a security release is exactly when a collision is likely.
4. **Correct severity source exists.** Chrome publishes separate "Extended Stable Update for Desktop" posts with per-version CVE lists (feed above). Electron GHSA advisories carry severity too. The § 9 rule should cite these two, not the desktop Stable post.
5. **Canary history shows real failures on main.** `port-check-5859457913.log` FAILED on `origin/main` with an unexpected conflict in `electron_api_web_contents_impl.cc`; it was fixed by teaching `port.sh`. MEASURED. This is the evidence for "each refactor can need a new resolver"; § 2.2 cites only the 26-commit churn figure.
6. **Machine-side scheduling not checked.** The canary/no-schedule finding covers this Mac only; the Linux and Windows builders were not inspected.

### Net effect on the report's conclusions

- Bottom line holds: the canary is manual, nearly every security release falls under the 7-day limit, and the safety net does not exist yet.
- Fix in the body: § 2.2 Chromium version for `a433d84d42` (8222.0, not 8220.0); § 3.4 cause of the overlap; § 4.1 "every first build" → 2 of 3; § 4.2 row 3 (Dependabot is configured but has never opened an Electron PR); § 4.3 person-days arithmetic; § 9 severity source → Extended Stable posts + Electron GHSA.
