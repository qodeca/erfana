# Electron 46 and the release lines – re-check, 2026-12-19

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular, the first release goes out on erfana-engine 46 with all fixes, and there are no separate stock-Electron releases and no Electron updates until the switch. This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo (local scratch paths; Chromium milestones from 180 up are written "Chromium 180" and so on).

Area: which Electron line Erfana's own build should sit on, how Electron's release and security practice work today, and what "follow every second major line" costs.

Tags used below:

- **MEASURED** – I ran the command or read the file myself today; the command or file is named.
- **SOURCED** – read from an official page; the URL is named.
- **INFERRED** – my own reasoning from the facts above it. Not a fact.

Scratch files from the counts (not part of the repo): a session scratch folder (`rels.json`, `bp.tsv`, `l42.txt` … `l45.txt`).

## 1. Bottom line

1. **Electron 46 is still in beta.** The newest build is `v46.0.0-beta.6`, published 2026-12-17. There is no stable 46 yet. Stable is planned for 2027-01-05, and that date is marked tentative. (MEASURED, SOURCED – § 2)
2. **46 is still the right line to build on now**, but it should not be called the line Erfana *ships* on. 46 ends on 2027-06-22 (tentative). If the first release on the own build comes in April–May 2027, it will have only weeks left on 46. The first shipping release should go on whatever line is the newest stable on the ship date – most likely 48 (stable around 2027-04-27). (INFERRED – § 5)
3. **A big change since the earlier research: Chrome now ships every 2 weeks, but Electron still ships a major every 8 weeks.** So each Electron line now jumps 4 Chromium versions (45 = 156, 46 = 160, 47 = 164), not 2. A hop of two Electron lines (46 → 48) now jumps 8 Chromium versions (160 → 168, inferred for 48). The *time* gap per hop is unchanged (16 weeks), so the amount of upstream change per hop is roughly the same as before (INFERRED). But one earlier figure is wrong: the research said Electron 48 ≈ Chromium 166; by the published pattern it is 168. (§ 3)
4. **"Every second line" is workable but has a hard 8-week window.** When the next even line goes stable, the old one has exactly 8 weeks left. The port to the new line, its three-OS build and Erfana's release must all land inside those 8 weeks. The weekly canary on Electron `main` (ADR 0014 decision 3) is what makes that safe. (INFERRED from SOURCED dates – § 6)
5. **Electron does not label security releases at release time.** Release notes say "Backported fixes from upstream ANGLE, Chromium, …" or "Updated Chromium to …", never "security", and no note on the 44 or 45 line names a CVE. Some notes are even empty when published. Electron's own advisories come out weeks later. So the 3-day limit of decision 6 can only be met if **every** stable release on the line is treated as a security release. That is about 2 builds a week, on three machines. (MEASURED – § 4)
6. **Erfana must leave Electron 44 by 2027-03-02 whatever else happens** – and so must the stock-Electron safety net of decisions 6 and 7. The fallback is only a fallback if today's native-view engine runs on a supported stock line (46 or 47). (SOURCED date, INFERRED consequence – § 7)

## 2. Electron 46 today

| Fact | Value | Basis |
|---|---|---|
| Newest 46 build | `v46.0.0-beta.6`, published 2026-12-17 22:27 UTC (pre-release) | MEASURED: `gh api repos/electron/electron/releases?per_page=15` |
| Stable 46 | None yet (no `v46.0.0` tag) | MEASURED: `git ls-remote --tags https://github.com/electron/electron` |
| Schedule for 46 | Alpha 2026-10-23, beta 2026-12-07, stable 2027-01-05†, end of life 2027-06-22† († = tentative) | SOURCED: https://releases.electronjs.org/schedule |
| Chromium in `v46.0.0-beta.6` | 160.0.8195.45 | MEASURED: `DEPS` at `v46.0.0-beta.6` via `gh api repos/electron/electron/contents/DEPS?ref=…` |
| Chromium in `v46.0.0-beta.5` | 160.0.8195.20 | MEASURED: `releases.json` from https://releases.electronjs.org/releases.json |
| Node in `v46.0.0-beta.6` | 26.15.0 | MEASURED: `DEPS` at the tag |
| Node on branch `46-x-y` now | 26.15.1 (bumped 2026-12-19, commit "chore: bump node to v26.15.1 (46-x-y) (#56400)") | MEASURED: `DEPS` on `46-x-y`; `gh api …/compare/v46.0.0-beta.5...46-x-y` |
| Native-module ABI (`modules`) | 44 = 149, 45 = 150, 46 = 154, 47 nightly = 154 | MEASURED: `releases.json` |
| Chromium M160 stable date | 2027-01-05 (the same day as Electron 46 stable) | SOURCED: https://chromiumdash.appspot.com/fetch_milestone_schedule?offset=-1&n=12 |
| Change on `46-x-y` since `beta.5` (the port base) | 9 commits, 143 files, including a Chromium bump, edits to `patches/chromium/.patches`, `patches/chromium/webview_fullscreen.patch`, `spec/webview.spec.ts`, and "fix: detach guest WebContents on dispose to prevent crash after window.close() (#56378)" | MEASURED: `gh api repos/electron/electron/compare/v46.0.0-beta.5...46-x-y` |
| Surface Embed in 46 | Not present. `shell/browser/web_view_guest_delegate.cc` (the old guest plumbing) still exists on `46-x-y` and on `main` | MEASURED: `gh api repos/electron/electron/contents/shell/browser/web_view_guest_delegate.cc?ref=46-x-y` and `?ref=main` |
| PR #54314 | Open, draft, `CONFLICTING`, `REVIEW_REQUIRED`, last updated 2026-09-24, head `d2ebbd30…` | MEASURED: `gh pr view 54314 --repo electron/electron --json …` |

