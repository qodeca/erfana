# ADR 0014 re-check – decision by decision (2026-12-19)

> **Note (2026-12-20):** Superseded where it differs from PLAN.md (owner decisions 2026-12-19/20). This file records the re-check as it was written; its recommendations and owner questions were answered in [owner-decisions.md](owner-decisions.md), and [PLAN.md](PLAN.md) applies them.

Input: ADR 0014 on `origin/develop` and the 12 research reports in `research/*.md` (each with a challenge review). Where a challenge refuted or weakened a report claim, this file uses the corrected fact. Tags: MEASURED (with source), SOURCED (with URL), INFERRED.

Bottom line: no decision is plainly wrong. 17 of 19 hold only with changes, and one (11) is unknown until a test runs. The biggest changes: (a) the first shipping line is probably not 46; (b) the security clock and the safety net are not built and cannot be met as written; (c) the exit (19) may never fire as worded; (d) the published build already breaks the ADR's own naming, licence and exact-source rules.

## Verdict table

| # | Decision (short) | Verdict |
|---|---|---|
| 1 | Target engine: Surface Embed only | holds with change |
| 2 | Own Electron build, patches in Electron's patch system, public API only | holds with change |
| 3 | Always able to move to newest; weekly canary on main | holds with change |
| 4 | Base line 46, then every second line | holds with change |
| 5 | Three build targets | holds (small change) |
| 6 | Security limits 3/7/14 days, stock fallback | holds with change |
| 7 | Safety net: native-view engine on stock Electron until exit | holds with change |
| 8 | Select marks painted by Chromium patch | holds with change |
| 9 | Ship when done, no shadow mode | holds with change |
| 10 | `<webview>` in main window behind strict attach gate | holds with change |
| 11 | Page-opened tabs load fresh | unknown |
| 12 | Today's engine not frozen | holds with change |
| 13 | Owner's three machines, hand-started builds, SHASUMS + minisign | holds with change |
| 14 | Codecs as stock; lawyer review | holds with change |
| 15 | No upstream contributions | holds with change (owner call) |
| 16 | HTML preview moves second | holds |
| 17 | Source is public | holds with change |
| 18 | Evidence standard | holds (not yet met) |
| 19 | Exit when stock ships Surface Embed and patches not needed | holds with change |

---

## 1. Target engine: Surface Embed only – holds with change

Evidence
- Only option that puts the page inside Erfana's screen and has a Chromium future (alternatives report). Chromium `kSurfaceEmbed` is on by default since M156; Electron 45 and 46 have it on, 44 does not (MEASURED, PR commit 18db47f22a message, `features.cc`).
- Measured experience on the probe app: 0 of 38 (macOS), 355 (Linux X11), 566 (Wayland) resize frames off (MEASURED, 2026-12-17 test reports).
- Erfana's own in-app spike: 3 of 24 resize steps 8 px off, because placement went through main (MEASURED, app-migration report). The ADR context table's 0-frame numbers are from the probe app, not Erfana.
- Not measured at all: Windows probe (G3), real screen readers, real Asian-language input (IME). Electron's own `webview.spec.ts` did run on our build on Windows x64 (129 passed) and Linux x64 (970 passed, 2 accepted failures), and every `<webview>` in our build is Surface Embed, so those were automated Surface Embed runs (MEASURED, build reports).
- Windows risk: the page container sits in the accessibility tree as `embeddedObject` with `restriction=disabled` (MEASURED in macOS/Linux dumps on Chromium 155); Chromium 160's Windows code maps that to "unavailable" (SOURCED in code). Real effect on NVDA/Narrator unknown; Chrome's PDF viewer is a shipping `<embed>`-with-content case that NVDA reads, so the risk may be lower than feared (INFERRED).

Recommended change
- Keep the target. Add: "the switch is gated per OS by measured screen-reader, IME and Windows stop rows" (a11y report § 6).

## 2. Own Electron build – holds with change

