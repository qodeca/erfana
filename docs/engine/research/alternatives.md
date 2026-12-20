# Alternatives re-check – is "own Electron + Surface Embed" still the right choice?

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular: no bug reports or code go upstream, there are no separate stock-Electron releases, and person-day figures are history only. This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo.

**Date:** 2026-12-19 · **Area:** alternatives re-check for the engine-plan workflow · **For:** the owner of Erfana
**Question:** Re-evaluated from zero – is there any option that beats ADR 0014's choice (the browser tab on Surface Embed, shipped in an Erfana-built Electron on the 46 line)? Do ADR 0014 decisions 1 and 2 still hold?
**Method:** read the ADR (origin/develop), the 2026-12-16/17 research reports, the port report and the app code (read only); re-checked upstream facts with read-only `gh` queries and web fetches on 2026-12-19. Nothing built, installed, committed or posted.

Tags: **MEASURED** = a number from a test run or a command (source named). **SOURCED** = stated by a page (URL named). **INFERRED** = my reasoning; no source states it.

---

## 1. Bottom line

- **Decision 1 (target engine: Surface Embed only) still holds.** No other option puts the page inside Erfana's screen *and* has a future in Chromium. Stock `<webview>` runs on plumbing Chromium is retiring. Native-view and second-engine options keep the separate-layer problem.
- **Decision 2 (Erfana ships its own Electron) still holds, but only as an owner trade-off, not because the data forces it.** Upstream has not moved: the Electron change is still an untouched draft (no activity since 2026-09-24, measured today). So the only way to get Surface Embed in 2027 H1 is to build it. The price is real and was already hit once: a day after the port, an upstream fix broke it (section 4.3).
- **Three corrections to the material:**
  1. **The ADR's headline number for "today's native view" is not today's engine.** The 283 of 381 and 382 of 411 off-frames were measured with the native view **inside the Surface Embed test build** (Electron 46 nightly). Stock Electron 44.9.3's native view – what Erfana ships – was off in **13 of 329** frames on Linux X11 and **0 of 41** on macOS (30 Hz). The native view still lags, but far less than the ADR's table says.
  2. **Stock `<webview>` is not uniformly worse at panel resize.** On Linux X11 it was off in **0 of 464** frames (but the app dropped to 30 frames a second while being captured); on macOS it was off in **17 of 39**. The "stock `<webview>` is not smooth" claim holds for macOS only.
  3. **The outline patch (fix 4) does not need Surface Embed.** It measured 0 of 1,115 off-frames on a page loaded directly, not only in a `<webview>` guest. So "glued Select outline" and "page inside the screen" are two separate benefits – useful for the safety net and for the exit.