What this means for the port (INFERRED): the port in `PORT-REPORT.md` was checked against beta.5 and Chromium 160.0.8195.20. Both are now stale. The branch has since touched exactly the two webview files that the port also touches (`webview_fullscreen.patch`, `spec/webview.spec.ts`) – and the port report already records a fullscreen spec failure (`spec/webview.spec.ts:664`). `port-check.sh` should be re-run on `v46.0.0-beta.6` and on `v46.0.0` the day it ships. I did not run it (this task is read-only).

## 3. Release lines: what is out, what is coming

### 3.1 Electron's published schedule (read today)

| Line | Alpha | Beta | Stable | End of life | Chromium | Node | Basis |
|---|---|---|---|---|---|---|---|
| 43 | 2026-05-06 | 2026-06-04 | 2026-06-29 | 2027-01-05† | M150 | 24.17.0 | SOURCED: schedule |
| 44 (Erfana today) | 2026-07-02 | 2026-08-05 | 2026-08-24 | **2027-03-02†** | M152 | 24.18.1 | SOURCED: schedule |
| 45 | 2026-08-27 | 2026-10-08 | 2026-10-20 | 2027-04-27† | M156 | 24.22.0 | SOURCED: schedule |
| 46 | 2026-10-23 | 2026-12-07 | 2027-01-05† | 2027-06-22† | M160 | 26.15.0 | SOURCED: schedule |
| 47 | 2027-01-07† | 2027-02-11† | 2027-03-02† | 2027-08-17† | M164 | 26.15.0 | SOURCED: schedule |

