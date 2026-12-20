# App migration map – browser tab to Surface Embed on an Erfana-built Electron 46

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). In particular, the person-day figures below are history only (no person-days – D-04). This is a research record from 2026-12-19 and is kept as written.

**Date:** 2026-12-19 · **Area:** app code (what changes inside Erfana) · **Baseline read:** `origin/develop` at `bbde3cd4` (2026-12-19 10:54 UTC), exported read-only to a scratch folder · **Re-checks:** `.local/browser-tab-direction/surface-embed-migration-map.md` (written 2026-12-17 14:59, read from `feature/select-mode-uat`) against ADR 0014 and today's code.

Tags: **MEASURED** = I ran a command or read the code/file and quote it. **SOURCED** = from a URL. **INFERRED** = my reading or estimate. Report-quoted results (from the 2026-12-17 test reports) are marked "MEASURED (report …)" – I did not re-run them.

---

## 1. In plain words

- **The map is still mostly right about *what* the browser code is.** About three quarters of it does not care how the page is shown. But the map was written for a different plan – "stock `<webview>` first, Surface Embed later". ADR 0014 dropped that. So the phases, several "fates" and the Select outline plan in the map are out of date.
- **Biggest correction: the map's "new high risk" F2 is wrong as written.** Browser tabs already stay mounted on a tab switch (dockview `renderer: 'always'`, since 2026-11-03). The real problem is different: dockview hides an inactive tab with `display: none`, and on Surface Embed that makes the page re-attach – which the planned security gate ("attach once") would treat as an attack and close. The page host must be designed around this.
- **Nothing gets deleted soon.** ADR 0014 keeps today's engine as a working safety net (and still improved) until the exit. So almost every "DELETE" in the map becomes "keep for the old engine, bypass on the new one, delete at exit". That makes a clean switch point in the code (a "seam") the first job, not an optional one.
- **New work the map did not have:** blocking Erfana's own screen from driving a signed-in page (34 main-process call sites must go through a "main only" wrapper), a stricter attach gate (11 layers, tested 29 of 31 attacks stopped), a client for the new Chromium outline command, and fixes for four defects the in-app spike found (touch leak in phone mode, wrong right-click menu position, tab drag blocked by the page, `alert()` answering at once).
- **One stock-Electron-46 blocker unrelated to Surface Embed:** `src/main/utils/lockHmac.ts` uses the synchronous `safeStorage` calls that Electron 46 removes. The browser-profile lock depends on it. This must be fixed for the safety-net engine too.
- **Size:** about **62–110 person-days** of app work before first ship (one developer, estimate), plus **4–7 days** to delete the old engine at exit. Close to the earlier plan's 58–103 pd; the gate and the two-engine cost grow, the stock-`<webview>` phases go.

---

## 2. What changed since the map was written

### 2.1 Decisions that changed (ADR 0014, accepted 2026-12-17)

| Map assumption | ADR 0014 now | Effect on the map | Tag |
|---|---|---|---|
| Build on stock Electron 44 `<webview>`, swap to Surface Embed later (map § 8 phases B–F, decision 4) | Surface Embed only; stock `<webview>` is not a goal (decision 1) | Phases B (stock-44 probes) and F (swap) go. All probes run on the Erfana build | MEASURED (ADR 0014 text, `git show origin/develop:docs/adrs/0014-…`) |
| Native path deleted 1–2 releases after `webview` becomes default (map § 7, phase E) | Native engine stays buildable **and improved** until the exit (decisions 7, 12, 19) | Every native-only module is "keep until exit". The seam is permanent until then; CI runs both engines for months | MEASURED (ADR 0014) |
| Select outline drawn as host DOM over the `<webview>` (map § 4.4, § 4.9 "Pick outline overlay NEW") | Outline, hover outline and bubble painted by a Chromium patch through Erfana-only CDP commands, with run-time detection and in-page-mark fallback (decision 8) | The host-DOM band is replaced by a CDP client. The spike measured host-DOM outlines 1 frame behind on scroll | MEASURED (ADR 0014; `surface-embed-erfana-test.md` § 1) |
| Gate = `will-attach-webview` overwrite + armed slot (map § 4.1) | Plus shadowed guest methods (decision 10) | New work: wrap every main-side call of a risky guest method | MEASURED (ADR 0014 decision 10) |
| HTML preview move optional (map decision 1) | Decided: preview moves second (decision 16) | Menu layer, find layer, overlay guard, view stack, drag freeze stay for the preview until then | MEASURED (ADR 0014) |

### 2.2 Code that changed (git log since 2026-12-17 15:00 on `origin/develop`)

Command: `git log --since='2026-12-17 15:00' origin/develop --no-merges -- src/main/services/browser src/main/services/menuLayer src/preload src/shared/ipc src/renderer/…/BrowserPanel src/renderer/src/services/browser src/renderer/src/services/preview` – MEASURED.

