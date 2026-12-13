# ADR 0011: Erfana surfaces around and over the page view, and key routing in the main process

- **Status**: accepted (owner decision, 2026-11-03) – revised 2026-11-02 after the expert panel; decision 7 amended 2026-11-03 for the engine-probe results of commit 8 (native page dialogs in v1, owner decision Q6); decision 6 amended 2026-11-26 for Phone and Tablet device mode (#499); **decisions 1, 5 and 10 amended 2026-12-13** (owner, #507/#508): zones are toolbar, page area and status bar – see [Amended 2026-12-13](#amended-2026-12-13-by-507508-zones-are-toolbar-page-area-and-status-bar)
- **Date**: 2026-11-03
- **Deciders**: Marcin Obel (owner), Claude Code
- **Related**: [spec 025](../../specs/spec-t4-025-built-in-browser/requirements/02-requirements.md) 025-FR-011, 025-FR-012, 025-FR-014, 025-FR-019, 025-FR-030, 025-FR-031, 025-FR-047 to 025-FR-054, 025-FR-057, 025-FR-058, 025-FR-065 · [design note](../designs/browser/README.md) § Anatomy, § Key-routing states made visible · [Layering card](../design-system/system/foundations/layering.html) · [ADR 0007](./0007-pick-overlay-engine-drawn-through-cdp.md) · [ADR 0008](./0008-freeze-with-debugger-pause-after-capture.md) · [solution design](../../specs/spec-t4-025-built-in-browser/architecture/001-solution-design.md) § 4, § 7

## Context

A `WebContentsView` is composited above the window's own renderer, so no Erfana DOM – toast, dialog, settings, context menu, command palette – can draw over a live page (Layering card). The HTML Preview solves this with `OverlayGuardService` (the single owner of preview show and hide, driven by the occluder store), `toastPlacement` (reads preview rectangles) and still frames. 025-FR-054 forbids drawing inside the page's document.

While the page has focus, keys go to the page's process; 025-FR-047 to 025-FR-052 define five routing states and 025-FR-054 requires routing in main with `before-input-event`. On macOS, Cmd+Q, Cmd+H, Cmd+Option+H and Cmd+M are application-menu roles.

## Decision

### Surfaces

1. **Three zones.** Above the page: Erfana DOM only (navigation row, reserved pick row, find row, strip rows). Page area: the native view inside a 4 px frame drawn in DOM in the gutter outside the view. Over the page area: only a still image.
2. **One guard for every native view** (before any browser UI ships). `OverlayGuardService` is generalised from preview views to all native views – preview and browser – with one visibility API per kind; `toastPlacement`'s `readPreviewRects` becomes `readNativeViewRects`; the drag freeze and the window-edge resize hold apply to browser views too. Any app overlay (toast, dialog, settings, context menu, command palette, full-screen image) therefore swaps the browser view for its still image exactly as for a preview. An e2e test opens Settings and a toast over a browser tab and checks both are visible.
3. **How the page leaves the screen.**
   - **Pick menu, instruction dialog, right-click menu, toolbar menus and suggestions that cross the page area**: the view is **moved off-screen** with `setBounds` (outside the window's content area) after the still image has painted, so the engine keeps it visible and focused – no `visibilitychange`, hover content stays open. Commit 8 probes that an off-screen view keeps `document.visibilityState === 'visible'` on all three platforms; if not, detach is used and the consequence is recorded. A toolbar menu over the page area must open within 100 ms including the capture (`bench`).
   - **Hidden tabs** (another editor tab active): the view is **detached** (`removeChildView`), never kept off-screen, so hidden tabs cost no compositing.
   - **Return**: the view is put back at its acked bounds and the still image is dropped after two presented frames (the delay is measured in commit 8), so there is no flash of an old frame.
4. **Strip rows push the view in one step**; main records each shift for the click guard. **While a pick menu or dialog is open, new site requests are held** and the pick row shows a "1 site request waiting" chip; they enter the strip when the menu or dialog closes (spec change S-28), so the page area never shifts under the still image.
5. **The pick row is always reserved**; Erfana pages (empty tab, certificate, load-error, crashed) are DOM in the page area with the view detached.
6. **Width presets and the page's size** (amended 2026-11-26, owner decision, #499; first amended 2026-11-25, #497): the page view never leaves the page area. **Phone and Tablet** copy Chrome DevTools device mode (025-FR-012). Main sends `Emulation.setDeviceMetricsOverride` with the device's size, pixel ratio and screen size, `mobile: true`, positions 0, **`dontSetVisibleSize: true`** and a `scale` that fits the device into the page area (the smaller of 1, area width ÷ device width, area height ÷ device height). With `dontSetVisibleSize` the engine leaves the view at the bounds main gave it and draws the scaled page inside them; main places the view at the scaled size, centred in the area, so no page pixel can leave the area. Input is mapped by the engine. The scale is sent at most every 50 ms during a resize with a final exact value, and queued while the page is frozen. **Full width** sends no metrics. The 2026-11-25 width-only path (`webContents.enableDeviceEmulation` with `screenPosition: 'desktop'`, the preset width as view size, `scale` = area width ÷ preset width) stays as the **fallback only**, when the device path times out twice, fails its check or the debugger detaches; the toolbar then shows "Width only". **The 2026-11-25 spill** was a missing flag, not a limit of the engine: that probe sent `setDeviceMetricsOverride` without `dontSetVisibleSize`, and Chromium's handler (`emulation_handler.cc`) then resizes the visible widget to the emulated size, which draws outside the view. The first design – a parent `View` that clips a wider view, plus an Erfana horizontal scrollbar – does not work: on macOS a parent `View` does not clip its child page view. **The screenshot** at Phone and Tablet is taken with `Page.captureScreenshot` (no clip), which returns the device size times the pixel ratio but does draw outside the view while it runs; main therefore holds the page view out of the window for the capture (`TabViewFrame.holdOut`, the still image covers the area, ADR 0011 decision 1) and keeps `webContents.capturePage()` (the view-size image) as the fallback when it fails or takes over 3 s. Probe results: [Probe results (#499, 2026-11-26)](#probe-results-499-2026-11-26). An e2e test samples real screen pixels around the panel in every fit case and during a capture. **Landscape** (owner decision, 2026-11-27, #499 addition): the fit covers the two landscape presets unchanged – the same formula on 844 × 390 and 1024 × 768, the view centred in the area, which for a turned device usually means a band above and below it. A **rotation** between a device's portrait and landscape presets re-places the view at the turned size and re-sends in place – the partner's metrics, the page-scale reset after them, the same identity – with no reload; when the values in force are unknown (DevTools open, a failed check, a timed-out command outstanding) the full set is sent in place instead. For under one round trip the view is already turned while the page still draws the old orientation, so the page can look cropped at an edge; it cannot spill, because with `dontSetVisibleSize` the page draws only inside its view. Probe results: [Probe results (#499 addition, 2026-11-27)](#probe-results-499-addition-2026-11-27); the e2e band test also samples five rotations and one with DevTools open.
7. **Page dialogs – native in v1 (owner decision Q6, 2026-11-03).** The commit-8 probe showed Electron always opens its own box for `alert` and `confirm`, even when a CDP client answers the dialog through `Page.handleJavaScriptDialog`, and that `prompt()` throws with no event. Replacing the native dialogs would need a patched Electron, which adds a fork to the 14-day security duty (025-NFR-002). So v1 ships the native dialogs (spec change S-10, accepted). Erfana still turns `Page` on to learn that a dialog is open, so the hang probe is suspended and a page blocked on a dialog is never reported as "not responding"; `safeDialogs: true` gives the native box a "prevent more dialogs" checkbox (`src/main/services/browser/dialogs/pageDialogs.ts`). `beforeunload` goes through `will-prevent-unload` (Leave repeats the action with a one-shot `preventDefault`). Quitting Erfana does not ask (spec change S-31). `window.print` and the media-capture end signal have no route (spec change S-32, accepted).
8. **Full screen fills the page area**: `disableHtmlFullscreenWindowResize: true` in the view settings (spec change S-3). Not reachable in pick mode.
9. **Popups** are Erfana windows of their own **kind** (`browserPopup`), loading a separate renderer entry with a minimal preload; the IPC registry checks each channel against the allow-list of the sender's window kind (`main`, `screenshotOverlay`, `browserPopup`), so a popup host can reach only the `browser-tab:popup*` channels. The page view is created through `setWindowOpenHandler`'s `createWindow` (keeps `window.opener`) and has its own popup-kind CDP session. All page-requested `left`/`top` are ignored and `content-bounds-updated` is prevented and re-clamped (spec change S-22). The window gets a dark `backgroundColor`, shows on first paint, and grows by the strip's height so the requested content size is the page's.
10. **Focus rules.** While the dialog is open, the tab's other zones are `inert`; while the menu is open they stay live and a click there closes it. Strip rows do not take focus on arrival, with the two exceptions the design note fixes: the sign-in box after a navigation the user started, and the leave-page prompt (focus on **Stay**) because it answers the user's own action; page dialogs take focus only when their tab is active and focus is already in the page.

### Keys and mouse

11. **One router per page view in main** (`browserKeyRouter.ts`): per key-down, page / erfana / drop, from the tab's routing state, the frozen flag and the IME flag; matching by produced character with physical-code fallback, from `src/shared/browser/browserKeys.ts`. When a key-down is consumed or dropped, its **auto-repeats and matching key-up** are dropped too.
12. **macOS application roles from the page.** `setIgnoreMenuShortcuts(true)` while the view is focused; the router itself performs Cmd+C, V, X, A, Z, Shift+Z (`copy()` … `redo()`), Cmd+Q (the app's graceful quit path), Cmd+H (`app.hide()`), Cmd+Option+H (hide others) and Cmd+M (minimise the window).
13. **Menu, dialog and toolbar states** run in Erfana's renderer (`useBrowserKeys`). The renderer reports "toolbar focus in browser tab N" to main, and a `before-input-event` on Erfana's own window applies the browser keys there with `preventDefault`, so the app menu's reload or zoom never acts on Erfana while a browser toolbar has focus.
14. **Reserved keys** (tab switching, focus-panel shortcuts, F6) are forwarded to the renderer as named actions. A probe in commit 8 checks whether Tab from the page's last focusable element leaves the view; F6 is the documented route either way (tooltip and user guide).
15. **Esc in full screen or pointer lock** exits it and is consumed.
16. **Mouse.** `before-mouse-event` applies the 500 ms click guard after a row shift (press and its release dropped; in pick mode the note "The page moved – click again"). The **first-click rule** applies only when keyboard focus came from **outside the browser tab** (the renderer reports where focus came from), never from the tab's own toolbar; a click it drops shows the same note. The popup blocker's activation tracker counts only presses the page actually received.

## Amended 2026-12-13 by #507/#508: zones are toolbar, page area and status bar

**Found.** The browser toolbar carried text and statuses (the pick label, banner, chips, the preset name and the scale), which made it busy and unlike the app's other icon-only toolbars. #508 moves them to a status bar and #507 and #509 replace the pick panel with the shared Select menu and dialog.

**Decision 1 (zones) now reads.** **Toolbar** – Erfana DOM only: the navigation row and the pick row, which now hold icon buttons and the address field and form one `role="toolbar"` with a roving tabindex (one Tab stop) – then the find row and the strip rows, unchanged. **Page area** – the native view inside its frame, which is now a 2px dashed violet line while Select mode is on (dotted while focus is outside the tab), so it differs from the solid Focus card ring. **Status bar** – a new Erfana DOM zone at the bottom, `.erf-status-bar` at `--header-height` (the Status bar card), always shown and empty at full height when there is nothing to show, so the page never jumps. The page area is that much shorter, and the Phone and Tablet fit scale of decision 6 uses the shorter area. Over the page area, still only a still image.

**Decision 5 (the pick row is always reserved)** stands for the pick row, which keeps the Select mode toggle and the width button. The "1 site request waiting" text of decision 4 is now an item of the status bar. The status bar holds the Select mode label, notes and errors, the hover label, "Capturing…" and "Page paused", the held-requests count, the width preset, the scale, "Width only", the zoom and "Pop-up blocked" (spec 025-FR-065); it measures its own width and drops items in a fixed order rather than at fixed breakpoints.

**Keys.** The status bar's two buttons (zoom, pop-up blocked) sit in one `role="toolbar"` named "Browser status", one Tab stop while it holds a button and none otherwise. **F6** reaches it: the cycle is now toolbar, strip, find row, page, then the status bar while it holds a button, and wraps (`data-brw-zone="status"`, `useBrowserKeys.ts`). Tab from inside the page does not reach it, because the page's native view owns Tab while it has focus (recorded in technical debt). A focused item that goes away sends focus to the address field.

**Decision 10 (focus rules) for the dialog.** The browser's prompt dialog is the shared dialog body hosted **in the panel and not modal**, as the earlier instruction dialog was drawn: the tab's other zones are no longer `inert` while it is open. Tab past its last control moves to the toolbar, F6 takes the dialog into the cycle in the page's place, and Esc with focus on a toolbar button returns to the dialog. It draws over the still image, registers no overlay-stack entry and no occluder. The menu is the shared `ContextMenu`; while it is open a click on the page or the toolbar closes it.

**Esc and tooltips.** In Select mode one Esc with a focus-shown toolbar tooltip hides the tooltip and acts in the same press; outside Select mode the first Esc only hides it (025-FR-051).

## Consequences

- Toasts and app dialogs work over browser tabs from the first browser commit, through the same guard as previews.
- Off-screen views keep painting while a menu or dialog is open (cost while open only); hidden tabs cost nothing.
- Popup host windows reach only their own channels.
- Tested by 025-AC-014, 025-AC-061 to 025-AC-066, 025-AC-071, 025-AC-073 through the main-side input harness (solution design § 12).

## Alternatives considered

- **A transparent Erfana view above the page** (or a menu-sized overlay view) – takes the mouse in its rectangle and adds a trusted surface the page could imitate. Rejected.
- **Off-screen rendering** – far too slow for 025-NFR-004. Rejected.
- **Key routing in the renderer only** – with page focus the renderer never sees keys. Rejected.
- **Detach for pick menus** – the engine marks the page hidden, which can close hover content and fire `visibilitychange`. Kept as the fallback of decision 3.
- **Popup host as a full Erfana window** – would trust it on every channel. Rejected.

## References

- [Electron – webContents](https://www.electronjs.org/docs/latest/api/web-contents), [webPreferences](https://www.electronjs.org/docs/latest/api/structures/web-preferences)
- `src/renderer/src/services/preview/OverlayGuardService.ts`, `src/renderer/src/hooks/useOccluder.ts`, `src/renderer/src/components/Toast/toastPlacement.ts`, `src/renderer/src/stores/usePreviewViewportStore.ts`
- `src/main/services/preview/previewInputForward.ts`, `previewLiveBounds.ts`, `previewResizeHold.ts`, `PreviewStillFrameCache.ts`

## Probe results (commit 8, 2026-11-03)

Electron 44.9.3, macOS 27.2 (Darwin 27.2.0, arm64), `e2e/browser-engine-probes.e2e.ts`, 5 runs each, all consistent. Playwright is attached as a second CDP client to every page in these runs. Recorded for the owner's acceptance decision. On 2026-11-03 the owner accepted this ADR and decision 7 was amended to match (native dialogs, Q6). Linux and Windows are not yet probed.

| Probe | Result | Bears on |
|---|---|---|
| View moved off-screen with `setBounds` | Stays `visible`, keeps painting (10 frames), no `visibilitychange` | Decision 3 confirmed on macOS |
| View detached with `removeChildView` | **Also stays `visible` and keeps painting**, no `visibilitychange` | Decision 3's "hidden tabs cost no compositing" is not shown; a detached tab still runs animation frames |
| Still-image drop delay (re-attach → second animation frame, 25 samples) | 4–35 ms, worst 35 ms | Decision 3: two frames ≈ 35 ms worst case on this machine; rAF is a proxy for "presented" |
| Overlay highlight in `capturePage` | Present; gone after `hideHighlight` | Hide before every still image |
| Page dialogs with `Page.enable` | `alert`/`confirm` raise `Page.javascriptDialogOpening` with `hasBrowserHandler: true`; `handleJavaScriptDialog` answers the page, **but Electron also opens its own box** (macOS `sheet-begin` on the window, no `sheet-end` after the CDP answer). `prompt()` throws, with no event | Decision 7 cannot replace native dialogs: owner question Q6 applies |
| `window.print()` | Blocks the page's script; no `webContents` event, no sheet on the window | S-32: no route for Erfana; the hang probe must not report it as a hang |
| Camera capture stop (fake device, granted) | No `webContents` event at start or stop | S-32: no end signal; the in-use indicator ends at navigation or tab close |
| Tab from the last focusable element | Wraps to the first element **inside the page** (`blur`, window `blur`/`focus`, then focus on the first); focus never leaves the view | Decision 14: F6 is the only route out |

**Windows (2026-11-08).** Electron 44.9.3, Windows 11 Pro (x64), the same spec, 1 run: every probe passes. A view detached with `removeChildView` stays `visible` with no `visibilitychange`, but – as on Linux under xvfb – it draws no animation frame until it is attached again, so decision 3's "hidden tabs cost no compositing" holds on Windows. The page-dialog probe checks the window-sheet event on macOS only, so that part of its row is not probed here.

## Probe results (#499 addition, 2026-11-27)

Electron 44.9.3 (Chromium 152.0.7977.167), macOS arm64 at scale factor 1, view 422 × 195 at scale 0.5; scripts under `.local/issue-499/probes/` (`pl1`, `pl23`), not committed, summary in `.local/issue-499/probes-landscape.md`.

| Probe | Result | Bears on |
|---|---|---|
| Landscape metrics in place (844 × 390, `landscapePrimary` 90, pixel ratio 3, `dontSetVisibleSize`) after portrait, no reload | `screen` and `inner` 844 × 390, `screen.orientation` `landscape-primary`/90, `(orientation: landscape)` true; the live page gets one `orientationchange`, one `screen.orientation` `change` and `resize`; a page-lifetime token is kept | Decision 6: a rotation applies in place |
| The same after a reload | The first inline script sees the landscape values, and `typeof window.orientation` is `'number'` | The reload path needs no change |
| PL-1: `resetPageScaleFactor` before vs after the metrics, on `probe.html`, `no-viewport.html` and a double-tap-zoomed page | In-place values equal a fresh load key by key in both orders on undisturbed pages (no-viewport: 844/980 in place and fresh); on a double-tap-zoomed page only the reset **after** the metrics returns the fresh-load scale | The rotate sends the reset after the metrics |
| PL-2: the device-size screenshot at both landscape profiles | Device size × pixel ratio, 2532 px and 2048 px wide (confirmed on macOS by the e2e capture rows; xvfb and Windows 150% not yet run) | 025-FR-034 widths |

## Probe results (#499, 2026-11-26)

Electron 44.9.3 (Chromium 152.0.7977.167), macOS arm64 on one internal display at scale factor 1, an unlocked screen, a local http server on 127.0.0.1 and `localhost` as a second site. The scripts are not committed. **Linux under xvfb and Windows at 150% are not yet probed**; the e2e band tests check them.

| Probe | Result | Bears on |
|---|---|---|
| Metrics for Phone (390 × 844, pixel ratio 3, `mobile: true`, positions 0, `dontSetVisibleSize: true`) at scales 0.4, 0.5 and 0.8, the view set to round(390·s) × round(844·s); real screen capture | Page drawn exactly inside the view at every scale; bounds read back unchanged (195 × 422 at 0.5); the page reports `innerWidth` 390, `innerHeight` 844, pixel ratio 3, `screen.width` 390 | Decision 6: nothing spills with the flag |
| The same metrics **without** `dontSetVisibleSize` | Per `emulation_handler.cc`, the visible widget is resized to the emulated size (the 2026-11-25 spill) | Decision 6: the flag is required |
| Any emulation command sent before the first document of a fresh view | No answer within 3 s, but it takes effect once `about:blank` loads | Every send is time-limited and sent again at the first commit |
| Identity sent in `did-start-navigation` | Reaches the document request, `fetch`, iframe and first script on a first load, `reload()`, `reloadIgnoringCache()` and a cross-site navigation. On the first document of a fresh view, parser-preloaded subresources (stylesheet, `<img>`) still carry the old user agent unless `about:blank` is committed first | An empty tab commits `about:blank`, then sends, then loads |
| Touch emulation and mouse-to-touch (`mobile`) | `before-mouse-event` still fires first. The page gets `pointerdown` (`touch`) at the correct scaled position, `touchstart`, `click` (`touch`); a move with no button gives nothing | Key routing and the click guard are unchanged |
| Touch emulation off | A mouse move reaches the page as `mousemove`; `pointer: coarse` is false | Touch is off while picking |
| Right-click under touch emulation | `context-menu` still fires (with `linkURL`); the page gets `contextmenu` only | The page menu and **Pick this element** work at Phone |
| Values after reload, same-site and cross-site navigation, Back, Forward and a forced renderer crash then Reload | All values in place at the first script (an earlier loss after `about:blank` was an artefact) | A cheap check after each commit is kept |
| `Page.captureScreenshot`, no clip | 1170 × 2532 at Phone (device × pixel ratio); **draws outside the view in every sampled frame** (317,196 foreign pixels around a 195 × 422 view) | The page view is held out of the window for it |
| `Page.captureScreenshot` with a clip | No answer within 5 s | No clip |
| `webContents.capturePage()` under the override | View bounds × display scale (195 × 422 at 1×), no spill in 721 back-to-back captures (a first probe read 1170 × 2532 on a 2× display; not reproduced) | The fallback image |
| DevTools device mode switched on (iPad Mini) | Replaces Erfana's metrics and user agent | Detection rule (025-FR-013) |
| DevTools device mode switched **off** | Clears Erfana's metrics and touch (`innerWidth` 195, pixel ratio 1, `maxTouchPoints` 0); stays cleared after DevTools closes. The same metrics sent again are a no-op; `clearDeviceMetricsOverride` then set restores them | Erfana re-applies on DevTools close, clear first |
| DevTools opened without device mode | Metrics, touch and user agent unchanged | No re-apply on open |
| `setSafeAreaInsetsOverride({ insets: {} })` | Exists; `env(safe-area-inset-top)` is 0px | Sent as DevTools does |
| User agent override with no client-hint data | `navigator.userAgentData` absent, `navigator.platform` stays the host's | Device identities carry Chrome's metadata (ADR 0007 amendment 2026-11-26) |
| An empty user agent override | Electron's default string with its tokens | Full width restores the desktop identity explicitly |
| `reload()` on a form-post result | Sends no request and shows nothing | The preset applies in place there |
| Zoom on one tab | Changes every tab of the same site | A preset change resets the site's zoom |
| Back after a preset change | Electron 44 does not restore from the back-forward cache, with or without a preset change | Back loads the page fresh with the current preset |