The schedule page warns: "Release dates are goals and may be adjusted at any time for significant reasons, such as security bugfixes" and "Prerelease dependency versions (Chromium, Node.js) are estimates" (SOURCED: https://releases.electronjs.org/schedule).

Erfana's app pins `"electron": "^44.9.0"` (MEASURED: `git show origin/develop:package.json`). The newest 44 build is `v44.13.3` (2026-12-18), Chromium 152.0.7977.169, Node 24.24.0 (MEASURED: `releases.json`, `DEPS` at `v44.13.3`). The `CLAUDE.md` line "Electron 44 bundles Node.js 24.22.0" is stale – it is 24.24.0 on the newest 44 (MEASURED).

### 3.2 Lines 48–50 are not on the schedule yet – derived dates

Electron ties stable and end-of-life dates to Chromium ("Our beta, stable, and end-of-life dates are determined by Chromium" – SOURCED: `docs/tutorial/electron-timelines.md` on `main`, read via `gh api`). The pattern on the schedule is exact: 46 stable = M160 stable (2027-01-05), 47 stable = M164 stable (2027-03-02), and a line's end of life = the stable date of the line three later (46 ends 2027-06-22 = M172 stable date; 47 ends 2027-08-17 = M176 stable date) (SOURCED: both schedules). Carrying that pattern forward:

| Line | Chromium | Alpha (≈ previous line's stable + 2 days) | Stable | End of life | Basis |
|---|---|---|---|---|---|
| 48 | M168 | ~2027-03-04 | ~2027-04-27 (M168 stable) | ~2027-10-12 (Chromium 180 stable) | INFERRED from SOURCED Chromium dates (https://chromiumdash.appspot.com/fetch_milestone_schedule?offset=-1&n=12, `?mstone=178&n=8`) |
| 49 | M172 | ~2027-04-29 | ~2027-06-22 (M172 stable) | ~2027-11-09 (Chromium 182 stable) | INFERRED, same sources (`?mstone=172&n=6`) |
| 50 | M176 | ~2027-06-24 | ~2027-08-17 (M176 stable) | ~2027-12-14 (Chromium 184 stable) | INFERRED, same sources |

Each line lives 24 weeks after its stable date (46: 2027-01-05 → 2027-06-22; 47: 2027-03-02 → 2027-08-17 – SOURCED). ADR 0014's "each line lives about 24 weeks" holds.

Note the Chromium 183 → 184 gap is 2 weeks only in name: Chromium 183 stable 2027-11-30, Chromium 184 2027-12-14, Chromium 185 2028-01-11 (SOURCED: chromiumdash). Holiday shifts can move the end-of-life of 50 (INFERRED).

### 3.3 The Chromium cadence change

- Chrome moved from a 4-week to a 2-week stable cycle, starting with Chrome 153 on 2026-09-08 (SOURCED: https://developer.chrome.com/blog/chrome-two-week-release). Chromium dash confirms 2-week spacing: M160 2027-01-05, M161 2027-01-19, M162 2027-02-02 … (SOURCED).
- Electron did not change: "Electron's cadence between major version releases is 8 weeks long", "The latest three stable major versions are supported" (SOURCED: https://www.electronjs.org/docs/latest/tutorial/electron-timelines). The doc on `main` still opens with "Electron frequently releases major versions alongside every other Chromium release" – that sentence predates the change; the schedule now takes every **fourth** milestone (156, 160, 164) (MEASURED against SOURCED schedule). I found no Electron statement about the change (search of electronjs.org and github.com today).
- Consequence (INFERRED): Electron cannot follow each Chrome stable version. Between Chrome stable versions, an Electron line gets Chromium security fixes as cherry-picks, not as a Chromium version bump. The numbers in § 4 fit that: on the 44 line only 7 of 39 releases bumped the Chromium version, while 24 carried "Backported fixes from upstream …".
- Chromium Embedded Framework, which faces the same problem, chose to track only even milestones from M152 on (SOURCED via search: https://github.com/chromiumembedded/cef/issues/4114 – not opened; quoted from the search summary, so treat as unverified).

### 3.4 Where `main` stands

- Electron `main` is on Chromium 162.0.8224.0 and Node 26.15.1 (MEASURED: `DEPS` on `main`, tip `c2fa0af3`, 2026-12-18 23:47 UTC). The research notes said 162.0.8220.0 – stale by a few days, as expected.
- The newest nightly is `v47.0.0-nightly.20261216`, Chromium 161.0.8219.0 (MEASURED: `releases.json`). The 47 schedule says M164, so `main` still has two Chromium versions to roll before 47 is stable (INFERRED).

## 4. How often Electron releases, and how security fixes ship

### 4.1 Stable releases per line

| Line | Stable releases | First → last (so far) | Per week | Basis |
|---|---|---|---|---|
| 42 (whole life) | 45 | 2026-05-05 → 2026-10-21 | ~1.9 | MEASURED: tags in `.local/electron-port/electron` (`git for-each-ref refs/tags/v42.*`), stable tags only |
| 43 | 41 | 2026-06-30 → 2026-12-18 | ~1.6 | MEASURED, same |
| 44 | 39 | 2026-08-24 → 2026-12-18 | ~2.3 | MEASURED, same |
| 45 | 20 | 2026-10-21 → 2026-12-18 | ~2.4 | MEASURED, same |

The local clone's newest tags (`v43.10.1`, `v44.13.3`, `v45.8.2`, `v46.0.0-beta.6`) match `git ls-remote` against GitHub today, so the counts are current (MEASURED).

The earlier plan said "Electron 44: 38 stable releases in 16.4 weeks; Electron 45: 19 in 8.1 weeks – 2.3 a week". It still holds (39 and 20 today).

### 4.2 How many of those carry security-relevant changes

I read every stable release note on lines 42–45 (`gh api repos/electron/electron/releases/tags/<tag>`, 145 notes) and counted notes containing "Backported fix", "security" or "CVE-" (security backports), and "Updated Chromium to" (a Chromium version bump, which carries Chrome's security fixes).

| Line | Releases | Security backport text | Chromium bump | Either | Basis |
|---|---|---|---|---|---|
| 42 | 45 | 28 | 7 | 31 (69 %) | MEASURED: `bp.tsv` |
| 43 | 41 | 25 | 6 | 29 (71 %) | MEASURED |
| 44 | 39 | 24 | 7 | 26 (67 %) | MEASURED |
| 45 | 20 | 11 | 11 | 16 (80 %) | MEASURED |

Facts behind that table:

- Release notes use plain wording: "Backported fixes from upstream ANGLE, Chromium, Dawn, icu, Skia, V8 and WebRTC" (`v44.13.0`) or "Updated Chromium to 156.0.8078.159" (`v45.8.2`). On lines 44 and 45, **no note names a CVE** (MEASURED: CVE count 0 across 59 notes).
- Some notes are **empty** when read: `v44.13.3` and `v43.10.1` (both 2026-12-18) have only a title (MEASURED). Four empty or near-empty notes on line 44, three on line 43.
- Electron's own security advisories come out **after** the fix ships. Example: GHSA-5q23-9fhh-mfv4 (high, "protocol.registerSource allows cross-origin reads without corsEnabled") was fixed in 44.10.0, released 2026-10-27, and the advisory was published 2026-11-30 – 34 days later (MEASURED: `gh api repos/electron/electron/security-advisories/GHSA-5q23-9fhh-mfv4`; release date from tags).
- Every recent advisory lists a fix on every supported line that was affected (MEASURED: the 10 newest advisories, `patched_versions`). The one that skipped 43 was not present in 43 (`>= 44.6.0`) (MEASURED).
- Electron's policy: "The latest stable release unilaterally receives all fixes from `main`"; "The oldest supported release line will receive only security fixes directly"; "Security-only release branches will receive security-related changes from Node.js releases, but not the full release" (SOURCED: https://www.electronjs.org/docs/latest/tutorial/electron-timelines). Electron's `SECURITY.md` points to the Security WG notification process (SOURCED: `SECURITY.md` on `main`).

What this means (INFERRED):

1. **No reliable "this is a security release" signal exists at release time.** 025-NFR-002 defines a security release as one "whose notes list a Chromium security backport or a CVE". The CVE half never fires; the backport half depends on wording and on notes that are sometimes empty. Decision 6's 3-day clock therefore has to start on **every** stable release of the line Erfana is on, not on a classified subset.
2. **Expected load on one line: about 2 own builds a week (1.6–2.4), each on three machines.** If only the security-relevant ones were built, that is still 1.1–1.9 a week.
3. During a line hop both the old and the new line need builds, so the load doubles for the length of the hop.

## 5. Is 46 still the right base line?

### 5.1 The options

| Base | For | Against | Basis |
|---|---|---|---|
| **45** | Stable today | Ends 2027-04-27†; Chromium 156; Node 24; one of the fixes (fix 2) is known not to apply on older Chromium (152) and the port was not done for 45 | SOURCED dates; port facts from `PORT-REPORT.md` and `own-electron-update-process.md` (not re-measured) |
| **46** | Stable 2027-01-05†; the port is already done on paper on beta.5; Node 26 is the move Erfana needs anyway; longest life of any line one can build from a release branch today | Beta only, for 2 more weeks; ends 2027-06-22†; the first Erfana release on the own build will likely come late in its life | SOURCED, MEASURED |
| **47** | Stable 2027-03-02†, ends 2027-08-17†; Chromium M164 | No release branch yet (alpha 2027-01-07†); nothing to build from except `main` nightlies today | SOURCED, MEASURED |
| **48** | Stable ~2027-04-27, ends ~2027-10-12 | Does not exist yet (alpha ~2027-03-04); dates inferred | INFERRED |

### 5.2 Verdict

- **Build and prove on 46 now – yes.** It is the only line that has a release branch, a Chromium version near the target, and the Node 26 move. Starting on 47 would mean waiting until 2027-01-07 for a branch to exist, and building from `main` until then, which the canary already does (INFERRED).
- **Do not plan the first shipping release on 46.** The earlier plan estimated 11–19 weeks of app work (from `own-electron-build-plan.md`; not re-checked). Counting from early January, that ends roughly 2027-03-23 to 2027-05-18 (INFERRED). At that point 46 has 13 down to 5 weeks of life, and 47 or 48 is newer. `own-electron-update-process.md` risk 13 already says "the first release will sit on 47 or 48" – it agrees.
- **Rule I would put in its place:** the first shipping release goes on the newest stable line on the ship date (47 or 48), and the even-line rhythm starts from there. "46" names where the pipeline is built and proven, not where users land (INFERRED).
- **The odd/even choice is arbitrary.** Nothing in Electron makes even lines special; they all live 24 weeks. What matters is that the hop finishes before the old line ends. If the first release lands on 47, the rhythm is 47 → 49 → 51 (INFERRED).

## 6. What "every second line" costs and risks

### 6.1 The timing

Under every second line, Erfana sits on one line for 16 weeks and then must hop. The hop window is fixed by the schedule:

| Hop | New line stable | Old line ends | Window | Basis |
|---|---|---|---|---|
| 46 → 48 | ~2027-04-27 | 2027-06-22† | 8 weeks | INFERRED (48), SOURCED (46) |
| 48 → 50 | ~2027-08-17 | ~2027-10-12 | 8 weeks | INFERRED |
| (47 → 49 instead) | ~2027-06-22 | 2027-08-17† | 8 weeks | INFERRED (49), SOURCED (47) |

Work can start before the new line is stable: its branch exists from alpha (~8 weeks before stable) and the weekly canary on `main` keeps the patches applying all the time (decision 3). So the true port window is about 16 weeks (alpha to old line's end), and the hard part is the last 8 (INFERRED).

### 6.2 Compared with following every line

| | Every line (46 → 47 → 48 …) | Every second line (46 → 48 → 50) | Basis |
|---|---|---|---|
| Hops a year | ~6.5 | ~3.25 | INFERRED from 8-week cadence (SOURCED) |
| Upstream change per hop | 8 weeks, 4 Chromium versions | 16 weeks, 8 Chromium versions | INFERRED |
| Time on the oldest supported line | Never (hop at each stable) | Never, if the hop finishes when the new line goes stable; up to 8 weeks if it lands late | INFERRED from support policy (SOURCED) |
| Lines built in parallel | 2 for about 1–2 weeks per hop, ~6.5 times a year | 2 for up to 8 weeks per hop, ~3.25 times a year | INFERRED |
| Size of each port | Smaller | Larger, but the weekly canary makes it close to the sum of small fixes already made | INFERRED |
| Fit with decision 3 ("always able to move to the newest") | Is on the newest line most of the time | Able to move, but sits one line behind the newest for about half of each 16 weeks | INFERRED |
| Safety-net drill (own-electron-update-process.md) | Every 8 weeks | Every 16 weeks – the "every 8 weeks" figure in that note assumes every line | INFERRED |

### 6.3 Risks of every second line

1. **The late part of a line gets fewer fixes.** The oldest supported line gets "only security fixes" (SOURCED). If a hop runs late, Erfana users sit on a security-only line, then on an unsupported one. 025-NFR-002 forbids the second ("Erfana stays on an Electron major version that Electron still supports" – MEASURED: spec text on `origin/develop`). (INFERRED)
2. **A late hop collides with security builds.** Hops overlap the ~2-a-week security rebuilds of the old line. On three personal machines this doubles the build load exactly when attention is on the port (INFERRED).
3. **Schedule slips.** All future dates on the schedule are tentative; Electron's 46 alpha-to-stable stretch was ~10.5 weeks, not 8, because of the Chrome cadence change (SOURCED dates; INFERRED cause). A slip shortens or lengthens the hop window without warning (INFERRED).
4. **Bigger single jumps of Chromium.** 8 Chromium versions per hop. A Chromium change that reshapes Surface Embed (for example removing the old handle class, crbug 565065586, noted in the earlier plan – not re-checked here) is more likely to fall inside one hop than inside a 4-version hop. The weekly canary is the mitigation (INFERRED).
5. **Upstream may ship Surface Embed on an odd line.** If Electron ships it on, say, 49, an even-line rhythm reaches the exit (decision 19) one line later than an every-line rhythm (INFERRED).

### 6.4 What it saves

About 3 fewer full ports a year, and fewer moves of Erfana's own app between Electron lines (each move means re-testing native modules, e2e and the stock fallback). With the canary already tracking `main`, the saving is mostly the release-and-test work around each hop, not the patch work (INFERRED).

## 7. Deadlines that bind regardless of the engine

| Deadline | Date | Why it matters | Basis |
|---|---|---|---|
| Electron 43 ends | 2027-01-05† | Not used by Erfana | SOURCED |
| **Electron 44 ends** | **2027-03-02†** | Erfana's app is on 44 today. Erfana and the stock fallback must be on 45, 46 or 47 by then | SOURCED; package.json MEASURED |
| Electron 45 ends | 2027-04-27† | A move to 45 would buy only 8 more weeks | SOURCED |
| Electron 46 ends | 2027-06-22† | Last day the own build on 46 is supported | SOURCED |
| Electron 47 ends | 2027-08-17† | | SOURCED |

Decisions 6 and 7 rely on "release on stock Electron with today's engine". That fallback has to be a supported line too. So the native-view engine must move to stock 46 (with Node 26, ABI 154) and stay tested there – and then follow the same line hops as the own build (INFERRED). The move off 44 is needed before 2027-03-02 regardless of Surface Embed.

## 8. Where the existing material is wrong or stale

| Claim (file) | Status today | Basis |
|---|---|---|
| "Electron 46 is still in beta (`v46.0.0-beta.5`, 2026-12-16)" (`PORT-REPORT.md`) | Stale: newest is `beta.6` (2026-12-17), Chromium 160.0.8195.45; branch Node 26.15.1 | MEASURED |
| Port checked against Chromium 160.0.8195.20 (`PORT-REPORT.md`, `own-electron-update-process.md`) | Stale: 46 now pins 160.0.8195.45; the branch also changed `webview_fullscreen.patch` and `spec/webview.spec.ts` since beta.5 | MEASURED |
| Electron `main` on Chromium 162.0.8220.0 (`surface-embed-upstream-and-shipping.md`, `own-electron-update-process.md`) | Stale: 162.0.8224.0 | MEASURED |
| "48 ~M166 (inferred)" (`surface-embed-upstream-and-shipping.md`) | **Wrong by the published pattern:** 46 = M160, 47 = M164, so 48 = M168 (still inferred) | SOURCED schedule; INFERRED |
| "48 stable ~2027-04-27" (same file and ADR 0014 context) | Holds: M168 stable is 2027-04-27 | SOURCED chromiumdash |
| "Each line lives about 24 weeks" (ADR 0014 decision 4) | Holds | SOURCED |
| "46 (January) → 48 (~late April) → 50 (~August)" (`own-electron-build-plan.md`) | Holds: 50 ≈ M176, stable 2027-08-17 | INFERRED from SOURCED |
| "Electron ships a new major every 8 weeks and supports the latest three" (`surface-embed-upstream-and-shipping.md`) | Holds | SOURCED |
| "Electron frequently releases major versions alongside every other Chromium release" (Electron's own doc) | Stale upstream: it is now every fourth milestone | SOURCED vs schedule |
| "21 of 38 Electron 44 releases carry security fixes" (earlier report, via `own-electron-build-plan.md`) | Different count today: 24 of 39 carry backport text, 26 of 39 carry backport text or a Chromium bump. Method differs, not necessarily wrong | MEASURED |
| "a security release is one whose notes list a Chromium security backport or a CVE" (025-NFR-002) | Unworkable as a trigger: no CVE text on lines 44–45, some notes empty at publish, advisories lag by weeks | MEASURED |
| Safety-net drill "at every line hop – about every 8 weeks" (`own-electron-update-process.md`) | Only true for every line; ADR 0014 chose every second line (16 weeks) | INFERRED |
| "Electron 44 bundles Node.js 24.22.0" (`CLAUDE.md`) | Stale: 44.13.3 bundles 24.24.0 | MEASURED |
| "Electron 44 end of life on 2027-03-02" (several files) | Holds, but tentative | SOURCED |

## 9. Questions only the owner can answer

1. Which line should the **first shipping** release sit on: the newest stable on the ship date (recommended), or 46 even if it has weeks to live?
2. Keep "every second line", or follow every line? Every second line is about 3 hops a year with 8-week hard windows; every line is about 6–7 smaller hops a year.
3. Accept that decision 6's 3-day clock starts on every stable release of the line (about 2 a week), since Electron does not mark security releases?

## 10. Sources

- https://releases.electronjs.org/schedule (read 2026-12-19)
- https://releases.electronjs.org/releases.json (downloaded 2026-12-19)
- https://www.electronjs.org/docs/latest/tutorial/electron-timelines (read 2026-12-19); `docs/tutorial/electron-timelines.md` on `electron/electron` `main` via `gh api`
- https://chromiumdash.appspot.com/fetch_milestone_schedule?offset=-1&n=12, `?mstone=172&n=6`, `?mstone=178&n=8` (read 2026-12-19)
- https://developer.chrome.com/blog/chrome-two-week-release
- https://github.com/chromiumembedded/cef/issues/4114 (search summary only)
- `gh api repos/electron/electron/…` – releases, tags, DEPS, compare, security-advisories, SECURITY.md (2026-12-19)
- `git ls-remote --tags https://github.com/electron/electron` and the local clone `.local/electron-port/electron`

## Challenge review

Adversarial re-check, 2026-12-19. I tried to refute each key claim from primary sources. Scratch data: a session scratch folder (`rj.json` = releases.json, `lsr.txt` = `git ls-remote --tags`, `notes/` = 59 release-note bodies for 44 and 45).

### Verdict per claim

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Newest 46 is `v46.0.0-beta.6` (2026-12-17); no stable 46 tag | **Confirmed** | MEASURED: `gh api repos/electron/electron/releases?per_page=15` → `v46.0.0-beta.6 2026-12-17T22:27:38Z prerelease`; `git ls-remote --tags` has no `refs/tags/v46.0.0` |
| 2 | 46: stable 2027-01-05†, EOL 2027-06-22†, M160, Node 26.15.0 | **Confirmed** | SOURCED: https://releases.electronjs.org/schedule (page data: `"46.0.0","46-x-y","2026-10-23","2026-12-07",160,"26.15.0","2027-06-22"`) |
| 3 | beta.6 = Chromium 160.0.8195.45; `46-x-y` Node 26.15.1; `main` Chromium 162.0.8224.0 | **Confirmed** | MEASURED: `DEPS` via `gh api …/contents/DEPS?ref=` at `v46.0.0-beta.6`, `46-x-y`, `main` |
| 4 | 47: alpha 2027-01-07, beta 2027-02-11, stable 2027-03-02, EOL 2027-08-17, M164 | **Confirmed** | SOURCED: schedule page data |
| 5 | 48 = M168 ~2027-04-27, EOL ~2027-10-12; 49 = M172 ~2027-06-22; 50 = M176 ~2027-08-17, **EOL ~2027-12-14** | **Partly refuted** | The 48 row and the stable dates hold (SOURCED: chromiumdash M168 2027-04-27, M172 2027-06-22, M176 2027-08-17, Chromium 180 2027-10-12). But the EOL dates for 49 and 50 break the report's own rule ("EOL = stable date of the line three later" = 12 milestones later). 49 ends at line 52 = Chromium 184 = **2027-12-14**, not Chromium 182 / 2027-11-09. 50 ends at line 53 = Chromium 188 = **2028-02-22** (24-week rule: 2028-02-01), not Chromium 184 / 2027-12-14 (SOURCED: chromiumdash `?mstone=183&n=3`, `?mstone=186&n=4`; INFERRED pattern). The report's table in § 3.2 has the same error. No effect on the 46 → 48 hop. |
| 6 | Chrome 2-week cycle from Chrome 153 (2026-09-08); Electron still 8 weeks, latest 3 supported | **Confirmed** | SOURCED: https://developer.chrome.com/blog/chrome-two-week-release ("starting from the stable release of Chrome 153 on September 8th"); https://www.electronjs.org/docs/latest/tutorial/electron-timelines ("cadence between major version releases is 8 weeks long", "latest three stable major versions are supported") |
| 7 | Stable releases per week: 42 ~1.9, 43 ~1.6, 44 ~2.3 (39), 45 ~2.4 (20) | **Confirmed (nit)** | MEASURED: `git ls-remote` counts 45 / 41 / 39 / 20 stable tags; spans from releases.json. 43 is 41 in 24.4 weeks = 1.68, so "~1.7", not "~1.6" |
| 8 | 67–80 % carry backport text or a Chromium bump; 0 of 59 notes on 44/45 name a CVE; `v44.13.3` and `v43.10.1` empty | **Confirmed, with a flaw in the method** | MEASURED: recount on 44/45 gives the same numbers (44: 24 / 7 / 26; 45: 11 / 11 / 16; CVE 0); both notes are title-only. But the regex `security` gives a false positive: `v44.5.0` matched only on "a security key that required its PIN" – a bug fix, not a security fix. True 44 backport-text count is 23 or 24. And see the "missed" item about `v44.9.1`: one note *did* name an advisory at release time |
| 9 | GHSA-5q23-9fhh-mfv4 (high) fixed in 44.10.0 (2026-10-27), published 2026-11-30 | **Confirmed** | MEASURED: `gh api …/security-advisories/GHSA-5q23-9fhh-mfv4` → high, `published_at 2026-11-30T21:55:48Z`, patched `45.1.0`, `44.10.0`; releases.json `44.10.0 2026-10-27`. Lag varies: GHSA-jr5w-w6x2-84p9 was published 2 days after its fix (44.9.1, 2026-10-20 → 2026-10-22); GHSA-9qg3/9vrx 44 days after 44.9.0 |
| 10 | Since beta.5, `46-x-y` changed 143 files in 9 commits incl. `webview_fullscreen.patch`, `spec/webview.spec.ts`, `.patches` | **Confirmed, but understated** | MEASURED: `gh api …/compare/v46.0.0-beta.5...46-x-y` → 9 commits, 143 files. It also touched `patches/chromium/fix_on-screen-keyboard_hides_on_input_blur_in_webview.patch`, and – more important – see "missed" item 1 |
| 11 | PR #54314 open, draft, CONFLICTING, REVIEW_REQUIRED, updated 2026-09-24; `web_view_guest_delegate.cc` still on `46-x-y` and `main` | **Confirmed** | MEASURED: `gh pr view 54314 --repo electron/electron` → `OPEN`, `isDraft true`, `CONFLICTING`, `REVIEW_REQUIRED`, `2026-09-24T20:55:50Z`, head `d2ebbd30…`; contents API returns the file on both refs |
| 12 | Erfana pins `^44.9.0`; 44 ends 2027-03-02†; newest 44 has Node 24.24.0, so CLAUDE.md's 24.22.0 is stale | **Refuted in part (the CLAUDE.md conclusion)** | The range is `^44.9.0`, but the lockfile pins **44.9.3** on `origin/develop`, `origin/main` and `HEAD` (MEASURED: `git show <ref>:package-lock.json`), and 44.9.3 bundles **Node 24.22.0** (MEASURED: releases.json). So CLAUDE.md is correct for what Erfana actually builds and ships. The real finding is the opposite: Erfana is stale, not the doc – see "missed" item 2 |
| 13 | Native-module ABI 149 (44) → 154 (46) | **Confirmed** | MEASURED: releases.json `modules`; `electron/node-abi` `abi_registry.json` (44 = 149, 45 = 150, 46 = 154, marked `future: true`); `build/args/all.gn` on `46-x-y` has `node_module_version = 154` |

Other points in the body that do not hold as written:

- **§ 1 item 5 / § 4.2 "never 'security'… no note names a CVE"**: true for CVEs, but `v44.9.1` (2026-10-20) says "This release contains the fix for https://github.com/electron/electron/security/advisories/GHSA-jr5w-w6x2-84p9" (MEASURED: release body). Electron does sometimes flag a security fix at release time; it is just not reliable. The conclusion (treat every stable release as security-relevant) still stands.
- **§ 3.3 CEF claim**: the issue exists (https://github.com/chromiumembedded/cef/issues/4114, closed, created 2026-03-04). Its body lists *options* ("even numbered milestones only" or "stable builds on the extended stable channel"); I did not find the chosen option stated in the body or the last comments. So "CEF chose to track only even milestones from M152" is still unverified. (SOURCED: `gh api repos/chromiumembedded/cef/issues/4114`)
- **§ 3.3 "every fourth milestone"**: the cause is not stated by Electron. The CEF issue names M152 and M156 as Chrome "extended stable" milestones, and Electron's lines are 44 = 152, 45 = 156, 46 = 160, 47 = 164. Electron may be tracking Chrome's 8-week extended-stable milestones (INFERRED – no Electron source found).

### What the report missed

1. **The port already breaks on the next 46 build.** Commit `3f87d8f8` on `46-x-y` ("fix: detach guest WebContents on dispose…", #56378, after beta.6) is the 46 backport of main's #56291. It changes `electron_api_web_contents_impl.cc`, `electron_api_web_contents.cc/.h` and `spec/webview.spec.ts` (MEASURED: `gh api repos/electron/electron/commits/3f87d8f8…`). `PORT-REPORT.md` § main says #56291 **conflicts** with PR #54314 in exactly that file and needed a hand resolution. So the 46 series will hit the same conflict on `v46.0.0-beta.7` / `v46.0.0`; the report only says "should be re-run". (MEASURED + PORT-REPORT; the conflict on 46 is INFERRED until `port-check.sh` runs.) Only 6 commits sit after beta.6 (`compare v46.0.0-beta.6...46-x-y`).
2. **Erfana's shipped Electron is 17 releases behind and misses a security fix that hits Erfana directly.** Lockfile = 44.9.3 (2026-10-21); there are 17 newer 44 stable releases up to 44.13.3. GHSA-296p-m29w-w257 ("ASAR integrity validation can be bypassed on macOS", medium, fixed in 44.10.0, published 2026-11-30) affects only apps that enable the `EnableEmbeddedAsarIntegrityValidation` fuse, and Erfana enables it (MEASURED: `scripts/fuses.js:724` on `origin/develop`; advisory text via `gh api`). GHSA-5q23 does not apply (no `registerSource` in `src/`, MEASURED: `git grep`). This is today's real security gap, independent of the engine plan, and it shows the "3-day clock" of decision 6 is not met even on stock Electron.
3. **Two engines on two Node majors.** The stock fallback on 44 runs Node 24; the own build on 46 runs Node 26 with ABI 154. Native modules (node-pty at minimum) must be built for both until the app leaves 44. The report mentions ABI 154 but not the dual-ABI build cost during the transition (INFERRED).
4. **The 49/50 EOL error feeds § 6.1 indirectly**: the "48 → 50" hop window is fine, but any plan that reads 50's EOL as 2027-12-14 will force a needless hop ~10 weeks early.