| Commit | What | Engine-coupled? |
|---|---|---|
| `7bd7be8b` 2026-12-17 | Select mode UAT follow-up (#530): arrow-key walk, select freezes the page (`pickSelectHold.ts`, 261 lines, new), interim in-page selected mark, 025-AC-073 marked failing | Mostly CDP (engine-neutral). The in-page mark becomes the **fallback** path under ADR 0014 decision 8 |
| `d8450a09`, `049c06f9`, `02609c94`, `f285e522` 2026-12-18 | Selection mark stays on the band after cancel; no mark while a capture holds the page; arrow-press ordering | `d8450a09` adds more band coupling (band = native-only helper window) |
| `6dc42664` 2026-12-18 | Preload: right-click on the HTML preview in Select mode on macOS | Preview only – not browser |
| `8b91b5a2` 2026-12-19 (#585) | Retry a refused pick screenshot like an empty one (`pickCaptureReads.ts`) | Neutral; useful for the Electron 46 `capturePage` size change (§ 6) |
| `a95b8140`, `1e0bc2ec`, `56dca6be`, `8eeabbeb` 2026-12-17 | Signed profile list files (`site/signedProfileFile.ts`, `signedFileReplace.ts`, `profileGenerations.ts`) | Neutral (session/profile storage) |
| Test-only commits (`6017b0ea`, `ef4fbf5f`, `b5bc8522`, `e9c51373`, e2e fixes) | Coverage, Windows temp cleanup, e2e waits | Neutral |

Size drift since the map (non-test `.ts/.tsx`, `wc -l`, MEASURED on the export):

| Folder | Map (2026-12-17) | Now | Change |
|---|---|---|---|
| `browser/pick/` | 7,767 | 8,332 | +565 (new `pickSelectHold` 261, `pickMouse` 73, `pickSelectedDeps` 64; `pickWalk` 141→206; `pickPageMark` 190→243) |
| `browser/page/` | 4,066 | 4,077 | +11 |
| `browser/site/` | 2,015 | 2,210 | +195 (signed files) |
| `browser/input/` | 1,393 | 1,398 | +5 |
| `browser/` total | – | 31,040 (175 files) | – |
| `renderer/services/browser/browserStill.ts` | 273 | 344 | +71 |

### 2.3 Work that exists but is not on `develop`

- Local branch `spike/webview-surface-embed` (commits `3c23a6e5`, `2f8ded59`, never pushed): Erfana's real browser tab on `<webview>` behind `ERFANA_BROWSER_WEBVIEW=1`, 31 files, +830/−20 lines in `3c23a6e5` (MEASURED, `git show --stat 3c23a6e5`). Throwaway by its own label, but it is the only working reference for the page host, gate, bootstrap address and focus hand-back. Key files: `src/main/services/browser/webview/webviewGuests.ts` (174), `src/renderer/src/services/browser/webviewHost.ts` (246).
- Reference attach gate in JS (`.local/downloads/electron-surface-embed-pr54314/probe-app-gate/gate.js`, 253 lines, 11 layers L1–L11), 29 of 31 attacks stopped – MEASURED (report `surface-embed-gate-attack-tests.md` § 2).
- Chromium patches in `.local/electron-port/series/chromium/` (MEASURED, `ls`): `feat_overlay_persistent_outline.patch` (adds `Overlay.setPersistentOutline`, `clearPersistentOutlines`, `setPersistentOutlinesHidden`, `getPersistentOutlinesForTest`), `surface_embed_keep_touch_emulation_inside_the_embedded_webcontents.patch`, focus-return and untransformed-size patches. App code must call the outline commands; it calls none today (`cdpAllowList.ts:267-270` lists only `Overlay.enable/disable/highlightQuad/hideHighlight`) – MEASURED.

---

## 3. Corrections to the map's findings

| Map finding | Verdict now | Evidence |
|---|---|---|
| **F1** HTML preview shares menu layer, overlay guard, view stack, find layer, drag freeze | **Holds.** Preview still builds its own `WebContentsView` (`src/main/services/preview/PreviewSessionFactory.ts:497`) | MEASURED (grep) |
| **F2** "No `renderer:` option set anywhere … a hidden tab's DOM is detached" | **Wrong.** `openBrowserTab.ts:96` sets `renderer: 'always'` (since `239df963`, 2026-11-03). Dockview 4.13.1's overlay container then hides inactive panels with `focusContainer.style.display = 'none'` (`node_modules/dockview-core/dist/cjs/overlay/overlayRenderContainer.js`, `visibilityChanged`). The real risk is **re-attach on show**: the gate test A12 measured that a `display:none` → show cycle re-attaches the guest (closed by attach-once L11 unless armed); `visibility:hidden` gives 0 re-attaches | MEASURED (code); MEASURED (report `surface-embed-gate-attack-tests.md` A12) |
| F2 follow-on: moving a tab to another split destroys it | **Unverified.** All editor splits are groups of **one** `DockviewReact` (`EditorAreaSplitPanel.tsx:250`, only instance in `src/renderer`), and the overlay container re-appends the element only if its parent changed – so a group move probably keeps the element in place (INFERRED from dockview source). The spike avoided the question with a body-level host layer, and its header claims "a moved `<webview>` reloads" (not measured in the report). Tab drag by hand: NOT TESTED (report § 3 row 9) | MEASURED (code); INFERRED |
| F3 Page-opened tabs cannot be adopted | **Holds**, now decided (ADR 0014 decision 11). Spike measured a `target=_blank` link opening a fresh tab that loads | MEASURED (report `surface-embed-erfana-test.md` § 3 row 6) |
| F4 Main window has no `webviewTag`; menu layer refuses attach | **Holds.** No `webviewTag` in `createWindow` (`src/main/index.ts:201-221`); `menuLayerSession.ts:156` refuses `will-attach-webview` | MEASURED |
| F5 Registry slot is "constructor slot" | **Holds.** `browserSessionRegistry.createView` (`browserAppSetup.ts:234-245`) | MEASURED |
| F6 Focus cannot return to Erfana by script | **Holds**, and it is a security item: gate tests F1/F2 failed (typing goes to the page after Erfana moves focus by code; `inert` does not reach the page). Fix = Chromium focus-return patch or app key guard (L10) | MEASURED (report gate A F1–F3) |
| F7 Device scale via CDP, not CSS transform | **Holds**, but a new defect: touch emulation leaks into Erfana's own window and crashed a renderer twice (test build, DCHECK) | MEASURED (report `surface-embed-erfana-test.md` § 2 item 2) |
| F8 ~75 % engine-neutral | **Holds** roughly (INFERRED; I did not re-classify line by line) | INFERRED |
| F9 `before-mouse-event` on a guest not probed | **Now exercised:** Select mode hover/click worked in the spike on the guest (injected input) | MEASURED (report § 3 row 1) |
| Map § 5 "Main-window CSP: must not add `object-src 'none'`" | **Holds, extended:** gate report recommends adding `object-src 'self'` and `frame-src 'none'`. Today's CSP has neither (`src/renderer/index.html:8`) | MEASURED (file); MEASURED (report § 4.2) |
| Map § 4.9 "Pick outline overlay NEW – DOM overlay" | **Replaced** by ADR 0014 decision 8 (Chromium outline). Host DOM measured 1 frame / 8–37 px behind on scroll | MEASURED (report § 1) |
| ADR 0014 context "0 of 38 frames off during resize" | **Probe-app result, not Erfana.** In Erfana's spike, 3 of 24 resize steps showed the page 8 px off (in-app captures, locked screen). The spike placed the guest by a main → renderer round trip (`guestView.setBounds` → `sendWebviewEvent('placed')`), which reintroduces lag | MEASURED (report § 3 row 9; `webviewGuests.ts`) |

---

## 4. Inventory and fate (today's code)

Fates under ADR 0014:

- **KEEP** – unchanged on both engines.
- **ADAPT** – stays, with the named change for the new engine.
- **SEAM** – goes behind the engine switch: the native back end keeps it, the Surface Embed back end does not use it. **Deleted at exit** (decision 19).
- **NEW** – must be built.
- **KEEP (preview)** – browser stops using it; preview still needs it until it moves (decision 16).

Effort: S ≤ 2 days, M 3–7, L 8–15 (one developer, INFERRED). Line counts: non-test lines on `origin/develop`, MEASURED with `wc -l`.

### 4.1 Main – creation, session, security

| Part | Files (lines) | Fate | Change for Surface Embed | Effort | Risk |
|---|---|---|---|---|---|
| Main window prefs | `src/main/index.ts:201-221` | ADAPT | `webviewTag: true` only when the engine switch is on; gate installed before the window loads | S | Hi |
| Attach gate (L1–L5, L11) | – (spike: `webview/webviewGuests.ts` 174; reference `gate.js` 253) | NEW | Tickets bound to window+tab+URL+session, one use, 5 s; `src` must be `about:blank`; forbidden attributes refused; delete every pref and write the frozen literal + `plugins:false` + `disablePopups:false`; session set by main; host-shape check; attach-once with armed remount; close on next turn (`setImmediate`), never inside the callback | L | Hi |
| Guest method shadowing (L6) | – | NEW | Own-property shadows installed in `web-contents-created`; main calls go through `asMain()`. **34 call sites in 17 browser files** call a shadowed method today (`BrowserTab.ts` 9, `BrowserTabPage.ts` 4, `TabContextMenu.ts` 4, `pickSelection/pickPageMark/pickFreeze` 2 each, others 1) | M | Hi |
| Forwarded-event strip (L7) | – | NEW | Remove Electron's guest→host forwarders except the 11 the element needs; title/URL/favicon go over Erfana's IPC as text | S | Med |
| Host reload / crash (L9) | – | NEW | Close the window's guests and revoke tickets on host main-frame navigation or renderer crash (also fixed in the Electron series, fix 3; keep the app rule as belt and braces) | S | Lo |
| Key guard (L10) | `input/browserKeyRouter.ts` (148), `page/TabPageFocus.ts` (235) | ADAPT | `claimFocus`: drop guest keys while Erfana owns focus; synthetic click on a dead spot; release on page mouse-down | M | Hi |
| View creation | `browserAppSetup.ts` (500), `browserWebPreferences.ts` (85) | SEAM + ADAPT | `createBrowserView` stays for native; add `BROWSER_WEBVIEW_PREFERENCES` variant with an "overwrite, not merge" unit test | S | Med |
| Session registry | `browserSessionRegistry.ts` (260) | ADAPT | Add `armWebviewAttach(session)` one-tick slot next to `createView`/`expectPageWindow`; unarmed `webview` contents neutered and closed (gate A11 passed) | M | Hi |
| App baseline | `utils/webContentsBaseline.ts` (77) | ADAPT | Classify armed guests as exempt | S | Med |
| Profiles, session hardening, request filter, local scheme | `BrowserProfileService.ts` (356), `browserProfile*.ts`, `profileGenerations.ts` (304), `browserSessionPolicy.ts` (263), `browserAppRequestFilter.ts` (92), `browserLocalScheme.ts` (48), `browserKeyringState.ts` (201), `browserSyncIgnore.ts` (60) | KEEP | Session handed to the gate. Spike: cookie survived restart in the project profile | – | Lo |
| Profile lock signer | `src/main/utils/lockHmac.ts` | ADAPT (Electron 46, both engines) | Uses `safeStorage.encryptString/decryptString/isEncryptionAvailable` (lines 69, 95, 127, 158), removed in Electron 46 – move to the async calls, keep old signatures readable | S–M | Med |
| Navigation guard, policy | `tabNavigationGuard.ts` (65), `browserNavigationPolicy.ts` (147) | KEEP | Attach in the L5 step; renderer never sets `src` after attach (gate B4 passed) | S | Med |
| Tab | `BrowserTab.ts` (500) | ADAPT | `view`, `viewFrame`, `applyBounds` behind `BrowserSurface`; drop the bootstrap `about:blank#…` from history (spike did this) | M | Med |
| Tab service | `BrowserTabService.ts` (420) | ADAPT | Create returns `{ tabId, engine }`; bind on attach; `createFromPage` loads fresh on the new engine | M | Med |
| Teardown | `browserProjectTeardown.ts` (149) | ADAPT | Main closes the guest before the element goes | S | Med |
| Feature wiring | `tabFeatureAttach.ts` (151), `tabFeatureRegistry.ts` (101), `tabEventSend.ts` (25), `browserTabLinks.ts` (41), `browserTabLoadState.ts` (70) | KEEP | – | – | Lo |

### 4.2 Main – page placement, focus, device mode (`page/`, 4,077)

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| View frame | `TabViewFrame.ts` (227) | SEAM | New engine: renderer sizes the element; main keeps only "visible + area size" for fit and hang-probe rate | M | Med |
| Placement maths | `widthPresetLayout.ts` (126) | ADAPT | Move to `src/shared/browser/` so the renderer can size the element in the same frame | S | Lo |
| Page focus | `TabPageFocus.ts` (235) | ADAPT | "Shown" from the element; focus hand-back helper (spike `focusHostPage`) | M | Hi |
| Device mode | `PageDeviceMode.ts` (500), `deviceModeState.ts` (476), `deviceModeSends.ts` (351), `pageDeviceModeTypes.ts` (98), `pageFitEmulation.ts` (43) | KEEP / ADAPT | Placement effect to the renderer. **Touch emulation blocked until the touch-scope Chromium patch is measured** (leak + crash) | M | Hi |
| Device screenshot | `pageDeviceCapture.ts` (168) | ADAPT | "Hold out of window" has no element equivalent; re-probe | M | Hi |
| Page features, history, hung notice, clear data, … | `BrowserTabPage.ts` (344), `BrowserPages.ts` (317), `historyStore.ts` (156), others | KEEP | Calls to shadowed methods via `asMain` | S | Lo |
| Zoom per site | `zoomStore.ts` (117) | ADAPT | Spike: page zoom factor works (125 %, no CSS transform). Check Erfana UI zoom does not leak into guests | S | Med |
| Focus logs | `focusDropLog.ts`, `focusSourceLog.ts` | KEEP | – | – | Lo |

### 4.3 Main – input (`input/`, 1,398)

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| Tab input, key router | `BrowserTabInput.ts` (471), `tabInputFactory.ts` (72), `browserKeyRouter.ts` (148) | KEEP / ADAPT | Listeners on the guest (`BrowserTabInput.ts:219-220`); add L10 guard | S | Med |
| Mouse router | `browserMouseRouter.ts` (368) | ADAPT | "Page moved" signal from renderer layout; spike shows `before-mouse-event` on guest works | M | Med |
| App-window keys | `appWindowBrowserKeys.ts` (138) | KEEP | Layer listener part stays for preview | – | Lo |
| macOS app roles | `macAppRoles.ts` (88) | ADAPT | Re-probe on a guest | S | Med |

### 4.4 Main – Select mode (`pick/`, 8,332)

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| Band window | `pickBand.ts` (374), `pickBandWindow.ts` (129), `pickOutlineColours.ts` (75) | SEAM | Native only. New engine draws through `Overlay.setPersistentOutline` | – (delete at exit) | Lo |
| Label window | `pickLabelWindow.ts` (216), `selectLabels.ts` (120) | SEAM | New engine: label is renderer DOM (`SelectLabelRow`) – it does not scroll with the page, so host DOM is fine | S | Lo |
| Highlight / outline client | `pickHighlight.ts` (206), `pickBubble.ts` (95) | ADAPT | NEW branch: detect the Erfana CDP commands at run time; set `hover`/`selected` outlines with bubble; hide around screenshots with `setPersistentOutlinesHidden`; fall back to in-page mark (selected) and today's highlight (hover) when missing | M | Med |
| In-page mark | `pickPageMark.ts` (243), `pickPageMarkScript.ts` (374), `pickSelectHold.ts` (261) | KEEP (as fallback) | Becomes the fallback path when the outline commands are absent | – | Lo |
| CDP allow-list | `cdp/cdpAllowList.ts` (326) | ADAPT | Add the three outline commands (not the `…ForTest` one outside tests), with strict param shapes | S | Med |
| Wiring | `BrowserPicks.ts` (423), `pickAppSetup.ts` (239), `browserTabPickDeps.ts` (114) | ADAPT | Band/label plumbing behind the seam | M | Med |
| Hit test, frames, geometry, walk, selection, freeze, capture reads | `BrowserTabPick.ts` (500), `pickHover.ts` (334), `pickFrames.ts` (292), `pickGeometry.ts` (239), `pageGeometry.ts` (182), `pickWalk.ts` (206), `pickSelected.ts` (500), `pickFreeze.ts` (147), `pickCaptureReads.ts` (249), others | KEEP | `pageGeometry` view origin from the element rect | S | Med |

### 4.5 Main – capture, CDP, site features, pop-ups

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| Surface still | `capture/surfaceStill.ts` (49) | SEAM | Not used on the new engine | – | Lo |
| Capture, store, render, hints | `capture/*` other 12 (1,941) | KEEP | Spike: Ask capture wrote PNG, crop and `.md` | – | Lo |
| CDP session, hang probe, logs | `cdp/*` (3,036) | KEEP | Electron 46: inspector commands that run JS now wait for a busy thread – re-check hang probe and freeze timings | S | Med |
| Comments, context-menu model | `comments/*` (368), `contextMenu/*` (253) | KEEP / ADAPT | Spike: context-menu position arrives in window space → offset applied twice; one-line fix | S | Lo |
| Page dialogs | `dialogs/*` (458) | ADAPT (probe) | Spike: `alert`/`confirm` returned at once (`confirm` → `false`) with no visible UI (screen locked). Must be seen by a person | S–M | Med |
| Downloads, local files, permissions, site | `downloads/*` (455), `local/*` (913), `permissions/*` (1,148), `site/*` (2,210) | KEEP | `pageClipboardMarks` uses `isRegisteredView` – guests must count | S | Lo |
| Pop-up windows | `popups/BrowserPopupWindow.ts` (279), `popupWindowElectron.ts` (112), `BrowserPopups.ts` (191), others | KEEP | Pop-ups with opener stay native windows (spike: works) | – | Lo |
| Window-open policy | `popups/TabWindowOpen.ts` (228) | ADAPT | New engine: always deny, re-create as a fresh tab | M | Med |

### 4.6 Main – shared native-view machinery, test hooks

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| Window view stack | `windowViews/WindowViewStack.ts` (146) | KEEP (preview) + SEAM | Browser tabs stop being page-kind views on the new engine | S | Lo |
| Menu layer | `menuLayer/*` (1,308) | KEEP (preview) + SEAM | Label mode stays for the native engine until exit (map said delete now) | – | Lo |
| Test hooks | `testHooks/browser*.ts` + `menuLayerHook.ts` (2,306) | ADAPT | Resolve to the guest; element-rect geometry; `sendInputEvent` targets the guest from main (allowed via `asMain`) | M | Med |

### 4.7 IPC, preload

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| `browser-tab:create` | `ipc/browser-tab-handlers.ts` (278), `shared/ipc/browser-tab-schema.ts` (483) | ADAPT | Issues the ticket; response gains `engine` and ticket | S | Med |
| Bounds / ack | `browser-tab-channels.ts` (104), `browser-tab-page-schema.ts` (76), `browser-tab-bridge-types.ts` (177) | SEAM + ADAPT | New engine: visible + area size only, no ack | S | Lo |
| `still`, `selectLabel` | channels, `ipc/browserTab/label-handlers.ts` (41) | SEAM | Unused on new engine | – | Lo |
| NEW `fit` event, `claimFocus` | – | NEW | Device scale/size to the renderer; key guard | S | Lo |
| Other `browser-tab:*`, `menu-layer:*`, sender gate | `browserTab/*-handlers.ts`, `menu-layer-*`, `senderValidation.ts` (152) | KEEP | Add a test that guest senders are refused | S | Lo |
| Preload bridges | `browserTabBridge.ts` (62), `browserBridge.ts` (14), `menuLayer*.ts` | ADAPT / KEEP | Add `fit`, ticket, `claimFocus`; keep the rest for native | S | Lo |
| Page preload | none | KEEP | Gate refuses any `preload` attribute (A1 passed) | – | Med |

### 4.8 Renderer

| Part | Files (lines) | Fate | Change | Effort | Risk |
|---|---|---|---|---|---|
| Page host | `BrowserPanel/PageArea.tsx` (165), `BrowserPanel.css` | ADAPT + NEW | Renders placeholder or `<webview>` by `engine`. **Design choice:** in-panel element (hidden with `visibility`, not `display:none`, overriding dockview) **or** body-level layer (spike) sized in the same frame from a `ResizeObserver` – not through main. Needs a measured probe | L | Hi |
| Bounds | `useBrowserBounds.ts` (165), `services/browser/browserViewBounds.ts` (215) | SEAM + ADAPT | New engine: report visibility and size only | M | Lo |
| Stills | `StillImage.tsx` (114), `useStillSurface.ts` (89), `browserStill.ts` (344), `browserOcclusionStill.ts` (141) | SEAM | Native only | – | Lo |
| Drag over the page | – | NEW | Page layer click-through while a dockview drag runs (spike: `elementFromPoint` hit `WEBVIEW`) | S | Med |
| Overlays inside the panel | `FindRow.tsx` (192), `AddressSuggestions.tsx`, `PageContextMenu.tsx` | ADAPT | Spike: panel overlays paint under a body-level `<webview>`; needs a portal above the page | S–M | Med |
| Menu host choice | `ContextMenu/LayerMenuHost.tsx` (165), `useToastLayer.ts`, `useRowDropdown.ts` | ADAPT | New engine chooses the DOM host | S | Lo |
| Overlay guard, drag freeze | `OverlayGuardService.ts` (458), `nativeViewKinds.ts` (156), `nativeViewOcclusion.ts` (137), `overlayGuardContract.ts` (151), `nativeViewGeometry.ts` (149), `useOverlayOccluderStore.ts` (312) | KEEP (preview) + SEAM | Browser kind off on the new engine | M | Med |
| Keys, focus | `useBrowserKeys.ts` (295), `useBrowserPageFocus.ts` (147), `useClosingPress.ts` (97) | ADAPT | Focus via the element; call `claimFocus` before Erfana moves focus | M | Hi |
| Select UI | `useBrowserPick.ts` (496), `SelectLabelRow.tsx` (141), `PickSurface.tsx`, `SelectMenu.tsx`, … | KEEP / ADAPT | Label row is the only label on the new engine | S | Lo |
| Lifecycle, events | `browserTabLifecycle.ts` (182), `browserTabEvents.ts` (135) | ADAPT | Mount after ticket; bootstrap URL never shown as committed | S | Med |
| Toolbar, address bar, strip rows, Erfana pages | many | KEEP | – | – | Lo |
| CSP | `src/renderer/index.html:8` | ADAPT | Add `object-src 'self'` and `frame-src 'none'`; never `object-src 'none'` | S | Lo |

### 4.9 Tests and docs

- **E2E:** 59 browser / menu-layer / select-mode spec files, 20,160 lines (MEASURED, `ls e2e | grep -iE "browser|menu-layer|select-mode"`). The map's per-spec list (§ 6) still applies, plus: port gate attacks B1, B2, B4, D1, E2–E4, F3, F4, H1, A10, A12 as e2e; a "shadow list equals Electron's method list" unit test re-read at every Electron bump.
- **CI:** the required `E2E (Linux, xvfb)` check runs stock Electron today. Running the new engine there needs the Erfana Linux x64 build fetched by hash in CI (ADR 0014 decision 13 stores builds as GitHub Releases). INFERRED.
- **Docs:** spec 025 (FR-007, FR-012, FR-026, FR-054, NFR-001, NFR-002, AC-073), ADR 0011/0007/0009 amendments, `docs/security.md`, `docs/ipc-patterns.md`, `docs/designs/browser/README.md`, CLAUDE.md "Menu layer" invariant.

---

## 5. Effort and order of work

| # | Package | Depends on | Effort (pd, INFERRED) |
|---|---|---|---|
| 0 | **Stock Electron 46 upgrade items in the app** – `lockHmac.ts` async `safeStorage`; probe `capturePage` DIP sizes (`toBitmap` already derives scale from pixel count, so likely fine – INFERRED); CDP "wait for busy thread" vs freeze and hang probe; `unload` handlers. Needed for the safety-net engine too | none | 3–8 |
| 1 | **Seam** – `BrowserSurface` (main), engine switch in `PageArea`, native back end only. Zero behaviour change | none | 6–10 |
| 2 | **Gate** – tickets, L1–L11, registry slot, method shadowing with `asMain` at 34 sites, forwarder strip, CSP. Unit tests can start on stock; attack e2e need the Erfana build | 1; Erfana build B1 | 10–17 |
| 3 | **Page host** – element placement decision (probe both), keep-alive with `visibility`, drag click-through, overlay portals, bootstrap URL, context-menu offset | 1, 2 | 6–11 |
| 4 | **Focus, keys, mouse** – L10 guard, hand-back, mouse router signal | 2, 3; focus patch result | 5–10 |
| 5 | **Device mode** – fit event, device screenshot, touch only after the touch patch is measured | 3; touch patch | 4–8 |
| 6 | **Select outline client** – detection, CDP allow-list, hover/selected/bubble, screenshot hiding, fallback | 3; outline patch built | 4–8 |
| 7 | **Menus, find, suggestions as DOM; stills bypassed; guard kind off** | 3 | 4–6 |
| 8 | **Page-opened tabs and pop-up policy** | 2 | 2–4 |
| 9 | **Probes** – dialogs (`alert`), zoom, fullscreen (gate G1 residual), downloads, permissions | 3 | 2–5 |
| 10 | **E2E, hooks, both engines in CI** | 2–9 | 12–18 |
| 11 | **Docs, spec 025, ADR amendments** | 2–9 | 4–5 |
| | **Total before first ship** | | **62–110** |
| X | **Exit:** delete every SEAM item, label layer mode, browser guard kind, band/label windows, stills | upstream ships | 4–7 |

Why the total moved from the map's 55–96: stock-`<webview>` probes and the later swap go (−); method shadowing, attach-once, forwarder strip, the four spike defects, the Electron 46 items and two-engine CI are added (+). INFERRED.

---

## 6. Electron 46 breaking changes that touch the app

Source: `docs/breaking-changes.md` on Electron `main`, read 2026-12-19 (SOURCED: https://github.com/electron/electron/blob/main/docs/breaking-changes.md). The page says future entries may change.

| Change (Electron 46 unless stated) | App touchpoint | Tag |
|---|---|---|
| `safeStorage.isEncryptionAvailable/encryptString/decryptString` removed | `src/main/utils/lockHmac.ts:69,95,127,158` (profile lock signing). `ApiKeyService.ts` already uses the async calls | SOURCED + MEASURED |
| `capturePage()` images report DIP sizes | `pickCaptureReads.ts:219-231` (`toBitmap` measures scale from pixels), `pickAppSetup.ts:62`, `surfaceStill.ts`, preview still frames | SOURCED + MEASURED; effect INFERRED small |
| Inspector commands that run JS wait for a busy thread | CDP `Runtime.evaluate` in pick/hang probe; Select freeze uses `Debugger.pause` | SOURCED; effect INFERRED, needs probe |
| `unload` handlers no longer run on http(s) pages | Pages only; `leavePage.ts` uses `beforeunload` (unaffected) | SOURCED; INFERRED |
| Electron 45: sandboxed preload loses Node shims (`Buffer`, `setImmediate`) | All preloads (not checked file by file here) | SOURCED; not checked |
| No `<webview>`, `before-input-event`, `before-mouse-event` or `context-menu` changes listed for 45–47 | – | SOURCED (summary of the page) |

---

## 7. Risks

1. **Attach-once vs dockview `display:none`.** If the page host lives inside a dockview panel, every tab switch re-attaches the guest; the gate would close the tab unless the host overrides dockview's hiding or arms a remount every time.
2. **Placement lag returns** if the new page host is positioned through main (as in the spike). Erfana's spike measured 3 of 24 resize steps off by 8 px.
3. **Two engines for months** (decisions 7, 12): every Select or focus fix lands twice unless it lands behind the seam. The seam must come first.
4. **Touch device mode** may be unusable on the new engine until the touch-scope patch is built and measured.
5. **Keyboard leak to signed-in pages** (gate F1/F2) until the focus patch or the L10 guard ships.
6. **Shadow list drift:** a new guest method in a later Electron is unshadowed unless the unit test compares against `lib/common/web-view-methods.ts` at each bump.
7. **Native `alert`/`confirm`** behaviour on the new engine is unknown (returned at once in the spike).
8. **CI cost:** the required Linux e2e lane cannot cover the new engine until an Erfana Linux build is published and pinned.

---

## 8. Method and limits

- Read: ADR 0014, ADR 0011 status line and 2026-12-17 amendment, spec 025 change notes, the migration map, `surface-embed-plan.md`, `surface-embed-erfana-test.md`, `surface-embed-gate-attack-tests.md`, PORT-REPORT § 1–2, the spike commit `3c23a6e5` (main and renderer files), Chromium patch headers in `.local/electron-port/series/chromium/`, dockview-core 4.13.1 overlay source.
- Counted with `wc -l`, `grep`, `git log`, `git diff --stat` on an export of `origin/develop`. The 34 shadowed-method call sites are a regex count (approximate; `navigationHistory.*` calls not counted).
- Not done: no build, no run, no probe. Test results quoted from the 2026-12-17 reports were not re-run. Windows: nothing measured anywhere.

---

## Challenge review

**Reviewer:** adversarial pass, 2026-12-19. Read-only. Baseline `origin/develop` at `bbde3cd4` (same as the report). Scratch exports under the session scratchpad. Tags as above.

### Verdict per key claim

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| 1 | Browser panels use dockview `renderer: 'always'` since 2026-11-03 | **Confirmed** | MEASURED: `openBrowserTab.ts:96`; `git log -S "renderer: 'always'" -- src/renderer` → `239df963 2026-11-03` |
| 2 | Dockview hides inactive `always` panels with `display:none`, and that causes a re-attach that L11 closes | **Weak** | Dockview half MEASURED (`overlayRenderContainer.js:182`). The re-attach half is not measured for this case. Gate test A12 hid the `<webview>` itself in the probe app. Dockview hides an **ancestor**. The spike also hid an ancestor (`webviewHost.ts` in `3c23a6e5`: `entry.clip.style.display = … 'none'`), and its report says tab switches kept the same guest and page state (`surface-embed-erfana-test.md` row 119). The spike did not count `did-attach` events, so whether a re-attach happened there is unknown. Risk 1 states "every tab switch re-attaches" as fact; it is INFERRED |
| 3 | All editor splits are groups of one `DockviewReact` | **Confirmed** | MEASURED: `git grep DockviewReact origin/develop -- src/renderer` → only `EditorAreaSplitPanel.tsx:250` renders one. No floating or popout groups used (`git grep addFloatingGroup|addPopoutGroup` → none) |
| 4 | 34 call sites in 17 files call methods decision 10 would shadow | **Weak** | Not reproducible: the method list behind the count is not given. ADR 0014 decision 10 names five methods "for example". Those five give **4 call sites in 4 files** (MEASURED: `surfaceStill.ts:43`, `pickCaptureTake.ts:55`, `pickCaptureReads.ts:107`, `pickModeSwitch.ts:92`). A wider 33-method regex gives 40 lines in 20 files. The gate report's L6 uses an allow-list (`RENDERER_ALLOWED_METHODS`), so the true set is "every guest method except a few" and must be counted against Electron's `lib/common/web-view-methods.ts`, not a hand regex |
| 5 | `lockHmac.ts` uses `safeStorage` sync calls that Electron 46 removes | **Confirmed**, with a wrong side claim | SOURCED: https://github.com/electron/electron/blob/main/docs/breaking-changes.md, "Breaking API Changes (46.0)" → "Removed: `safeStorage.isEncryptionAvailable()`, `encryptString()` and `decryptString()`". MEASURED: `lockHmac.ts:69,95,127,158`. **Refuted side claim (§ 6):** "`ApiKeyService.ts` already uses the async calls" is wrong – `ApiKeyService.ts:216-218` (`tryDecryptSync`, called at :132) still calls `safeStorage.decryptString` |
| 6 | CDP allow-list has only `Overlay.enable/disable/highlightQuad/hideHighlight` | **Confirmed** | MEASURED: `cdpAllowList.ts:267-270`; `grep PersistentOutline` in `src/main/services/browser` → none. Patch names MEASURED in `feat_overlay_persistent_outline.patch`. PORT-REPORT line 3: "Nothing was compiled" (fixes 4–5 compiled later on a local Chromium 155 build, line 176) |
| 7 | `pick/` grew 7,767 → 8,332 non-test lines; `browserStill.ts` 273 → 344 | **Refuted (pick/), confirmed (browserStill)** | MEASURED: 8,332 **includes `__test-helpers__`** (641 lines). Without helpers `pick/` is **7,691**, below the map's 7,767. The map counted `feature/select-mode-uat`, so the two numbers use different trees and likely different rules; at `f61efdd9` (spike base, that branch) `pick/` was 7,635 with helpers / 7,065 without – neither matches 7,767. The "+565" growth is not supported. Same issue for "`browser/` total 31,040 (175 files)": 11 of those files are test helpers; without them 29,744 lines in 164 files. `browserStill.ts`: 273 at `f61efdd9`, 344 now – confirmed |
| 8 | Host outlines trail by 1 frame (8–37 px); in-page mark glued | **Weak** | The 8–37 px is the summary sentence (`surface-embed-erfana-test.md` line 9). The same report's tables show maxima up to 53 px, some host methods **2 frames** behind (rAF push and scroll push on keyboard, 167 of 171), and Erfana's real Select band at max 51 px (line 50). All on a 30 Hz virtual display; 60 Hz not measured. "Glued" for in-page mark holds as reported |
| 9 | Spike found touch leak, doubled context-menu offset, drag blocked, `alert/confirm` returning at once | **Confirmed** (report-quoted) | `surface-embed-erfana-test.md` items 2, 3, 4, 6. Limits the report should carry: the crash was a DCHECK in a test build (release behaviour "not measured"); the drag block is from the spike's **body-level** layer, not proven for an in-panel host; the `alert` box could not be seen (locked screen) |
| 10 | Erfana spike: 3 of 24 resize steps 8 px off; ADR's 0-frame figures are from the probe app | **Confirmed** | `surface-embed-erfana-test.md` row 9 (line 118); ADR 0014 line 23 (0 of 38 / 355 / 566). The spike's main → renderer `placed` round trip is MEASURED in `3c23a6e5` (`webviewGuests.ts:155-157`). That this round trip *causes* the 8 px is INFERRED |
| 11 | No `webviewTag` in the main window; CSP has no `object-src`/`frame-src` | **Confirmed literally, misleading** | MEASURED: `index.ts:201-221`; `index.html:8`. But the CSP has `default-src 'self'`, which is the fallback for both `object-src` and `frame-src` (SOURCED: CSP Level 3, https://www.w3.org/TR/CSP3/#directive-default-src). So adding `object-src 'self'` changes nothing; only `frame-src 'none'` is a real change. Whether the Surface Embed `<embed>` inside the `<webview>` shadow root is checked against the host page's `object-src` is not measured |
| 12 | 62–110 person-days, plus 4–7 at exit | **Confirmed as labelled** (INFERRED) | Package sums match (min 62, max 110). Not covered: Windows (nothing measured; menu layer is off on Windows today), the `ApiKeyService` fix, the project-lock ripple (see missed items) |
| 13 | Moving a tab between groups probably does not reparent the `<webview>` | **Weak – half right** | MEASURED from dockview-core 4.13.1 source (not run): a **single-panel** drop into another group goes `removePanel` → `openPanel` with no `detatch` (`dockviewComponent.js` ~1748-1767), and `attach` re-appends only if the parent changed – supports the claim. But **whole-group moves** use `moveGroupWithoutDestroying` (`dockviewComponent.js:98-110`, called at 496/521/614/704), which calls `renderContainer.detatch(panel)`; its `destroy` removes the content element from the DOM. With an in-panel `<webview>`, that is a detach + re-attach, which L11 would close |
| 14 | Spike on local unpushed branch, `3c23a6e5` + `2f8ded59`, +830 lines in 31 files | **Confirmed** | MEASURED: `git log spike/webview-surface-embed`; `git show --stat 3c23a6e5` → 31 files, 830+/20−; `git ls-remote --heads origin 'spike*'` → nothing. Note the spike's own report says "about 625 lines in 25 files"; `2f8ded59` adds 207 lines in 8 more files |

### Important things the report missed

1. **The reference gate is gone from disk.** § 2.3 cites `.local/downloads/electron-surface-embed-pr54314/probe-app-gate/gate.js` (253 lines) as existing work. MEASURED: `.local/downloads/` is empty (modified 2026-12-18 18:30) and `find` finds no `gate.js` or `attack.js` anywhere in the repo. The 11-layer gate and the 31 attacks survive only as prose in `surface-embed-gate-attack-tests.md`. Porting "1:1 to TypeScript" and the planned e2e port of A10/A12 etc. need it recovered or rewritten.
2. **Second Electron 46 `safeStorage` blocker:** `src/main/services/ApiKeyService.ts:216-218` (sync `decryptString`). MEASURED.
3. **`lockHmac` is app-wide, not a browser detail.** Its main users are `ProjectLockService.ts:50` and `LockHeartbeat.ts:17` (project locks); `browserAppSetup.ts:43` is one user. `signLock`/`verifyLock` are synchronous today, so moving to `encryptStringAsync` ripples into the lock and heartbeat code. The legacy-key path relies on `encryptString` being deterministic on macOS (`lockHmac.ts` header); whether `encryptStringAsync` gives the same bytes is not checked. "S–M" effort is INFERRED and may be low.
4. **Dockview's own placement lag.** The `always` overlay positions each panel's container inside `requestAnimationFrame` (`overlayRenderContainer.js` `resize`, ~152-176). An in-panel `<webview>` therefore follows layout changes one frame late *by design of dockview*, independent of Surface Embed. The report's "in-panel element sized in the same frame" option does not account for this. MEASURED (source); visual effect INFERRED.
5. **Group moves and panel close detach the element** (see claim 13). The page-host design must cover group drag, not just tab drag.
6. **Another Electron 46 behaviour change:** `utilityProcess` `child.kill()` no longer sends `SIGKILL` after 2 s (SOURCED, same breaking-changes page). `DocxConvertProcessAdapter.ts:113-118` relies on `kill()` to stop a hung DOCX child. A child with no `SIGTERM` handler should still die on the default signal action (INFERRED; `git grep "process.on('SIGTERM'"` → none in `src`). Needs one test, not browser work, but belongs in package 0.
7. **Line-count method.** All § 2.2 and § 4 counts on `origin/develop` include `__test-helpers__` while the header says "non-test". Any size or growth argument should be recounted with one rule.
8. **The 34-site count drives the gate estimate (package 2).** Until the shadow list is fixed against `web-view-methods.ts`, both the count and its effort are unknown.

### Bottom line

The report's structural reading of the code holds (dockview mode, single instance, CDP allow-list, `webviewTag`, spike branch). Three claims are overstated: the re-attach on tab switch (not measured for an ancestor `display:none`, and the spike suggests the guest survived), the 34-site count (list undefined), and the outline lag figure (report tables show up to 53 px and 2 frames). One claim is refuted (`pick/` growth – a counting artefact) and one side claim is wrong (`ApiKeyService` already async). The biggest gap is that the reference gate code the plan builds on is no longer on disk.
