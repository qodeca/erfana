# ADR 0014: The browser tab runs on Chromium Surface Embed in an Erfana-built Electron

- **Status**: accepted (owner decisions, 2026-12-17) – all items decided, including the four that were open in the first draft (build machines, codecs and lawyer review, upstream contributions, HTML preview move). Supersedes the "no fork, no own engine" stance in the context of [ADR 0011](./0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md) (decision 7) and in the internal browser-tab research notes of 2026-12-17; **decisions 4, 6, 7, 13, 14, 15 and 17 amended 2026-12-19** (owner): ship on the Erfana build with no Electron update before it, weekly security release, no user-facing engine switch, no legal gate, no reports upstream, build repository renamed `qodeca/erfana-engine` – see [Amended 2026-12-19](#amended-2026-12-19-by-owner-review-ship-line-security-cadence-safety-net-legal-repository-name)
- **Date**: 2026-12-17
- **Deciders**: Marcin Obel (owner), Claude Code
- **Related**: [ADR 0011](./0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md) · [ADR 0007](./0007-pick-overlay-engine-drawn-through-cdp.md) · [spec 025](../../specs/spec-t4-025-built-in-browser/requirements/02-requirements.md) 025-NFR-001, 025-NFR-002, 025-FR-054, 025-AC-047, 025-AC-073 · [#530](https://github.com/qodeca/erfana/issues/530) (UAT U19) · [electron/electron#54314](https://github.com/electron/electron/pull/54314) · [docs/security.md](../security.md)

## Context

Each browser tab shows its page in a separate native view (a `WebContentsView` – a window-like layer that Electron places on top of Erfana's own screen). Erfana cannot paint over that layer and cannot move it in the same frame as the rest of the app. That one fact is behind about 15 workarounds:

- **Menus, toasts and dialogs** cannot sit over a live page, so Erfana swaps in a still picture or draws them in extra see-through layer views (the menu layer, toast layer and find layer of ADR 0011's 2026-12-14 amendment).
- **Dragging and resizing panels** moves the page one frame late, which shows as gaps and "swimming" at the page edge.
- **The Select outline** is drawn in see-through helper windows that lag behind scrolling and need Linux (Wayland) special cases; the selected mark had to move into the page itself (#530 U19) to stop the lag.
- **Keys and focus** are re-routed by hand in the main process.

Apps that feel smooth keep the page *inside* their own screen as an ordinary element; apps that keep it as a separate native layer carry the same kind of workarounds. Chromium now has a new way to do this: **Surface Embed**, which draws a page as a layer inside the host page. Electron's draft change [#54314](https://github.com/electron/electron/pull/54314) rebuilds `<webview>` on it, but the draft has been idle since 2026-09-24, has no reviews and no longer merges cleanly. The earliest stable Electron with it is likely Electron 48 (around late April 2027) and more likely 49 or 50 (inferred).

We tested the draft's builds against today's engine. Measured results, macOS and Linux (X11 and Wayland):

| Check | Surface Embed (test build) | Today's native view |
|---|---|---|
| Page edge off the panel edge during a 5-second panel resize | 0 of 38 frames (macOS, 30 Hz); 0 of 355 (Linux X11) and 0 of 566 (Linux Wayland), 60 Hz | 283 of 381 and 382 of 411 frames off (Linux) |
| An Erfana menu over a live, animating page | Drawn with no still picture | Needs a still picture or a separate layer view |
| Per-project browser profile, main window stays sandboxed | Works through an attach gate | – |
| Closing pages with the debugger attached | No crash in 56 + 50 cycles | – |
| Select outline drawn by Erfana outside the page, during scroll | 1 frame behind; an in-page mark 0 frames | 1 frame or more idle, 3–6 frames on busy pages |

Windows, real screen readers and real Asian-language typing have **not** been tested yet.

The earlier research recommended the opposite of what this record decides: stay on stock Electron, try stock `<webview>` first, and treat Surface Embed as a later swap, because carrying a modified Electron means a three-OS rebuild for every Electron security release. ADR 0011 decision 7 rejected custom page dialogs for the same reason ("a patched Electron … adds a fork to the 14-day security duty"). The owner has now weighed that cost against the workarounds and chosen to carry the build.

## Decision

1. **Target engine: Surface Embed only.** The browser tab moves to a `<webview>` hosted through Chromium Surface Embed. Stock `<webview>` (on the old guest plumbing) is not a goal, and neither is keeping today's native `WebContentsView` as the long-term engine.
2. **Erfana ships its own Electron build.** The build is upstream Electron with [#54314](https://github.com/electron/electron/pull/54314) ported on top, plus Erfana's own fixes. Chromium changes travel as patch files in Electron's own `patches/` system (`patches/chromium/` and the `.patches` list), so there is no separate Chromium fork. No Erfana-only Electron API is ever added: Erfana uses the public `<webview>` API, so stock Electron can replace the build at any time. The one accepted exception is the Erfana-only DevTools protocol (CDP) commands added by the outline patch (decision 8); Erfana detects them at run time and falls back to the in-page mark where they are missing.
3. **Always able to move to the newest Electron and Chromium** (owner: "ensure we will be able to update our own Electron and Chromium to the newest version at all times"). The patch set stays small and is rebased continuously, so Erfana can always move to the newest Electron and Chromium. No change may pin Erfana to an old line. A weekly canary tries the patches on Electron's `main` branch and reports any that no longer apply or build.
4. **Base line: Electron 46, then every second major line.** (amended 2026-12-19 – the text below is superseded where [Amended 2026-12-19](#amended-2026-12-19-by-owner-review-ship-line-security-cadence-safety-net-legal-repository-name) differs) The pipeline starts on the 46 line and follows every second Electron major line (46 → 48 → 50 …), not every one; the weekly canary of decision 3 keeps the patches ready for the newest line in between. The first Erfana release on the build will most likely sit on a later line (inferred), since each line lives about 24 weeks.
5. **Build targets: three.** macOS arm64 and Windows x64 (what Erfana ships) and Linux x64 (for the required Linux tests). Other targets are not built.
6. **Security time limits** (amended 2026-12-19 – the text below is superseded where [Amended 2026-12-19](#amended-2026-12-19-by-owner-review-ship-line-security-cadence-safety-net-legal-repository-name) differs) (these tighten and replace the single 14-day figure of 025-NFR-002 for the own build):

   | Step | Limit |
   |---|---|
   | Own Electron build after an upstream Electron security release | 3 days |
   | Erfana release after a high or critical security fix | 7 days |
   | Erfana release after any other security fix | 14 days |
   | If a limit will be missed | Release on stock Electron with today's engine instead |

7. **Safety net.** (amended 2026-12-19 – the text below is superseded where [Amended 2026-12-19](#amended-2026-12-19-by-owner-review-ship-line-security-cadence-safety-net-legal-repository-name) differs) Today's native-view engine stays buildable on stock Electron, behind a switch, until the exit – not only until the own build has proven itself. It is the quick answer to a missed security fix.
8. **Select marks painted by Chromium.** The Select outline, the hover outline and the "…" bubble are painted by a Chromium patch in the inspector-overlay layer, tied to the element's own scroll and transform state (its property-tree state), so they move in the same frame as the element (0-frame lag – the outline, hover outline and bubble all stay glued while scrolling) and nothing is added to the page. The patch adds Erfana-only DevTools protocol commands to drive the marks (accepted); Erfana detects them at run time and, where they are missing, falls back to the in-page mark. Until the patch ships, today's native-view browser keeps the in-page selected mark (#530 U19), and 025-AC-073 ("nothing in the page's document") is accepted as failing for that mark.
9. **When to ship.** The new engine ships as soon as the browser work is done. There is no shadow-mode gate before the first release; the security limits of decision 6 and the safety net of decision 7 apply from that release on.
10. **`<webview>` in the main window, behind a strict attach gate** (changes 025-NFR-001). The `webviewTag` is switched on for the main window once the hostile-page and attack tests pass. Only an attach that main has armed is accepted; the gate replaces every guest setting with a fixed one and sets the session; and the risky guest methods (for example `executeJavaScript`, `insertCSS`, `downloadURL`, `capturePage`, `sendInputEvent`) are shadowed so Erfana's renderer cannot call them on a page.
11. **New tabs opened by a page load fresh.** On the new engine, a link that opens a new tab loads its address fresh in that tab; a page-opened tab is not handed over (so, rarely, a form posted into a new tab arrives as a plain load). Accepted. Pop-ups that need their opener (for example sign-in windows) stay native windows.
12. **Today's engine is not frozen.** The native-view engine keeps getting improvements, not only security fixes, until the new engine replaces it.
13. **Build machines and how a build runs.** This is a one-person project. Builds run on the owner's own three machines – macOS arm64, Windows x64 and Linux x64 – and nothing is bought or rented. Each build is started by hand with scripts, and an AI agent runs it on each machine; there are no self-hosted CI runners. Build outputs are stored as GitHub Releases on the public `qodeca/erfana-engine` repository (renamed from `qodeca/erfana-electron` on 2026-12-19), with a `SHASUMS256.txt` and its minisign signature, and Erfana pins their hashes.
14. **Codecs and legal review.** (amended 2026-12-19 – the text below is superseded where [Amended 2026-12-19](#amended-2026-12-19-by-owner-review-ship-line-security-cadence-safety-net-legal-repository-name) differs) Video codecs (H.264/AAC) are set the same as in stock Electron. A lawyer reviews the source duty, codecs, the naming of the build and repositories, the generated licence list and export rules before the first release.
15. **No upstream contributions.** All patches – the port of #54314 and Erfana's fixes – stay in Erfana's own copies; nothing is offered to Electron or Chromium.
16. **HTML preview moves second.** After the browser tab ships on the new engine, the HTML preview moves to Surface Embed as a second project, which retires the menu layer, find layer and overlay guard there too.
17. **Source is public.** The build material is published in the public repository [`qodeca/erfana-engine`](https://github.com/qodeca/erfana-engine) (formerly `qodeca/erfana-electron`), to meet the GPL source duty for every shipped build.
18. **Evidence standard.** Any claim about Surface Embed – that it works, is smooth, or is safe on a given OS – must be measured and recorded, not inferred.
19. **Exit.** Erfana returns to stock Electron when it ships Surface Embed (a stable line with `<webview>` on Surface Embed) **and** Erfana's patches are no longer needed. Then the build pipeline stops, the repository is archived (source and binaries stay online as long as old Erfana versions are downloadable), and the native-view engine and its workarounds are deleted.

## Amended 2026-12-19 by owner review: ship line, security cadence, safety net, legal, repository name

**Found.** The plan for the switch was re-checked on 2026-12-19 by research agents and an owner interview. The owner chose to move faster: ship on the Erfana build, keep no Electron update before it, carry no user-facing fallback, and take the legal review on himself. Where this section and the decisions, consequences or risks above and below disagree, this section wins.

| Decision | Change |
|---|---|
| 4 (base line) | The first release on the new engine ships on Erfana's own Electron 46 build, with all Erfana patches. It does not wait for the newest stable line. Moving to 48, then 50, is a rebase of the patch set onto that line. Until that release, Erfana ships no Electron update at all: it stays on Electron 44.9.3, with no 44.x patch release and no move to stock 46 or 48. This suspends 025-NFR-002 for today's engine until the switch, an accepted risk (Electron 44 support ends 2027-03-02, tentative). |
| 6 (security limits) | The 3/7/14-day table and its stock-Electron fallback row are replaced. The clock starts at each upstream Electron security release of the line Erfana ships. A security release goes out every week (Thursday); every security fix ships within 7 days, and within 2 days when the upstream release notes say an exploit exists in the wild. The separate 3-day "own build" step is dropped. When the owner does not answer within 48 hours, the agent that coordinates the release on the owner's machines may publish a security release whose checks are all green. A missed limit is reported to the owner; there is no stock-Electron release to fall back on. These limits apply from the first release on the new engine. |
| 7 (safety net) | The native-view engine stays in the code behind an internal switch, not a user setting: users get no "classic engine" option. No fallback release on stock Electron is planned or rehearsed, so the switch is no longer "the quick answer to a missed security fix". Whether the native-view engine is still built and tested on stock Electron is left to the migration design. |
| 13, 17 (repository) | The build repository is renamed `qodeca/erfana-engine` (formerly `qodeca/erfana-electron`; GitHub redirects the old URL). |
| 14 (legal) | The owner takes the legal responsibility, including codecs and export rules. A lawyer review is not a release gate. The technical duties stay: codecs set as in stock Electron, the generated licence notices, a source tag per build, and a build name that is not "Electron". |
| 15 (upstream) | Extended: no bug reports to Chromium or Electron either, only private patches. |

### Measured on the first Electron 46 test builds (2026-12-19)

The builds are of `electron/electron` branch `46-x-y` at `9001cc02c6`, with the patch series of `qodeca/erfana-engine` branch `fix/resolve-56378-46xy`; they are test builds and were not published. The checks are Electron's own spec subset (gate G1) and the Surface Embed probe (gate G3) of that repository's `build/BUILD.md`; the reports stay in each build machine's build log folder.

- **macOS arm64:** spec subset 967 passed, 0 failed. Probe passed: 0 of 301 frames with a gap during a resize (the native view: 10 of 51), focus returns to the host 5 of 5, 50 remounts of a busy site with 0 failed DevTools commands.
- **Linux x64** (X11 and Wayland, in a container): spec subset 971 passed, 2 failed, both on the list of known host failures (font fallback, a USB device). Probe passed with 0 gap frames; 0 to 5 of about 3,730 DevTools commands were refused with "target closed while handling command" during remounts.
- **Windows x64:** spec subset 959 passed, 1 failed – the UNC path test, which needs administrator rights for `net share` (a known host failure; the series has no UNC code). Probe passed on every check that runs on Windows: the guest is a Surface Embed (`application/x-chromium-surface-embed`); during a resize, 161 frames with none dropped against the median frame time (the gap count from OS screenshots is macOS-only and did not run); 56 of 56 attach and detach cycles with every guest destroyed; 50 remounts of a busy site with 1 of 2,516 DevTools commands failed (its error text was not recorded). Input sent through DevTools reaches the page; input sent with `sendInputEvent` to the host page does not – not yet compared with macOS, so whether this matters is open. The macOS-only checks (OS screenshots, app switching through AppleScript) did not run.

**Requirement from the measurement.** A DevTools command refused with "target closed while handling command" while a page closes is a normal answer, and the app treats it as one: no error shown, no retry loop.

## Consequences

- **The workarounds go.** On the new engine, menus, toasts, the find bar and dialogs become ordinary Erfana UI over a live page; the still pictures, layer views, helper windows and most hand-made key routing of ADR 0011 are retired for the browser tab. ADR 0011 stays in force for today's engine and for the HTML preview until they move.
- **Set-up cost: about 23–34 person-days** (estimate) for the build pipeline on three targets, on top of the app work to move the browser tab.
- **Running cost: about 6–12 person-days a month** (estimate). The research estimated roughly USD 500–700 a month for rented build machines plus a dedicated Mac; with the owner's own machines (decision 13) that spend falls away, and the machines' upkeep is not estimated. Each move to a new Electron line (every second line: 46 → 48 → 50) is a rebase of the patch set onto that line.
- **Two engines for a while.** The safety net means two browser back ends, both tested and both still improved (decision 12), until the exit; deleting the native-view code (an estimated 3,000–4,000 lines) waits until then.
- **A new trust direction.** With the page inside Erfana's screen, Erfana's own renderer could drive a signed-in page. The attach gate and shadowed guest methods of decision 10 are required before the engine ships.
- **Every patch is ours to carry.** With no upstream contributions (decision 15), the patches never shrink by being merged upstream; only an upstream change that makes one unneeded removes it. Decision 3 keeps that load small.
- **Legal duties.** Shipping a modified Electron inside a GPL app means publishing the exact source for every release, shipping the generated licence notices, and naming the build so it does not look like official Electron.

**Risks**

| Risk | Mitigation |
|---|---|
| Falling behind on an Electron security fix (no shadow-mode period before the first release) | A weekly security release; the 7-day and 2-day limits; the agent may publish an all-green release after 48 hours without an owner answer (Amended 2026-12-19). No stock-Electron fallback release |
| A one-person project: only the owner's machines and agents can update the build | Scripted builds run by an agent on each machine; a written runbook; the weekly canary; the 48-hour agent publish rule |
| Chromium rebases break the port or the patches (the draft is unfinished and may be reshaped upstream) | Small patch set rebased continuously; a recurring check against the newest Electron releases (decision 3); keep the old engine switchable |
| Windows-only problems, screen readers or IME worse than today | Windows spec subset and probe measured (see [Measured on the first Electron 46 test builds](#measured-on-the-first-electron-46-test-builds-2026-12-19)); screen readers and IME (input for languages such as Chinese or Japanese) not yet tested; measured three-OS checks before shipping |
| Upstream ships soon after Erfana does | The exit is a version change: no Erfana-only Electron API is used, and the outline patch's CDP commands already have a run-time fallback |

## Alternatives considered

- **Stay on the native view (`WebContentsView`).** No build to carry, but every overlay, drag and Select problem keeps its workaround, and the measured edge gaps (283 of 381 frames) stay. Rejected as the target; kept only as the safety net.
- **Stock `<webview>` on stock Electron.** The earlier recommendation. It keeps the page inside Erfana's screen without a custom build, but it runs on guest plumbing Chromium is retiring, needed its own proof of concept, and would later need a second move to Surface Embed. Rejected as a goal by the owner.
- **Wait for upstream Electron to ship Surface Embed.** No build cost, but the draft is idle with no date; likely Electron 48–50 (mid-2027) at the earliest (inferred), so the workarounds would stay for months with no guarantee. Rejected; it is the exit condition instead.
- **Build Erfana's own browser engine** (a second engine such as CEF, WebView2 or WKWebView, a streamed hidden Chrome, or off-screen rendering of the page). These either keep the separate-native-layer problem and add an engine to patch, or were measured too slow (62–79 ms click to picture against a 50 ms limit), or take away screen-reader access. Rejected.


## References

- Internal research notes (2026-12-17): the browser-tab recommendation, the Surface Embed decision plan, the own Electron build plan, the upstream-and-shipping report, the macOS and Linux test reports, and the #530 polish owner decisions
- [electron/electron#54314](https://github.com/electron/electron/pull/54314) – "refactor: host `<webview>` guests through Surface Embed" (draft)
- Electron's patch system: `docs/development/patches.md` in the Electron repository
- [ADR 0011](./0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md) – the native-view surfaces and key routing this record replaces for the browser tab
- [ADR 0007](./0007-pick-overlay-engine-drawn-through-cdp.md) – the pick overlay drawn through the DevTools protocol

## Amended 2026-12-24 by the owner: the old engine is dropped

Owner: "I completely switch to the new engine. completely drop the old one." This ends the parts of decisions 7 and 12 that keep today's native-view engine for the browser tab behind a switch.

- Erfana installs, tests and packages only its own build; no setting, variable or per-OS table picks another one.
- Every tab the user opens runs in a `<webview>`. A tab a page opened (decision 11 as changed by owner decision A8-Q2), a popup window and the HTML preview stay native views, so the menu layer stays for them.
- The escape from a bad build is an earlier engine tag in `electron-engine.lock.json`, not stock Electron.
- An Erfana build on an upstream Electron beta may ship: the owner does not count it as a beta ([owner-decisions.md](../engine/owner-decisions.md) § 2026-12-24). The engine release itself must be promoted from a GitHub pre-release first.
