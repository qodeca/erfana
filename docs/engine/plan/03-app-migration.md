# 03 – App migration design: the browser tab moves to Surface Embed

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)". Work packages P0–P12 map to PLAN stream A tasks A0–A15.

**Date:** 2026-12-19 · **Section of:** the engine-switch plan · **Scope:** what changes inside Erfana (app code, IPC, tests, docs). The Electron build, the patch series, distribution, legal and the security clock are other sections; this one only names them as dependencies.

**Baseline read:** `origin/develop` at `bbde3cd4` (read-only `git show` / `git grep`), the research reports in `research/` (app-migration, security, alternatives, testing, a11y-ime-windows – their challenge reviews applied), `decisions.md`, ADR 0014, ADR 0011, ADR 0007 and spec 025.

**Tags.** **MEASURED** = I read the file or ran the command named. **SOURCED** = a public URL. **INFERRED** = my reasoning or estimate, not proven. "MEASURED (report)" = a result quoted from an earlier test report that I did not re-run. (changed 2026-12-20: person-day estimates removed – no person-days, owner decision D-04.)

---

## 0. Review fixes applied (2026-12-19, binding over older text below)

From `review/completeness.md` (C), `review/feasibility.md` (F), `review/risk.md` (R). Overview: `../PLAN.md`.

