# Upstream Surface Embed status – re-check from zero

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo (personal names of upstream contributors are replaced by their role).

**Date:** 2026-12-19 · **Area:** upstream status of Surface Embed in Electron and Chromium · **Re-checks:** ADR 0014 (origin/develop), `.local/browser-tab-direction/surface-embed-upstream-and-shipping.md` (2026-12-17), `.local/electron-port/PORT-REPORT.md`

**Method.** Read-only `gh` queries against `electron/electron` and the `chromium/chromium` GitHub mirror (mirror head `8fed2e2484`, 2026-12-19 13:52 UTC, so it is current). Web pages fetched on 2026-12-19. Nothing posted, commented, reacted or pushed. No repo content went into any search query.

**Tags.** MEASURED = I ran the command today and give it. SOURCED = a page says it, URL given. INFERRED = my reading; not a fact.

## 1. Bottom line

- **Nothing has moved upstream since 2026-12-17.** Electron PR #54314 is still an idle draft: last touched 2026-09-24, no reviews, conflicting, no milestone. MEASURED.
- **No other Electron work on Surface Embed exists.** No second PR, no issue, no branch, no roadmap item, no planned breaking change for 47. MEASURED.
- **Electron keeps fixing the old `<webview>` path.** A guest crash fix (#56291) landed on `main` on 2026-12-17 and was backported to 46 (#56378) the same day. MEASURED. This is a sign the old path stays supported for now. INFERRED.
- **The Chromium "forcing function" is weaker than ADR 0014 says.** GuestContents (which Electron does not use) is deprecated with removal "expected early 2027". The path Electron's `<webview>` actually uses, `AttachInnerWebContents`, only becomes removable "once `kGuestViewMPArch` ships" – and that flag is **off by default** on Chromium main today. There is no date. MEASURED + SOURCED.
- **When could stock Electron ship it?** Not 46 (stable 2027-01-05, tentative). Almost certainly not 47 (alpha 2027-01-07; no rebase or review yet). Earliest realistic is **48 (~2027-04-27)**, more likely 49 (~2027-06-22) or 50 (~2027-08-17), or later. All of that is INFERRED; no upstream source gives a date.
- **Decision 19 (exit) needs a change.** As written ("stock ships Surface Embed **and** Erfana's patches are no longer needed"), it can probably never fire, because decision 15 keeps every patch out of upstream, and at least one patch (the Select outline CDP commands) is Erfana-only by design. It also assumes upstream ships the same shape as #54314. See § 7.

## 2. Electron PR #54314 today

| Fact | Value (2026-12-19) | Tag / source |
|---|---|---|
| Title | "refactor: host `<webview>` guests through Surface Embed" | MEASURED – `gh pr view 54314 -R electron/electron` |
| Author | An Electron maintainer | MEASURED – same |
| State | OPEN, **draft**, label `semver/major`, milestone none | MEASURED – same |
| Created / last update | 2026-09-24 20:29 / 2026-09-24 20:55 UTC – **about 12 weeks idle** | MEASURED – same |
| Commits | 3, all 2026-09-24 (`18db47f22a`, `63a2ffc756`, `d2ebbd30a5`) | MEASURED – same |
| Size | 20 files, +224 / −355 | MEASURED – same |
| Reviews / comments | 0 reviews; 1 comment (release-notes bot); 0 reactions | MEASURED – `gh pr view`, `gh api .../issues/54314/reactions` |
| Mergeable | `CONFLICTING`; `reviewDecision: REVIEW_REQUIRED` | MEASURED |
| Events | Only `labeled` and `assigned`, both 2026-09-24 | MEASURED – `gh api .../issues/54314/events` |
| Head branch | `claude/project-thread-kwydvl` in `electron/electron` itself, still at `d2ebbd30a5` | MEASURED – `gh api .../branches/claude/project-thread-kwydvl` |
| CI | still failing (2 fail, 6 pass, 1 pending, 7 skipped in `gh pr checks`) | MEASURED – `gh pr checks 54314` |
| PR test builds (run 36056188399) | 53 artifacts, not yet expired, **expire 2026-12-23 20:38 UTC** | MEASURED – `gh api .../actions/runs/36056188399/artifacts` |

Notes:

- The head branch name (`claude/...`) suggests the spike was written with an AI agent. INFERRED. It matters only because Electron's AI policy asks for a human in the loop, which may slow review. INFERRED.
- The author is active elsewhere: his latest PRs are security fixes merged 2026-11-09 (#55676/#55677). He has not touched #54314 since September. MEASURED – `gh pr list --author <author>`. So "idle" means deprioritised, not "author gone". INFERRED.

### What the PR says (unchanged from the 2026-12-17 report, re-read)

SOURCED – [PR #54314 body](https://github.com/electron/electron/pull/54314):

- Why: Chromium is deprecating `GuestContents` and moving GuestView to MPArch, "which leaves the inner-WebContents attach path with no other users".
- Breaking changes, written "for 46.0": `webview.contentWindow` removed; a page CSP of `object-src 'none'` blocks the webview; `display:none` detaches the guest.
- Still open in the PR: CSP `object-src` exemption, `webview_cross_drag.patch`, dead OSR / `IsWebViewFrame` / guest-SiteInstance patch paths.

The "46.0" target in the PR text is now impossible (46 is in beta). MEASURED – 46-x-y still contains `shell/browser/web_view_guest_delegate.cc`, and that file still calls `AttachInnerWebContents` (`gh api .../contents/shell/browser/web_view_guest_delegate.cc?ref=main`, line 50).

## 3. Other Electron work (searched today)

| Search | Result | Tag |
|---|---|---|
| PRs with "surface embed" | only #54314 (and a 2019 roll PR) | MEASURED – `gh search prs --repo electron/electron "surface embed"` |
| Issues with "surface embed" | none | MEASURED – `gh search issues` |
| PRs with "SurfaceEmbed" | none | MEASURED |
| Branches named surface/webview/guest | `fix/webview-guest-zoom-mode`, `fix-visibilitystate-webview` – old-path fixes, not Surface Embed | MEASURED – `gh api .../branches --paginate` |
| Release branches | `45-x-y`, `46-x-y` exist; **no `47-x-y` yet** | MEASURED |
| `docs/breaking-changes.md` on `main` | a "Breaking API Changes (47.0)" section exists; **no webview / Surface Embed entry** | MEASURED – `grep` on the file |
| `docs/api/webview-tag.md` on `main` | still "undergoing dramatic architectural changes … We currently recommend to not use the `webview` tag" | MEASURED |
| Electron blog / roadmap | nothing on Surface Embed | SOURCED – web search 2026-12-19; [electronjs.org/blog](https://www.electronjs.org/blog) |

**Old-path work that is still going on** (MEASURED – `gh pr list --search "webview in:title"`, `gh pr view`):

| PR | What | When |
|---|---|---|
| #56291 → `main`, backport #56378 → `46-x-y` | "detach guest WebContents on dispose to prevent crash after window.close()"; closed issue #56288 | merged 2026-12-17 |
| #54586 (+ backports) | `findInPage()` hang with iframe in embedder | 2026-09-30 |
| #54096 | "Invalid guestInstanceId" on removing a loaded `<webview>` | 2026-09-18 |
| #53740 (open) | webview zoom mode | updated 2026-10-29 |
| #55388 (open) | frame token on webview events | updated 2026-12-08 |

Reading: maintainers are investing in the iframe + inner-WebContents `<webview>`, not replacing it. INFERRED.

**Related issues** (MEASURED – `gh issue view`):

| Issue | State today | Note |
|---|---|---|
| #55248 "Independent WebContents lifetime for DOM embedding" | open, 0 comments, last update 2026-10-23 | the ownership model Surface Embed has; no maintainer reply |
| #56164 "audit and reduce patch shear across patches/" | open, 0 comments | maintainer push to cut Chromium patches |
| #56288 webview `window.open` after `window.close` crash | **closed 2026-12-17 (completed)** by #56291 | the 2026-12-17 report listed it as open – now stale |
| #56329 webview reports embedder's `outerWidth`/`screenX` | open, 1 comment | unchanged |
| #53819 debugger + destroy UAF | closed 2026-09-15 | unchanged |

## 4. Chromium side

| Fact | Value | Tag / source |
|---|---|---|
| `kSurfaceEmbed` | `FEATURE_ENABLED_BY_DEFAULT` on main | MEASURED – `components/surface_embed/common/features.cc` |
| Chromium main version | 162.0.8227.0 | MEASURED – `chrome/VERSION` |
| Latest `components/surface_embed` commits | 2026-12-15 (`<chrome-agent-permission>`), 2026-11-05 (capture surface sync; page-scale pixel tests), 2026-10-26 (flaky focus/popup tests), 2026-10-17 (occlusion), 2026-10-09 (pinch zoom) | MEASURED – `gh api repos/chromium/chromium/commits?path=components/surface_embed` |
| Chrome's own users of Surface Embed | `kWebium` and `kAgentsPermissionElement` both `FEATURE_DISABLED_BY_DEFAULT` – no default Chrome user path | MEASURED – `chrome/common/chrome_features.cc` lines 128, 2012 |
| Stated scope | "a solution to host tab contents inside of the WebUI-Browser WebUI"; USER_GUIDE: "only enabled for `chrome://webui-browser`" unless an embedder registers it | SOURCED – [README.md](https://chromium.googlesource.com/chromium/src/+/main/components/surface_embed/README.md), [USER_GUIDE.md](https://chromium.googlesource.com/chromium/src/+/main/components/surface_embed/USER_GUIDE.md) |
| OWNERS | Six owners: three on the Chromium side, three at Microsoft | MEASURED – `components/surface_embed/OWNERS` |
| GuestContents | deprecated; "expect to remove GuestContents in early 2027"; Surface Embed "is **NOT** a drop-in replacement for GuestView"; no Electron or CEF mention; no replies visible | SOURCED – [embedder-dev "PSA: Surface Embed is here", a Surface Embed owner, 2026-09-24](https://groups.google.com/a/chromium.org/g/embedder-dev/c/5xwSCnPCTmg) |
| GuestContents removal so far | **not removed**; folder still on main; last real change 2026-09-11 (mojom args), 2026-08-08 | MEASURED – `gh api .../commits?path=components/guest_contents` |
| Rename step | "Alias SurfaceEmbedHandle to GuestContentsHandle and migrate callers", 2026-09-24 (`9e42cf14df`) – step 1 of moving off GuestContents | MEASURED – commits on `surface_embed_handle.h` |
| Newer embedder-dev posts on this | none after 2026-09-24 (later threads: Crubit, Mac Sidecar testing) | SOURCED – [embedder-dev list](https://groups.google.com/a/chromium.org/g/embedder-dev) |
| **`AttachInnerWebContents`** (what stock Electron `<webview>` uses) | still in `content/public/browser/web_contents.h`. Comment at line 1145: "This method is the MPArch equivalent of `AttachInnerWebContents`. Once `features::kGuestViewMPArch` ships, `AttachInnerWebContents` will be removable." | MEASURED – file on main |
| `kGuestViewMPArch` | `FEATURE_DISABLED_BY_DEFAULT` | MEASURED – `content/public/common/content_features.cc` line 503 |
| GuestView itself | still active, 6 commits since 2026-10-30 (e.g. autosize/zoom 2026-10-30, close-signal 2026-11-19, geolocation 2026-12-11) | MEASURED – commits on `components/guest_view` |
| Our defect 2 (focus) | `TODO(crbug.com/508638062)` still at `surface_embed_host.cc:275` | MEASURED |
| Our defect 1 (CSS transform size) | `local_frame_size = gfx::Size(last_window_rect_.width(), …height())` still at `surface_embed_web_plugin.cc:404–405`; last change to that file 2026-11-05 | MEASURED |
| crbug 508638062 status | not readable (sign-in wall) | MEASURED – WebFetch returned only "Sign in" |

**What this means.**

- Surface Embed is shipped, on-by-default Chromium code, still maturing, with no default consumer in Chrome. MEASURED (flags).
- Chromium is **not** about to pull the floor from under Electron's stock `<webview>`: the inner-WebContents attach stays until MPArch GuestView ships, and that is still off. So Electron is not forced to move by any date we can see. INFERRED from the MEASURED flag state.
- The PR's claim that the path has "no other users" is about GuestContents going away. Even then, `AttachInnerWebContents` would be removed only after MPArch GuestView ships. INFERRED.

## 5. When could stock Electron ship it?

Schedule (SOURCED – [releases.electronjs.org/schedule](https://releases.electronjs.org/schedule), read 2026-12-19; † = tentative on that page):

| Electron | Chromium | Alpha | Beta | Stable | EOL | Surface Embed `<webview>`? |
|---|---|---|---|---|---|---|
| 44 (Erfana today) | M152 | 2026-07-02 | 2026-08-05 | 2026-08-24 | 2027-03-02† | No |
| 45 | M156 | 2026-08-27 | 2026-10-08 | 2026-10-20 | 2027-04-27† | No |
| 46 | M160 | 2026-10-23 | 2026-12-07 | 2027-01-05† | 2027-06-22† | **No** – MEASURED: `46-x-y` (tip `9001cc02c6`, Chromium 160.0.8195.45) still has `web_view_guest_delegate.cc`; latest release `v46.0.0-beta.6` (2026-12-17) |
| 47 | M164 | 2027-01-07† | 2027-02-11† | 2027-03-02† | 2027-08-17† | **Very unlikely** – INFERRED: a semver-major change must be on `main` before the branch cut around 2027-01-07; the PR needs a rebase, CI fixes and review first, over the holidays |
| 48 | M168 (INFERRED: +4 per line) | ~2027-03 | ~2027-04 | **~2027-04-27** | – | Earliest realistic (INFERRED) |
| 49 | – | – | – | ~2027-06-22 | – | likely window (INFERRED) |
| 50 | – | – | – | ~2027-08-17 | – | likely window (INFERRED) |

How the 48–50 dates were derived (INFERRED, from SOURCED data): on the schedule, each line's EOL equals the stable date of the line three later (44 EOL 2027-03-02 = 47 stable). So 45 EOL 2027-04-27 ≈ 48 stable, 46 EOL 2027-06-22 ≈ 49, 47 EOL 2027-08-17 ≈ 50. The 8-week cadence is SOURCED ([electron-timelines.md](https://github.com/electron/electron/blob/main/docs/tutorial/electron-timelines.md)).

To reach 48, the PR would need to be rebased, reviewed and merged on `main` by about early March 2027 (48 branch cut ≈ 47 alpha + 8 weeks). INFERRED.

**Backport to 46 or 47 stable:** I did not find a rule text that forbids it, but the PR is labelled `semver/major` and Electron backports fixes, not breaking changes ([electron-versioning.md § Backport request process](https://github.com/electron/electron/blob/main/docs/tutorial/electron-versioning.md)). So stock 46 will not get it. INFERRED from SOURCED policy + MEASURED label.

**My probabilities** (judgement, INFERRED, not sourced): in a stable Electron by 2027-08 ~40–55 %; by end of 2027 ~65–75 %; dropped or replaced by a different design ~15 %. These are slightly lower than the 2026-12-17 figures (50–60 % / 75 % / 10 %), because two more weeks passed with no activity and the MPArch flag shows Chromium is not forcing the move soon.

**What would change the estimate** (watch list):

1. Any new commit, review, milestone or rebase on #54314.
2. A `47-x-y` or later breaking-changes entry about `<webview>`.
3. Chromium enabling `kGuestViewMPArch` by default, or a CL removing `AttachInnerWebContents`.
4. The GuestContents folder being deleted (expected "early 2027").
5. A maintainer reply on #55248, or Electron choosing a new API instead of `<webview>`.

## 6. Re-check of earlier material (what is stale or wrong)

| Claim | Where | Verdict | Tag |
|---|---|---|---|
| Draft idle since 2026-09-24, no reviews, no longer merges cleanly | ADR 0014 Context | **Holds** | MEASURED |
| Earliest stable likely 48 (~late April 2027), more likely 49/50 | ADR 0014 Context; upstream report § 3 | **Holds** as an inference; now also derivable from EOL dates | INFERRED |
| Stock `<webview>` "runs on guest plumbing Chromium is retiring" | ADR 0014 Alternatives | **Overstated.** GuestContents is retiring; Electron's path (`AttachInnerWebContents`) is removable only after MPArch GuestView ships, which is off by default; no date | MEASURED + SOURCED |
| PR's breaking changes are "for 46.0" | PR body | **Stale** – 46 is in beta without it | MEASURED |
| #56288 open | upstream report § 6 | **Stale** – closed 2026-12-17 by #56291 | MEASURED |
| `main` on Chromium 162.0.8220.0 | upstream report § 1 | **Stale** – 162.0.8224.0 in Electron `main` DEPS today | MEASURED |
| Port base 46 = Chromium 160.0.8195.20 | PORT-REPORT § 3 | **Stale** – `46-x-y` now pins 160.0.8195.45; the later port-check on `f540ec4137` (which already contains backport #56378) passed per PORT-REPORT; a re-run on today's tip `9001cc02c6` is needed | MEASURED (git compare) |
| "If #56291 is backported to 46-x-y, the same resolver handles it" | PORT-REPORT update | **Now real** – backport #56378 merged 2026-12-17 21:43 UTC; port-check on `f540ec4137` (contains it) recorded PASS. Not re-run by me (read-only) | MEASURED (compare `3f87d8f80a...f540ec4137` = ahead) |
| "Electron targets Chromium even-number versions" | Electron's own electron-timelines.md | **Stale upstream doc** – lines now step by 4 milestones (152, 156, 160, 164), after Chromium's 2-week schedule | SOURCED schedule; INFERRED reason |
| Chromium defects 1 and 2 still present | upstream report § 2 | **Holds** on 162.0.8227.0 | MEASURED |
| No Electron roadmap/blog mention | upstream report § 1 | **Holds** | SOURCED (search) |
| PR test artifacts expire 2026-12-23 20:38 UTC | upstream report § 1 | **Holds**, not yet expired | MEASURED |

## 7. Does anything change the exit condition (ADR 0014 decision 19)?

Decision 19 today: return to stock Electron "when it ships Surface Embed (a stable line with `<webview>` on Surface Embed) **and** Erfana's patches are no longer needed".

Three problems, all from facts above:

1. **The "patches no longer needed" half may never become true.** Decision 15 sends nothing upstream. The patches are:
   - fix 1 (CSS transform size) and fix 2 (focus) – Chromium bugs, still present (MEASURED); upstream has no report from us, so a fix depends on Chromium finding them alone. INFERRED.
   - fix 3 (guest lifetime on reload) – inside #54314's own code; upstream may or may not fix it when the PR is finished. INFERRED.
   - fix 4 (`Overlay.setPersistentOutline` CDP) – Erfana-only by design (decision 2, 8); upstream will never ship it. INFERRED.
   - touch-emulation patch (added in PORT-REPORT update) – also local. MEASURED (PORT-REPORT).
   So the exit needs a rule for each patch: "fixed upstream **or** its loss accepted with a measured fallback" (for fix 4: the in-page mark, as decision 8 already allows). Otherwise the build never ends. INFERRED.
2. **Upstream may ship a different shape.** Facts: no Electron owner has reviewed #54314; Electron still fixes the old path; #55248 asks for a different API; Chromium says Surface Embed is not a drop-in GuestView replacement. If stock Electron ships Surface Embed under a new API, or keeps `<webview>` on MPArch GuestView, the condition "a stable line with `<webview>` on Surface Embed" never matches, and "stock can replace the build at any time" (decision 2) is false for that shape. The exit should be judged on outcome ("a stock Electron line where the measured checks of ADR 0014's table pass"), not on mechanism. INFERRED.
3. **Interim exit to stock without Surface Embed.** If upstream drops the idea, decision 19 has no end. Add a review date: e.g. if by Electron 50 stable (~2027-08-17, INFERRED) upstream has no merged Surface Embed path, the owner re-decides. INFERRED.

Nothing found upstream makes the exit **sooner**: no merge, no milestone, no review. MEASURED.

## 8. Effect on other ADR 0014 decisions (my area only)

| # | Decision | Verdict | Why |
|---|---|---|---|
| 1 | Target engine: Surface Embed only | holds | Chromium side is shipped and on by default (MEASURED); upstream status does not block an own build |
| 2 | Own Electron build; stock can replace it at any time | holds-with-change | "Any time" assumes upstream ships #54314's shape. No review yet; shape may change (§ 7.2) |
| 3 | Always able to move to the newest Electron/Chromium; weekly canary | holds-with-change | Proven needed: #56291/#56378 broke the port within a day; the canary on `main` and the shipping branch should also watch `kGuestViewMPArch`, GuestContents removal and #54314 activity |
| 4 | Base line 46, then every second line | holds | 46 lacks Surface Embed and will not get it (INFERRED); 46 stable is 2027-01-05†, EOL 2027-06-22†, so the 48 port is due before late June 2027 |
| 15 | No upstream contributions | holds-with-change (owner call) | Upstream timing does not depend on us, but with no contributions fixes 1–3 likely stay ours, which keeps decision 19 from firing (§ 7.1) |
| 19 | Exit | holds-with-change | Needs per-patch "fixed or accepted" rule, outcome-based trigger, and a review date (§ 7) |

## 9. Sources

- Electron PR #54314 – https://github.com/electron/electron/pull/54314 (queried 2026-12-19 with `gh pr view`, `gh pr checks`, events, reactions)
- Electron PRs #56291, #56378, #54586, #54096, #53740, #55388; issues #55248, #56164, #56288, #56329, #53819 – https://github.com/electron/electron
- Electron schedule – https://releases.electronjs.org/schedule
- Electron timelines and versioning – https://github.com/electron/electron/blob/main/docs/tutorial/electron-timelines.md, https://github.com/electron/electron/blob/main/docs/tutorial/electron-versioning.md
- Electron breaking changes – https://github.com/electron/electron/blob/main/docs/breaking-changes.md ; webview docs – https://github.com/electron/electron/blob/main/docs/api/webview-tag.md
- Chromium embedder-dev "PSA: Surface Embed is here" (2026-09-24) – https://groups.google.com/a/chromium.org/g/embedder-dev/c/5xwSCnPCTmg ; group list – https://groups.google.com/a/chromium.org/g/embedder-dev
- Chromium surface_embed docs – https://chromium.googlesource.com/chromium/src/+/main/components/surface_embed/ (README.md, USER_GUIDE.md, guest_view_vs_surface_embed.md)
- Chromium mirror files read on main (2026-12-19): `components/surface_embed/common/features.cc`, `components/surface_embed/OWNERS`, `components/surface_embed/browser/surface_embed_host.cc`, `components/surface_embed/renderer/surface_embed_web_plugin.cc`, `content/public/browser/web_contents.h`, `content/public/common/content_features.cc`, `chrome/common/chrome_features.cc`, `chrome/VERSION`, `components/guest_contents/README.md` – https://github.com/chromium/chromium

## Challenge review

**Reviewer:** adversarial re-check, 2026-12-19. Read-only `gh` and web queries. Each verdict says what I ran.

### Verdicts on the key claims

| # | Claim | Verdict | Evidence (MEASURED unless marked) |
|---|---|---|---|
| 1 | #54314 open, draft, `semver/major`, no milestone, 0 reviews, CONFLICTING, updated 2026-09-24 20:55; only labeled/assigned events | **Confirmed** | `gh pr view 54314 --json ...`: `isDraft:true`, `mergeable:CONFLICTING`, `reviews:[]`, `milestone:null`, `updatedAt 2026-09-24T20:55:50Z`; events API returns only `labeled`, `assigned`. No requested reviewers either (`pulls/54314/requested_reviewers` = empty). Head branch still at `d2ebbd30a5`. |
| 2 | No other Electron PR/issue on Surface Embed; no `47-x-y`; no webview entry in 47 breaking changes | **Confirmed** | `gh search prs/issues "surface embed"`, `"SurfaceEmbed"`, `"surface_embed"`: only #54314 (+ 2019 roll PR). Release branches end at `46-x-y`. `docs/breaking-changes.md` 47.0 headings: BrowserView removal, console-message, useSystemPicker, storage-access, paste, preconnect, window size cap – none on `<webview>` (one line says webview `console-message` is unchanged). |
| 3 | #56291 (main) and backport #56378 (46-x-y) merged 2026-12-17; #56288 closed | **Confirmed** | merged 17:12:55Z and 21:43:45Z; #56288 closed 17:12:56Z, `completed`. |
| 4 | 46-x-y has `web_view_guest_delegate.cc`, Chromium 160.0.8195.45; main 162.0.8224.0 | **Confirmed** | DEPS on both refs; file exists on both, `AttachInnerWebContents` at line 50 on both. Minor: § 2 cites the file with `?ref=main` as proof for 46 – I checked `?ref=46-x-y` too, same result. |
| 5 | `kSurfaceEmbed` on by default; `kWebium`, `kAgentsPermissionElement` off | **Confirmed** | `features.cc:13`, `chrome_features.cc:128, 2012`. Also: neither `GuestViewMPArch` nor `SurfaceEmbed` appears in `testing/variations/fieldtrial_testing_config.json` (only `WebiumMetricsMapping`), so no field-trial config enables them in that file. |
| 6 | `AttachInnerWebContents` removable **only** once `kGuestViewMPArch` ships; flag off | **Weak (wording)** | Line numbers and flag state confirmed (`web_contents.h:1145-1147`, `content_features.cc:503`). But the comment states a *sufficient* condition ("Once ... ships, ... will be removable"), not "only". And it cuts the other way too: `gh search code "AttachInnerWebContents("` on the mirror shows one non-test production caller in Chromium – `components/guest_view/browser/guest_view_base.cc`. So when MPArch GuestView ships, Electron becomes the last user, and removal is then likely. The flag is a real forcing function with no date, not a weak one. INFERRED from MEASURED caller list (code-search index may lag). |
| 7 | GuestContents deprecated, removal "early 2027"; not a drop-in GuestView replacement; no newer post | **Confirmed** (SOURCED) | WebFetch of the thread: "GuestContents is deprecated", "We expect to remove GuestContents in early 2027", "Surface Embed is NOT a drop-in replacement for GuestView"; posted by a Surface Embed owner, 2026-09-24; no replies shown. "No newer post" rests on a list read, not a full search – keep it as SOURCED-weak. |
| 8 | `components/guest_contents` not removed | **Confirmed** | latest commits 2026-09-11, 2026-08-08; mirror head `8fed2e2484` 2026-12-19 13:52Z. |
| 9 | Defect 1 and defect 2 code still on main | **Confirmed** | `surface_embed_web_plugin.cc:404-405` and `surface_embed_host.cc:275` text matches. Note: the code being present is MEASURED; that it still *misbehaves* is INFERRED (no build run today). |
| 10 | Schedule dates | **Confirmed** (SOURCED) | releases.electronjs.org/schedule embedded data: 46 stable 2027-01-05†, EOL 2027-06-22†; 47 alpha 2027-01-07†, stable 2027-03-02†, EOL 2027-08-17†, M164; 45 EOL 2027-04-27†. |
| 11 | Earliest stock is 48 (~2027-04-27), more likely 49/50+ | **Weak** | Correctly tagged INFERRED. The date pattern holds on the page (42 EOL = 45 stable, 43 EOL = 46 stable, 44 EOL = 47 stable). But "more likely 49/50" and the 40–55 % / 65–75 % figures rest only on 12 weeks of inactivity; there is no upstream signal either way. Present it as a guess, not a forecast. |
| 12 | Run 36056188399 artifacts available, expire 2026-12-23 20:38 UTC | **Confirmed, but incomplete** | 53 artifacts, all `expired:false`, `expires_at 2026-12-23T20:38:05Z`, includes win/mac/linux. **But** this run is for the PR's 2nd commit `63a2ffc756`, not the head `d2ebbd30a5`, and its conclusion is `failure` (lint failed; Linux, ASan, UBSan, arm64 and macOS test shards failed; Windows tests cancelled). See missed item 1. |

### Refuted

- **§ 2 table, CI row: "2 fail, 6 pass, 1 pending, 7 skipped in `gh pr checks`".** Today `gh pr checks 54314 -R electron/electron` gives **15 fail, 21 pass, 2 pending, 18 skipping**. Failing checks include `apply-patches`, `lint`, every `build` job (linux-x64, linux-arm64, asan, ubsan, macos-x64, macos-arm64), both `gn-check`s and Windows test shards. MEASURED.

### Missed

1. **The PR head never built.** On `d2ebbd30a5` the `Apply Patches` and `Build` runs (36058161993, 36058162552) both concluded `failure`; macOS builds failed in 7–8 s. The only usable test builds come from the earlier commit `63a2ffc756` (run 36056188399), and that run's tests failed too. PORT-REPORT pins the port to the head `d2ebbd30a`. So the code that was ported is not the code in the downloadable test builds, and no CI build of the head exists. The macOS/Linux test reports ran builds from commit 2 (Linux report: `46.0.0-nightly.20260924`, Chromium 155.0.8046.0). MEASURED (`gh api actions/runs?head_sha=...`).
2. **`kSurfaceEmbed` default-on started at M156** – the PR's first commit says it "is force-enabled (off by default before Chromium 156)". So Electron 45 (M156) and 46 (M160) carry it on by default, Electron 44 (M152) does not, and the PR test builds (M155) only had it because the PR forced it. Worth stating; the report's "on by default" is true for main only. SOURCED (commit `18db47f22a` message); M-mapping from the schedule.
3. **Electron becomes the last production caller of `AttachInnerWebContents` once MPArch GuestView ships** (see claim 6). This is the real watch item, more than GuestContents removal. The report does list "`kGuestViewMPArch` default-on" on its watch list, which is right, but § 1 calls the forcing function "weaker" – it is undated, not weaker.
4. **No measure of MPArch GuestView progress.** The report gives the flag state but not whether work on crbug 40202416 is active (commit rate, recent CLs). `gh search commits` returned nothing for `GuestViewMPArch` on the mirror, so this stays unmeasured; a Gerrit query would be needed.
5. **No requested reviewers on #54314** (`requested_reviewers` empty) – a further sign nobody owns the review. MEASURED.
6. **The artifact deadline is a decision point**: 2026-12-23 is four days away. If the team wants a reference binary of the upstream spike (for A/B against Erfana's own build), downloading must happen before then. The report states the date but not the consequence.

### Overall

The report is accurate on facts that matter: 11 of 12 key claims hold against primary sources. One table row (CI counts) is wrong. One wording ("only once ... ships", "weaker") overstates. The timing forecast is honestly tagged INFERRED but its percentages have no evidential basis beyond inactivity.