Evidence
- Structure matches what was built: 8 commits on 46 beta.5 – 2 from PR #54314, Erfana fixes 3 and 6 (Electron side), 4 Chromium patch files (fixes 1, 2, 4, 5) in `patches/chromium` + `.patches` (MEASURED, `tools/port.sh`, branch `erfana/46-x-y`).
- Fixes 3 and 6 add only internal events, no public API (MEASURED).
- "Stock can replace the build at any time" is weaker than written: PR #54314 is semver/major (removes `webview.contentWindow`, `attachToIframe`, `detachFromOuterFrame`; "display:none detaches" is listed as a breaking change in the PR body). Upstream may also ship a different design (#55248 floats a different API) (SOURCED, PR pages).
- Value choice, not forced by data: with user experience weighted 3x the ADR path wins by one point (23 vs 22); with equal weights staying on the native view or waiting wins (alternatives report – author's judgement scores, INFERRED).
- The build still presents itself as Electron: `CFBundleName` "Electron", bundle id `com.github.Electron`, version 46.0.0-beta.5, Electron icon (MEASURED Info.plist).

Recommended change
- Say "stock Electron can replace the build only through the native-view fallback (decision 7), or once upstream ships a compatible `<webview>`" – not "at any time".
- Record that a bad Windows, screen-reader or IME result reopens this decision.
- Rebrand the binary identity (name, bundle id, version suffix, icon) – see 14/17.

## 3. Always able to move to newest; weekly canary – holds with change

Evidence
- `port-check.sh` (no-compile, ~1 min) passed on `46-x-y` at f540ec4137 (contains the #56378 backport) and on `main` (Chromium 162.0.8222.0 in log a433d84d42; main now at 162.0.8224.0) after scripted resolvers `resolve_wc.py` and `resolve_56291.py` were added (MEASURED, PORT-REPORT and logs).
- The canary has already broken once on main (`port-check-5859457913.log`, conflict in `electron_api_web_contents_impl.cc`) and needed two new resolvers in two days (MEASURED).
- Not scheduled anywhere: 0 workflows, no cron on this Mac; Linux/Windows builders not checked (MEASURED/partial).
- Does not compile or type-check `lib/`; it missed TS2769, which stopped the first macOS and Linux release builds (MEASURED).
- Two drifting copies of the tools (`electron-port` vs backup) (MEASURED).
- The resolver for #56291/#56378 has never been compiled (MEASURED – no build on a 46 ref with the backport exists).
- Electron lines now jump 4 Chromium milestones each (45=M156, 46=M160, 47=M164 est.) (SOURCED releases.electronjs.org/schedule). A two-line hop spans ~8 milestones.

Recommended change
- Schedule the no-compile canary daily on a free GitHub-hosted runner on the public build repo; open an issue on failure.
- Add a `lib/` type-check step (reproduces TS2769) and a periodic compile canary on the Linux x64 machine, plus Erfana's browser isolation and smoke tests.
- Canary also watches: #54314 activity, `kGuestViewMPArch` default, GuestContents removal, `AttachInnerWebContents` callers.
- Keep one copy of the tools.
- Reword "on the newest": under every-second-line Erfana is one line behind for about half of each cycle; the promise is "able to move", not "on".

## 4. Base line 46, then every second line – holds with change

Evidence
- Electron 46 is still beta: newest v46.0.0-beta.6 (2026-12-17), Chromium 160.0.8195.45, Node 26.15.0; stable 2027-01-05, end of life 2027-06-22, both tentative (SOURCED releases.electronjs.org).
- Our build is beta.5, Chromium 160.0.8195.20 – already behind its own line (MEASURED).
- 47 stable 2027-03-02 (same day 44 ends); 48 = M168, stable ~2027-04-27, end ~2027-10-12 (INFERRED from Chromium schedule; the earlier "48 ≈ M166" is wrong).
- App work estimate 62–110 person-days (app-migration, INFERRED). First ship likely Apr–May 2027, when 46 has 5–13 weeks left (INFERRED).
- Hop window under every-second-line is a hard ~8 weeks (new line stable → old line end).

Recommended change
- Build and prove on 46 now. The first shipping release goes on the newest stable line on ship day (likely 48); the every-second-line rhythm starts from there.
- No beta Electron in a published Erfana release; rebuild on a stable tag.
- Remove "most likely a later line" wording; state the dates as tentative.

## 5. Three build targets – holds (small change)

Evidence
- All three built and published as v46.0.0-beta.5-erfana.1; all three checksum files verify (MEASURED).
- Linux proven on Fedora 45 only; the Ubuntu path in BUILD.md never ran (MEASURED).
- The Mac's Docker runner is arm64, so own-build Linux e2e cannot run there; x64 under QEMU crashed (MEASURED). Parallels Windows on the Mac is arm64 and does not stand in for Windows x64.

Recommended change
- Keep three targets. Note: own-build Linux e2e runs on GitHub x64 runners or the Linux machine only.

## 6. Security limits 3/7/14 days – holds with change

Evidence
- Electron does not mark security releases: 0 CVEs in 44/45 notes, some notes empty at publish, advisories lag 2–44 days (one, GHSA-jr5w, was named on release day) (MEASURED, releases.json + GHSA).
- About 1.6–2.4 Chromium-carrying stable releases a week per line (line 45: 16 of 20 in 58 days, one of them the 45.0.0 major) (MEASURED).
- Almost every Chrome update has a Critical or High fix, so the 14-day tier almost never applies. The right severity source for Electron's lines is Chrome Extended Stable posts plus Electron GHSA advisories, not desktop Stable posts (SOURCED).
- No watcher, no trigger, no newest-tag rule; Electron shipped 3 tags on 3 days (45.8.0–45.8.2) (MEASURED).
- Repeat-build time never measured. First full compile 2–3 h per machine; beta.5 with hotfixes took ~650 min on the Mac (MEASURED).
- Erfana today: ships 44.9.3, 17 releases behind 44.13.3; last release 42 days ago; spent ~5 months on end-of-life Electron 39 (MEASURED lockfiles, tags). Missing GHSA-296p-m29w-w257 (ASAR integrity bypass, fixed in 44.10.0) while `EnableEmbeddedAsarIntegrityValidation` is on (MEASURED `scripts/fuses.js`). Decision 6 is not met even on stock today.
- Dependabot has never opened an Electron bump PR; the npm block is at its 10-PR limit (MEASURED `gh pr list`; cause INFERRED).
- No auto-update in Erfana, so limits end at "published", not "installed" (MEASURED, `publish: null`).
- Spec 025-NFR-002 and `docs/build/electron-security-log.md` still say 14 days only.

Recommended change
- Clock starts on every stable release of our line; a newer tag of the same line closes older open clocks.
- Replace 7/14 tiers with one 7-day Erfana limit (severity rated automatically from Chrome Extended Stable posts + Electron GHSA).
- 3-day own build needs unattended starts and a stored G1 test baseline; otherwise relax it.
- 7 days means a fixed weekly release train while the browser ships.
- Update 025-NFR-002 wording ("notes list a backport or a CVE" cannot be judged).
- Immediately, separate from this plan: move Erfana to the newest 44.x.

## 7. Safety net – holds with change

Evidence
- None of it is built: no engine switch, no lock file, no install script, no two-engine CI, no drill record (MEASURED). `release.yml` has only a dry-run input, not a fallback switch.
- Today's engine runs on Electron 44 (end of life 2027-03-02, tentative). A fallback on an older line could open a Chromium-160 profile with an older Chromium; Chromium says older builds read newer data "to the extent possible", so the risk is lost site data, not a hard failure (SOURCED user_data_storage.md; Electron partitions not measured).
- Moving to stock 46 is blocked by app code: synchronous `safeStorage` calls removed in 46 are used in `src/main/utils/lockHmac.ts` (app-wide project locking) and `src/main/services/ApiKeyService.ts:216-218` (MEASURED, SOURCED breaking-changes 46.0). Also `utilityProcess` `kill()` no longer escalates to SIGKILL.
- Native modules (node-pty) need two ABIs during the move: Node 24/ABI 149 (44) and Node 26/ABI 154 (46).
- Security: the fallback must never enable `webviewTag` on stock Electron – the old `<webview>` plumbing was never gate-tested.
- Alternative proposed: use the same `<webview>` code on stock Electron as the fallback (one engine to test). Measured stock `<webview>`: 0 of 464 frames off on Linux X11, 17 of 39 on macOS. The "plumbing Chromium is retiring" argument is overstated: Electron's `<webview>` uses `AttachInnerWebContents`, not GuestContents (MEASURED code search).

Recommended change
- Word it as "stock Electron of the same or newer line than the last own build".
- Move Erfana and the fallback to stock 46 as its own task before 2027-03-02 (fix `safeStorage`, ABI rebuild, 45/46 breaking-change checklist).
- The switch is a build-capability check; forces `webviewTag` off on stock.
- Make "fallback built, in CI and drilled" a hard gate before the first new-engine release.

## 8. Select marks painted by Chromium – holds with change

Evidence
- Outline measured 0 of 1,103 frames off in a `<webview>` and 0 of 1,115 on a page loaded directly, but only on Chromium 155 / the patched nightly, from in-app captures; real-screen run pending; all lag evidence on a 30 Hz display (MEASURED).
- Hover outline and "…" bubble were never measured (`measure/main.js:118` sets one outline); bubble design still open (MEASURED).
- Fix 4 is +1,280 lines (numstat), about 78% of the 991 lines of carried Chromium product code (MEASURED, corrected). It already needed one hunk rewrite on a Chromium roll.
- Its 13 unit tests and the protocol test were never run (MEASURED).
- The patch does not depend on Surface Embed, so it is the patch most likely to keep Erfana on its own build after upstream ships (INFERRED).
- `Overlay.setPersistentOutline`, `clearPersistentOutlines`, `setPersistentOutlinesHidden` are not in `cdpAllowList.ts` (MEASURED).
- Painted marks are invisible to assistive tech; Select mode must keep its live region and keyboard path and pass the Windows forced-colours highlight (`pickAppSetup.ts:117`).

Recommended change
- Treat fix 4 as droppable: if it blocks a security update, ship without it on the in-page fallback.
- Remove the "hover outline and bubble glued" claim until measured; first release keeps the bubble host-drawn unless measured.
- Add the three commands to the CDP allow-list with pinned params.
- Re-measure on Chromium 160 on a physical 60 Hz+ screen; run fix 4's tests once.

## 9. Ship when done, no shadow mode – holds with change

Evidence
- With no shadow mode, nothing stands between "built" and "users have it" except the release gate.
- Ship date decides the line (see 4).
- The ADR Risks table promises "measured three-OS checks before shipping" but decision 9 does not list them.

Recommended change
- Define "done" as an explicit release gate: security gate suite on 3 OSes, a11y/IME stop rows, fallback drilled (7), four spike defects fixed (touch leak, wrong right-click menu place, tab drag blocked, alert/confirm returning at once), engine-identity check.
- Add a short owner-dogfood step (not shadow mode).

## 10. `<webview>` behind a strict attach gate – holds with change

Evidence
- New trust direction confirmed: with `webviewTag` on, Erfana's renderer can drive any signed-in page through Electron's internal IPC, which Erfana's IPC checks do not see. In-place overwrite of prefs and own-property shadows work on the 46 port (MEASURED code read).
- The 2026-12-17 gate attack results (29 of 31 stopped) ran on Chromium 155, unpatched, macOS only, and the gate code and JSON results are gone (`.local/downloads/` is empty, dated 2026-12-18) (MEASURED). By decision 18 they do not count.
- `webViewEvents` has 34 keys on `erfana/46-x-y` (33 + fix 6's `-will-enter-html-full-screen`), plus separate `will-frame-navigate` (leaks sub-frame URLs) and `-ipc-message-host` forwarders (MEASURED, corrected).
- A compromised host renderer can crash the browser process on Chromium 160 (`AttachConnector` CHECK; also `SetSurfaceEmbed` duplicate-call CHECK). 162 adds opt-in validation and a per-host token filter (SOURCED code).
- `webpreferences` attribute is not allow-listed: a guest could be given `webviewTag` (MEASURED). `getGuestForFrame` skips the frame check when `embedderFrame` is null (MEASURED).
- Shadow list must be deny-by-default over all 72 `<webview>` names; 34 main call sites (count not reproduced; 4–40 depending on the list) must go through `asMain`.
- Attach-once (L11) conflicts with dockview: browser tabs use `renderer:'always'` and dockview hides inactive tabs with `display:none` on an ancestor; whole-group moves detach the content element (MEASURED dockview code). Whether ancestor `display:none` causes re-attach is unmeasured.
- Main window is already sandboxed by default (Electron default), so `sandbox:true` is hardening, not a fix. `default-src 'self'` already covers `object-src`; only `frame-src 'none'` is a real CSP change.
- Upstream `inert` and focus hand-back are still broken in 160 and 162; fix 2 plus a main-side key guard are needed (tested only with scripted keys on macOS). (changed 2026-12-20: A0 measured fix 2 with real keys on all three OS – 20/20; see [A0 design notes](a0-design-notes.md).)

Recommended change
- Rebuild the gate and attack suite in the Erfana repo (not `.local`), deny-by-default shadows, allow-list event stripping (incl. fix 6 event and `will-frame-navigate`), `webpreferences` allow-list, null-frame check, no sub-frames.
- Page host design must survive `display:none` and group moves (hide with `visibility`, or re-arm on show) – measure first.
- On 162+ carry the small token-filter / message-validation change.
- Run the full suite on 3 OSes on the real Erfana build as a release gate.

## 11. Page-opened tabs load fresh – unknown

Evidence
- Spike measured a fresh load working for `target=_blank` (MEASURED).
- A browser-initiated fresh load may send SameSite=Strict cookies and `Sec-Fetch-Site: none`, enabling cross-site request forgery, and may launder local-file provenance (025-FR-005) (INFERRED, untested).
- The same class already exists today: context-menu "Open link/image in new tab" loads a page-controlled URL with no initiator (`TabContextMenu.ts:161,170`) (MEASURED). The Fetch Metadata spec treats context-menu opens as site-controlled (SOURCED https://w3c.github.io/webappsec-fetch-metadata/).

Recommended change
- Run tests G-20/G-21 on both engines before accepting. If confirmed, load with the opener's initiator (or as a cross-site navigation) and fix the context-menu path too.

## 12. Today's engine not frozen – holds with change

Evidence
- Every improvement lands twice unless a seam (engine switch) exists; #530 follow-ups added more native-only coupling (d8450a09) (MEASURED).
- Remaining cheap native fixes keep the safety net usable.

Recommended change
- Build the `BrowserSurface` seam first (~6–10 person-days, INFERRED); hold new native-only work until it lands. Two engines mean e2e on both (full set on default, smoke on the other).

## 13. Build machines and how a build runs – holds with change

Evidence
- Real output is three per-platform `SHASUMS256-<platform>.txt` files signed by three machine keys of two algorithms; Windows and Linux keys are SLH-DSA, which Ubuntu's apt minisign (0.11/0.12) cannot verify; the COORDINATOR verify command omits `-x` (MEASURED).
- Erfana pins no hashes yet (MEASURED grep).
- Provenance: no published binary came from a clean checkout; all three were hot-patched mid-build; Windows BUILD-INFO has two hand-edited fields (`series_repo_commit`, `kit_commit`). All three reports name the same final tree d78af046, which matches local `erfana/46-x-y` tip a7248f7215; the local tag `v46.0.0-beta.5-erfana.1` points at an older commit (MEASURED).
- `publish` uses `--clobber` with no pre-release check, in both `common.sh` and `build-windows.ps1` (MEASURED).
- Signing keys: kept as today (owner decision D-08). Hashes pinned in Erfana are the trust anchor.
- Windows toolchain and PGO profiles come from `dev-cdn-experimental.electronjs.org` (MEASURED); old releases may become unrebuildable.
- Load: ~2 builds a week per line, up to ~4 during hops; hand-pasted prompts on two remote machines are the bottleneck (INFERRED). A screen-reader/IME pass needs ~9–10 owner-hours at an unlocked desktop.
- `--remote-build` accepts `siso` or `none` (not `reclient`); `siso` may fall back to cache-only if a token is present, so release builds must force `none` (SOURCED build-tools ed66b881).

Recommended change
- Amend text: per-platform SHASUMS files; hashes committed in Erfana are the trust anchor.
- Re-key Windows/Linux to Ed25519 (or pin minisign 2.x everywhere, always with `-x`).
- Script-only provenance: read series commit at checkout, fixed committer date, no hand edits, refuse `--clobber` on promoted releases; one clean rebuild before first ship.
- Decide on unattended starts (owner question).
- Record hashes of toolchain/PGO inputs; mirror only for shipped releases. Keep debug symbols privately.

## 14. Codecs and legal review – holds with change

Evidence
- Codec settings equal stock (`release.gn` imports `all.gn`: `proprietary_codecs=true`, `ffmpeg_branding=Chrome`) (MEASURED at v44.9.3, v46.0.0-beta.5, main).
- Scope is wider than H.264/AAC: OpenH264 encoder, HEVC (incl. Linux at 160), HLS. AAC has no free tier (SOURCED pool terms).
- Publishing standalone runtime zips is a codec distribution separate from Erfana (INFERRED).
- Missing from the lawyer list: EU Cyber Resilience Act (reporting since 2026-09-11; open-source stewards from 2027-12-11, SOURCED Commission page), the shipped `ffmpeg-static` binary built with `--enable-nonfree`, x264, x265 (pre-existing, no source pointer on v0.24.1), licence for our patches, GPL-3 §7 permission, MPL-2.0 source duty.
- macOS SDK pinned at 26.5 (MEASURED `otool`), not 27.3.

Recommended change
- Widen the lawyer brief to the 9 questions in `research/legal.md` § 9 plus LGPL-2.1 §4 and MPL-2.0.

## 15. No upstream contributions – holds with change (owner call)

Evidence
- Fixes 1 and 2 carry "This should be upstreamed to Chromium" in their headers (MEASURED). Both defects are still in Chromium 162 (focus: crbug 508638062; transform sizing) (MEASURED).
- With no reports or patches the series only grows (3 → 4 Chromium patches plus 2 Electron fixes in two days) and the exit is pushed out.

Recommended change
- Allow bug reports only (no code) for the two Chromium defects, or record that they are carried indefinitely.

## 16. HTML preview moves second – holds

Evidence
- Preview still builds its own `WebContentsView` (`PreviewSessionFactory.ts:497`) with `webviewTag` false and its own session; menu layer, guard, view stack and drag freeze stay until it moves (MEASURED).

Recommended change
- None; when it moves, reuse the same attach gate.

## 17. Source is public – holds with change

Evidence
- Repo is public; release tag points at series commit 09065a6 (MEASURED).
- What is public is a recipe. The three patched trees' commits (darwin f274706d, linux 6b423194, windows ba268fe5) are not on GitHub (HTTP 422); no source tag; no Chromium 160 archive (MEASURED).
- The firm legal basis is LGPL-2.1 (Blink's WebKit code, FFmpeg) §4/§6, which wants source "from the same place", plus MPL-2.0 and downstream GPL – not Qodeca's own GPL (CLA is a non-exclusive licence, not an assignment) (SOURCED licence texts; reading INFERRED, needs a lawyer).
- The repo has no licence file (MEASURED `licenseInfo` null).
- Release marked "Latest" is `pr54314-ci-builds-2026-12-17` (upstream CI builds) whose runtime zips contain a 401-byte sample `LICENSES.chromium.html` (MEASURED). The erfana.1 release has correct notices (494 entries).
- Repo name and release titles match "incorrect" patterns in the OpenJS trademark policy (SOURCED).

Recommended change
- Before first release: rename the repo (no "Electron"), add LICENSE (MIT Electron side / BSD-3 Chromium side), push a source tag of the exact patched tree, host the Chromium source archive per release until the lawyer says a link is enough, take down or relabel the sample-credits release, add a source line to every Erfana release note.

## 18. Evidence standard – holds (not yet met)

Evidence
- Not met for the shipped series: fixes 1, 2, 4, 5 have no measurement on Chromium 160; fix 6 has no Linux/Windows run; hover/bubble claims inferred; gate results from 155 and missing; a11y/IME all Chromium 155 or none (MEASURED).
- ADR context table's "today's native view" numbers (283/381, 382/411) were the native view inside the Surface Embed test build. Stock 44.9.3 measured 13 of 329 frames off (Linux X11) and 0 of 41 (macOS); no stock Wayland run exists (MEASURED).

Recommended change
- Correct the ADR context table and label every number with its build. VM/xvfb results count as relative only; absolute perf on a physical 60 Hz+ screen.

## 19. Exit – holds with change

Evidence
- PR #54314: draft, CONFLICTING, 0 reviews, no requested reviewers, last updated 2026-09-24; CI 15 fail / 21 pass; head d2ebbd30a5 never built (MEASURED `gh`). PR test artifacts are from commit 63a2ffc756 and expire 2026-12-23 20:38 UTC.
- Electron keeps fixing the old path (#56291 main, #56378 on 46-x-y, 2026-12-17) (MEASURED).
- Chromium is not forcing a date: `kGuestViewMPArch` off; GuestContents removal "early 2027" but Electron does not use it; once MPArch GuestView ships, Electron becomes the last production caller of `AttachInnerWebContents` – that is the real watch trigger (SOURCED/INFERRED).
- Stock timing: not 46, very unlikely 47; earliest 48, likely 49/50 or later (INFERRED, no upstream signal).
- "Patches no longer needed" may never fire: fix 4 (CDP outline) is Erfana-only; fixes 1/2 unreported.
- Attach gate and shadowing must stay after exit (same trust direction on stock Surface Embed `<webview>`).

Recommended change
- Outcome-based trigger: "a stock Electron line passes ADR 0014's measured checks". Per-patch rule: "fixed upstream, or its loss accepted with a measured fallback (e.g. in-page mark)". Add a review date at Electron 50 stable (~2027-08-17, INFERRED) if upstream has merged nothing.
- Download a reference copy of the PR test builds before 2026-12-23 if an A/B baseline is wanted.

---

## Owner questions (de-duplicated, 12)

All twelve were answered on 2026-12-19 and 2026-12-20 – see [owner-decisions.md](owner-decisions.md). The text below is the question set as it was asked.

1. First shipping line. Context: 46 ends 2027-06-22 (tentative); first ship likely Apr–May 2027. – (a) Newest stable line on ship day, likely 48 (recommended); (b) 46 even with only weeks left.
2. Move Erfana to stock 46 now as its own task (fix `safeStorage`, node-pty ABI), and update to the newest 44.x this week. Context: 44 ends 2027-03-02; Erfana is 17 releases behind and missing the ASAR-integrity fix GHSA-296p. – (a) Yes, separate task now (recommended); (b) Wait for the engine work.
3. Security clock. Context: Electron does not mark security releases; the 14-day tier almost never applies. – (a) Clock on every stable release, newest tag closes older clocks, one 7-day Erfana limit, fixed weekly release train (recommended); (b) Keep 3/7/14 tiers as written.
4. Build starts. Context: hand-pasted prompts on two remote machines about twice a week are the bottleneck for 3 days. – (a) Unattended scheduled builds on your machines, newest tag only (recommended); (b) Keep every build hand-started.
5. Canary runner. Context: decision 3's canary is not scheduled anywhere. – (a) Free GitHub-hosted runner on the public build repo runs the daily no-compile check; compile canary on the Linux machine (recommended); (b) Run by hand only.
6. Safety-net form and gate. Context: nothing of the fallback is built. – (a) Native-view engine on stock Electron of the same or newer line, built, in CI and drilled before first release (recommended); (b) Same `<webview>` code on stock Electron as the fallback.
7. Exit rule. Context: "patches no longer needed" may never fire. – (a) Outcome-based trigger, per-patch "fixed or loss accepted" rule, review at Electron 50 stable (recommended); (b) Keep as written.
8. Upstream contact. Context: fixes 1 and 2 are generic Chromium bugs still present in 162. – (a) Bug reports only, no code (recommended); (b) Strictly nothing upstream.
9. Signing keys. Context: Ubuntu minisign cannot verify SLH-DSA keys. – (a) Re-key Windows/Linux to Ed25519 and pin per-zip hashes in Erfana (recommended); (b) Keep SLH-DSA, require minisign 2.x everywhere.
10. Legal clean-up before first release. Context: repo name/binary look like official Electron, no licence file, sample-credits "Latest" release, source is a recipe. – (a) Rename, add MIT/BSD licence, rebrand binary, host Chromium source archive per release, take down the sample-credits release now (recommended); (b) Wait for the lawyer.
11. Page-opened tabs (decision 11). Context: fresh loads may allow cross-site request forgery; same issue exists in "Open link in new tab" today. – (a) Test first, change design if confirmed (recommended); (b) Accept as is.
12. Windows a11y/IME failure. Context: never tested; needs ~9–10 of your hours per pass. – (a) Per-OS switch: ship where it passes, keep Windows on today's engine (recommended); (b) Hold the release for all OSes.

Secondary calls (routine defaults assumed unless you object): no beta Electron in published releases; fix 4 droppable on a security release; first release keeps the bubble host-drawn; touch emulation off in phone/tablet presets until the touch patch is measured; carry the 162+ token filter; fix 2 plus main-side key guard; JAWS out of scope (NVDA + Narrator); Linux a11y rows record-only; debug symbols kept private; Windows DLL signing decided at first dry run.

## Facts the design must use (corrected)

1. Electron 46 is beta: newest v46.0.0-beta.6 (2026-12-17), Chromium 160.0.8195.45, Node 26.15.0; stable 2027-01-05, end of life 2027-06-22 (tentative, SOURCED releases.electronjs.org).
2. Electron 47 stable 2027-03-02 (same day 44 ends). 48 = M168, stable ~2027-04-27, end ~2027-10-12; 50 = M176, stable ~2027-08-17, end ~2028-02 (INFERRED; "48 = M166" is wrong).
3. Each Electron line now spans 4 Chromium milestones; a two-line hop spans ~8 and has a hard ~8-week window.
4. Erfana ships Electron 44.9.3 (lockfile), 17 releases behind 44.13.3, missing the GHSA-296p ASAR-integrity fix while the integrity fuse is on. Dependabot has never proposed an Electron bump.
5. Electron 46 removes synchronous safeStorage used by lockHmac.ts (project locking, app-wide) and ApiKeyService.ts:216-218; utilityProcess kill() no longer escalates to SIGKILL. node-pty needs ABI 154 (Node 26).
6. Our build v46.0.0-beta.5-erfana.1 exists for macOS arm64, Windows x64, Linux x64 (Chromium 160.0.8195.20); it was compiled; checksums verify. All three reports name final tree d78af046 = local erfana/46-x-y tip a7248f7215; the local tag points at an older commit.
7. Series = 8 commits: 2 PR #54314 commits, Electron fixes 3 and 6, Chromium patches fixes 1, 2, 4, 5. Numstat: fix 4 +1,280, fix 5 +256/-7, fix 2 +42/-10, fix 1 +26/-2, fix 3 +97, fix 6 +18/-4, PR commit 1 +181/-348. Fix 4 is ~78% of 991 lines of carried Chromium product code.
8. port-check passes on 46-x-y f540ec4137 (contains #56378) and on main via scripted resolvers; the resolver for #56291/#56378 has never been compiled; beta.6 does not contain #56378. The canary is not scheduled and does not type-check lib/ (missed TS2769).
9. Fixes 1, 2, 4, 5 are not measured on Chromium 160; fix 4/5 Chromium tests never run; hover outline and bubble never measured; fix 5 has an open DCHECK race (2 of 5 runs).
10. Electron webview.spec.ts ran on our build: macOS clean (966 passed), Linux 970 passed / 2 accepted failures, Windows 129 passed with ALLOW_TEST_FAILURES=1. These were Surface Embed runs; the G3 probe, gate attacks, a11y and IME never ran on 160.
11. ADR context numbers for "today's native view" came from the SE test build. Stock 44.9.3 native view: 13 of 329 frames off (Linux X11), 0 of 41 (macOS); no stock Wayland run. Stock <webview>: 0 of 464 (X11), 17 of 39 (macOS). Erfana's in-app spike: 3 of 24 resize steps 8 px off.
12. PR #54314: draft, CONFLICTING, 0 reviews, no requested reviewers, last updated 2026-09-24; CI 15 fail / 21 pass; head never built; test artifacts are from commit 63a2ffc756 and expire 2026-12-23 20:38 UTC.
13. kSurfaceEmbed default-on since M156 (Electron 45+); kGuestViewMPArch off; Electron <webview> does not use GuestContents; once MPArch GuestView ships, Electron is the last production caller of AttachInnerWebContents.
14. Gate evidence (29 of 31 attacks stopped) is Chromium 155, unpatched, macOS only; code and results are gone. webViewEvents has 34 keys on erfana/46-x-y plus will-frame-navigate and -ipc-message-host forwarders.
15. Chromium 160: renderer-reachable CHECKs in AttachConnector and SetSurfaceEmbed; 162 adds opt-in validation and a token filter. inert and focus hand-back still broken in 160 and 162. (changed 2026-12-20: A0 measured fix 2 with real keys on all three OS – 20/20; see [A0 design notes](a0-design-notes.md).)
16. Main window is sandboxed by Electron default; default-src 'self' already covers object-src; only frame-src 'none' is new. webpreferences attribute is not allow-listed; null embedderFrame skips the frame check.
17. Browser tabs use dockview renderer:'always' (display:none on an ancestor when hidden; whole-group moves detach the element; overlay positions in requestAnimationFrame, one frame late). Ancestor display:none re-attach is unmeasured.
18. CDP allow-list lacks Overlay.setPersistentOutline / clearPersistentOutlines / setPersistentOutlinesHidden.
19. Build output: three SHASUMS256-<platform>.txt with three machine keys (macOS Ed25519, Windows/Linux SLH-DSA, need minisign 2.x and -x); Erfana pins no hashes; publish uses --clobber; binaries came from hot-patched trees; Windows BUILD-INFO hand-edited.
20. First full compile ~2-3 h per machine, 125-180 GB disk; repeat-build time unmeasured; Windows sync 104 min; Mac G1 up to 410 min if it sleeps. Two lines at once need ~300-360 GB per machine (INFERRED).
21. Distribution: own macOS zip ad-hoc signed like stock, fuse wire identical (9 fuses), SDK 26.5; electronDist with a zip leaves default_app.asar (dmg allowlist likely fails, INFERRED); electron-builder takes the version from the installed electron package; ELECTRON_OVERRIDE_DIST_PATH redirects Playwright; the version text is identical to stock, so an engine-identity check is needed.
22. No auto-update in Erfana: security limits end at "published". Last Erfana release 42 days ago.
23. Legal: build repo has no licence; repo name, release titles and binary identity look like official Electron; three patched-tree commits not on GitHub; no Chromium 160 archive; "Latest" release pr54314-ci-builds-2026-12-17 ships sample credits; ffmpeg-static (--enable-nonfree, x264/x265) in v0.24.1 has no source pointer; CRA reporting since 2026-09-11 (stewards 2027-12-11).
24. App work: 62-110 person-days before first ship plus 4-7 to delete the old engine (INFERRED); four spike defects open (touch leak, right-click menu misplaced, tab drag blocked, alert/confirm return at once).
25. Release-note security: advisories lag 2-44 days; ~1.6-2.4 Chromium-carrying stable releases a week per line; severity source = Chrome Extended Stable posts + Electron GHSA.
26. Windows a11y: container is embeddedObject restriction=disabled (dumps on 155); Chromium Windows maps it to "unavailable"; real NVDA/Narrator effect unknown; Chromium turns on accessibility for any UIA/MSAA client by itself.
