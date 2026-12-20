# The patch series – size, risk, fragility, proof, gaps

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo.

**Date:** 2026-12-19 · **Area:** the patch series behind Erfana's own Electron (Surface Embed `<webview>` on Electron 46) · **Mode:** read only. Nothing was built, fetched into a clone, committed or posted. GitHub was read through `gh` (read calls only).

Tags: **MEASURED** = I ran a command or read a file or log, and name it. **SOURCED** = a public page, with its URL. **INFERRED** = my reasoning, not checked.

Paths (relative to the Erfana clone): `PORT` = `.local/electron-port`, `BK` = `.local/erfana-electron-backup`, `FIX` = `BK/surface-embed-pr54314/fixes`.

## 1. Bottom line

- **The series is bigger and better-proven than the port report says.** There are now **4** carried Chromium patches (not 3) and **2** Erfana Electron-side fixes (3 and 6), on top of 2 PR commits. That is 8 commits on the 46 branch. MEASURED (`git log bab941f47f..erfana/46-x-y` in `PORT/electron`; `BK/series/chromium/order.txt`).
- **It has been compiled and published on all three targets.** `v46.0.0-beta.5-erfana.1` was built on macOS arm64, Windows x64 and Linux x64, passed Electron's `<webview>` spec subset, and is a public pre-release on `qodeca/erfana-electron`. The port report's opening line "Nothing was compiled" is stale. MEASURED (`BK/build/reports/*.md`; `gh release view v46.0.0-beta.5-erfana.1 -R qodeca/erfana-electron`: pre-release, published 2026-12-18T06:41:13Z, 19 assets).
- **"Compiled" is not "proven".** Only fix 3 and fix 6 have a test in the build's test gate. Fixes 1, 2, 4 and 5 were measured only on the older Chromium 155 test build, and the Chromium unit and browser tests of fixes 4 and 5 have **never been run anywhere**. MEASURED (`FIX/4-select-outline-layer/README.md` § 13; `FIX/5-touch-emulation-scope/README.md` § 9.4; `BK/build/BUILD.md` G1 row).
- **The most fragile piece is the outline patch (fix 4).** It is 1,289 lines in 9 files – about 70 % of all Chromium lines we carry – and it already needed one hunk rewrite between Chromium 155 and 160. MEASURED (`git apply --numstat`; `PORT-REPORT.md` § 3).
- **The released build is already behind.** It sits on `v46.0.0-beta.5` (Chromium 160.0.8195.20). Upstream `46-x-y` has since moved to Chromium 160.0.8195.45 and taken a backport (#56378) that conflicts with the PR. The canary resolves that backport by script. MEASURED (`git show f540ec4137:DEPS`; `gh api …/compare/bab941f47f…9001cc02c6`; `PORT/scratch/port-check-f540ec4137.log`).
- **The upstream PR has not moved.** #54314 is still a draft, `CONFLICTING`, no review, last updated 2026-09-24, head `d2ebbd30a5`. MEASURED (`gh pr view 54314 -R electron/electron`; `git ls-remote origin refs/pull/54314/head`).

## 2. What is in the series today

Electron 46 branch `erfana/46-x-y` (tip `a7248f7215`, base `bab941f47f` = `v46.0.0-beta.5`). MEASURED (`git branch -v`, `git log`).

| # | Commit on the 46 branch | Kind | Where the code lives |
|---|---|---|---|
| 1 | refactor: host `<webview>` guests through Surface Embed (PR commit 1, `18db47f22a`) | Upstream draft, ported | Electron `lib/`, `shell/`, `BUILD.gn`, `typings/` |
| 2 | chore: gn format (PR commit 3, `d2ebbd30a5`) | Upstream draft | `BUILD.gn` |
| 3 | fix: destroy `<webview>` guests when their embedder document is replaced (fix 3) | Erfana, Electron-side | `lib/browser/guest-view-manager.ts`, `electron_api_web_contents.cc`, spec, typings |
| 4 | fix: make the `<webview>` element fullscreen when its guest goes fullscreen (fix 6) | Erfana, Electron-side | `web_contents.cc`, `web-view-events.ts`, `web-view-impl.ts` |
| 5 | fix: size a Surface Embed child to the untransformed embed box (fix 1) | Erfana, Chromium patch | Blink plugin container + `components/surface_embed` |
| 6 | fix: return focus to the parent when the Surface Embed element blurs (fix 2) | Erfana, Chromium patch | `components/surface_embed` + `content/` connector |
| 7 | feat: add `Overlay.setPersistentOutline` for the Select outline (fix 4) | Erfana, Chromium patch | Blink inspector + DevTools protocol |
| 8 | fix: keep touch emulation inside the embedded Surface Embed WebContents (fix 5) | Erfana, Chromium patch | `content/browser` input + DevTools emulation |

Left out on purpose: PR commit 2 (docs) and the PR's own Chromium patch `tolerate_a_stale_content_id…` (Chromium 160 and 162 already return early in `AttachConnector`; `chromium-check.sh` verifies this on every run). MEASURED (`tools/port.sh` lines `PR_MAIN`/`PR_GNFMT` and the `tolerate` drop; `port-check-f540ec4137.log`: `DROPPED|already in Chromium 160.0.8195.45`).

**Correction to the task framing:** the task names "the 3 Chromium patches". There are 4. Fix 5 (touch emulation) joined on 2026-12-17. MEASURED (`order.txt`; `PORT-REPORT.md` § 8).

## 3. Size

Line counts are `git apply --numstat` on each series file (run from an empty folder). MEASURED.

| Piece | Files | Added | Removed | Of which tests | Notes |
|---|---|---|---|---|---|
| PR commit 1 (as written, on Chromium 155 base) | 18 | 199 | 348 | 0 | Net code removal: deletes `web_view_guest_delegate.*` (219 lines). Includes the 27-line `tolerate` patch we drop |
| PR commit 3 (gn format) | 1 | 1 | 1 | 0 | |
| Fix 3 – guest lifetime | 4 | 101 | 0 | 40 (`spec/webview.spec.ts`) | Adds an internal event `-frame-document-replaced` |
| Fix 6 – fullscreen mirror | 3 | 21 | 4 | 0 | Adds an internal event `-will-enter-html-full-screen` |
| Fix 1 – transform size | 4 | 30 | 2 | 0 | Adds one method to Blink's public `WebPluginContainer` |
| Fix 2 – focus hand-back | 4 | 46 | 10 | 0 | Replaces `TODO(crbug.com/508638062)` |
| Fix 4 – persistent outline | 9 (5 new) | 1,289 | 0 | 505 (unit test 361, protocol test 103+41) | Product code 775 lines, of which 79 are protocol text (`Overlay.pdl`) |
| Fix 5 – touch emulation scope | 5 | 261 | 7 | 108 (browser test) | Touches `render_widget_host_impl.cc` (+2 −2) |
| **Whole 46 branch vs. base** | 23 | 2,375 | 349 | – | `git diff --stat bab941f47f erfana/46-x-y`; patch files count with their mail headers |

Carried Chromium product code (excluding tests): about **1,240 lines**, of which fix 4 is about **775** (63 %). INFERRED arithmetic from the table (30+46+775+153 product lines of fix 5 = 261−108).

## 4. Rebase fragility, patch by patch

"Hunks at shifted lines" = the context matched, only at other line numbers. Counts are from the newest canary logs. MEASURED (`PORT/scratch/port-check-f540ec4137.log` for 46-x-y on Chromium 160.0.8195.45; `port-check-a433d84d42.log` for main on Chromium 162.0.8222.0).

| Piece | 160 (46-x-y) | 162 (main) | History | Fragility | Why |
|---|---|---|---|---|---|
| PR commit 1 | 2 conflicts + 1 silent bad merge, scripted (`resolve_wc.py`); plus #56291/#56378 resolved by `resolve_56291.py` | Same | Needed 2 new resolvers in 2 days | **High** | 18 files in Electron's busiest code (`electron_api_web_contents.cc`, the method table rewritten upstream to `SetMethod<&X>`); Electron keeps changing old-`<webview>` code (#56291 landed on main and was backported to 46 within a day). MEASURED (`PORT-REPORT.md` § 4 and night update) |
| Fix 3 | Applies | Applies | One spec syntax fix, one typings fix after the first release build failed TS2769 | Medium | Lives in `guest-view-manager.ts` and `web_contents.cc`, the same hot files as PR commit 1. INFERRED |
| Fix 6 | Applies | Applies | New on 2026-12-18 | Medium | Edits `UpdateHtmlApiFullscreen` in `web_contents.cc`; upstream main is now touching `webview_fullscreen.patch` (see § 7). INFERRED |
| Fix 1 | 1 hunk shifted | 1 hunk shifted | Unchanged since 155 | **Low** | Small; Surface Embed plugin code is new and owned by one team. INFERRED |
| Fix 2 | 4 hunks shifted | 4 hunks shifted | Unchanged since 155 | Low–medium | Replaces a live TODO; if upstream fixes crbug 508638062 the patch conflicts – that is the good outcome (drop it). INFERRED |
| Fix 4 | 7 hunks shifted | 10 hunks shifted | **Failed on 160 and 162**, `build.gni` hunk rewritten with 1-line context; one test-file compile fix | **Highest** | Largest; touches the sorted `build.gni` lists, `Overlay.pdl` and `inspector_overlay_agent.*`. Re-exporting with Electron's tooling restores 3-line context and more breakage (PORT-REPORT § 3). MEASURED + INFERRED |
| Fix 5 | 2 hunks shifted | 7 hunks shifted | Re-made once after the build found 2 defects | **Medium–high** | Hooks `render_widget_host_impl.cc`, which **3 upstream Electron patches also touch** (`disable_hidden.patch`, `refactor_expose_cursor_changes_to_the_webcontentsobserver.patch`, `fix_plumb_the_requesting_frame_through_pointer_lock_requests.patch`). 7 shifted hunks on 162 shows drift. MEASURED (log `INFO|electron-patch-on-same-files`) |

**Stale claim found:** PORT-REPORT § 3 says "No existing Electron patch touches the same Chromium files on either target". Since fix 5 added `render_widget_host_impl.cc`, three Electron patches do. The check handles it correctly (it applies them first), so this is a documentation error, not a build risk. MEASURED (log above).

## 5. What is proven, and on what

| Piece | Compiles on 160 (3 OS) | Behaviour measured | Its own tests run | Measured on 160? |
|---|---|---|---|---|
| PR commit 1 | Yes | Electron `webview.spec.ts` and 4 more spec files pass (mac 966 passed; Win 958 passed, 1 env failure; Linux 970 passed, 2 host-font/USB failures) | PR ships no new spec; its own note says 119/122 locally on 155 | Yes (G1) |
| Fix 3 | Yes | 4 of 4 old guests destroyed on reload (155) | Its 2 specs are in `webview.spec.ts`, run in G1 on all 3 OS | Yes |
| Fix 6 | Yes | Element fullscreen at first check (~55 ms) vs never | `webview.spec.ts:664` 6 repeats pass, macOS | macOS only; Linux/Windows variant "inferred, not run" (PORT-REPORT § fix 6) |
| Fix 1 | Yes | Page stays 800 px under `scale()` (155) | None | **No** |
| Fix 2 | Yes | 4 of 4 focus-return paths work (155, locked screen) | None. The gate attack suite (F1/F2 failures) ran on an **unpatched** build and was not re-run | **No** |
| Fix 4 | Yes (release build) | Outline off in 0 of 2,218 `capturePage` frames (155); real-screen capture **pending** | 13 unit tests + 1 protocol test: compiled on 155, **never run** | **No** |
| Fix 5 | Yes | Host stays mouse, page becomes touch, all 4 presets (155); **one DCHECK race open** (2 of 5 runs) | Browser test compiled on 155, **never run**, and does not cover the 2 later defects | **No** |

Sources: MEASURED from `BK/build/reports/{macos-arm64,windows-x64,linux-x64}-v46.0.0-beta.5-erfana.1.md`; `FIX/4-select-outline-layer/README.md` § 12–13; `FIX/5-touch-emulation-scope/README.md` § 9; `.local/browser-tab-direction/surface-embed-fixes.md` § 1; `surface-embed-gate-attack-tests.md` header ("unpatched (Erfana's two Chromium fixes are not in it)"); PR commit message via `gh pr view 54314`.

**Stale claim found:** PORT-REPORT § 5 says the 775-line outline patch "has never been compiled on any version". It was compiled on 155 (2026-12-17 evening) and inside all three 160 release builds (2026-12-18). MEASURED (same sources).

**Decision 8 claim checked:** ADR 0014 says the outline, the hover outline **and** the "…" bubble "all stay glued while scrolling (0-frame lag)". The measurement drew one outline per scenario; the measuring tool has no bubble code (`grep -i bubble measure/*.js measure/*.sh` → no match), and the fix 4 README leaves "paint the bubble in Chromium or keep it host-drawn" as an open owner question (§ 11.1) and notes the painted bubble is clipped at a scroll area's edge (§ 5). So: outline glued = MEASURED on 155 (in-app captures only); hover outline and bubble glued = **INFERRED**. Under decision 18 (evidence standard) that part of decision 8 is not yet met.

## 6. Known gaps

### 6.1 The PR's test gap

- `spec/api-web-contents-view.spec.ts` and `spec/cpp-heap.spec.ts` still call `attachToIframe`, which the PR removes. The canary warns on every run. MEASURED (`port-check-*.log`: `STEP|stale-specs|WARN`).
- The build's test gate (G1) runs only five spec files, so these two never run and never fail. BUILD.md lists them as "always fail". MEASURED (`BK/build/BUILD.md` lines 169 and 179).
- The PR adds no spec for anything Surface-Embed-specific (transforms, focus, nested embeds, touch, outline). Its commit message reports only existing suites (119/122 `webview.spec.ts`, 55/55 others). MEASURED (`gh pr view 54314 --json commits`).
- Consequence: Electron's full suite is never green on our build, which hides any new failure in those files. INFERRED.
- **Fix:** a ninth, tiny Erfana commit that rewrites or removes the two `attachToIframe` tests (a few lines). Then G1 can grow to the full suite. INFERRED (size).

### 6.2 Tests our own fixes lack at the Electron level

Fixes 1, 2 and 5 have no Electron spec, and fix 4 has no Electron-level test. Each is a candidate for one small spec in `spec/webview.spec.ts`, so G1 proves them on every build and every OS:

| Fix | Spec to add (INFERRED design) |
|---|---|
| 1 | `<webview>` under `transform: scale(0.5)` keeps the guest's `innerWidth` |
| 2 | Host `input.focus()` after a click in the guest: keys reach the host |
| 5 | Guest in touch emulation: a host button gets `mousedown`, the guest gets `touchstart` |
| 4 | CDP `Overlay.setPersistentOutline` exists and the guest DOM is unchanged |

Chromium's own tests for fixes 4 and 5 need `blink_unittests` / `content_browsertests` builds (about 3,300–3,500 extra build steps each on the dev Mac). MEASURED (`ninja -n` counts quoted in the two READMEs).

### 6.3 The canary does not compile or type-check

`port-check.sh` only checks that patches **apply** and that API names **exist** (string search). It missed the TS2769 type error that stopped all three first release builds. The fix was found by the build, then fixed by hand. MEASURED (PORT-REPORT "late night" update; `tools/port.sh` has no type-check step). **Fix:** add `node build/bundle/typecheck.mjs --project tsconfig.electron.json` (already proven to work outside a full checkout, PORT-REPORT same section) to the canary. A weekly Chromium compile is the only way to catch C++ breakage early; the owner's machines would carry it. INFERRED.

### 6.4 Missing pieces the research itself names

| Gap | Status | Source |
|---|---|---|
| `inert` on the host is not passed to the guest (`TODO(crbug.com/493315755)`, `surface_embed_connector_impl.h`) – a modal does not stop keys to a focused page | No patch; app-side key guard proposed instead | MEASURED (`surface-embed-security-a11y-ime.md` line 61, T7) |
| A page token can be attached by another window ("A10") | Closed in Erfana's gate, not in the engine | MEASURED (`surface-embed-gate-attack-tests.md` summary) |
| Chromium 162 adds a guest filter and `validate_renderer_messages` to `SurfaceEmbedHost::Create` | Not used by the port | MEASURED (PORT-REPORT § 5.3) |
| Fix 5 DCHECK race (scrollbar theme) | Open; test builds only | MEASURED (fix 5 README § 9.3) |
| Old-`<webview>` Electron patches now maybe dead (`webview_fullscreen.patch`, `chore_patch_out_partition_attribute_dcheck_for_webviews.patch`, `fix_on-screen-keyboard_hides_on_input_blur_in_webview.patch`) | Not removed | MEASURED (names in `patches/chromium/.patches`); "dead" is INFERRED |

On the last row: removing upstream Electron patches would **grow** our delta against Electron and add conflicts. Leave them unless one breaks. INFERRED.

On the 162 options: Electron 47 is on Chromium 164 (SOURCED, https://releases.electronjs.org/schedule), so it will carry the filter argument. Wiring it in (a few lines in `electron_browser_client.cc`, an Electron-side change) would move the A10 protection into the engine. Worth a decision when the series moves past 46. INFERRED.

### 6.5 Upstream drift right now

| Line | Change since the last canary run | Effect |
|---|---|---|
| `46-x-y` | 2 more commits (mouse forwarding #56396, Node 26.15.1 bump #56400), none in series files | Canary should still pass. INFERRED |
| `46-x-y` vs. what we released | Chromium 160.0.8195.20 → .45; #56378 backport (conflicts with the PR, resolved by script) | Our release is behind its own line. MEASURED (`git show …:DEPS`; compare API) |
| `main` | 3 commits, a Chromium roll (DEPS) and changes to `webview_fullscreen.patch`, `web_contents.patch`, `chore_patch_out_partition_attribute_dcheck_for_webviews.patch`, `fix_on-screen-keyboard_hides_on_input_blur_in_webview.patch` | Upstream is reworking old-`<webview>` patches; watch fix 6 and PR commit 1. Not run. MEASURED (`gh api repos/electron/electron/compare/a433d84d42…c2fa0af34a`) |
| Tags | `v46.0.0-beta.6` exists (Chromium .45 bump, before #56378). Stable 46.0.0 is due **Jan 5, 2027 (tentative)**, end of life **Jun 22, 2027 (tentative)** | SOURCED (https://releases.electronjs.org/schedule); MEASURED (`git ls-remote --tags origin 'v46*'`) |

### 6.6 Smaller stale or wrong statements in PORT-REPORT.md

| Statement | Now |
|---|---|
| "Nothing was compiled" (header) | Built on 3 OS, released as a pre-release |
| "6 commits", "3 Chromium patches" (§ 1–2) | 8 commits, 4 Chromium patches (the report's own addendum says so) |
| Main = Chromium 162.0.8220.0 | 162.0.8222.0 at `a433d84d42` (MEASURED, log) |
| 46-x-y "#56291 absent" | Backported as #56378 on 2026-12-17, inside `f540ec4137`; the later log shows the resolver ran (`#56291(outer-frame code dropped)`) |
| Tag `v46.0.0-beta.5-erfana.1` points at `a88bc456d` in the local clone | The public release of the same name was built from series `09065a6` (tree `d78af046`). Two different things share one name. MEASURED (`git tag`, build reports) |

The builds applied two in-place "hotfix" deltas rather than a fresh checkout. The mac report records the final tree (`d78af046`), which matches `tools/port.sh` output. The Linux and Windows reports give only commit ids (`6b423194`, `ba268fe5`). For the GPL source duty (decision 17) the published source should name the tree hash for every platform. MEASURED (reports); the duty point is INFERRED.

## 7. How to keep the set minimal

1. **Decide fix 4 with its cost in view.** It is about two thirds of the carried Chromium code and the most fragile. The no-patch alternative – "hide the outline while scrolling, show it at rest" – was researched and costed at 2–4 days (inferred there). MEASURED (`.local/select-outline-without-page-injection/report.md` § 1). The owner chose the patch (decision 8). Keep that choice but treat fix 4 as **optional**: if a refresh ever blocks a security update, drop it for that release and fall back to the in-page mark (decision 2 already provides the run-time fallback). INFERRED.
2. **Keep fixes 1, 2 and 5 drop-ready.** Each has an upstream trigger to drop it: fix 2 when crbug 508638062 is fixed; fix 1 and 5 when Surface Embed gets the same behaviour upstream. The canary should report "patch no longer needed" (like the `tolerate` check), not only "does not apply". INFERRED.
3. **Fix 6 can go when upstream mirrors fullscreen itself.** UPDATE.md already says so. MEASURED (`BK/build/UPDATE.md` § 2).
4. **Do not touch upstream Electron patches**, even dead ones (§ 6.4). INFERRED.
5. **Never re-export patch files with 3-line context** in sorted lists; keep 1-line hunks (already in UPDATE.md). MEASURED.
6. **Add the two test commits** (§ 6.1 and § 6.2). They grow the series by a few lines but make it safer to carry. INFERRED.
7. **The real way to shrink the set is upstream.** Fixes 1 and 2 say in their own headers "This should be upstreamed to Chromium". Decision 15 forbids that. With decision 15, the set only shrinks when upstream fixes the same bug by itself. MEASURED (patch headers); the effect is INFERRED. This is an owner question (§ 9).

## 8. Risk summary

| Risk | Likelihood | Impact | Note |
|---|---|---|---|
| PR commit 1 conflicts on each Electron update (old-`<webview>` code keeps changing) | High | A person must write a resolver; delays a security build | Happened twice in 2 days (MEASURED); 3-day limit of decision 6 is tight for that (INFERRED) |
| Fix 4 fails on a Chromium roll | High over a year | Outline falls back to in-page mark if dropped | Already failed once (MEASURED) |
| Fixes 1, 2, 4, 5 regress on 160 without anyone noticing | Medium | Wrong size, keys to wrong place (privacy), touch leak | No test runs them on 160 (MEASURED) |
| Upstream reshapes #54314 before merging | Medium | Our port diverges from what Electron ships; exit (decision 19) becomes a second migration | PR is a spike, untouched since 2026-09-24 (MEASURED); likelihood INFERRED |
| Chromium changes Surface Embed API | Medium | Port breaks at compile time; canary cannot see it (string checks only) | INFERRED |

## 9. Questions for the owner

1. Decision 15 vs. patch headers: fixes 1 and 2 say "should be upstreamed". Keep decision 15 (carry forever), or allow upstreaming these two small, generic bug fixes so they stop being ours to carry?
2. Should the release gate (G1) require the full Electron suite, with the two `attachToIframe` tests fixed in a ninth commit?
3. Must fixes 1, 2, 4 and 5 be re-measured on Chromium 160 (and their Chromium tests run once) before the first Erfana release on the build? Decision 18 suggests yes.
4. Decision 8 bubble: paint the "…" bubble in Chromium (unmeasured, clips at scroller edges) or keep it host-drawn for the first release?
5. When the series moves to Electron 47/48 (Chromium 164+), use Chromium's new guest filter and `validate_renderer_messages` – a small new Electron-side change, but an engine-level guard?

## Challenge review

**Reviewer:** adversarial pass, 2026-12-19, read only. I re-ran the report's own commands where I could. Tags as above: MEASURED (command or file named), SOURCED (URL), INFERRED.

### Verdict per key claim

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | 4 carried Chromium patches, 8 commits on `erfana/46-x-y` | **Confirmed** | `git log --oneline bab941f47f..erfana/46-x-y` lists 8 commits, tip `a7248f7215`; `order.txt` lists 4 patches. MEASURED |
| 2 | Compiled on 3 OS, published as pre-release `v46.0.0-beta.5-erfana.1` | **Confirmed, with two corrections** | `gh release view … --json isPrerelease,publishedAt,assets`: `true`, `2026-12-18T06:41:13Z`, target `09065a6`, **20** assets (the report says 19). The Linux report says `G1 spec subset: FAIL, accepted by the coordinator (2 failed, 970 passed)` – so "passed Electron's spec subset" is too strong for Linux; Windows is "PASS with 1 accepted failure". MEASURED |
| 3 | Line counts (fix 4 +1,289, fix 5 +261, fix 2 +46, fix 1 +30, fix 3 +101, fix 6 +21, PR commit 1 +199) | **Refuted (numbers)** | `git apply --numstat` gives fix 4 **+1,280** (9 files), fix 5 **+256/−7**, fix 2 **+42/−10**, fix 1 **+26/−2**, fix 3 **+97** (`erfana-fix-3-….diff`), fix 6 **+18/−4**, PR commit 1 **+181/−348** (`0001-….patch`). Branch commits agree (`git show --numstat b1c4721f73` +97; `f493810890` +18/−4; `f8100e6121` +153/−348 after the port). Every "added" figure in § 3 is exactly one line per file too high – it looks like `+++` file headers were counted. The report's own split (775 product + 505 test) sums to 1,280, not 1,289. MEASURED |
| 3a | "Carried Chromium product code about 1,240 lines, fix 4 about 63 %"; "fix 4 about 70 % of all Chromium lines" | **Refuted (arithmetic)** | The report's own sum 30+46+775+153 = **1,004**, not 1,240. With numstat: 26+42+775+148 = **991** product lines; fix 4 is **78 %** of that. Of all carried Chromium lines (1,604 added) fix 4 is **80 %**, not ~70 %. MEASURED (arithmetic on numstat) |
| 4 | Fix 4 failed on 160 and 162, `build.gni` hunk rewritten | **Confirmed** | PORT-REPORT § 3: "failed in 1 of 9 files, hunk rewritten" and the 1-line-context hunks shown. MEASURED |
| 5 | 3 Electron patches also edit `render_widget_host_impl.cc`; PORT-REPORT's "no Electron patch touches our files" is stale | **Confirmed** | Log lines `INFO|electron-patch-on-same-files|disable_hidden.patch`, `…refactor_expose_cursor_changes…`, `…fix_plumb_the_requesting_frame…` in both newest logs. Re-checked by scanning every `patches/chromium/*.patch` on `erfana/46-x-y` for `+++ b/<file>` of all four Erfana patches: only those 3 overlaps, all on fix 5; fixes 1, 2 and 4 overlap with no Electron patch. MEASURED |
| 6 | Unit, browser and protocol tests of fixes 4 and 5 compiled on 155, never run | **Confirmed, one nuance** | Fix 4 README § 12/13 ("compiled only, **not run**"; 3,486 steps), fix 5 README § 9.4 ("compiled, not run"; 3,278 steps). Nuance: fix 4's protocol test is a JavaScript web test (`overlay-persistent-outline.js`) – it is not compiled at all, only "not run". MEASURED |
| 7 | The bubble was not part of the outline lag measurement | **Confirmed, and wider** | `grep -ril bubble measure/` → no match (rc 1). Also `measure/main.js:118` sets a single outline with `outlineId: 'a'` – so the **hover** outline (a second, simultaneously set outline) was not measured either. ADR 0014 line 50 (origin/develop) claims all three are glued. MEASURED |
| 8 | #56291 backported as #56378 on 2026-12-17; 46-x-y moved to Chromium 160.0.8195.45 | **Confirmed** | `gh pr view 56378`: base `46-x-y`, body "Backport of #56291", merged `2026-12-17T21:43:45Z`. `git show f540ec4137:DEPS` → `160.0.8195.45`; `bab941f47f` → `160.0.8195.20`. Note: the Chromium bump is a separate commit (`e7a559aded`, #56371), not part of the backport. `v46.0.0-beta.6` peels to `e7a559aded`, and the backport is not its ancestor (`merge-base --is-ancestor` exit 1). MEASURED |
| 9 | PR #54314 open, draft, CONFLICTING, REVIEW_REQUIRED, updated 2026-09-24, head `d2ebbd30a5` | **Confirmed** | `gh pr view 54314 --json …` returns exactly that (head `d2ebbd30a541…`). MEASURED |
| 10 | Electron 46 stable 2027-01-05 (tentative), EOL 2027-06-22; Electron 47 on M164 | **Confirmed, with a caveat** | Schedule row: `46.0.0 | Oct 23, 2026 | Dec 7, 2026 | Jan 5, 2027† | Jun 22, 2027† | M160`; `47.0.0 | … | Mar 2, 2027† | Aug 17, 2027† | M164`. The page says prerelease Chromium versions are **estimates**, so "Electron 47 is on Chromium 164" (§ 6.4) is a forecast, not a fact. SOURCED (https://releases.electronjs.org/schedule) |
| 11 | `api-web-contents-view.spec.ts` and `cpp-heap.spec.ts` still call `attachToIframe`; outside G1 | **Confirmed** | `git grep attachToIframe erfana/46-x-y -- spec` → `api-web-contents-view.spec.ts:61`, `cpp-heap.spec.ts:1835,1885`; BUILD.md G1 row lists 5 spec files; "Known host-dependent G1 failures" table lists both as "Always". MEASURED |
| 12 | The canary does not type-check or compile; it missed the TS2769 that stopped the first three builds | **Weak (second half)** | No type-check or compile step in `tools/port.sh`, `tools/port-check.sh`, `tools/chromium-check.sh` (grep). MEASURED. But only the macOS report ("build 121 (failed: fix-3 typecheck)") and the Linux report ("stopped at TS2769") show the TS2769 stop. The Windows report's first build stopped at a **280-character path limit**, and it does not mention TS2769. So "stopped all three" rests on PORT-REPORT's statement, not on the Windows report |
| 13 | A weekly compile plus a type-check would catch C++ and TS breakage | **Weak** | Correctly tagged INFERRED, but § 6.3 states the conclusion as a fix. The type-check half is close to MEASURED (PORT-REPORT: the type-check reproduces TS2769 on the old branch and passes on the new one). The compile half is uncosted (a full build is 1–3 h per OS in the build reports' TIMINGS) and catches only compile breakage, not the behaviour of fixes 1, 2, 4 and 5, which no automated test runs on 160 |
| 14 | Removing upstream old-`<webview>` Electron patches would grow Erfana's delta | **Weak** | Tagged INFERRED; the logic holds (a removal is a carried revert). But the claim that the patches are "maybe dead" is unexamined: `webview_fullscreen.patch` ("also propagate fullscreen state for outer frame") edits the same fullscreen path fix 6 works around. Whether it still runs under Surface Embed, and whether it and fix 6 interact, is unknown. INFERRED |

### Other errors found in the report

- **§ 2 table uses the wrong hashes for PR commits.** `18db47f22a` and `d2ebbd30a5` are the PR's own commits on the Chromium 155 base (`git log pr54314`). On `erfana/46-x-y` they are `f8100e6121` and `8700784fb6`. MEASURED.
- **§ 6.6 last paragraph is wrong.** It says the Linux and Windows reports give only commit ids. Both record the final tree: Linux "tree b3e9e47e -> d78af046", Windows "tree b3e9e47e… -> d78af046de9c171558a0d9cdf2202bdc044b06fa". All three platforms name the same tree. MEASURED (grep in `BK/build/reports/`).

### Important points the report missed

- **The local branch is byte-identical to what was released.** `git rev-parse a7248f7215^{tree}` = `d78af046de9c…`, the tree all three build reports name. This is the strongest reproducibility fact available, and the report does not state it. The local tag of the same name (`a88bc456d`, tree `1372561c58…`) is an older commit whose subject is fix 4, so it lacks the later fix 3 typings, fix 5 rework and fix 6. Anyone who builds from the tag gets a different binary. MEASURED.
- **G1 is not a clean pass on any platform except macOS.** Linux is "FAIL, accepted" and Windows ran with `ALLOW_TEST_FAILURES=1`. Waivers are decided by hand, per build. A release policy for accepted failures is missing. MEASURED (build reports).
- **The released build is on a beta.** `v46.0.0-beta.5` is three tags behind stable, and `v46.0.0-beta.6` already exists. No Erfana build on any stable Electron 46 exists yet; the first one depends on the scripted #56378 resolver, which has never been compiled. MEASURED (`ls-remote`, logs); "never compiled" INFERRED from the build reports' base `bab941f47f`.
- **Fix 5 test coverage is thinner than "compiled, never run".** README § 9.4: the browser test "does not cover changes 1 and 2", and the browser test could not have compiled on any version before its fix (protected member). Shown in the report's § 5 table, but the risk table does not carry it. MEASURED.

### Counts

Confirmed: 8 (1, 4, 5, 6, 7, 8, 9, 11). Confirmed with a correction: 2 and 10 (counted as confirmed). Refuted: 3 and 3a (line counts, product-share arithmetic). Weak: 12, 13, 14.