| Fix | Finding | Change |
|---|---|---|
| Z1 | C-H1, F-H1, R-H4 | The "mid-April to late June 2027" date in § 1 and § 6 is **withdrawn**. The first release ships on erfana-engine 46; its aim is before 2027-03-02, and the 48 rebase must ship before 2027-06-22 (PLAN § 1, U9). (changed 2026-12-20: D-01, D-04) |
| Z2 | C-H7, F-H4 | **Early measurements (PLAN A0), design input only:** P-1 attach count on tab hide/group move (on the beta.5 build + spike branch), K0 key hook point, O-3 shadow root before attach, `alert`/`confirm` seen, Playwright 1.64.1 smoke on our 46 build (`06` T2), fix 2 on 160. No go/no-go; a result that changes the design is written into P3/P4 before they start. T3.1 moves into A0. (changed 2026-12-20: D-04 no kill probes or stop points; screen-reader spot check dropped) |
| Z3 | R-H4 | Removed: no pre-ship kill rule (changed 2026-12-20: D-04). |
| Z4 | C-H4, F-M5, R-M2 | **Engine identity:** § 3.2 step 1 (`resources/erfana-engine.json`) is **withdrawn** – a file under `resources/` is outside ASAR integrity. The single design is `04` § 4.10: build-time constant inside `app.asar` + version match + fail-closed shadow-root self-test before the first attach. T1.3 implements the selector against that constant. |
| Z5 | C-H6 | **Remount arming** follows `04` § 4.3: a sender-gated `browser-tab:armRemount(tabId)` renderer → main channel, bound to window + tab, valid for one attach. Accepted residual: a compromised host can arm remounts only for its own window's tabs (no cross-window gain). Added to § 3.6. § 3.3's "A renderer cannot arm it" is withdrawn. |
| Z6 | C-H3, R-M1 | P0 covers 45/46 and ships inside the first engine release (PLAN A1). 47/48 app changes are part of the 48 rebase (PLAN U9). (changed 2026-12-20: D-02) |
| Z7 | C-M2, F-M6 | Pass bars are owned by `05` § 4. AC-9 reads: "≤ C0 frames off on the same machine and day, and no frame more than 2 device px off (D-15)". AC-16 reads: "K1, K2, K5, K9 per `05` on macOS and Windows; all Linux K rows record-only". (changed 2026-12-20: C0 baseline, screen-reader rows dropped) |
| Z8 | C-L2, C-L3 | GuestShield read-only allow-list = `04` § 4.4 (17 names + 6 property reads). CSP (T2.5) writes `frame-src 'none'` **and** an explicit `object-src 'self'` (never `'none'`). |
| Z9 | C-M9 | **P12 design-system work** (PLAN A11): read the cards for menus, toasts, find bar, settings; write `proposed` cards for the page-region label and the host-drawn bubble; check DOM menus on `webview` match layer menus elsewhere (owner's "one UI convention"). No user setting for the engine (Q-5). (changed 2026-12-20: Q-5 no user setting; person-day estimate removed) |
| Z10 | C-M8 | P11 is the single docs task per landing (PLAN A14) and adds: CLAUDE.md (version and Node lines, required-checks list, Menu layer invariant), `docs/ci.md`, `docs/testing/e2e-testing.md`, `docs/windows/implementation-plan.md`, AGENTS.md, CHANGELOG. The one ADR 0014 revision is part of A14, incl. the decision-18 context-table correction. (changed 2026-12-20: person-day estimate removed) |
| Z11 | C-M14 | Work lands on `develop` behind the engine flag (the seam is behaviour-neutral – INFERRED); not on `graph`. One GitHub epic, one issue per work package, filed per the repo's issues protocol (PLAN X1). (changed 2026-12-20: Q-1 on `develop`; no re-plan points – D-04) |
| Z12 | C-L9 | `06` T13 engine-switch e2e covers tab restore, zoom store and permissions, not just one cookie. |

---

## 1. Goal, in plain words

- **What we want.** The web page in Erfana's browser tab is drawn *inside* Erfana's own screen, so Erfana's menus, find bar and Select outline sit on top of it with no lag and no "still picture" tricks. Today the page is a separate native layer on top of the window (a `WebContentsView`), and Erfana works around that with helper windows and still pictures.
- **How.** The tab uses Electron's `<webview>` element, which in Erfana's own Electron build is drawn through Chromium's new "Surface Embed" (`<embed type="application/x-chromium-surface-embed">` inside the `<webview>`). Main decides, through a strict "attach gate", which pages may appear and with which settings.
- **The safety net.** Today's engine stays working behind an internal switch until the exit. Both engines live side by side behind one code seam (`BrowserSurface`), so a fix is written once.
- **Second move.** After the browser tab ships, the HTML preview makes the same move. Only then can the menu layer, the overlay guard and the still pictures be deleted.
- **What it means for you.** The first release on the new engine ships on erfana-engine 46 (aim: before 2027-03-02). The work is carried by agents in parallel streams (PLAN § 3), not planned in person-days. (changed 2026-12-20: D-01, D-04)

---

## 2. Starting point, re-checked from zero

### 2.1 Facts this design rests on

| Fact | Tag / source |
|---|---|
| Electron in the app: 44.9.3 (lockfile); 17 releases behind 44.13.3; missing GHSA-296p (ASAR integrity) while the integrity fuse is on | MEASURED (decisions.md fact 4) |
| Main window has no `webviewTag`; `sandbox` not set explicitly, but Electron defaults it on (`nodeIntegration` false), and the guest inherits it | MEASURED – `src/main/index.ts:201-221`; security challenge (`web_contents_preferences.cc:89-97, 403-410`) |
| Main-window CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' https: data:;` – no `object-src`, no `frame-src`; `default-src 'self'` already covers both | MEASURED – `src/renderer/index.html:8`; SOURCED https://www.w3.org/TR/CSP3/#directive-default-src |
| Browser tabs are dockview panels with `renderer: 'always'`; dockview 4.13.1 hides an inactive panel's container with `style.display = 'none'`; whole-group moves call `detatch`, which removes the content element; positions are applied in `requestAnimationFrame` (one frame late) | MEASURED – `src/renderer/src/utils/openBrowserTab.ts:96`; `node_modules/dockview-core/dist/cjs/overlay/overlayRenderContainer.js:182`; `package.json` version 4.13.1; app-migration challenge items 4, 13 |
| The HTML preview also uses `renderer: 'always'` | MEASURED – `HtmlPreviewPanel.tsx:102`, `ProjectPanel.tsx:97`, `PreviewLinkRouter.ts:145` |
| One `DockviewReact` instance in the renderer; no floating or pop-out groups | MEASURED (app-migration challenge item 3) |
| Page views are created with `new WebContentsView` in `browserAppSetup.ts:237`, popups in `popupWindowElectron.ts:107`, preview in `PreviewSessionFactory.ts:497`, menu layer in `layerView.ts:120` | MEASURED – `git grep "new WebContentsView"` |
| CDP allow-list has `Overlay.enable/disable/highlightQuad/hideHighlight` only; none of `setPersistentOutline`, `clearPersistentOutlines`, `setPersistentOutlinesHidden` | MEASURED – `cdpAllowList.ts:267-270` |
| Sync `safeStorage` calls (removed in Electron 46): `lockHmac.ts:69,95,127,158` (project locks app-wide, plus the browser profile lock) and `ApiKeyService.ts:218` | MEASURED – `git grep`; SOURCED https://github.com/electron/electron/blob/main/docs/breaking-changes.md |
| Menu layer is off on Windows today (DOM path with still pictures), and off anywhere with `ERFANA_MENU_LAYER=0` | MEASURED – `menuLayerSupport.ts:12-18`, `testHooks/menuLayerHook.ts:42` |
| HTML preview builds its own `WebContentsView` with `webviewTag: false`, a preload (comment overlay) and a renderer argument `--erfana-hpc`; it does not use the CDP debugger | MEASURED – `previewSessionPolicy.ts:50-72`; `git grep debugger src/main/services/preview` → none |
| Electron's `<webview>` exposes 72 names to the host renderer: 46 sync (incl. 8 `navigationHistory`), 12 async, 6 properties on `erfana/46-x-y` | MEASURED – `lib/common/web-view-methods.ts` on the port branch |
| A rough regex for risky guest methods called in browser main code (excluding the noisy names `send`, `stop`, `reload`, `cut`, `copy`, `paste`, `delete`, `replace`, `undo`, `redo`, `print` and `navigationHistory.*`) finds **16 lines in 11 files**. This is a lower bound, not the true count | MEASURED – `git grep -nE` over `src/main/services/browser/**` and `src/main/ipc/browserTab/*`, tests and `__test-helpers__` excluded |
| Engine switch, `BrowserSurface`, engine identity check: none exist | MEASURED – testing report challenge item 5 |
| Spike `spike/webview-surface-embed` (`3c23a6e5`, `2f8ded59`), local only, behind `ERFANA_BROWSER_WEBVIEW=1`; ran on a PR build (Chromium 155), not on our build | MEASURED – `git log spike/webview-surface-embed` |
| The reference gate (`gate.js`, 11 layers) and the attack runner are gone; only the prose in `surface-embed-gate-attack-tests.md` survives. 29 of 31 attacks stopped, on Chromium 155, unpatched, macOS only | MEASURED (security report + challenge) |
| Browser e2e: 57 spec files whose names match browser / menu-layer / select-mode; 25 preview spec files; 153 spec files in `e2e/` | MEASURED – `git ls-tree origin/develop e2e/` |

### 2.2 Where the earlier material is wrong or stale (for app work)

| Earlier claim | Now | Tag |
|---|---|---|
| Migration map F2: "no `renderer:` option, a hidden tab's DOM is detached" | Wrong. `renderer: 'always'` since 2026-11-03. The real question is whether an **ancestor** `display:none` makes the guest re-attach. Not measured; the spike hid an ancestor and kept page state, but did not count attaches | MEASURED / INFERRED |
| App-migration report risk 1: "every tab switch re-attaches" | Stated as fact; it is INFERRED. Whole-group moves **do** detach the element (dockview code) | MEASURED (code) |
| "`ApiKeyService` already uses the async calls" | Wrong: `ApiKeyService.ts:218` still calls `safeStorage.decryptString` | MEASURED |
| "34 call sites in 17 files must go through `asMain`" | Not reproducible (no method list). Counts range 4 to 40 by list; my lower bound is 16 lines in 11 files. The design below does not depend on the count | MEASURED |
| `pick/` grew 7,767 → 8,332 lines | Counting artefact (test helpers included) | MEASURED (challenge) |
| Add `object-src 'self'` to the CSP | No effect; `default-src 'self'` already covers it. Only `frame-src 'none'` is a real change | SOURCED / MEASURED |
| "Set `sandbox: true` because it is not inherited" | It is inherited today; explicit `sandbox: true` is hardening | MEASURED (challenge) |
| Host receives "36" forwarded events | 34 `webViewEvents` keys on `erfana/46-x-y`, plus separate `will-frame-navigate` and `-ipc-message-host` forwarders | MEASURED (challenge) |
| ADR 0014 "0 of 38 frames off" as Erfana's result | Probe-app result. Erfana's own spike: 3 of 24 resize steps 8 px off (placement went through main). Stock 44.9.3 native view: 13 of 329 off (X11), 0 of 41 (macOS) | MEASURED (reports) |
| ADR 0014 decision 10 shadows "for example" five methods | Must be deny-by-default over all 72 names, minus a read-only allow-list | MEASURED (method list) |
| ADR 0014 decision 2: "stock Electron can replace the build at any time" | Only through the native-view fallback, or once upstream ships a compatible `<webview>` (PR #54314 is semver/major and lists "`display:none` detaches" as breaking) | SOURCED https://github.com/electron/electron/pull/54314 |
| Migration map: "pointer guard N/A for DOM menus" | Disagrees with the security note; this plan keeps the 500 ms guard for DOM surfaces over the page (security Q2, recommended) | MEASURED (both docs) |
| Testing report: "Windows has had zero Surface Embed runs" | Wrong: `webview.spec.ts` ran on our build on Windows x64 (129 passed, run with `ALLOW_TEST_FAILURES=1`). Erfana itself, the probe, the gate attacks, a11y and IME never ran on Windows | MEASURED (build reports) |

---

## 3. Target architecture

### 3.1 The picture

```
Main window (BrowserWindow, kind "main", webviewTag ONLY when engine = webview)
│  renderer (sandboxed, CSP + frame-src 'none', no sub-frames)
│   ├─ BrowserPanel (dockview, renderer:'always')
│   │    └─ PagePlaceholder  ── reports rect + visibility ──┐
│   └─ PageHostLayer (body level, outside dockview)          │  same frame, no main round trip
│        └─ <webview src="about:blank" partition="<ticket>"> ◄┘
│             └─ shadow root: <embed type="application/x-chromium-surface-embed">
│                                 │ (Chromium draws the guest into the host's layer tree)
▼                                 ▼
Main process                     Guest WebContents (own sandboxed process, project session)
 ├─ EngineSelector  – picks "webview" or "view" once per window, from build capability
 ├─ BrowserTabService → BrowserSurface (seam)
 │    ├─ WebviewSurface   (new engine)
 │    └─ NativeViewSurface (today's engine: WebContentsView, TabViewFrame, band, stills)
 ├─ AttachGate      – tickets, L1–L5, L8, L11 (will-attach-webview, did-attach-webview)
 ├─ GuestShield     – L6: shadows all 72 renderer-reachable names on every guest
 ├─ GuestEventStrip – L7: allow-list of forwarders
 ├─ GuestLifetime   – L9: host reload / crash closes guests, revokes tickets
 ├─ KeyGuard        – L10: drops guest keys while Erfana owns focus or a modal is open
 └─ everything else unchanged: profiles, sessions, request filter, nav guard, CDP, pick, capture …
```

INFERRED design; every box marked "new" below has to be built.

### 3.2 Engine selection (the flag)

- **One engine per window, chosen once at window creation.** `webviewTag` is a per-window preference and cannot change while the window lives. Switching engines means reopening the window (or restarting). INFERRED (Electron prefs are fixed at creation – MEASURED in `makeWebPreferences` per security report).
- **Rule (production):** `engine = "webview"` only when all three hold:
  1. **Build capability constant (per `04` § 4.10, § 0 Z4).** Packaging writes `ENGINE = 'own' | 'stock'`, the zip hash and the upstream version into a build-info constant **inside `app.asar`** (covered by ASAR integrity). Not `'own'`, or `process.versions.electron` ≠ the lock's version → `"view"`. This is packaging, not a new Electron API, so ADR 0014 decision 2 holds. INFERRED.
  2. **Per-OS default table** in code (`ENGINE_DEFAULT = { darwin, win32, linux }`). This is how the per-OS default (D-14) is applied: Windows ships C2 if its key/IME rows fail. (changed 2026-12-20: screen-reader rows dropped; D-14)
  3. **Renderer self-check before the first attach.** The renderer creates the `<webview>` element and confirms its shadow root holds `embed[type="application/x-chromium-surface-embed"]` before it asks for a ticket. If not, main refuses every attach for that window, logs it, and reopens the window on `"view"`. Protects against the stock-Electron case (security N6). INFERRED; needs a probe that the shadow root exists before attach.
- **No user setting.** There is no "classic browser engine" setting; the old engine is reachable only through the internal switch (per-OS default and the lock's `stock` entry). (changed 2026-12-20: Q-5 no user setting)
- **Developer and test override:** `ERFANA_BROWSER_ENGINE=webview|view` is read **only when `app.isPackaged === false`**. Playwright runs our binary through `ELECTRON_OVERRIDE_DIST_PATH` (MEASURED – `node_modules/electron/index.js:30-31`).
- **Stock Electron never gets `webviewTag`.** Unit test G-15: on a build with no marker, every window's prefs read back `webviewTag: false`, whatever settings or env vars say.
- **Profiles:** both engines open the same per-project session paths with the same binary, so switching engines inside one install is safe (INFERRED). The fallback *release* (stock Electron) must be the same or a newer line than the last own build, so an older Chromium never opens a newer profile (decisions.md 7; SOURCED Chromium `user_data_storage.md` per that file).

### 3.3 Renderer page host

- **Problem.** On Surface Embed a `<webview>` that is removed from the DOM or hidden with `display:none` detaches and re-attaches (PR #54314 body lists "`display:none` detaches" as a breaking change – SOURCED). Dockview hides inactive panels with `display:none` on an ancestor and removes the element on whole-group moves (MEASURED code). The gate's "attach once" rule (L11) would close such a tab unless main arms a remount. (changed 2026-12-20: A0 measured it – an ancestor `display:none` or `visibility:hidden` gave 0 re-attach and kept state, 20/20 on all three OS; only removing or moving the element re-attaches. See [A0 design notes](../a0-design-notes.md).)
- **Design (recommended, INFERRED): a body-level `PageHostLayer`, never re-parented.** Each tab's `<webview>` lives in one layer outside dockview. The panel renders an empty `PagePlaceholder`. The host layer copies the placeholder's rectangle and visibility onto the `<webview>` in the **same frame** in the renderer – never through main (the spike's main round trip is the likely cause of its 8 px misses, INFERRED). Hidden tabs use `visibility: hidden` plus zero-size clipping, never `display:none`.
  - Position-only moves do not fire `ResizeObserver`, so the layer runs a `requestAnimationFrame` reader while dockview reports a layout change (sash drag, group move, maximise) and stops when it settles. INFERRED; must be measured.
  - Costs: panel overlays (find row, address suggestions, page context menu) paint under a body-level `<webview>` – they move into a portal above the host layer. Dockview drags must pass through the page (the spike's `elementFromPoint` hit `WEBVIEW`) – the layer turns `pointer-events: none` while a dockview drag runs.
- **Alternative: in-panel element** with dockview's hiding overridden (`display` forced by an `!important` rule, `visibility` used instead) and a main-armed remount for group moves. Simpler overlays, but every group move becomes a remount through the gate.
- **Decided by probe P-1 before any page-host code** (task T3.1, part of PLAN A0): both variants, counting `did-attach-webview` events per tab switch, group move, split, maximise and Erfana-page show/hide, and frame misses during a 5 s sash drag. Pick the variant with 0 unplanned re-attaches and fewer frame misses.
- **Remount path stays in the gate either way:** L11 = "attach once per ticket, unless a remount was armed for this tab id". Arming is the sender-gated `browser-tab:armRemount(tabId)` request from the main-kind renderer, bound to window + tab, one attach (per `04` § 4.3; accepted residual: own-window tabs only – § 0 Z5).

### 3.4 Main-process services (new folder `src/main/services/browser/webview/`)

| Service | Job | Notes | Tag |
|---|---|---|---|
| `EngineSelector` | § 3.2 rule; exposes `engineFor(window)` | Pure module, unit-tested | INFERRED design |
| `AttachTickets` | Ticket bound to window id + tab id + session + kind (`browser` now, `preview` later); one use; 5 s life; remount tickets armed only by main | Rewritten from the prose of the lost gate | INFERRED |
| `AttachGate` | `will-attach-webview`: ticket check (L1); `src === 'about:blank'`, then clear `params.src`, `params.useragent`, `params.httpreferrer` (L2); **delete every pref key** and write the frozen literal + `plugins:false` + `disablePopups:false` + `session` + `sandbox:true` + `webviewTag:false` **by name**, delete `zoomFactor`, `partition`, `preload` (L3); main-kind check by `webContents` identity (L4); arms the registry slot (L5); nav and window-open guards before the first load (L8); attach-once (L11). Refusals close the guest on the next turn (`setImmediate`), never inside the callback | `webpreferences` attribute passes any key (MEASURED `parse-features-string.ts:86-88`), so L3 must overwrite, not merge | MEASURED (Electron code) / INFERRED (design) |
| `GuestShield` | L6: on `web-contents-created` for `type === 'webview'`, install own-property shadows for **all 72 names** (46 sync incl. 8 history, 12 async, 6 properties) except a read-only allow-list (`getURL`, `getTitle`, `isLoading*`, `canGo*`, `isCrashed`, `getZoom*`, `isAudioMuted`, `isCurrentlyAudible`, `isDevTools*`). Wrap `navigationHistory` methods in place | **No "main is calling" flag** (it would leak across an `await` – security N7). Main gets a typed `GuestHandle` that calls the prototype originals; an ESLint rule forbids direct risky calls on a guest | MEASURED (dispatch `(guest as any)[method]`) / INFERRED |
| `GuestEventStrip` | L7: at `did-attach-webview`, read `guest.eventNames()` and remove every Electron forwarder not on the allow-list (`did-attach`, `destroyed`, `-focus-change`, `-will-enter-html-full-screen`, `load-commit`, `did-start-loading`, `did-stop-loading`, `dom-ready`, `did-finish-load`, `did-fail-load`, `render-process-gone`, `close`), including `will-frame-navigate` and `-ipc-message-host`. Title, URL and favicon go to the renderer over Erfana's own IPC as text | Allow-list read again at every Electron bump (test fails on any new forwarder) | MEASURED (security report) / INFERRED |
| `GuestLifetime` | L9: host main-frame navigation or host renderer crash → close the window's guests, revoke tickets. Second line behind Electron fix 3 | | INFERRED |
| `KeyGuard` (in `input/`) | L10: `claimFocus` IPC before Erfana moves focus by script; while Erfana owns focus or any modal is open, main drops guest key events in `before-input-event`; release on page mouse-down | Needed even with fix 2: `inert` and focus hand-back are still broken in Chromium 160 and 162 (MEASURED TODOs) | MEASURED / INFERRED |
| App-wide refusal | Every non-main `webContents` refuses `will-attach-webview` (PDF, preview, rasterize, menu layer already set `webviewTag:false`) | | MEASURED (`git grep webviewTag`) |
| No sub-frames | Main window refuses `will-frame-navigate` for sub-frames; lint/unit check that the renderer creates no `iframe`/`embed`/`object` outside `<webview>`; CSP `frame-src 'none'`. Also closes the null-`embedderFrame` gap (MEASURED `guest-view-manager.ts:337, 407-422`) | | MEASURED / INFERRED |

On Chromium 162+ (Electron 48 line, INFERRED from 4 milestones a line), the build section should carry the small patch that passes `validate_renderer_messages` and a per-host token filter; the JS L11 stays as a second line (security Q3, recommended). This app section only needs the feature-detect.

### 3.5 The seam: `BrowserSurface`

Load-bearing shape (INFERRED; names may change in review):

```ts
// src/main/services/browser/surface/BrowserSurface.ts
export interface BrowserSurface {
  readonly engine: 'view' | 'webview'
  readonly contents: GuestHandle          // typed; risky methods only via prototype originals
  setVisible(visible: boolean): void       // native: TabViewFrame; webview: renderer owns placement
  setAreaSize(size: { width: number; height: number }): void // fit and hang-probe rate only
  focusPage(): void
  claimHostFocus(): void                   // KeyGuard on webview; no-op on view
  drawPickOutlines(o: PickOutlines): Promise<'patch' | 'fallback'>
  stillForOverlay(): Promise<Still | null> // native only; null on webview
  destroy(): void
}
```

- `BrowserTab`, `BrowserPicks`, `PageDeviceMode`, `TabPageFocus`, capture and test hooks talk to `BrowserSurface`, never to `WebContentsView` or `TabViewFrame` directly. Native-only helpers (band window, label window, stills, `TabViewFrame`, view-stack membership) move behind `NativeViewSurface`.
- **The seam lands first, with the native back end only, and changes no behaviour.** From then on, no new native-only coupling outside `NativeViewSurface` (decision 12 change: hold native-only work until the seam lands).

### 3.6 IPC changes

| Channel | Change | Engine |
|---|---|---|
| `browser-tab:create` | Response gains `engine` and, on `webview`, a `ticket` | both |
| Bounds / ack (`browser-tab-channels.ts`, `browser-tab-page-schema.ts`) | On `webview`: visibility + area size only, no ack | seam |
| `still`, `selectLabel` | Not used on `webview` | native only |
| NEW `browser-tab:fit` (main → renderer) | Device scale and size for the host element | webview |
| NEW `browser-tab:claimFocus` (renderer → main) | KeyGuard arm before Erfana moves focus | webview |
| NEW `browser-tab:engineCheck` (renderer → main) | Result of the shadow-root self-check (§ 3.2 step 3) | webview |
| NEW `browser-tab:armRemount` (renderer → main) | `{ tabId }`, sender-gated, main-kind window only; arms one remount for that window + tab (§ 0 Z5); test G-11 | webview |
| Sender gate | New test: a guest `webContents` as sender is refused on every `browser-tab:*` channel | both |

All new payloads get strict schemas in `src/shared/ipc/browser-tab-schema.ts` and rows in `docs/ipc-patterns.md` (CLAUDE.md rule).

### 3.7 Select outline (decision 8)

- `pickHighlight.ts` gets a feature-detect: if `Overlay.setPersistentOutline` answers, draw hover and selected outlines through it and hide them around screenshots with `setPersistentOutlinesHidden`; otherwise use today's highlight (hover) and the in-page mark (selected).
- Add the three commands to `cdpAllowList.ts` with pinned params; `getPersistentOutlinesForTest` only in test builds.
- **Fix 4 is droppable** (decisions.md 8): the client must work with the patch absent. The first release keeps the "…" bubble host-drawn unless the patched bubble is measured (secondary call in decisions.md).
- The Select keyboard path stays, and the Windows forced-colours highlight (`pickAppSetup.ts:117`) must pass. The screen-reader path is dropped. (changed 2026-12-20: screen-reader support dropped)

### 3.8 Page-opened tabs (decision 11 – unknown)

- Design for D-24 "test first": on `webview`, `window.open` from a page is denied and re-created as a fresh tab **carrying provenance `page-opened`** into `BrowserTab.navigate`, so 025-FR-005's local-file rule still refuses it (security N2).
- Tests G-20 (SameSite=Strict / `Sec-Fetch-Site`) and G-21 (local-file provenance) run on **both** engines and on the context-menu "Open link/image in new tab" path, which has the same shape today (`TabContextMenu.ts:161,170`).
- If G-20 confirms the cross-site risk: open such links through the guest's own navigation where possible, or show an "Open link?" step for cross-site page-opened links. Which one is an open item (O-4).
- Pop-ups that need their opener stay native windows on both engines (decision 11; `popupWindowElectron.ts` unchanged).

---

## 4. Module-by-module plan: fates and order

Fates: **KEEP** (unchanged on both engines) · **ADAPT** (changed, used by both) · **SEAM** (native back end only; deleted at exit) · **NEW** · **KEEP-P** (browser stops using it; the preview still needs it until it moves). Order = work package in § 6.

### 4.1 Main – creation, session, security

| Part | Files | Fate | Change | Order |
|---|---|---|---|---|
| Main window prefs | `src/main/index.ts:201-221` | ADAPT | `webviewTag` from `EngineSelector`; explicit `sandbox: true` (hardening); gate installed before the window loads | P2 |
| Attach gate, tickets, shield, strip, lifetime | new `browser/webview/*` | NEW | § 3.4 | P2 |
| View creation | `browserAppSetup.ts`, `browserWebPreferences.ts` | SEAM + ADAPT | `createBrowserView` stays for native; gate writes the same literal on `webview`, with an "overwrite, not merge" unit test | P1, P2 |
| Session registry | `browserSessionRegistry.ts` | ADAPT | `armWebviewAttach` one-tick slot; unarmed `webview` contents neutered and closed | P2 |
| App baseline | `utils/webContentsBaseline.ts` | ADAPT | Armed guests classified | P2 |
| Profiles, policy, request filter, local scheme, keyring, signed files | `BrowserProfileService.ts`, `browserSessionPolicy.ts`, `browserAppRequestFilter.ts`, `browserLocalScheme.ts`, `site/*` | KEEP | Session handed to the gate | – |
| Lock signer | `src/main/utils/lockHmac.ts` (+ `ProjectLockService.ts`, `LockHeartbeat.ts`) | ADAPT (Electron 46, both engines, app-wide) | Async `safeStorage`; `signLock`/`verifyLock` become async or use a key loaded at start; keep old signatures readable; check the macOS legacy-key path (relies on deterministic `encryptString`) | P0 |
| API keys | `ApiKeyService.ts:216-218` | ADAPT | Remove the sync `decryptString` fallback | P0 |
| Tab, tab service, teardown | `BrowserTab.ts`, `BrowserTabService.ts`, `browserProjectTeardown.ts` | ADAPT | Through `BrowserSurface`; create returns `{ tabId, engine, ticket }`; bootstrap `about:blank` never in history; main closes the guest before the element goes | P1, P3 |
| Navigation guard, policy | `tabNavigationGuard.ts`, `browserNavigationPolicy.ts` | KEEP | Attached in the L5 step | P2 |

### 4.2 Main – page, input, Select, capture, CDP, popups

| Part | Files | Fate | Change | Order |
|---|---|---|---|---|
| View frame | `page/TabViewFrame.ts` (227 lines) | SEAM | Renderer places the element on `webview` | P1 |
| Placement maths | `page/widthPresetLayout.ts` | ADAPT | Move to `src/shared/browser/` so the renderer sizes in the same frame | P3 |
| Page focus | `page/TabPageFocus.ts` | ADAPT | "Shown" from the element; focus hand-back | P4 |
| Device mode | `page/PageDeviceMode.ts`, `deviceMode*.ts`, `pageFitEmulation.ts` | ADAPT | Fit via `browser-tab:fit`; **touch emulation off in phone/tablet presets on `webview` until the touch patch (fix 5) is measured** (leak + DCHECK crash on the test build) | P5 |
| Device screenshot | `page/pageDeviceCapture.ts` | ADAPT | "Hold out of window" has no element equivalent – re-probe | P5 |
| Zoom | `page/zoomStore.ts` | ADAPT | Check Erfana UI zoom does not leak into guests (L3 deletes `zoomFactor`) | P9 |
| Key router, tab input | `input/browserKeyRouter.ts`, `BrowserTabInput.ts` | ADAPT | Listeners on the guest; KeyGuard | P4 |
| Mouse router | `input/browserMouseRouter.ts` | ADAPT | "Page moved" signal from renderer layout | P4 |
| macOS app roles | `input/macAppRoles.ts` | ADAPT | Re-probe Cmd+Q/H/M with focus in a guest | P4 |
| Band, label windows | `pick/pickBand.ts` (374), `pickBandWindow.ts` (129), `pickOutlineColours.ts` (75), `pickLabelWindow.ts` (216), `selectLabels.ts` (120) | SEAM | `webview` uses outline commands + `SelectLabelRow` DOM | P1, P6 |
| Highlight client | `pick/pickHighlight.ts`, `pickBubble.ts` | ADAPT | § 3.7 | P6 |
| In-page mark | `pick/pickPageMark*.ts`, `pickSelectHold.ts` | KEEP | Fallback path | – |
| CDP allow-list | `cdp/cdpAllowList.ts` | ADAPT | Three commands, pinned params | P6 |
| CDP, hang probe | `cdp/*` | KEEP + probe | Electron 46: JS-running inspector commands wait for a busy thread – re-check hang probe and Select freeze timings | P0 |
| Capture reads | `pick/pickCaptureReads.ts` | KEEP + probe | Electron 46 `capturePage` reports DIP sizes; `toBitmap` derives scale from pixels (likely fine, INFERRED) | P0 |
| Surface still | `capture/surfaceStill.ts` (49) | SEAM | – | P1 |
| Context menu | `contextMenu/*`, `TabContextMenu.ts` | ADAPT | Spike: position offset applied twice (window vs element space); provenance for "Open in new tab" | P3, P8 |
| Page dialogs | `dialogs/*` | ADAPT (probe) | Spike: `alert`/`confirm` returned at once with no visible UI (screen locked). Must be seen by a person | P9 |
| Window-open | `popups/TabWindowOpen.ts` | ADAPT | § 3.8 | P8 |
| Popup windows | `popups/BrowserPopupWindow.ts`, `popupWindowElectron.ts` | KEEP | Native windows on both engines | – |
| Downloads, local, permissions | `downloads/*`, `local/*`, `permissions/*` | KEEP | `pageClipboardMarks` uses `isRegisteredView` – guests must count | P9 |
| View stack | `windowViews/WindowViewStack.ts` (146) | KEEP-P + SEAM | Browser tabs are not page-kind views on `webview` | P1 |
| Menu layer | `menuLayer/*` (8 files, 1,308 lines) | KEEP-P + SEAM | Browser uses DOM surfaces on `webview` | P7 |
| Test hooks | `testHooks/browser*.ts`, `menuLayerHook.ts` | ADAPT | Resolve to the guest; element-rect geometry; report engine | P10 |

### 4.3 IPC and preload

| Part | Fate | Change | Order |
|---|---|---|---|
| `ipc/browser-tab-handlers.ts`, `shared/ipc/browser-tab-schema.ts` | ADAPT | Ticket + engine | P2 |
| Bounds/ack schemas, `ipc/browserTab/label-handlers.ts` (41) | SEAM | Native only | P1 |
| New `fit`, `claimFocus`, `engineCheck` | NEW | § 3.6 | P2–P5 |
| `senderValidation.ts` | KEEP + test | Guest senders refused | P2 |
| Preload bridges (`browserTabBridge.ts`, `browserBridge.ts`) | ADAPT | New channels | P2–P5 |
| Page preload | KEEP (none) | Gate deletes any `preload` | P2 |

### 4.4 Renderer

| Part | Files | Fate | Change | Order |
|---|---|---|---|---|
| Page host | `BrowserPanel/PageArea.tsx`, `BrowserPanel.css`, new `PageHostLayer` | ADAPT + NEW | § 3.3 | P3 |
| Bounds | `useBrowserBounds.ts` (165), `services/browser/browserViewBounds.ts` (215) | SEAM | `webview`: placeholder rect to host layer | P1, P3 |
| Stills | `StillImage.tsx` (114), `useStillSurface.ts` (89), `browserStill.ts` (344), `browserOcclusionStill.ts` (141) | SEAM | Native only | P1, P7 |
| Drag over page | new | NEW | Click-through during dockview drag | P3 |
| Panel overlays | `FindRow.tsx`, `AddressSuggestions.tsx`, `PageContextMenu.tsx` | ADAPT | Portal above the host layer (if body-level host wins P-1) | P3, P7 |
| Menu host choice | `ContextMenu/LayerMenuHost.tsx`, `useToastLayer.ts`, `useRowDropdown.ts` | ADAPT | DOM host on `webview`; 500 ms pointer guard kept for DOM surfaces over the page | P7 |
| Overlay guard, occlusion | `OverlayGuardService.ts`, `nativeViewKinds.ts`, `nativeViewOcclusion.ts`, `overlayGuardContract.ts`, `nativeViewGeometry.ts`, `useOverlayOccluderStore.ts` | KEEP-P + SEAM | Browser kind off on `webview` | P7 |
| Keys, focus | `useBrowserKeys.ts`, `useBrowserPageFocus.ts`, `useClosingPress.ts` | ADAPT | Focus via the element; `claimFocus` before Erfana moves focus | P4 |
| Select UI | `useBrowserPick.ts`, `SelectLabelRow.tsx`, … | KEEP / ADAPT | Label row is the only label on `webview` | P6 |
| Lifecycle, events | `browserTabLifecycle.ts`, `browserTabEvents.ts` | ADAPT | Mount after ticket; bootstrap URL never shown | P3 |
| CSP | `src/renderer/index.html:8` | ADAPT | Add `frame-src 'none'`; never `object-src 'none'` (would blank every tab) | P2 |
| Toolbar, address bar, strips, Erfana pages | many | KEEP | – | – |

---

## 5. What retires, and when

### 5.1 At exit (ADR 0014 decision 19) – browser native engine

Exit here means "Erfana no longer needs the native-view safety net" – under the outcome-based trigger (D-20): a stock Electron line passes ADR 0014's measured checks, or the safety net is replaced. Patch-only reasons (fix 4) do not keep the native engine alive, because the in-page mark is the fallback on any engine.

| Retires | Lines (non-test, MEASURED `wc -l` on `origin/develop`) |
|---|---|
| `TabViewFrame.ts`, `surfaceStill.ts`, `pickBand.ts`, `pickBandWindow.ts`, `pickOutlineColours.ts`, `pickLabelWindow.ts`, `selectLabels.ts`, `label-handlers.ts` | 1,231 |
| `StillImage.tsx`, `useStillSurface.ts`, `browserStill.ts`, `browserOcclusionStill.ts`, `useBrowserBounds.ts` (native part), `browserViewBounds.ts` (native part) | up to 1,068 |
| `NativeViewSurface`, native branch of `browserAppSetup.createBrowserView`, bounds/ack channels and schemas, browser kind in overlay guard, browser use of the view stack and menu layer, native-only e2e branches | not counted (part files) |
| `EngineSelector` per-OS table (if every OS is on `webview`) (changed 2026-12-20: no downgrade setting – Q-5) | small |

About 2,300 lines in the listed whole or part files (MEASURED for the files; "part" share INFERRED). (changed 2026-12-20: person-day estimate removed – D-04)

**Stays after exit:** the attach gate, `GuestShield`, `GuestEventStrip`, `KeyGuard`, the no-sub-frame rule and CSP. The trust direction (host renderer can drive a signed-in guest) is the same on any Surface Embed `<webview>`, stock or own (decisions.md 19). The in-page mark fallback also stays.

### 5.2 After the HTML preview move (§ 7)

| Retires | Lines (MEASURED) |
|---|---|
| `menuLayer/*` | 1,308 |
| `windowViews/WindowViewStack.ts` | 146 |
| Overlay guard group (`OverlayGuardService.ts` 458, `nativeViewKinds.ts` 156, `nativeViewOcclusion.ts` 137, `overlayGuardContract.ts` 151, `nativeViewGeometry.ts` 149, `useOverlayOccluderStore.ts` 312) | 1,363 |
| `LayerMenuHost.tsx` | 165 |
| `PreviewStillFrameCache.ts`, `previewBackdrop.ts` (candidates; check users then) | 752 |
| ADR 0011's layer parts, CLAUDE.md "Menu layer" invariant, the `WindowViewStack` ESLint rule | docs |

About 3,700 lines (MEASURED for the files; whether each has no other user at that time is INFERRED – `WindowViewStack` today is used by browser page focus and frame, menu layer and four preview files, MEASURED `git grep`). (changed 2026-12-20: person-day estimate removed – D-04)

---

## 6. Step-by-step tasks

(changed 2026-12-20: all person-day estimates in this section are removed – no person-days, owner decision D-04. Order and dependencies are in PLAN.md § 3–4, stream A.) "Own build" = an Erfana-built Electron with the series (from the build section). "Erfana-engine 46" = the own build on a stable 46.0.x tag (from 2027-01-05, tentative).

### P0 – App ready for Electron 46 (both engines) – PLAN A1

Ships inside the first engine release; no separate stock-46 or 44.x release (D-02). (changed 2026-12-20: D-02)

| # | Task |
|---|---|
| T0.1 | `lockHmac.ts` to async `safeStorage`; ripple into `ProjectLockService` and `LockHeartbeat`; prove old lock files still verify (macOS legacy key) |
| T0.2 | `ApiKeyService.ts:216-218` – remove sync fallback; migration test |
| T0.3 | `utilityProcess` `kill()` no longer escalates to SIGKILL: one test that a hung DOCX child stops (`DocxConvertProcessAdapter.ts:113-118`) |
| T0.4 | node-pty for ABI 154 (Node 26.15.0); `native-smoke` on erfana-engine 46 (C2) on 3 OSes (changed 2026-12-20: D-02) |
| T0.5 | Probes: CDP "wait for busy thread" vs Select freeze and hang probe; `capturePage` DIP sizes; sandboxed preload without Node shims (Electron 45) for every preload |
| T0.6 | 45 + 46 breaking-change checklist across the whole app; full e2e on erfana-engine 46 (C2) (changed 2026-12-20: D-02) |

### P1 – The seam, native back end only – PLAN A2

Depends on: nothing. Ships with no behaviour change.

| # | Task |
|---|---|
| T1.1 | `BrowserSurface` interface + `NativeViewSurface` wrapping view, `TabViewFrame`, band, label window, stills |
| T1.2 | Move all callers (`BrowserTab`, `BrowserPicks`, device mode, focus, capture, hooks) to the seam; ESLint rule forbidding `WebContentsView`/`TabViewFrame` outside `NativeViewSurface` |
| T1.3 | `EngineSelector` (marker, per-OS table, dev override only when unpackaged; no user setting) + G-15 unit test (changed 2026-12-20: Q-5) |
| T1.4 | `PageArea` switch by `engine` (only `"view"` reachable yet) |

### P2 – Attach gate and guest shield – PLAN S4

Depends on: P1. Unit tests on stock; attack e2e need the own build.

| # | Task |
|---|---|
| T2.1 | Rewrite the gate design from the prose report into an Erfana design note (the code is gone) |
| T2.2 | `AttachTickets` + `AttachGate` (L1–L5, L8, L11, remount tickets) + registry slot + baseline |
| T2.3 | `GuestShield` over all 72 names; typed `GuestHandle`; ESLint rule; G-5 test that diffs against Electron's `web-view-methods.ts` at each bump |
| T2.4 | `GuestEventStrip` allow-list + test for unknown forwarders |
| T2.5 | `GuestLifetime`; app-wide `will-attach-webview` refusal; no-sub-frame rule; CSP `frame-src 'none'`; explicit `sandbox: true` |
| T2.6 | Unit tests G-1 to G-8, G-12 to G-15 (security report § 6) |

### P3 – Page host – PLAN A3

Depends on: P1, P2; own build for P-1.

| # | Task |
|---|---|
| T3.1 | **Probe P-1** (part of PLAN A0): in-panel vs body-level host; count attaches per action; frame misses in a 5 s sash drag on a physical screen |
| T3.2 | Build the chosen host; keep-alive with `visibility`; same-frame placement; remount arming |
| T3.3 | Drag click-through; overlay portals; bootstrap URL hidden; context-menu offset fix |

### P4 – Focus, keys, mouse – PLAN A4

Depends on: P2, P3; fix 2 result on Chromium 160 (patch-series section).

| # | Task |
|---|---|
| T4.1 | `KeyGuard` + `claimFocus` from every place Erfana moves focus by script (find, palette, address bar, dialogs) |
| T4.2 | Focus hand-back; mouse router "page moved" signal; macOS roles re-probe |
| T4.3 | G-16 / G-17 e2e with real OS keys on Linux (`xdotool`) |

### P5 – Device mode – PLAN A5

Depends on: P3; fix 5 measured (open DCHECK race 2 of 5 runs).

T5.1 fit event and renderer sizing · T5.2 device screenshot re-probe · T5.3 touch emulation gated by a measured fix 5, off otherwise.

**As built (A5).** Measured first on the own engine (`e2e/browser-webview-device.e2e.ts`, before the change): device mode sent the identity, the metrics and touch to the guest, but `WebviewSurface` placed every page at `'full'`, so the element filled the page area and the fit scale stayed 1 – Phone (844 tall) overflowed a 773 px area and Tablet (768 wide) was cut off at 573 px, its right and bottom corners not drawn; touch was on (`maxTouchPoints` 1, `ontouchstart`). Now:

- **T5.1 fit.** `WebviewSurface` keeps the page mode and places with the same `placePageView` as the native frame, so the scale main sends the page and the size it is drawn at agree; it reports the fit (`onPlacement`) as `TabViewFrame` does (`sameFit` moved to `widthPresetLayout.ts`). Main sends the element's rectangle inside its clip on the new `browser-tab:fit` event (`PageFitEventSchema`, `null` = fill the clip), only when it changes; `pageHostLayer.fit` sets it inline, and a fit that arrives before the panel adopts its tab is applied at adoption. The clip still moves in the renderer's own frame; the element's offset inside it follows one round trip later, during a resize in device mode only. The width-only fallback places the same way. Chosen over sizing in the renderer (the plan's "move the maths to shared") because main's placement is the one the page's scale is sent for; the maths stays in `src/main`.
- **T5.2 device screenshot.** Unlike the native view on Linux (the documented limit of 025-FR-034), `Page.captureScreenshot` under device mode answers on the guest: 1170 × 2532 at Phone (390 × 844 × 3) in 11 of 11 runs, in 58–480 ms. While it runs the element shows the page at the device's pixel size, cropped (sampled window pictures differ; one shows the 40 CSS px top-left box at 120 px instead of about 33), and afterwards it is drawn as before. An element cannot be taken out of the window, so the pick capture on this engine keeps the view-size image at once (`BrowserPicks` `deviceSizeImage`), instead of waiting `STILL_COVER_WAIT_MS` for a still that this engine never takes. The coordinator kept this: no flash, the image Linux native gives today; using the device-size image with the flash, or hiding the element while it is taken, was declined.
- **T5.3 touch.** Off at every device preset on `<webview>` (`PageDeviceModeDeps.touchEmulation`, `false` from `BrowserTab` when the surface is `webview`): touch is sent off before the preset reload, in the apply and to attaching frames, pick mode ending does not turn it on, the verify does not compare touch points, the snapshot reports `touchEmulation: false`, and the context file's Device line says "no touch". Fix 5 is not measured: its DCHECK race shows only on a build with DCHECKs on, and the own engine release build is `is_official_build`, so a run here cannot see it. It stays off until fix 5's Chromium tests run (patch-series section).

Tests: `e2e/browser-webview-device.e2e.ts` (all four presets fitted and centred on main's placement, the page's answered scale, the far corner box drawn, no touch, Full width fills again; the width-only fallback after a debugger detach; the T5.2 probe through the device hook's `deviceScreenshot`), and unit tests in `WebviewSurface.test.ts`, `PageDeviceMode.test.ts`, `pageHostLayer.test.ts`, `BrowserPicks.test.ts` and `contextFile.test.ts`. The native-view path is unchanged.

Open, not A5's: on the own engine the **native page view** fails `browser-device-touch-pick.e2e.ts` "at Phone the other.test frame takes touch, and a pick inside it works" – the frame reports the golden's touch values, but the pick outlines the frame's `html` ("html 85 × 326") instead of its paragraph. It fails on Linux (2 of 2 on plain develop) and Windows (0 of 3), passes on stock Electron, and that spec never runs the `<webview>` page host (no `ERFANA_BROWSER_ENGINE`), so A5's touch change does not reach it. The test was skipped on the own engine until the E13 patch (below, after the A10 note).

### P6 – Select outline client – PLAN A6

Depends on: P3; fix 4 built and its tests run once (patch-series section).

T6.1 feature-detect + three allow-list entries · T6.2 hover/selected outlines, hide around screenshots, in-page fallback · T6.3 keyboard path and forced colours (changed 2026-12-20: live-region/screen-reader part dropped).

**As built (A6).**

- **Where.** Per engine, not per surface: the own build draws with the outline on both the native view and `<webview>`; stock Electron keeps the band and the in-page mark. `PickEngineOutline` (`src/main/services/browser/pick/pickEngineOutline.ts`) asks `cdpOutlineSupport.ts` once per CDP session, at the first hover or selection, and sends every command through `PickReader.call`, so the allow-list and the test hook's send log see them.
- **Hover.** `PickHighlight.show` draws the `hover` outline: the token line (`--color-brand-violet-active`, or the system highlight in forced colours, or a test hook's colour), 2 DIP, no fill (the allow-list has no `fillColor`; the band's muted fill is a recorded difference). The band and `Overlay.highlightQuad` draw nothing then.
- **Selected.** `pickSelectedMarks.ts` gives `PickSelected` its surfaces unchanged in shape: the in-page mark refuses to show once the engine answered `present`, so the selection stays on the band path, and the band's mark loses its line, which becomes the engine's `selected` outline. The "…" bubble stays on the band – host-drawn, the first-release default (O-12) – and follows the box reads as before. Selected words set no engine outline. `pickSelected.ts` is not changed.
- **Screenshots.** `PickHighlight.hideForCapture` (from `pickCaptureTake.ts`) sends `Overlay.setPersistentOutlinesHidden` `true` on every session with an outline before the screenshot; an outline set while hidden is hidden on its session first. The hiding lasts while the capture is taken or held (the device-size image is taken under the menu) and is lifted by the next `show` or `hide` once neither is true – the menu's close.
- **A held page.** The hold for a selection (D9) waits for two page frames once the engine's `selected` outline is set, as it waits for the in-page mark (`PickPageMark.painted`), so the page is never paused before the outline is painted. A held page still shows a new `hover` outline in its own picture (e2e, native view on the own engine). Without that wait the hold came sooner, and `select-mode-browser.e2e.ts` "a drag selects text…" could no longer read the page after its clearing click.
- **End.** `BrowserTabPick.stop` calls `PickHighlight.end`, which clears every outline on every session used and lifts the hiding, before the pick domains go off. A new document only forgets what was drawn.
- **Keyboard path and forced colours (T6.3).** The arrows move the selection through `PickSelected.select`, so the `selected` outline follows (unit test); the line colour comes from the same `colours()` as the band, so forced colours give the system highlight (unit test). No screen-reader code.
- **Coordinates on `<webview>`.** Measured with real X input: a pointer over an element hits that element (the guest's `before-mouse-event` points are guest-relative, not window coordinates – unlike the context-menu point A7 found), and the Select menu opens at the bubble's left edge, just below it (menu at x 1210, y 496.6; bubble at x 1210, y 471, 24 DIP high). No fix was needed.
- **Tests.** Unit: `pickEngineOutline.test.ts`, `pickSelectedMarks.test.ts`, `pickHighlight.engine.test.ts`, `BrowserTabPick.engineOutline.test.ts`; the pick fakes answer the outline commands as stock Electron does unless a test answers them. E2E: `browser-select-outline-engine.e2e.ts` on the native view (both lanes) and on `<webview>` (own lane, `xdotool`): the outline is in the page's own `capturePage` image, a MutationObserver set before Select mode sees 0 records on the own engine (stock: the in-page mark's records), the capture's still image has no line, and nothing is drawn after Select mode. On the own engine `browser-pick-menu.e2e.ts` 025-AC-073 ("the page finds no Erfana element, records no mutation") now passes, so its expected failure is kept for stock Electron only; `browser-pick-mode.e2e.ts` 025-AC-026 and `select-mode-outline.e2e.ts` read the engine's outline there instead of the band.
- **Open.** The hover and selected outlines and the bubble were not measured against scrolling on a physical screen (AC-12); the bubble trails the scroll by up to one box read, as on the band.

### P7 – Menus, find, suggestions as DOM on `webview` – PLAN A7

Depends on: P3. Stills bypassed, browser kind off in overlay guard, 500 ms pointer guard for DOM surfaces over the page (D-41).

**As built (A7).** One engine check, `browserPagesInDom()` (`src/renderer/src/services/browser/pageHost/pagesInDom.ts`, read once through `browserTabGateway.engine()`), drives every `<webview>` branch: no still is taken or shown (`browserStill`, `useStillSurface`), the overlay guard and the native-view geometry leave the browser page out, menus and toasts go to the DOM hosts, the find bar never asks the find layer, and a splitter drag no longer freezes a browser page (it stays shown and follows the sash). Menus are the shared `ContextMenu` (`DomMenuHost`), the same component and look as every other DOM menu. Stacking, measured on the own engine with `document.elementFromPoint`: a DOM menu in `#portal-root` paints above the page, but the find bar inside the panel did not – all 9 sampled points over the page answered the `<webview>`. The find bar and the address suggestions are therefore drawn through `OverPage` (`src/renderer/src/components/Panels/BrowserPanel/OverPage.tsx`): a marker fills their old containing block and the surface is drawn in `#portal-root` in a fixed frame laid on the marker each frame. The 500 ms pointer guard (`usePagePointerGuard.ts`) arms on DOM menus, the find bar and the suggestions when they open or change over a shown page; keys are never guarded. A press in the page (focus moving into the `<webview>`) closes a DOM menu. Found on the way (the "misplaced right-click menu" spike defect of A10): Chromium reports a `<webview>` guest's `context-menu` point in the window's coordinates already, so `PageContextMenu` no longer adds the page origin on this engine. Not done here: swallowing the click that closes a menu, and the pointer guard on toasts. Tests: `e2e/browser-webview-overlays.e2e.ts` (stacking, G-28 with real OS clicks – `xdotool` on Linux, `CGEvent` on macOS –, no still, page click closes a menu, sash drag keeps the page live) and the `*.webview.test.ts(x)` unit files. **macOS** (2026-12-20, own engine in the Tart VM, real `CGEvent` clicks and keys, 20 of 20 runs each): the same four tests pass, and each fails under its own mutation ([probe](../../testing/engine-switch/probes/a7-macos-arm64-overlays.md)).

### P8 – Page-opened tabs and pop-ups – PLAN A8

Depends on: P2; D-24 test first. T8.1 deny + fresh tab with provenance · T8.2 G-20/G-21 on both engines incl. context-menu path · T8.3 design change if G-20 confirms.

**As built (A8).** Tests first (D-24), then the owner's answers A8-Q1 … A8-Q3 ([owner-decisions.md](../owner-decisions.md), 2026-12-21). `e2e/browser-page-opened-provenance.e2e.ts` runs G-20 and G-21 on both lanes, with a `SameSite=Strict` cookie on a second `*.test` site and the request's `cookie` and `sec-fetch-*` headers kept by the fixture servers (`fetchContext`, route `/__samesite-cookies`); results per path are in [04-security.md § 6](04-security.md#6-required-attack-tests-and-pass-bars). What was measured and decided:
- **Page opens on `<webview>` (T8.1, A8-Q2).** The guest ran with `disablePopups: true`, so a page opened nothing. A mutation of the plan's "deny + fresh tab" failed G-20 (a fresh main load sends Strict cookies with `Sec-Fetch-Site: none`), so T8.1 is built the native way instead: the gate writes `disablePopups: false` (`webview/attachGuard.ts`) and the tab's window-open handler (`popups/TabWindowOpen.ts`) governs guest opens exactly as on the native view – allowed → a tab adopting Chromium's `webContents`, or a popup window when the opener is kept; refused → "Pop-up blocked". The adopted tab is a native view inside the `<webview>` window, like the context menu's tab: it is shown, takes input and closes alone; it is not watched by the window's `<webview>` key guard, which covers guests only. `e2e/browser-webview-popups.e2e.ts` proves 025-AC-011 on `<webview>` (tabs, popup windows with their opener, "Pop-up blocked" and **Allow once**).
- **Context menu (T13, A8-Q1).** **Open link/image in new tab** stays a fresh main load on both engines: accepted risk, recorded in `docs/security.md`; its G-20 test is marked `test.fail`.
- **G-21 (A8-Q3).** `BrowserTabService.openLinkTab` refuses a served folder's address before any tab opens, as `navigateForPage` does; before, only the folder's request gate stopped it.


### P9 – Behaviour probes – PLAN A9

Depends on: P3. Page dialogs seen by a person, zoom leak, fullscreen with fix 6 (G-18), downloads, permissions, drag types (G-27), `isRegisteredView` for guests.

**Fixed (2026-12-22):** G-18 on macOS – page full screen that ended during the OS full-screen animation left stuck states. Engine fix 7 (`erfana.2`, macOS) re-sends the full-screen state when the animation ends; G-18 passed 20 of 20 in the Tart VM without the old workaround, which is removed with its `executeJavaScript` exception. Still open: a denied window request that may take effect later (failure kind 3, engine cause from source, not yet measured). Measurements: [macos-arm64.md](../../testing/engine-switch/a9/macos-arm64.md).

### P10 – E2E, hooks, both engines in CI – PLAN T2–T4, S6

Depends on: P2–P9; own Linux x64 build fetched by pinned hash (distribution/testing sections).

| # | Task |
|---|---|
| T10.1 | Engine identity fixture and reporter line (expected engine ≠ measured engine → run fails) |
| T10.2 | Test hooks resolve to the guest; geometry from the element rect |
| T10.3 | Port the gate attack suite as e2e (G-2, G-4, G-6 to G-11, G-19, G-23, G-25) |
| T10.4 | Browser specs run on both engines: full set on the default engine, smoke set on the other; CI lane on GitHub x64 Linux with our build |
| T10.5 | Hostile-page suite on both engines (G-22) |

### P11 – Docs, spec, ADR – PLAN A14, S10

Spec 025 (FR-007, FR-012, FR-026, FR-054, NFR-001 for main-window `webviewTag`, NFR-002, AC-073), ADR 0011 / 0007 / 0009 amendments, `docs/security.md` attach-gate section, `docs/ipc-patterns.md`, `docs/designs/browser/README.md`, CLAUDE.md IPC invariants.

### Totals

Removed (changed 2026-12-20: no person-day totals – D-04). Not included in any stream estimate: Windows-only defects found by the K/W rows (unknown) – they become E13 or stream A fix tasks.

### Order and milestones

(changed 2026-12-20: order now follows PLAN.md § 4 critical path; the rows below are kept for the grouping, without week targets or re-estimate points – D-04.)

| Milestone | Contents | Target |
|---|---|---|
| M0 | P0 merged and green on erfana-engine 46 (C2); P1 seam shipped on native engine (changed 2026-12-20: D-02, no stock-46 release) | By dependency (PLAN A1, A2) |
| M1 | P2 gate green in unit tests; G-15 green | By dependency |
| M2 | P3 + P4 on the own build in development (unpackaged, override only) | By dependency |
| M3 | P5–P9 | By dependency |
| M4 | P10 green on 3 OSes; K/W rows; nightly stock-46 lane green; owner daily use logged (changed 2026-12-20: screen-reader rows dropped; no fallback drill – PLAN § 5; RG-13) | By dependency |
| Release | Default engine per OS from the K/W rows, on erfana-engine 46 (newest 46.0.x stable tag) (changed 2026-12-20: D-01) | Aim: before 2027-03-02 |

---

## 7. The HTML preview as the second move

**When:** right after the first release, as its own stream (D-39); the browser tab must have shipped on `webview` on at least one OS (decision 16). Not part of the first release.

**Design (INFERRED):**

- Preview panel renders a `<webview>` through the same `PageHostLayer` (preview also uses `renderer: 'always'`, MEASURED, so the same `display:none` question applies).
- The gate gains ticket kind `preview`. For it, L3 writes `PREVIEW_WEB_PREFERENCES` + the preview `session` + the **main-resolved preload path** + `additionalArguments: ['--erfana-hpc']` where comments are on. The renderer still cannot name any of these. Whether `additionalArguments` passes through `will-attach-webview` into the guest must be probed (INFERRED).
- Session hardening order changes: today the view is "constructed BEFORE hardening" (`PreviewSessionFactory.ts` header step 5). On `webview`, the session is hardened before the attach slot is armed.
- **KEEP:** protocol handler, request filter, allow-list store, navigation policy, watch, link scan, comment parsing.
- **ADAPT:** `PreviewSessionFactory`, `PreviewLiveView`, `PreviewViewService`, `PreviewViewRegistry`, `previewLive*` wiring, `commentStillCapture`, `commentFrameBroadcaster`.
- **Retire:** still frames, backdrop, overlay guard, menu layer, find layer, view stack (§ 5.2).
- Preview needs no CDP (MEASURED), so the outline patch does not touch it.
- Tests: 25 preview spec files on both engines while both exist.
- **Size:** 115 main files / 23,665 lines and ~11,000 renderer lines (MEASURED `wc -l`, `src/main/services/preview`, `HtmlPreviewPanel`, `services/preview`), most of it engine-neutral; the gate, host layer and shield are reused. (changed 2026-12-20: person-day estimate removed – D-04)

---

## 8. Dependencies

| Dependency | From | Blocks | Owner answer |
|---|---|---|---|
| Owner Q1 – first shipping line | owner-decisions.md | Release target, re-runs on the release line | erfana-engine 46 (changed 2026-12-20: D-01) |
| Owner Q2 – stock 46 now, newest 44.x this week | owner-decisions.md | P0 | No separate stock release; P0 ships inside the engine release (changed 2026-12-20: D-02) |
| Owner Q6 – safety-net form | owner-decisions.md | Whole seam design | Native-view engine on the same binary (C2) by internal switch; stock Electron only as the lock's `stock` entry with a nightly lane (changed 2026-12-20: PLAN § 5) |
| Owner Q7 – exit rule | owner-decisions.md | § 5.1 timing | Outcome-based trigger, review at Electron 50 stable (D-20) |
| Owner Q11 – page-opened tabs | owner-decisions.md | P8 | Test first, change design if confirmed (D-24) |
| Owner Q12 – Windows IME/key failure | owner-decisions.md | Per-OS default table | Windows ships C2 by internal switch (D-14) (changed 2026-12-20: screen-reader rows dropped) |
| Security Q2 – pointer guard on DOM menus | security report | P7 | Keep 500 ms guard (D-41) |
| Security Q3 – 162+ token filter patch | security report | L11 hardening on 48 | Carry the small patch on 162+ (D-42) |
| Own build with all fixes, on a stable tag, by pinned hash | build, distribution sections | P2 e2e, P3–P10 | – |
| Fix 2 measured on 160 | patch-series section | P4 | – |
| Fix 4 built and tested; hover/bubble measured | patch-series section | P6 (bubble stays host-drawn until measured) | – |
| Fix 5 measured, DCHECK race closed | patch-series section | P5 touch | Touch off until then |
| Playwright 1.64.1 works with Electron 46 / Chromium 160 | testing section | P10 | Not verified (testing challenge) |
| Linux x64 CI lane with our build | testing, distribution sections | P10 | GitHub-hosted x64 |

---

## 9. Risks and mitigations

| # | Risk | Likelihood / impact (INFERRED) | Mitigation |
|---|---|---|---|
| R1 | Re-attach on dockview hide or group move closes tabs under L11, or loses page state | Med / High | Probe P-1 first; body-level host never re-parented; main-armed remount tickets; G-11 e2e |
| R2 | Placement lag returns (spike: 3 of 24 steps 8 px off) | Med / Med | Same-frame renderer placement, no main round trip; acceptance bar vs stock native view on physical screens |
| R3 | Two engines for months: fixes land twice | High / Med | Seam first (P1); ESLint rule; no new native-only work outside `NativeViewSurface` |
| R4 | Host renderer drives signed-in pages through Electron's internal IPC | Med / High | Deny-by-default shield over 72 names; typed `GuestHandle`; no flag; G-5/G-6/G-8; CSP; no sub-frames |
| R5 | Shield or strip list drifts on an Electron bump | High / High | G-5 and G-9 read Electron's own lists at every bump and fail on new names |
| R6 | Keys typed for Erfana land in a page (`inert`, focus hand-back broken in 160 and 162) | High / Med | Fix 2 **and** KeyGuard; G-16/G-17 with real keys; K5, K9 stop rows |
| R7 | Stock Electron runs with `webviewTag` on (fallback build) | Low / High | Marker + self-check; G-15; production never reads the env override |
| R8 | Compromised host crashes the browser process (Chromium 160 CHECKs) | Low / High | Accept on 46/160 (needs a renderer exploit); on 162+ carry validation patch (build section) |
| R9 | Page-opened fresh loads enable cross-site request forgery or launder local-file origin | Unknown / High | Provenance carried (N2); G-20/G-21 on both engines; design change if confirmed |
| R10 | `lockHmac` async change breaks project locks app-wide | Med / High | P0 with lock-file compatibility tests; green on erfana-engine 46 (C2) before any engine work depends on it (changed 2026-12-20: D-02) |
| R11 | Touch emulation leaks into Erfana and crashes (test build) | Med / Med | Touch off on `webview` until fix 5 measured (A10: off, tested; the leak itself was not reproduced on C1 – § 10 "As built (A10)") |
| R12 | Removed: screen-reader support dropped (changed 2026-12-20) | – | – |
| R13 | `alert`/`confirm` answer at once on `webview` | Unknown / Med | P9 probe seen by a person; if real, route dialogs through Erfana's own dialog (A10: not real on C1 – a real box opens and the page waits; the spike saw Playwright's own dismissal – § 10 "As built (A10)") |
| R14 | Unknowns (Windows, gate code lost, beta base) surface late | Med / Med | Early measurements (A0) first; findings become fix tasks (A or E13), not stops (changed 2026-12-20: D-04) |
| R15 | Owner and agent load: two engines in CI double the e2e time | High / Low | Full set on default engine, smoke set on the other |

---

## 10. Acceptance criteria (measurable)

Run on the own build from a **stable** Electron tag, inside Erfana, OS sandbox on, on macOS arm64, Windows x64 and Linux x64 (X11; Wayland recorded only), unless stated. Baseline = today's app (C0) and the same binary on the old engine (C2), same machine, same day. (changed 2026-12-20: C0/C2 baseline, PLAN stream M)

| ID | Criterion | Pass bar |
|---|---|---|
| AC-1 | Seam lands with no behaviour change | Full e2e on stock Electron: same pass set as before P1; 0 imports of `WebContentsView`/`TabViewFrame` outside `NativeViewSurface` (ESLint) |
| AC-2 | Engine selection | Packaged app with no marker: `webviewTag` false in every window (G-15), 3 of 3 OSes; packaged app ignores `ERFANA_BROWSER_ENGINE` |
| AC-3 | Engine identity | Every e2e run prints the engine line; a run whose expected engine differs from the measured one fails (tested once on purpose) |
| AC-4 | Gate unit tests | G-1 to G-8, G-12 to G-15 green in the required `Unit tests` job |
| AC-5 | Shield complete | G-5: shadowed set = Electron's 72 names minus the read-only allow-list; G-6: 72 of 72 host calls refused with no side effect |
| AC-6 | Event strip | G-9: host receives 0 of the stripped forwarders; fullscreen works |
| AC-7 | Attack suite | G-2, G-4, G-6 to G-11, G-19, G-23, G-25 green on 3 OSes, results stored in the repo |
| AC-8 | Keep-alive | G-11: 0 unplanned re-attaches and 0 page reloads in 10 of 10 cycles each of tab switch, group move, split, maximise, Erfana-page show/hide |
| AC-9 | Placement | 5 s sash drag at 60 Hz on a physical screen: frames with the page off by > 1 px ≤ C0 on the same machine and day, and no frame more than 2 device px off (D-15) – bar owned by `05` P1 (reference: 13 of 329 X11, 0 of 41 macOS, MEASURED reports) (changed 2026-12-20: C0 baseline) |
| AC-10 | Keys | G-16 and G-17: 0 characters reach the page in 20 of 20 tries, real OS keys |
| AC-11 | Page-opened tabs | G-20 and G-21 green on both engines (or the design changed and they pass) |
| AC-12 | Select outline | With fix 4: selected and hover outlines 0 frames behind during scroll on a physical 60 Hz screen; without fix 4: in-page fallback works (G-24) |
| AC-13 | Overlays | Menus, find bar, suggestions and toasts drawn live over an animating page, 0 clicks reach the page (W2 on Windows) |
| AC-14 | Spike defects closed | Touch leak (or touch off), right-click menu position within 2 px, tab drag over a page works, `alert`/`confirm` visible and waiting – each 5 of 5 |
| AC-15 | Hostile pages | G-22 (025-AC-046) green on both engines |
| AC-16 | IME and key rows | K1, K2, K5, K9 per `05` § 4 on macOS and Windows; all Linux K rows record-only; an OS that fails ships the same binary on the old engine (C2) per D-14 (changed 2026-12-20: screen-reader rows dropped; C2 instead of stock) |
| AC-17 | Fallback lane | The nightly stock-46 lane (C3) is green for the last 7 nights before the first release (RG-12) (changed 2026-12-20: no drilled fallback release – PLAN § 5) |
| AC-18 | Electron 46 app items | Old project lock files verify after T0.1; API keys readable after T0.2; full e2e green on erfana-engine 46 (C2) (changed 2026-12-20: D-02) |
| AC-19 | Docs | Spec 025 and `docs/security.md` describe main-window `webviewTag`, the gate and the shield before the first release |
| AC-20 | Exit deletion | After exit: 0 references to `NativeViewSurface`, `TabViewFrame`, band and label windows, browser stills; browser e2e green |

**As built (A10, Linux).** Each defect was measured first on the own engine (C1) with real X input (`xdotool`), then closed with a test in `e2e/browser-webview-defects.e2e.ts`; each test runs 5 of 5 on C1 and fails under its own mutation. On stock Electron the spec skips: these are `<webview>` defects, and stock runs the native page view.

| Defect | Measured on C1 before | Now | Test (mutation that fails it) |
|---|---|---|---|
| Touch leak | Touch is off on `<webview>` at every preset (A5); with touch forced on, the page took touch (`pointerType` touch, `touchstart`) and Erfana's window still took mouse clicks – the leak into Erfana's window was not reproduced on this build | Kept off (R11); a real click is a mouse click in the page and in Erfana's window at Phone, Tablet, both landscapes and Full width, and neither reports touch | "touch" (touch forced on in `BrowserTab`) |
| Misplaced right-click menu | Fixed in A7 (`menuPointInWindow`): the menu opened 0 px from the click at Full width, 1 px at Phone | Within 2 px at Full width and at Phone | "right-click menu" (page origin added again) |
| Tab drag blocked | Pressing the page's tab and moving onto the page: dockview cancels the `dragstart` (Erfana turns its drag and drop off), so no `dragend` ever came and the page host stayed marked dragging; a click on the page then went to Erfana | A cancelled `dragstart` ends at once, any pointer event the window gets ends a drag, and an Erfana press ends at its release (`pageHostDrags.ts`) | "tab drag" (A3's `dragstart`/`dragend` listeners back) |
| `alert`/`confirm` returning at once | Not reproduced: a real box opens over Erfana's window (mapped, viewable, transient for it) and the page waits; Return answers OK, Escape Cancel. The spike's "returns at once, `confirm` → `false`" is Playwright dismissing every page dialog over CDP when no test listens (A9's note) – with no listener, `confirm` returned `false` while the box was still on screen | No code change; the test listens and never answers, so only the box does | "alert and confirm" (no dialog listener) |

Found on the way, and fixed with it (G-27's side effect from A9): a project-tree drag let go over a page left the tree's drag open, its picture on screen – the release went to the page. Marking the pages click-through does not route real input on this engine (measured: a host element with `pointer-events: none` or a transparent cover over the guest still let presses through; only a painted cover took some, not all). So main hands a release the page saw no press for back to the window at the same screen point (`src/main/services/browser/webview/strayRelease.ts`); the pages are click-through in the window's document while Erfana's press runs, so it lands on Erfana's element and the drag ends. Test: "G-27 tree drag" (5 of 5; without the hand-off it failed 4 of 5, and "tab drag" 5 of 5).

**macOS** (2026-12-21, own engine in the Tart VM, real `CGEvent` clicks, drags and keys, 5 of 5 runs each): the five tests pass. The box is a sheet on Erfana's window (`sheet-begin`/`sheet-end`), the page waits, Return is OK and Escape Cancel for `confirm`; an `alert` (one button) takes no Escape there, so it is answered with Return. Each fix fails "tab drag" 5 of 5 when removed; "G-27 tree drag" passes without the stray-release hand-off on macOS ([probe](../../testing/engine-switch/probes/a10-macos-arm64-defects.md)).

**Windows** (2026-12-21, own engine in the Hyper-V VM, real `SendInput` clicks, drags and keys, 5 of 5 runs each): the five tests pass. The box is a window of its own owned by Erfana's window, the page waits, Return is OK and Escape Cancel for `confirm`, and Escape closes the `alert`. Without the stray-release hand-off "tab drag" fails 5 of 5 and "G-27 tree drag" still passes, as on macOS; A9's G-27 record no longer finds the tree drag open ([probe](../../testing/engine-switch/probes/a10-windows-x64-defects.md)).

Still open, for the engine (E13): on C1 a cross-site frame at a device preset lays out at its box divided by the device pixel ratio – at Phone (ratio 3) the `other.test` frame in a 300 × 150 box has `innerWidth` 100, `innerHeight` 50 and `devicePixelRatio` 3, where stock Electron 44 gives 300 × 150 at ratio 1. Erfana sends the device metrics to the top frame only (`cdpAllowList.ts`, `topOnly`), so the cause is in the engine. A Select-mode move onto the frame's paragraph then outlines the frame's `html`; `browser-device-touch-pick.e2e.ts` "at Phone the other.test frame takes touch, and a pick inside it works" fails on C1 for this reason (native page view; measured on Linux, reported on Windows too). Patched in E13: upstream CL 8459645 sends the emulated ratio with a frame size measured at the host's; `erfana_keep_compositor_dsf_in_remote_frame_screen_infos.patch` (`qodeca/erfana-engine`) sends the host's ratio with it, and on a Linux build with it the test passes with the skip lifted and the frame at 300 × 150, ratio 1.

---

## 11. Open items

1. **O-1 Page host variant** (in-panel vs body-level) – decided by probe P-1 (PLAN A0); not yet run.
2. **O-2 Does an ancestor `display:none` re-attach a Surface Embed guest?** Unmeasured; P-1 answers it. (changed 2026-12-20: A0 measured it – an ancestor `display:none` or `visibility:hidden` gave 0 re-attach and kept state, 20/20 on all three OS; only removing or moving the element re-attaches. See [A0 design notes](../a0-design-notes.md).)
3. **O-3 Engine self-check timing** – whether the `<webview>` shadow root holds the Surface Embed `<embed>` before attach; needs a probe on the own build.
4. **O-4 Page-opened tabs** (D-24) – depends on G-20; if confirmed, choose "guest's own navigation" or an "Open link?" step. A8 measured G-20 and the owner answered (A8-Q1 … A8-Q3): context-menu risk accepted, `<webview>` page opens adopt Chromium's `webContents` (P8 "As built (A8)").
5. **O-5 Per-OS default table** (D-14) – filled from the K/W rows; Windows unknown. (changed 2026-12-20: screen-reader rows dropped)
6. **O-6 Safety-net form** – closed: C2 on the same binary by internal switch; stock Electron only as the lock's `stock` entry (PLAN § 5). (changed 2026-12-20)
7. **O-7 `lockHmac` legacy key** – whether `encryptStringAsync` gives the same bytes as the old deterministic macOS `encryptString`; unchecked.
8. **O-8 `alert`/`confirm` on `webview`** – returned at once in the spike on a locked screen; must be seen by a person. (A10, Linux: on C1 the box is an X window over Erfana's, mapped and viewable, and the page waits until Return or Escape; "at once" was Playwright's dismissal. Whether a person sees it is still the manual half, M8.)
9. **O-9 Preview `additionalArguments` and preload through the gate** – probe before the preview move.
10. **O-10 Playwright 1.64.1 with Electron 46 / Chromium 160** – unverified.
11. **O-11 True count of main call sites of shadowed methods** – lower bound 16 lines in 11 files; the typed `GuestHandle` and lint rule will give the real number.
12. **O-12 Bubble drawn by fix 4** – never measured; first release keeps it host-drawn.
13. **O-13** Removed: no estimate re-check points (changed 2026-12-20: D-04).