- **One suggested change (owner's call):** the safety net of decision 7 could be **the same `<webview>` code on stock Electron** instead of keeping the whole native-view engine alive. Decision 2 already promises "stock Electron can replace the build at any time". Keeping two full engines doubles the test load. Section 6 explains.

---

## 2. What was re-checked from zero

| Fact | Status today | Basis |
|---|---|---|
| Electron PR #54314 (`<webview>` on Surface Embed) | Open, **draft**, `semver/major`, `CONFLICTING`, `REVIEW_REQUIRED`, last update 2026-09-24 20:55 UTC, 1 comment (bot) | **MEASURED** – `gh pr view 54314 -R electron/electron` on 2026-12-19 |
| Any other Electron PR on Surface Embed | None found besides #54314 | **MEASURED** – `gh search prs --repo electron/electron "surface embed"` |
| Electron RFC for independent `<webview>` lifetime | electron/rfcs#34 open, last update 2026-11-12; its prototype #55135 closed 2026-10-21 | **MEASURED** – `gh pr view` |
| Electron schedule | 44 EOL 2027-03-02; 45 Chromium 156, EOL 2027-04-27; **46 Chromium 160, beta 2026-12-07, EOL 2027-06-22**; 47 Chromium 164, alpha 2027-01-07, beta 2027-02-11, EOL 2027-08-17 | **SOURCED** – https://releases.electronjs.org/schedule (read 2026-12-19) |
| Newest releases | 46.0.0-beta.6 (2026-12-17), 45.8.2 (latest stable), 44.13.3 (2026-12-18) | **MEASURED** – `gh release list -R electron/electron` |
| Stable 44.x release tempo | **39** stable 44.x releases 2026-08-25 → 2026-12-18; **26** of them list upstream Chromium/V8/etc. back-ported fixes or a Chromium update; **9** in the last 30 days | **MEASURED** – `gh api repos/electron/electron/releases` filtered on body text "backported fix / updated chromium / CVE- / security" (a proxy for security content, not an exact count) |
| Stable 45.x tempo | 20 stable releases, 16 with upstream back-ports | **MEASURED** – same query |
| Chromium GuestContents (old plumbing) removed? | No. Last real change 2026-09-11 | **MEASURED** – `gh api repos/chromium/chromium/commits?path=components/guest_contents` |
| Chromium plan to remove it | "We expect to remove GuestContents in early 2027" | **SOURCED** – embedder-dev post, 2026-09-24, https://groups.google.com/a/chromium.org/g/embedder-dev/c/5xwSCnPCTmg/m/NlEj96PMCAAJ (as cited in `browser-tab-direction/surface-embed-upstream-and-shipping.md`; not re-fetched) |
| Surface Embed in Chromium | Still active: commits 2026-11-05 (capture surface sync), 2026-12-15 (agent permission element) | **MEASURED** – `gh api repos/chromium/chromium/commits?path=components/surface_embed` |
| `<webview>` docs warning | Still on Electron `main`: "We currently recommend to not use the `webview` tag…" | **MEASURED** – `curl raw.githubusercontent.com/electron/electron/main/docs/api/webview-tag.md` |
| Click-through `View` (#53841) | Open, `api-review/approved`, `semver/minor`, `no-backport`, last update 2026-11-20. Not in 46 | **MEASURED** – `gh pr view 53841`. Earliest line it could reach: 47 (**INFERRED** from `no-backport` and not merged before the 46 beta) |
| Stock `<webview>` crash on `window.open` after close (#56288) | Closed 2026-12-17 by #56291; back-ported to 46 as #56378 (merged 2026-12-17 21:43 UTC) | **MEASURED** – `gh issue view 56288`, `gh pr list --search` |
| Erfana today | `"electron": "^44.9.0"`; browser + menu-layer main-process code 183 non-test files, 32,335 lines (menu layer alone 1,308) | **MEASURED** – `package.json:129`; `find src/main/services/browser src/main/services/menuLayer -name '*.ts' ! -name '*.test.ts' \| xargs wc -l` |

**What this means:** nothing upstream has moved in Erfana's favour since 2026-12-17. The ADR's timeline ("earliest stable Electron with it is likely 48, more likely 49 or 50") is still a fair reading (INFERRED – no source gives a date). Electron 44's end of life on 2027-03-02 forces a line move anyway, whichever option is chosen (SOURCED, schedule).

---

## 3. The measured evidence, re-read

All numbers below are from the 2026-12-17 test reports. I checked each against the report tables.

| Check | Surface Embed test build | Stock 44.9.3 `<webview>` | Stock 44.9.3 native view (what Erfana ships) | Native view inside the SE test build | Source |
|---|---|---|---|---|---|
| Page edge off the panel edge, 5 s resize, macOS 30 Hz | 0 of 38 | **17 of 39** | 0 of 41 | 0 of 39 | **MEASURED** – `browser-tab-direction/surface-embed-macos-test.md` check 4 |
| Same, Linux X11 60 Hz (no GPU) | 0 of 355 | **0 of 464** (frame rate fell to 30/s under capture) | **13 of 329** (gap up to 15 px) | 283 of 381 | **MEASURED** – `surface-embed-linux-test.md` check 4 |
| Same, Linux Wayland 60 Hz | 0 of 566 | not run | not run | 382 of 411 | **MEASURED** – same |
| Menu over a live, animating page | Drawn, no still picture | not measured | needs still picture or layer view | – | **MEASURED** (SE) / ADR 0011 (native) |
| CSS `transform: scale()` (Phone/Tablet) | **FAIL** – re-lays out; CDP scale workaround works | PASS | n/a (Erfana uses CDP) | – | **MEASURED** – macOS and Linux check 5 |
| Host code takes keyboard focus back from the page | **FAIL** on the CI build; fixed by Erfana fix 2 (built, measured on macOS) | PASS | n/a (main-process routing) | – | **MEASURED** – check 8; `surface-embed-fixes.md` |
| Per-project profile through `will-attach-webview` | PASS | not measured | n/a | – | **MEASURED** – check 6 |
| Debugger attached, 50+ close cycles | no crash | no crash (56 cycles) | n/a | – | **MEASURED** – check 7 |
| OS accessibility tree has the page | PASS on Linux (AT-SPI, 88 items); macOS not tested | not measured | today's view works with VoiceOver (INFERRED – shipped behaviour, not re-measured) | – | **MEASURED** – Linux check 11 |
| Select outline drawn from the host, during scroll | 1 frame behind (30 Hz, 75 recordings) | same mechanism (INFERRED) | 1 frame idle, 3–6 frames on busy pages | – | **MEASURED** – `surface-embed-erfana-test.md` §1; `select-outline-without-page-injection/report.md` |
| Outline drawn by the Chromium patch (fix 4) | 0 of 1,103 off in a `<webview>` guest | – | **0 of 1,115 off on a page loaded directly** | – | **MEASURED** (in-app captures only; real-screen run pending) – `surface-embed-fixes.md` §8.3 |
| Windows, real screen readers, real IME | **not tested** | not tested | – | – | ADR 0014 Context; test reports |

**Corrections that follow from this table:**

- **ADR 0014's Context table is mislabelled.** Its column "Today's native view" quotes 283 of 381 and 382 of 411 (Linux). Those came from the native view running inside the SE test build. Stock 44.9.3's native view – today's engine – measured 13 of 329 on X11 and 0 of 41 on macOS. Fix: relabel the column, or quote both numbers. The direction of the finding (native view lags, Surface Embed does not) still stands. (**MEASURED**, sources above.)
- **"Stock `<webview>` is not smooth" holds on macOS only.** Linux X11 stock `<webview>` kept the edge in every frame but dropped to 30 frames a second while captured; whether that drop is the capture tool or the app is not settled (**INFERRED** – the report flags it, does not resolve it).
- **Surface Embed adds no scroll-glue for host-drawn marks.** Every host-drawn method trails by one frame on Surface Embed too. Only an in-page mark or the Chromium outline patch is glued. This was already in the research; the ADR's decision 8 correctly relies on the patch, not on Surface Embed, for the glue. (**MEASURED** – `surface-embed-erfana-test.md` §1.)
- **The UX gain of Surface Embed is real but narrower than "about 15 workarounds".** What it removes, measured: still pictures / layer views for menus over a live page; Wayland special cases; the resize gap. What it does not remove, measured or by design: main-process key routing (a focused guest still takes the keys first – Linux check 8), the outline glue (needs fix 4), the Phone/Tablet scale path (needs CDP scale), and the `Debugger.pause` freeze. (**MEASURED** for keys/scale; the rest **INFERRED** from the rendering-alternatives report's pain-point table.)

---

## 4. Every alternative, re-evaluated

### 4.1 A – ADR 0014: own Electron 46 + `<webview>` on Surface Embed (the chosen path)

- **UX:** best measured. Menus over a live page with no still picture; 0 off-frames in resize on macOS, X11, Wayland; Wayland needs no special case. (**MEASURED**, section 3.) Windows, screen readers and real IME are still untested.
- **Effort:** the build is proven on one machine – a patched Electron built on this Mac with fixes 1–5, ~4 h full build, ~20 min incremental. (**MEASURED** – `own-electron-build-plan.md` line 28; `surface-embed-fixes.md` §8.1.) The port to 46 beta.5 and to `main` applies but was never compiled. (**MEASURED** – `electron-port/PORT-REPORT.md` §1.) App work estimated at 11–19 weeks. (**INFERRED** – `own-electron-build-plan.md`, an estimate.)
- **Security:** the page keeps its own sandboxed process and session; the attach gate held against hostile attributes in the probe. (**MEASURED** – check 6; `surface-embed-gate-attack-tests.md`.) New duty: a 3-day rebuild after each upstream security release; Electron 44 had 26 of 39 stable releases with upstream back-ports in 16 weeks. (**MEASURED**, section 2.) Missing that duty is the main security risk; the stock fallback release is the mitigation.
- **Maintenance:** set-up 23–34 person-days, then 6–12 person-days a month. (**INFERRED** – `own-electron-build-plan.md` §7, an estimate written for rented machines; decision 13 replaced those with the owner's own three machines.) Line hops every second major: 5–10 person-days each. (**INFERRED**, same source.)
- **Risk:** the draft may be reshaped upstream; 46 dies on 2027-06-22, so the first shipping line may be 48 (**SOURCED** schedule; **INFERRED** shipping line). The port already broke once (4.3).

### 4.2 B – Stay on the native view (`WebContentsView`) and keep fixing it

What "with fixes" can still add on stock Electron:

| Fix | What it buys | Evidence |
|---|---|---|
| In-page selected mark (#530 U19, shipped) | Glued selected outline (0 frames) | **MEASURED** – in-page mark 0 frames, `surface-embed-erfana-test.md` |
| "Hide while scrolling" for the hover outline and bubble | Nothing trails; outline absent during scroll | **INFERRED** – `select-outline-without-page-injection/report.md` (2–4 days, estimate) |
| Menu layer on Windows (today off) | Menus over a live page on Windows | Not probed (**INFERRED**) |
| Live screencast picture under menus instead of a still | No "frozen" look | **INFERRED** – estimate 1–2 weeks; screencast is lossy (CDP docs) |
| Click-through `View` (#53841) | Simpler outline windows | Not before Electron 47 (**INFERRED**, section 2) |

- **UX:** the resize gap stays (13 of 329 on stock X11, measured); menus keep needing pictures or layers; Wayland keeps its carve-outs. 2/5.
- **Effort:** lowest – no build. **Security:** best – stock Electron, documented API. **Maintenance:** stock Electron only, but the ~15 workarounds stay and keep growing (the browser + menu-layer code is already 32k lines, measured – not all of it is workaround).
- **Risk:** low engine risk. Product risk: the owner's main complaint (glitchy overlays and drag) stays.
- **Verdict:** **the safety net, not the target.** Unchanged from the ADR.

### 4.3 C – Stock `<webview>` on stock Electron (45 or 46)

- **UX:** page inside the screen, so menus over a live page work the same way (**INFERRED** – the macOS stock probe did not run the menu check; an Electron maintainer says a guest is composited as a remote frame in the embedder, electron#53739, as cited in `browser-tab-rendering-alternatives/report.md`). Resize: good on Linux X11 (0 of 464), bad on macOS (17 of 39). Focus hand-back and CSS scale work (**MEASURED**). 3/5.
- **Effort:** close to A for the app side (same public `<webview>` API) but no Electron build at all.
- **Security:** same attach-gate design as A; the tag still carries the docs warning (**MEASURED**). Electron fixes `<webview>` bugs on stock lines – #56288 fixed and back-ported to 46 this week (**MEASURED**).
- **Maintenance:** stock Electron only (2–6 person-days a month, **INFERRED** estimate) plus 1–3 for `<webview>` quirks (**INFERRED**).
- **Risk:** the plumbing under it (inner WebContents on an `<iframe>`) is what Chromium is retiring; GuestContents removal is planned for early 2027 (**SOURCED**) but has not happened (**MEASURED**). Electron would then have to replace the tag's internals – most likely with #54314 or similar (**INFERRED**). So C ends in a second move, but the app code would not change much, because the API is the same (**INFERRED** – the PR's breaking changes are `contentWindow`, `object-src`, `display:none`, as SOURCED in the PR body).
- **Verdict:** **rejected as a goal by the owner, and the data supports that only partly.** Its weak points are macOS resize and a limited future. Its strength is that it is the natural fallback for A – see section 6.

### 4.4 D – Wait for upstream (B now, Surface Embed when Electron ships it)

- **Status:** no movement in 12 weeks; no other Surface Embed PR; no roadmap post (**MEASURED** today and SOURCED in `surface-embed-upstream-and-shipping.md`).
- **Timing:** earliest Electron 48 (~2027-04-27), more likely 49–50 (~June–August 2027) (**INFERRED** – no source gives a date). The earlier report's probability guess (~50–60 % by August 2027) is a judgement, not data (**INFERRED**).
- **UX:** B's UX until then, with no guarantee. **Effort/security/maintenance:** best of all. **Risk:** time risk is unbounded; the shape may change.
- **Verdict:** **rejected as the plan, correct as the exit condition** (decision 19). Note: decision 15 (no upstream contributions) makes this path slower, not faster – see section 7.

### 4.5 E – Stock `<webview>` now, Surface Embed swap later (the 2026-12-17 recommendation)

- Combines C and D. Two moves, but the second is mostly an engine swap under the same API (**INFERRED**).
- Measured weak point: stock macOS resize (17 of 39 off). The owner's main complaint would be only partly fixed on the platform he uses daily (**MEASURED** for the number; "daily platform" from the ADR's build targets).
- **Verdict:** the best option **if** the owner does not want to carry a build. The ADR rejects it on a stated owner preference. The data does not overturn that preference.

### 4.6 F – Own Electron with only the outline patch (fix 4) on today's native view

- New option, found in this re-check. Fix 4 measured 0 of 1,115 off-frames on a page loaded directly (**MEASURED** – `surface-embed-fixes.md` §8.3, in-app captures only).
- Buys: glued outline with nothing in the page (fixes 025-AC-073). Does not buy: menus over a live page, resize, Wayland.
- Cost: the same build duty as A (3-day limit, three machines) for a much smaller gain (**INFERRED**).
- **Verdict:** **reject as a target**, but note the fact for the safety net and the exit: the outline patch is independent of Surface Embed, so Erfana could keep it after Electron ships Surface Embed only by keeping a build (decision 19's "patches no longer needed" condition). Fix 4 is therefore likely the patch that delays the exit (**INFERRED**).

### 4.7 G – BaseWindow / child-view tricks

- Covers: more transparent layer views, child windows for outlines, click-through `View` (#53841), z-order juggling. Erfana already does most of this (menu layer, find layer, outline windows – ADR 0011).
- Limits: a native view and Erfana's DOM are still two compositing surfaces moved by two processes, so resize gaps and scroll lag stay (**MEASURED** – native-view resize gaps; host-drawn outline 1 frame behind). #53841 cannot reach 44–46 (**MEASURED** labels; **INFERRED** line). Wayland gives no global window position, which is why outline windows fail there (**SOURCED** in `surface-embed-linux-test.md` summary; Wayland design).
- **Verdict:** reject as a direction; these are B's tools.

### 4.8 H – Off-screen rendering (OSR) for the main tab

- Gaps: no official IME API in 44 (PR #53806 open per the earlier report, **SOURCED** there; not re-checked); every native widget (pickers, `<select>`, dialogs) rebuilt; screen-reader access for an OSR page unproven either way (**INFERRED** – the earlier reports disagree: one says "invisible", one says "unverified").
- Performance: the only precedent (Orca) reports 30–40 % GPU-process CPU at 120 Hz and caps at 60 fps (**SOURCED** via `browser-tab-rendering-alternatives/report.md`; not re-checked). No Erfana measurement.
- Effort 12–20 person-weeks (**INFERRED** estimate).
- **Verdict:** reject for the main tab. Keep in mind for agent-only background tabs (unchanged from the research).

### 4.9 I – A second engine: CEF, WebView2, WKWebView (and WebKitGTK)

- **WebView2** has a "Visual hosting" mode where the app composes the web content into its own visual tree and must forward all mouse, touch and pen input itself (**SOURCED** – https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/windowed-vs-visual-hosting, updated 2026-05-27). It is Windows only. Erfana's UI is HTML inside Electron's Chromium, not a DirectComposition tree, so drawing Erfana's DOM menus over it still needs a separate layer (**INFERRED**). It also adds a second Chromium-family engine, patched by Microsoft on its own cadence.
- **WKWebView** (macOS) and **WebKitGTK** (Linux): native child views – the same separate-layer problem; three different engines across three OSes, so site behaviour differs per OS (**INFERRED**).
- **CEF:** a second full Chromium to patch; in windowed mode a native child view (same problem), in off-screen mode the OSR gaps of H (**INFERRED**, consistent with `own-embedded-browser-feasibility/report.md` path 9).
- Effort 16–52 person-weeks, upkeep 4–10 person-days a month (**INFERRED** estimates in the feasibility report).
- **Verdict:** reject. Unchanged from the ADR.

### 4.10 J – Streamed headless Chrome

- **MEASURED** on this Mac in the earlier research: 62–79 ms click to picture against a 50 ms limit, about two CPU cores per animated tab, drop-down lists missing (`own-embedded-browser-feasibility/report.md`). Reject; fine for thumbnails.

### 4.11 K – `<iframe>` with framing headers and cookies stripped

- Breaks sign-in on most identity providers, downgrades the sites' clickjacking and CSRF protection, and in-window it would put pages on Erfana's privileged session (**INFERRED**, reasoning in `browser-tab-rendering-alternatives/report.md` option 2). Reject; at most for trusted localhost origins.

### 4.12 L – Other engines (Servo, Ladybird)

- No security-update promise and not production-ready for general browsing (**INFERRED**). Reject.

---

## 5. Scored comparison

Scores 1–5, **higher is better in every column** (so "Effort 5" = least work, "Maintenance 5" = lightest upkeep, "Risk 5" = lowest risk). Each score is my judgement (**INFERRED**) from the evidence cited in section 4; the measured inputs are named there.

| Option | UX | Effort | Security | Maintenance | Risk | Sum (equal weights) | UX weighted ×3 |
|---|---|---|---|---|---|---|---|
| **A – own Electron 46 + Surface Embed (ADR)** | **5** | 2 | 3 | 1 | 2 | 13 | **23** |
| B – stay on native view + fixes | 2 | **4** | **5** | 3 | **4** | **18** | 22 |
| C – stock `<webview>` on stock Electron | 3 | 3 | 3 | 3 | 3 | 15 | 21 |
| D – wait for upstream (B until then) | 2 → 5 later | **4** | **5** | **4** | 2 | 17 | 21 |
| E – C now, Surface Embed swap later | 3 → 5 later | 2 | 3 | 3 | 3 | 14 | 20 |
| F – own Electron, outline patch only, native view | 3 | 2 | 3 | 1 | 3 | 12 | 18 |
| G – BaseWindow / child-view tricks | 2 | 3 | 4 | 2 | 4 | 15 | 19 |
| H – off-screen rendering, main tab | 3 | 1 | 3 | 2 | 1 | 10 | 16 |
| I – CEF / WebView2 / WKWebView | 2 | 1 | 2 | 1 | 1 | 7 | 11 |
| J – streamed headless Chrome | 1 | 1 | 2 | 2 | 1 | 7 | 9 |
| K – stripped-header `<iframe>` | 2 | 2 | 1 | 3 | 1 | 9 | 13 |
| L – Servo / Ladybird | 1 | 1 | 1 | 1 | 1 | 5 | 7 |

**How to read this:**

- With **equal weights**, staying on the native view (B) or waiting (D) wins. With **user experience weighted three times** – which is what the owner said matters ("glitchy drag, scaling and overlays") – A wins, but only by one point over B.
- So the choice of A is **a value judgement, not a data result.** The data supports it under the owner's stated priority; it would not support it if build upkeep counted as much as UX.
- Options H–L lose under any weighting. They can be closed for good.
- The margin is thin enough that two things can flip it: (1) Windows, screen-reader or IME tests come out worse on Surface Embed than today (UX drops); (2) the build duty proves heavier than estimated (Maintenance and Risk drop). Both are testable before shipping.

---

## 6. The safety net: a cheaper shape (suggestion, owner's call)

- Decision 2 says Erfana uses only the public `<webview>` API, "so stock Electron can replace the build at any time".
- Decision 7 keeps **a second, different engine** – today's native view with all its workarounds – buildable on stock Electron, until the exit.
- Running the same `<webview>` code on stock Electron is the fallback that decision 2 already implies. It would need: CSS-scale and focus code paths that work on both (CDP scale works on both – **MEASURED**; stock focus works – **MEASURED**), the outline falling back to the in-page mark (decision 8 already plans that), and stock's macOS resize lag accepted as a temporary regression (17 of 39 – **MEASURED**).
- Gain: one engine to test instead of two; the menu layer, find layer and outline windows could be deleted at first ship, not at the exit (**INFERRED**).
- Cost: the fallback depends on stock `<webview>` surviving until the exit; Chromium plans to remove the old plumbing in early 2027 (**SOURCED**), and Electron must then ship a replacement – very likely #54314 or similar, which is also the exit condition (**INFERRED**). If stock `<webview>` broke before Surface Embed lands upstream, the native view would be the only fallback.
- Also: the `<webview>` probe never ran Erfana's real security gate on **stock** Electron with the menu check; that would need one run (**INFERRED** gap).

---

## 7. Other findings that touch the decisions

- **The port broke within a day.** Upstream #56291 (guest WebContents dispose fix) merged to `main` on 2026-12-17 17:12 UTC and was back-ported to `46-x-y` as #56378 at 21:43 UTC (**MEASURED** – `gh pr list`). The port's `port-check origin/main` already fails on it (**MEASURED** – `surface-embed-fixes.md` §8.4). The `46-x-y` check passed earlier that evening, before the back-port, and 46.0.0-beta.6 came out at 22:27 UTC; so the 46 port very likely conflicts now too (**INFERRED** – not re-run, read-only rule). This is a live example of the upkeep cost behind decision 2, and it hit the exact files Surface Embed changes.
- **Electron 46's short life.** 46 reaches end of life on 2027-06-22 (**SOURCED** schedule). With 11–19 weeks of app work (**INFERRED** estimate), the first release on the build could land near 46's end of life; decision 4 already says the first release will most likely sit on a later line. Consistent, but it means the first *shipping* hop (46 → 48) may come before the first release (**INFERRED**).
- **No upstream contributions (decision 15) slows the exit.** The focus defect (crbug 508638062) and the transform-size defect are still in Chromium 162 (**MEASURED** in the port report and SOURCED in the upstream report). If nobody reports them, a future upstream Surface Embed `<webview>` may ship with them, and Erfana would need its patches longer – delaying decision 19's exit (**INFERRED**). Filing bug reports (not code) is a cheaper middle ground; owner's call.
- **Fix 4 is the likely last patch.** Because the outline patch adds Erfana-only DevTools commands and no upstream equivalent is planned (**INFERRED** – no Chromium feature request found in the material), it can keep Erfana on its own build after Surface Embed ships upstream. Decision 8's run-time fallback (in-page mark) makes it droppable; the owner should decide in advance whether the exit waits for it.

---

## 8. Verdicts on ADR 0014 decisions this area touches

| # | Decision | Verdict | Why |
|---|---|---|---|
| 1 | Target engine: Surface Embed only | **Holds** | Only option with the page inside the screen and a Chromium future; measured best UX on macOS and Linux. Windows, screen readers and IME still untested (decision 18 covers this). |
| 2 | Erfana ships its own Electron | **Holds (owner trade-off)** | Upstream still idle (measured 2026-12-19), so building is the only way to Surface Embed in 2027 H1. The scored comparison shows it wins only with UX weighted high; the port broke once already (#56291/#56378). |
| 7 | Safety net: native-view engine kept until the exit | **Holds with change (suggested)** | Consider stock `<webview>` with the same code as the fallback, so only one engine is tested; keep the native view only until stock `<webview>` is proven under Erfana's gate. |
| 8 | Select marks painted by Chromium | **Holds, with a note** | Measured 0 of 1,115 / 0 of 1,103 off (in-app captures; real-screen run pending). Works without Surface Embed – so it is also the patch most likely to delay the exit. |
| 12 | Today's engine is not frozen | **Holds** | B's remaining fixes (hide-while-scrolling, Windows menu layer) are cheap and keep the safety net usable. |
| 15 | No upstream contributions | **Holds with change (question)** | Makes the "wait for upstream" exit slower; bug reports without code are a cheap middle ground. |
| 19 | Exit when upstream ships Surface Embed and patches are not needed | **Holds** | Still the right exit; fix 4 may hold it back (section 7). |
| Context | "Today's native view" figures 283/381, 382/411 | **Wrong label** | Those were the native view inside the SE test build; stock 44.9.3 measured 13 of 329 (X11) and 0 of 41 (macOS). |

---

## 9. Questions for the owner

1. Accept that decision 2 is a value choice (UX over upkeep), and that a bad Windows / screen-reader / IME result would reopen it?
2. Should the safety net become "the same `<webview>` code on stock Electron" instead of the full native-view engine (section 6)?
3. Should Erfana file bug reports (no code) for the two Chromium defects, to shorten the road to the exit (section 7)?
4. Does the exit wait for an upstream outline feature, or does Erfana leave its build and fall back to the in-page mark once Surface Embed ships upstream?
5. Fix the mislabelled native-view numbers in ADR 0014's Context table?

---

## 10. Sources

- ADR 0014 – `git show origin/develop:docs/adrs/0014-browser-tab-on-surface-embed-in-an-erfana-built-electron.md`
- `.local/browser-tab-direction/`: `recommendation.md`, `surface-embed-macos-test.md`, `surface-embed-linux-test.md`, `surface-embed-erfana-test.md`, `surface-embed-fixes.md`, `surface-embed-upstream-and-shipping.md`, `own-electron-build-plan.md`
- `.local/electron-port/PORT-REPORT.md`
- `.local/browser-tab-rendering-alternatives/report.md`, `.local/own-embedded-browser-feasibility/report.md`, `.local/select-outline-without-page-injection/report.md`
- https://github.com/electron/electron/pull/54314 · https://github.com/electron/electron/pull/53841 · https://github.com/electron/electron/pull/56291 · https://github.com/electron/electron/pull/56378 · https://github.com/electron/electron/issues/56288 · https://github.com/electron/rfcs/pull/34
- https://releases.electronjs.org/schedule
- https://github.com/electron/electron/blob/main/docs/api/webview-tag.md
- https://github.com/chromium/chromium/commits/main/components/guest_contents · https://github.com/chromium/chromium/commits/main/components/surface_embed
- https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/windowed-vs-visual-hosting

---

## Challenge review

**Reviewer:** adversarial re-check, 2026-12-19. Read only; every command below was run today. Verdicts: **confirmed**, **weak** (true in part, or the source does not say what the report says), **refuted**.

### Verdict per claim

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | #54314 open, draft, CONFLICTING, REVIEW_REQUIRED, last update 2026-09-24; only Electron PR on Surface Embed | **Confirmed** | MEASURED – `gh pr view 54314 -R electron/electron`: OPEN, draft, `semver/major`, CONFLICTING, REVIEW_REQUIRED, updatedAt 2026-09-24T20:55:50Z, 1 comment. `gh search prs --repo electron/electron "surface embed"` gives only #54314 (plus an unrelated 2019 Chromium roll); `"SurfaceEmbed"` and issue search give nothing. |
| 2 | ADR's 283/381 and 382/411 came from the native view inside the SE build; stock 44.9.3 native view 13/329 (X11), 0/41 (macOS) | **Confirmed, with two caveats** | MEASURED – `surface-embed-linux-test.md` line 67, `surface-embed-macos-test.md` line 34. Caveats: (a) the Linux report itself calls the in-build native view "today's Erfana approach" (line 17), so the ADR copied the report's own wording; (b) **no stock native-view run exists on Wayland**, so the 382/411 figure has no stock counterpart – the correction can only say "unknown" for Wayland. The 20x jump (13 → 283 on X11) between stock 44.9.3 and the SE CI build is unexplained in the material (build: `46.0.0-nightly.20260924`, Chromium 155, CI arm64 artifact, no GPU). That also means Linux SE-build numbers and stock numbers are not like-for-like builds (INFERRED). |
| 3 | Stock 44.9.3 `<webview>` resize: 0/464 off on X11 (30/s under capture), 17/39 on macOS | **Confirmed** | MEASURED – same lines. Note the X11 stock run was effectively at 30 frames a second, so "0 of 464" is not comparable with the SE build's 60 Hz "0 of 355"; the report does flag this. |
| 4 | Fix 4: 0/1,115 direct, 0/1,103 `<webview>` guest, in-app captures only | **Confirmed; one mislabel in §3** | MEASURED – `surface-embed-fixes.md` §8.3 lines 353–354. But §3's table puts "0 of 1,115" in the column **"Stock 44.9.3 native view"**. Wrong: it ran on the patched `46.0.0-nightly.20260924` build, and "loaded directly" means the `BrowserWindow`'s own webContents (`fixes/4-select-outline-layer/measure/main.js` lines 174–179), **not a `WebContentsView`**. Option F ("outline patch on today's native view") is therefore INFERRED, not measured. Also, `capturePage` records the page's own compositor output, so it cannot show a page-vs-host gap at all (INFERRED from the method). |
| 5 | Host-drawn outlines trail one frame on SE; only an in-page mark is glued without a patch | **Confirmed** | MEASURED – `surface-embed-erfana-test.md` §1 lines 7, 25, 49–50, 106–107. Caveat the report omits: measured on a 30 Hz virtual display; at 60 Hz the lag in frames is "not measured" (line 17). |
| 6 | 39 stable 44.x releases 2026-08-25 → 2026-12-18; 26 list back-ports or a Chromium update | **Confirmed (as a proxy)** | MEASURED – re-ran `gh api --paginate repos/electron/electron/releases`, tags `^v44\.\d+\.\d+$`, body text matching `backport|chromium to|cve-|security`: 39 releases, 26 matches, 9 in the last 30 days. It is a text filter, not a count of security fixes. |
| 7 | 46 = Chromium 160, EOL 2027-06-22; 44 EOL 2027-03-02 | **Confirmed** | SOURCED – https://releases.electronjs.org/schedule (fetched today): 46 alpha 2026-10-23, beta 2026-12-07, **stable 2027-01-05**, EOL 2027-06-22, M160; 44 EOL 2027-03-02; 47 stable 2027-03-02 (the same day 44 dies). |
| 8 | #56291 merged 2026-12-17, back-ported as #56378; "port-check on origin/main already fails on it" | **Refuted (second half is stale)** | First half MEASURED: #56291 merged 2026-12-17T17:12:55Z to `main`; #56378 merged 2026-12-17T21:43:45Z to `46-x-y`. Second half: `electron-port/PORT-REPORT.md` § "Update 2026-12-17 night – upstream #56291 reconciled; port-check green on both targets" – the conflict was resolved the same night by a scripted resolver (`tools/resolve_56291.py`, called from `tools/port.sh`), and `port-check origin/main` **passes** (`6a4fc0ade2`, later `2f684b58dc`, `a433d84d42`). The report quoted `surface-embed-fixes.md` §8.4, which was written before that update. |
| 9 | The 46 port "very likely conflicts now", since its last check ran before #56378 | **Refuted** | MEASURED – PORT-REPORT § "late night" and § "2026-12-18" record `port-check.sh origin/46-x-y` at **`f540ec4137` → PASS**. `gh api repos/electron/electron/compare/3f87d8f…(#56378 merge)...f540ec4137` → `ahead_by 1, behind_by 0`: that ref **contains** the back-port (it is #56387, 2026-12-17T21:45:58Z). So the 46 check did run after the back-port, and passed. The resolver note also says "If #56291 is backported to 46-x-y, the same resolver handles it". |
| 10 | GuestContents not removed (last change 2026-09-11); Chromium plans removal in early 2027 | **Weak – facts right, inference wrong** | MEASURED – `gh api repos/chromium/chromium/commits?path=components/guest_contents`: last commit 2026-09-11. SOURCED – the embedder-dev post (fetched today) says "We expect to remove GuestContents in early 2027". **But the same post says GuestView is not deprecated** ("Surface Embed is NOT a drop-in replacement for GuestView … we strongly encourage you to evaluate"), and stock Electron `<webview>` does **not** use `components/guest_contents`: Electron `main` `shell/browser/web_view_guest_delegate.cc` uses `content::WebContents::AttachInnerWebContents` and `BrowserPluginGuest`; `gh search code --repo electron/electron GuestContents` finds nothing. So the report's use of this fact (§4.3 "the plumbing under it … is what Chromium is retiring; removal planned early 2027", §6 "Cost") is **not supported by the cited source**. No source found that dates removal of inner WebContents / BrowserPluginGuest. |
| 11 | #53841 open, api-review approved, no-backport; cannot reach 44–46 | **Confirmed (labels); landing line INFERRED** | MEASURED – `gh pr view 53841`: OPEN, not draft, labels `semver/minor`, `api-review/approved ✅`, `no-backport`, updated 2026-11-20. "Cannot reach 44–46" follows from `no-backport` (labels can change; INFERRED). |
| 12 | WebView2 Visual hosting composes into the app's visual tree; app forwards mouse/touch/pen; Windows only | **Confirmed** | SOURCED – the cited learn.microsoft.com page (fetched today): "no spatial inputs (such as mouse, touch, or pen) are sent to the WebView2 control, unless the app manages such input". `updated_at` meta 2026-05-27 (the page's `ms.date` is 2024-10-02; both exist). |
| 13 | Streamed headless Chrome: 62–79 ms click to picture (limit 50 ms), ~2 cores per tab, drop-downs missing | **Confirmed, slightly mis-framed** | MEASURED (earlier run) – `own-embedded-browser-feasibility/report.md` lines 214–215: 62–79 ms is the **median**, measured at 2x on the Mac; the limit is **p95**, where it measured 72–92 ms; 2.3 cores and 33 MB/s. Comparing a median with a p95 limit understates the miss; the verdict is unchanged. |
| 14 | ADR path wins only with UX x3 (23 vs 22); with equal weights B (18) or D (17) beat it (13) | **Weak** | Arithmetic re-done: correct for every row. But all scores are the author's judgement (INFERRED), and a 1-point margin is inside that noise. Two inputs are shaky: (a) option C's Risk 3 and option A's relative advantage rest on the GuestContents argument refuted in row 10 – raising C's Risk to 4 gives C 16 / 22, tying B and one point behind A; (b) A's UX 5 counts results that are untested on Windows, with screen readers and with real IME, and two of A's UX failures (focus hand-back, CSS scale) need Erfana patches or CDP. The report states it is a value judgement; it should not be read as a ranking. |

### Important things the report missed

1. **The port was compiled and tested after all.** The report (§4.1) says the 46 port "applies but was never compiled". PORT-REPORT's later sections record macOS arm64 **release builds** of `v46.0.0-beta.5` + the series, a lib type-check failure found and fixed, and `spec/webview.spec.ts` run (125 → 126 passing after the new fix). The "never compiled" line is from the 2026-12-17 header and is stale.
2. **There are six Erfana fixes, not five.** Fix 6 (`<webview>` element fullscreen mirror, Electron-side, +18 −4) was added 2026-12-18 after a spec failure on the 46 release build. It is another patch outside Surface Embed's own scope that the exit (decision 19) must account for; it was not run on Linux or Windows.
3. **Erfana's stock Electron is already 2 months behind.** `package-lock.json` on `origin/develop` pins **electron 44.9.3** (released 2026-10-21). Since then there have been **17** newer 44.x releases, **10** with back-port/security text (same `gh api` filter). The ADR's "rebuild within 3 days of an upstream security release" is far stricter than the project's current practice on stock. This matters for decision 2 (the maintenance score assumes the duty will be met) and makes the "security 5" score for B optimistic as practised today.
4. **The Windows test window closes soon.** `own-embedded-browser-feasibility/report.md` line 139 notes the #54314 CI Windows artifacts can be downloaded only until **2026-12-23** (not re-checked). The report names Windows results as one of two things that can flip the decision, but does not flag this deadline.
5. **No stock Wayland baseline.** Neither stock native view nor stock `<webview>` was run on Wayland. The Wayland case for Surface Embed is therefore "SE build vs native view in the same SE build" only.
6. **Electron 46 stable date** (2027-01-05, SOURCED schedule) is missing; it bounds when a 46-based Erfana build can be on a stable, not beta, base.
7. **Embedder-dev scope.** The post is addressed to embedders using GuestView or GuestContents and says Surface Embed is for "trusted WebUI documents". Whether an Electron app's renderer counts as such, and what security review #54314 needs because of it, is not discussed in the report (INFERRED gap).

### Net effect on the report's conclusions

- Decision 1 verdict: unchanged.
- Decision 2 verdict: the "port broke within a day" example (§7) is weaker than presented – it was fixed by script the same night and both port checks are green. The upkeep cost is still real (it needed a person and a new script), but it is not evidence of an open break.
- Option C / safety-net (§6): its "limited future" is **not shown** by the cited source. Stock `<webview>` as the safety net looks somewhat stronger than the report says; it still has the measured macOS resize problem (17/39).
