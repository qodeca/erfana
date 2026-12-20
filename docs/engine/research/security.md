# Security model on the new engine (Surface Embed `<webview>` in an Erfana-built Electron 46)

> **Note (2026-12-20):** Superseded where it differs from [PLAN.md](../PLAN.md) (owner decisions 2026-12-19/20). This is a research record from 2026-12-19 and is kept as written, apart from redactions for the public repo (local paths and how signing keys are kept). Signing keys: kept as today (owner decision D-08).

**Date:** 2026-12-19 · **Area:** security · **Mode:** read-only re-check from zero of ADR 0014, the 2026-12-17 research, the Electron 46 port and today's code.
**Tags:** every claim is **MEASURED** (read or run by me, source given), **SOURCED** (public URL) or **INFERRED** (my reasoning, not proven). Nothing was built or run for this report; "MEASURED" here means "read in the file or command output named".

Words: **host** = Erfana's main window page. **Guest** = the web page shown in the `<webview>`. **Main** = Erfana's main (Node) process. **Gate** = main-process code that decides whether a `<webview>` may show a page. **Token** = Surface Embed's secret id of a guest (`data-content-id`).

---

## 1. Summary in plain words

- **The basic design still holds.** The web page still runs in its own sandboxed process, in the project's own profile, with no road back into Erfana's screen. Moving the page inside Erfana's screen does not weaken that side.
- **The new risk is the reverse direction, and it is real.** With `<webview>` switched on, code in Erfana's own window can drive any signed-in page (run script in it, download, capture, type) through Electron's internal channel, which Erfana's IPC checks never see. The planned gate and "shadowed" page methods answer this, and the 2026-12-17 attack tests showed they work – **but those tests ran on an older engine (Chromium 155), not on what Erfana will ship (Electron 46, Chromium 160), and the test code and raw results no longer exist on this machine.** They must be rewritten and re-run.
- **Three new problems found in this re-check:**
  1. **Page-opened tabs that "load fresh" (decision 11) may defeat a common website protection.** A fresh load looks to the website like the user typed the address, so it carries the strictest sign-in cookies. A hostile page could then make Erfana open a signed-in action link in a new tab with those cookies (cross-site request forgery). Inferred; needs a test and an owner call.
  2. **The gate's "strip forwarded events" list is already out of date.** The fullscreen fix added on 2026-12-18 introduced a new internal event; a separate forwarder of sub-frame navigation addresses is not in the event table at all. The list must be "remove everything except an allow-list", checked at every Electron update.
  3. **On Chromium 160 a hacked Erfana window can crash the whole app** (a hard check in the browser process). Chromium 162 adds an opt-in "validate" mode and a per-host filter for which pages may be attached – exactly the clean fix for the "stolen token" hole (A10) – but Electron 46 does not have it.
- **Paperwork is behind the decision.** Spec 025 still says 14 days and does not mention `<webview>` in the main window; ADR 0014 says it changes 025-NFR-001 and NFR-002, but the spec text on `origin/develop` is unchanged.
- **What it means for you:** the engine can be made as safe as today, but only with (a) the gate rebuilt as Erfana code with its tests, run on all three OSes on the real Erfana build, (b) the keyboard fix, (c) a decision on page-opened tabs, and (d) the safety-net switch hard-wired so stock Electron never gets `webviewTag` on.

---

## 2. What was checked and how

| Input | State found | Tag / source |
|---|---|---|
| ADR 0014 | On `origin/develop` (`bbde3cd4`), status accepted 2026-12-17, 19 decisions | MEASURED – `git show origin/develop:docs/adrs/0014-…md` |
| Spec 025 requirements | Unchanged by ADR 0014: NFR-001 lists `webviewTag: false` only for the *guest* literal, says nothing about the main window; NFR-002 still "≤ 14 calendar days" | MEASURED – `02-requirements.md` lines 678–706 on `origin/develop` |
| `docs/security.md` | "Last updated October 2026 (Electron 44)"; no section on `<webview>` / attach gate; CSP shown without `object-src` | MEASURED – lines 1–5, 350–373 |
| `docs/build/electron-security-log.md` | Still 14-day target, no own-build rows | MEASURED |
| Research `surface-embed-security-a11y-ime.md` | Read from Chromium 155 + PR head `d2ebbd30`; threats T1–T16, tests S1–S18 | MEASURED (file header) |
| Research `surface-embed-gate-attack-tests.md` | Ran on `46.0.0-nightly.20260924` = **Chromium 155**, macOS only; 29/31 pass | MEASURED (file header) |
| Gate code and results (`probe-app-gate/gate.js`, `attack.js`, `gate-out/results-*.json`) | **Not found.** `.local/downloads/` does not exist; `find` under the projects folder (depth 8) and the file-system root (depth 6) found no `probe-app-gate` or `results-hardened-final.json`; not in `erfana-electron-backup/MANIFEST.sha256` | MEASURED |
| Port `electron-port/electron` branch `erfana/46-x-y` | Tip `a7248f7215`, 8 commits on `v46.0.0-beta.5` (PR + fixes 1–6) | MEASURED – `git log erfana/46-x-y` |
| PORT-REPORT "not compiled" | **Stale.** Later sections record macOS release builds and `spec/webview.spec.ts` runs (126 pass) on 46-beta.5 + series | MEASURED – PORT-REPORT § "Update 2026-12-18 – fix 6" |
| Chromium source at 160.0.8195.45 and 162.0.8222.0 | Single files in `electron-port/chromium-files/` | MEASURED |
| PR #54314 | Draft, last push 2026-09-24, no reviews; description lists the `object-src` CSP item as unfinished | SOURCED – https://github.com/electron/electron/pull/54314 |
| Electron security checklist | Items 11–14 cover `allowpopups`, verifying `<webview>` options in `will-attach-webview`, limiting navigation and new windows | SOURCED – https://www.electronjs.org/docs/latest/tutorial/security |

---

## 3. Today's model vs the new engine

| Control | Today (`WebContentsView`) | New engine (SE `<webview>`) | Verdict | Tag / source |
|---|---|---|---|---|
| Page has no Erfana bridge | No preload; frozen `BROWSER_WEB_PREFERENCES` | Same literal, but the renderer can *ask* for `preload`, `nodeintegration`, `webpreferences=…`, `plugins`, `blinkfeatures`, `partition`, `allowpopups`, `useragent`, `httpreferrer`; Electron merges them and inherits only 6 safe keys, and only when the embedder has the safe value | Gate must overwrite every key | MEASURED – `erfana/46-x-y:lib/browser/guest-view-manager.ts` `makeWebPreferences` |
| Gate can overwrite in place | – | `will-attach-webview` gets the same `webPreferences` object that is then spread into `webContents.create`; `params` is the same object read later on `did-attach` for `src`, `useragent`, `httpreferrer` | In-place overwrite works | MEASURED – same file, `createGuest` |
| Renderer handle on the page | None; only sender-gated IPC | 54 sync methods (incl. 8 history), 12 async, 6 properties callable from the host via `ipcMainInternal`; checks: `webviewTag` on sender, sender is `hostWebContents`, sender frame is the creating frame. Erfana's `registry.ts` gate never sees them | Largest change; shadowing required | MEASURED – `lib/common/web-view-methods.ts`, `guest-view-manager.ts` `getGuestForFrame` |
| Shadowing works technically | – | Handler calls `(guest as any)[method](...)` and `guest.navigationHistory[...]` for history methods; property set/get uses `guest[property]` – an own property on the guest instance is what runs | Holds, incl. `navigationHistory` and the 6 properties | MEASURED (code); attack test B1/B2 PASS on 155 (MEASURED in report, evidence missing) |
| Shadows installed early enough | – | `web-contents-created` fires inside `webContents.create`, before `createGuest` returns the guest id and token to the renderer | Install shadows there | MEASURED – order in `createGuest` |
| Forwarded page data to host | Events go to main only | Every key in `webViewEvents` (36 entries, incl. `console-message`, `context-menu`, `page-title-updated`, `did-frame-navigate`, `did-start-navigation`, `update-target-url`) is pushed to the host renderer; plus a **separate** `will-frame-navigate` forwarder (sub-frame URLs) and `-ipc-message-host` | Strip by allow-list | MEASURED – `lib/browser/web-view-events.ts`, `guest-view-manager.ts` |
| Who may embed | n/a | `SurfaceEmbedHost` bound for **any frame** of a `webContents` whose prefs have `webviewTag` | Main window only; no sub-frames | MEASURED – `erfana/46-x-y:shell/browser/electron_browser_client.cc` ~1947–1964 |
| Token check on attach | n/a | Chromium 160: any token from any frame attaches any guest and silently detaches it from its old element; no filter | A10 hole real on 46 | MEASURED – `160.0.8195.45/components/surface_embed/browser/surface_embed_host.cc:114-147` |
| Token visible to host script | n/a | Written into an **open** shadow root (`attachShadow({ mode: 'open' })`, `setAttribute('data-content-id', …)`) | Readable by any host script | MEASURED – `lib/renderer/web-view/web-view-impl.ts:39, 186` |
| Per-project profile | `session.fromPath` per view | Session set by the gate from main-side state; `partition` attribute ignored | Holds if gate writes `session` | MEASURED (code); probe check 6 (research, 155) |
| Window-open policy | `setWindowOpenHandler` on every view | Default `disablePopups: !params.allowpopups` refuses before the handler | Gate writes `disablePopups: false` | MEASURED – `makeWebPreferences` |
| App-wide baseline and identity registry | Creation window around `WebContentsView` constructor | Guest created by Electron on a renderer request | Needs an attach slot armed by the gate | MEASURED – `browserSessionRegistry.ts` header; `webContentsBaseline.ts` |
| Main window sandbox | `sandbox` not set explicitly (relies on default), `contextIsolation: true`, `nodeIntegration: false`, `webgl: true` | Unchanged; but Electron's "inherit sandbox" only fires if `getLastWebPreferences().sandbox === true` | Set `sandbox: true` explicitly | MEASURED – `src/main/index.ts:212-220`; inheritance rule in `makeWebPreferences` |
| Other windows | `webviewTag: false` in PDF, preview, rasterize, menu layer; menu layer also `preventDefault` on `will-attach-webview` | Unchanged | Add an app-wide `will-attach-webview` refusal for every non-main `webContents` | MEASURED – `git grep webviewTag origin/develop -- src` |
| CSP | `default-src 'self'; script-src 'self'; …` – no `object-src` | `object-src 'none'` would blank every tab; `default-src 'self'` allows it today | Add explicit `object-src 'self'`, `frame-src 'none'` and a test | MEASURED – `src/renderer/index.html:8`; SOURCED – PR #54314 description |
| CDP allow-list | One frozen table per session kind | Unchanged for guests; must add the Erfana-only `Overlay.setPersistentOutline` with pinned params | Extend allow-list | MEASURED – `cdp/cdpAllowList.ts` header; PORT-REPORT § 2 commit 6 |
| Pointer guard (SEC-6, 500 ms) | Menu layer and row shifts | Research disagrees: security note T9 says rebuild for DOM surfaces; migration map § 5 says "N/A for browser menus" | Keep it (see § 7 Q2) | MEASURED – both files |
| Modal blocks page input (`inert`, ADR 0011 decision 10) | Native focus | `inert` not propagated to guest: `TODO(crbug.com/493315755)` still in Chromium 160 **and** 162 | Must drop guest keys in main while a modal is open | MEASURED – `surface_embed_connector_impl.h:270-272` (160), `:274-276` (162) |
| Focus hand-back | Native | `TODO(crbug.com/508638062)` still in 160 and 162 – Erfana fix 2 is required | Ship only with fix 2 (+ key guard) | MEASURED – `surface_embed_host.cc:226` (160), `:275` (162) |

---

## 4. Re-check of each security design item

### 4.1 `webviewTag` in the main window

- Electron's renderer and browser both key off the per-`webContents` preference, not the frame or origin. MEASURED – `electron_browser_client.cc` binder above; `makeSafeHandler` in `guest-view-manager.ts` caches `webviewTag` per sender.
- Consequence: **every frame of the main window** can bind the embed host and send the internal guest-creation IPC. The `will-attach-webview` event object Electron builds carries only `sender` (the window), **not the frame**, so the gate cannot tell which frame asked. MEASURED – `createGuest` builds `{ sender: embedder, preventDefault }`. The gate therefore depends on "the main window has no sub-frames". Today I found no `<iframe>` in `src/renderer/src` (research claim; not re-run by me – INFERRED as still true).
- Required: (a) refuse every sub-frame navigation of the main window (`will-frame-navigate`), (b) a unit/lint check that the renderer creates no `iframe`/`embed`/`object` outside the `<webview>`, (c) `frame-src 'none'` in the CSP. Note: `srcdoc`/`about:blank` iframes do not navigate through the network, so (a) alone does not stop them – attack test A9 saw the frame created and one navigation blocked. MEASURED in report (evidence missing).

### 4.2 The attach gate (L1–L11)

The design in `surface-embed-gate-attack-tests.md` § 4 is sound in shape. Re-checked against the 46 port:

| Layer | Still right on 46? | Change needed | Tag / source |
|---|---|---|---|
| L1 tickets in `partition` | Yes – `partition` passes through `params` to `makeWebPreferences` | Delete `partition` from both `params` and prefs before `create` | MEASURED |
| L2 `src === 'about:blank'`, then blank `params.src` | Yes – `did-attach` loads `params.src` with `useragent`/`httpreferrer` from the same `params` | Also delete `params.useragent`, `params.httpreferrer` | MEASURED |
| L3 overwrite every pref | Yes | Write `BROWSER_WEB_PREFERENCES` (Linux variant on Linux) + `plugins: false` + `disablePopups: false` + `session`; delete `zoomFactor` (Electron copies the embedder's) | MEASURED – `zoomFactor: embedder.zoomFactor` |
| L4 host shape | Partly – frame not known to the gate (4.1) | Rely on "no sub-frames" + main-kind check by `webContents` identity (`appWebContents.ts`) | MEASURED |
| L5 one-tick attach slot in the registry | Yes | Port into `browserSessionRegistry.ts`; refuse `type === 'webview'` with no armed slot | MEASURED (registry design) |
| L6 shadow methods | Yes, but the list in B1 covered 34 methods + 4 properties, while Electron 46 exposes 54 + 12 + 6 | **Deny by default**: shadow every name in `syncMethods ∪ asyncMethods ∪ properties` except a read-only allow-list (`getURL`, `getTitle`, `isLoading*`, `canGo*`, `isCrashed`, `getZoom*`, `isAudioMuted`, `isCurrentlyAudible`, `isDevTools*`), plus `navigationHistory` methods. Unit test that diffs against Electron's list at each bump | MEASURED – method list |
| L6 `asMain()` | Not verifiable – code gone | Do **not** use a global "main is calling" flag that can stay set across an `await`; keep private references to the original methods and call those. A flag that spans an `await` lets a renderer call slip through in the gap | INFERRED |
| L7 strip forwarders | **Stale.** Fix 6 (2026-12-18) added `-will-enter-html-full-screen`, which must be **kept** or fullscreen breaks; the separate `will-frame-navigate` and `-ipc-message-host` forwarders are outside `webViewEvents` | Strip at `did-attach-webview` by reading `guest.eventNames()` and removing every Electron listener not on an allow-list (`did-attach`, `destroyed`, `-focus-change`, `-will-enter-html-full-screen`, `load-commit`, `did-start-loading`, `did-stop-loading`, `dom-ready`, `did-finish-load`, `did-fail-load`, `render-process-gone`, `close`); test fails on any new forwarder | MEASURED – `web-view-events.ts`; PORT-REPORT fix 6 |
| L8 navigation and window-open guards | Yes – guest is an ordinary `webContents` | Attach in the L5 hook, before the first load | MEASURED |
| L9 lifetime | Now partly in Electron (fix 3: `-frame-document-replaced` and `render-process-gone` destroy guests) | Keep Erfana's own close as a second line; test H1 | MEASURED – `destroyGuestsOfReplacedDocument` |
| L10 key guard | Needed: fix 2 compiled on 46 but its behaviour on 160 not yet shown in a recorded run | Ship with fix 2 **and** L10 on (belt and braces) | MEASURED (TODOs above); INFERRED (recommendation) |
| L11 attach once | Needed on 46 – no filter in Chromium 160 | Conflicts with migration map's "Erfana pages hide it with `display:none`" and with dockview re-parenting (F2): both re-attach and L11 closes the page unless main armed a remount | MEASURED – migration map line 143 vs gate report A12 |

### 4.3 Shadowed guest methods (decision 10)

- Holds technically (own property wins, MEASURED in code). Open points: deny-by-default list (above); `navigationHistory` is a non-configurable own property – wrap its methods in place (research, MEASURED in report); every Erfana main-side caller (`BrowserTab.ts`, `capture/`, `cdp/`, `page/`, `downloads/`) must use the private originals – a lint rule is the cheap guard (INFERRED).
- Renderer-side `<webview>` methods that never reach main (for example `focus()`, `getWebContentsId()`) are not covered by shadowing. `focus()` lets host script put keyboard focus into the page; host script already has more power, so this is low (INFERRED).

### 4.4 Sandbox

- Guest sandbox follows its own `sandbox: true` (research probe check 6 on 155, macOS and Linux in Docker with `--no-sandbox`). **Never measured with the OS sandbox on Linux or on Windows.** MEASURED (report limits).
- Process separation: guest is in a project session, host in the default session, so they never share a renderer process. Research cites `render_process_host_impl.cc:4937` on Chromium 155; not re-read on 160. INFERRED still true.
- Main window: set `sandbox: true` explicitly (see § 3).

### 4.5 Per-project session and profile

- Unchanged in principle; session must come from the ticket, never from a renderer attribute. MEASURED (code path).
- New: the host now runs in the **default** session and gets user activation when the guest goes fullscreen (`electron_api_web_contents.cc` per research; G1). With fix 6 the host now calls `requestFullscreen()` **earlier**, on the new internal event. G1 must be re-run on 46 + fix 6. MEASURED (fix 6 description) / INFERRED (effect).
- Keep `installDefaultSessionPermissions` (video `media` only) – it is what made G1 harmless. MEASURED – `docs/security.md` § Browser permissions.

### 4.6 CDP use

- Guests are ordinary `webContents`; `webContents.debugger` attaches as today. 106 close cycles with the debugger attached, no crash (research, Chromium 155). Not re-run on 160. MEASURED in report.
- The Erfana-only `Overlay.setPersistentOutline` lives in Blink's inspector (`third_party/blink/renderer/core/inspector/inspector_persistent_outline.*`), i.e. in the **guest renderer**, so a defect there is contained by the guest sandbox. MEASURED – PORT-REPORT § 3 `build.gni` hunk. A hostile page cannot send CDP. INFERRED.
- 025-NFR-001 requires a fixed CDP allow-list with pinned parameters; the new command must be added with pinned types and limits, and the run-time detection must not send arbitrary probe methods. MEASURED – spec line 685, `cdpAllowList.ts`.
- The user can still open DevTools on a page (`devTools: true`); the DevTools front end can send the new command too. Effect is display only. INFERRED, low.

### 4.7 Hostile pages

- The existing suite (`e2e/browser-hostile-pages.e2e.ts`, `browser-hostile-terminal`, `browser-origin-spoofing`, `browser-tab-isolation`, `browser-local-files`, `browser-popups-dialogs`) must run on **both** engines while the safety net exists (decision 7, 12). MEASURED – file list on `origin/develop`.
- Page → host channels on SE: `parent`, `top`, `opener`, `postMessage`, `contentWindow` all gone (E1 PASS on 155). MEASURED in report; PR description states it. SOURCED.
- Page clickjacking of Erfana DOM: hit-testing is by the browser from the host's layer tree; page is clipped to its box (research probe check 3). Fullscreen is the exception (same as today).

### 4.8 The gate attack tests

- Valid as a **design proof** only: Chromium 155 nightly, unpatched (no fix 2/3/6), macOS only, CDP-synthesised input, and the code and JSON evidence are gone. Under ADR decision 18 ("measured and recorded"), the suite does not count as evidence for Electron 46. MEASURED.
- 31 tests is the right core; the gaps are in § 6.

---

## 5. Threats not yet covered

| # | Threat | Why it is new or open | Severity (my view) | Tag / source | Mitigation |
|---|---|---|---|---|---|
| N1 | **CSRF through fresh-loaded page-opened tabs (decision 11).** A hostile page opens `https://site/action?…` with `noopener`; Erfana re-creates it as a main-initiated `loadURL`. A browser-initiated navigation is treated as same-site, so `SameSite=Strict` cookies are sent and `Sec-Fetch-Site: none` (looks typed by the user) | Today's adoption keeps the page as initiator. Electron's `loadURL` options (referrer, UA, headers, postData) have no initiator field | High if real | INFERRED – needs a test | Test first; if confirmed: keep the page as initiator (open via the guest's own navigation, or deny and show an "Open link?" prompt), or carry the opener origin and refuse Strict-cookie sends |
| N2 | **Local-file origin laundering via fresh loads.** 025-FR-005: only an Erfana-started load gets a local folder's origin; a page-opened tab to a local file is refused. A fresh re-load from main must keep "page-opened" provenance | Decision 11 turns page opens into main loads | High if missed | MEASURED (spec rule, line 141) / INFERRED (risk) | Pass the open's provenance into `BrowserTab.navigate`; e2e: page opens `file:`/served-folder URL in a new tab → refused |
| N3 | Stale strip list (fix 6 event; `will-frame-navigate` forwarder sends sub-frame URLs, e.g. OAuth codes, to the host) | L7 written before fix 6 and against `webViewEvents` only | Medium | MEASURED | Allow-list strip by `eventNames()`; test that the host receives none of 36 events + the two extras |
| N4 | **Browser-process crash from a compromised host renderer** – `CHECK(surface_embed_)` in `AttachConnector` on Chromium 160; 162 offers `validate_renderer_messages` (opt-in, Electron does not pass it) | Takes down every terminal session and unsaved work | Medium (needs a renderer exploit) | MEASURED – `160…/surface_embed_host.cc:121`; `162…/surface_embed_host.h:56-63` | Small Erfana patch: pass `validate_renderer_messages = true` when on 162+; on 160 accept or backport |
| N5 | Token theft (A10) closed only by JS L11; Chromium 162 adds `ContentIdFilter` per host | L11 interacts with remount (dockview, `display:none`) | Medium | MEASURED – 162 header lines 49-63 | On 162+: Electron-side patch passing a filter that allows only tokens of guests created by this embedder frame. Also consider closing the shadow root (Electron-side patch) |
| N6 | **Safety-net switch on stock Electron.** If `webviewTag` is turned on while running stock Electron, Erfana gets the old `<webview>` plumbing, which the gate was never tested on | Decision 7 keeps a stock build around | High if it happens | INFERRED | Engine choice from a build-time capability check (Erfana build marker + SE feature present), never from a user setting or env var in production; unit test: stock → `webviewTag` false |
| N7 | `asMain` flag across `await` | Code missing, design unknown | Medium | INFERRED | Private originals, no flag |
| N8 | Modal dialogs do not stop typing into the page (`inert` TODO in 160/162) | ADR 0011 decision 10 relies on `inert` | Medium (privacy: text meant for Erfana lands in a site) | MEASURED | L10 key guard while any Erfana modal or field owns focus; F1/F2/F3 re-run on 46 with fix 2 |
| N9 | Host XSS = control of every signed-in site | Renderer gains a page handle | High impact, low likelihood (CSP `script-src 'self'`) | MEASURED (CSP) / INFERRED | Shadowing; consider Trusted Types in the main window; never render page data as HTML (S18) |
| N10 | Page data in forwarded events reaching agent prompts | `context-menu` selection, titles | Medium | MEASURED (event list) | Strip (L7); main sends text only through Erfana IPC; keep untrusted fences |
| N11 | Drag from Erfana DOM into the page in the same window may hand the page Erfana's custom drag types (for example file paths) | Same document now | Low | INFERRED | e2e: drag a tree item onto a page that logs `dataTransfer.types` |
| N12 | Pointer guard dropped for DOM menus (migration map) | Page can time a prompt under a click | Medium | MEASURED (two docs disagree) | Keep 500 ms guard as a DOM rule (owner Q2) |
| N13 | Supply chain of the own build: built by an AI agent on personal machines, no second-machine or reproducibility check | New with decision 13 | Medium | MEASURED – `build/BUILD.md` § 4 | Erfana pins artifact hashes (decision 13) – keep; rebuild-and-compare on a second machine for at least one target per release. Signing keys: kept as today (owner decision D-08) |
| N14 | Fuses and ASAR integrity on the own build | Fuses are sentinels in the binary; must be present and flippable | Medium | MEASURED – `docs/security.md` § Fuses (9 pinned, `strictlyRequireAllFuses`) / INFERRED for own build | Packaging test: fuse read-back passes on the own build on all 3 OSes |
| N15 | Windows: no security run at all; Linux: OS sandbox never on | Decision 5 ships Windows x64 | High (unknown) | MEASURED (report limits) | Release gate: full suite on 3 OSes, OS sandbox on |
| N16 | Popups that keep their opener stay native windows (decision 11) | Two page hosts remain after the move | Low | MEASURED (ADR) | Popup windows keep `webviewTag: false`; existing popup e2e |
| N17 | DCHECK-type hard stops reachable from pages in Erfana's patches | Fixes 4/5 hit DCHECKs during development | Low (release builds use `is_official_build`) | MEASURED – `build/BUILD.md:34`, PORT-REPORT § fix 5 | Fuzz-style e2e of outline/touch paths on the release build |

---

## 6. Required tests (release gate)

Run on macOS arm64, Windows x64 and Linux x64 (X11 and Wayland), **on the Erfana-built Electron 46 with all fixes**, OS sandbox on, inside Erfana (not a probe app). Unit = Vitest; e2e = Playwright `npm run test:e2e` / `test:e2e:linux`.

| ID | Test | Pass when | Kind | Covers |
|---|---|---|---|---|
| G-1 | Gate output equals literal | Fake prefs with every hostile key → deep-equal `BROWSER_WEB_PREFERENCES` + `session` + `plugins:false` + `disablePopups:false`; `zoomFactor`, `partition`, `preload` absent; `params.src/useragent/httpreferrer` cleared | unit | A1, A2 |
| G-2 | Ticket rules | No/forged/reused/expired/other-window ticket refused | unit + e2e | A3–A8 |
| G-3 | `src` rules | Any `src` other than `about:blank` refused | unit | A4 |
| G-4 | Unarmed guest closed | `type:'webview'` without slot → baseline + close, never loads | unit + e2e | A11, S10 |
| G-5 | **Shadow list complete** | Shadowed set = Electron's `syncMethods ∪ asyncMethods ∪ properties ∪ navigationHistory` minus allow-list; fails when Electron adds a name | unit (reads Electron's list at each bump) | B1 |
| G-6 | Host calls every method | All 72 names from host script refused, no side effect; read-only allow-list works | e2e | B1, B5 |
| G-7 | Early-call race | 2 ms loop from element creation, 0 successes | e2e | B2 |
| G-8 | Main path not blocked, no flag leak | Main's calls work; a host call issued while main awaits inside a guest operation is refused | unit + e2e | B3, N7 |
| G-9 | **Forwarded events** | Host receives none of the 36 `webViewEvents` nor `will-frame-navigate`/`ipc-message` except the allow-list; fullscreen still works (fix 6 event kept) | e2e | E2–E4, N3 |
| G-10 | Token hijack | Raw `<embed>` with another tab's / window's token shows and drives nothing; guest closed or refused | e2e | A10, N5 |
| G-11 | Remount | Tab switch, split move, dockview re-parent, Erfana page show/hide keep the page alive and pass L11 | e2e | A12, migration F2 |
| G-12 | No sub-frames in main window | Render tree has no `iframe/embed/object` outside `<webview>`; sub-frame navigation refused | unit/lint + e2e | A9, 4.1 |
| G-13 | CSP | Main window CSP contains `object-src 'self'` and `frame-src 'none'`; guest renders | unit | S17 |
| G-14 | Main window prefs | `sandbox`, `contextIsolation` true, `nodeIntegration` false read back; `webviewTag` true only for main kind; every other window refuses `will-attach-webview` | unit + e2e | S7 |
| G-15 | **Stock fallback** | On stock Electron (safety-net build) `webviewTag` is false and the native engine runs, whatever settings or env vars say | unit + packaged smoke | N6 |
| G-16 | Keys after script focus | Page field focused → Erfana field focused by code (find, palette, address bar, prompt dialog) → 0 letters in page; same with a modal open | e2e with real OS keys on Linux (`xdotool`), manual on macOS/Windows | F1–F3, N8 |
| G-17 | Page cannot pull focus | Page calls `focus()` every 40 ms while user types in Erfana → 0 letters in page | e2e | F4 |
| G-18 | Fullscreen | Guest fullscreen fills the page area or the agreed area; host gains no usable permission (clipboard, `window.open` refused); Esc exits | e2e + manual | G1, T10 |
| G-19 | Host reload / renderer crash | 0 old guests after 3 reloads and after killing the host renderer; tickets revoked | e2e | H1, H2 |
| G-20 | **SameSite on page-opened tabs** | Fixture site sets a `SameSite=Strict` cookie; a page on another site opens a link to it in a new tab; server sees no Strict cookie and `Sec-Fetch-Site` ≠ `none` (or the design is changed) | e2e (two `*.test` hosts) | N1 |
| G-21 | Local-file provenance | Page-opened tab to `file:` or a served folder refused | e2e | N2 |
| G-22 | Hostile-page suite on both engines | 025-AC-046 green on SE and native engines | e2e | NFR-001, decision 7 |
| G-23 | Debugger teardown | 50 close cycles with CDP attached, no crash, on 160 | e2e | S16 |
| G-24 | New CDP command pinned | `Overlay.setPersistentOutline` only with pinned params; others refused; fallback when absent | unit | decision 8 |
| G-25 | Session pinning | Cookie set in guest found only in the project profile | e2e (two projects) | S2 |
| G-26 | Fuses and ASAR integrity on own build | `@electron/fuses` read-back passes; tampered `app.asar` refused | packaging test | N14 |
| G-27 | Drag types | Dragging Erfana items onto a page exposes no internal type or path | e2e | N11 |
| G-28 | Pointer guard | Prompt/menu shown under the pointer ignores presses for 500 ms | e2e | N12, S13 |
| G-29 | Compromised-host robustness (optional, own build) | With `validate_renderer_messages` (162+) or a backport, a malformed attach is a renderer kill, not an app crash | Chromium browser test | N4 |

---

## 7. Questions for the owner

1. **Page-opened tabs and website protection (N1).** Fresh-loading a page-opened link may let a hostile page trigger signed-in actions on other sites. Options: (a) test first and change the design if confirmed (recommended – it is a real class of attack); (b) accept as is.
2. **Click guard for menus over the page (N12).** (a) Keep the 500 ms guard for every Erfana surface over or next to the page (recommended – cheap, matches ADR 0011 decision 16); (b) drop it for DOM menus as the migration map says.
3. **Extra Chromium/Electron security patches (N4, N5).** (a) Add a small patch when on Chromium 162+ that turns on attach filtering and message validation, keep the JS L11 on 46 (recommended); (b) JS gate only, fewer patches.
4. **Spec update now?** ADR 0014 says it changes 025-NFR-001 and 025-NFR-002, but the spec still reads the old way. (a) Update spec 025 and `docs/security.md` as part of phase A2 (recommended); (b) later.
5. **Keyboard.** (a) Ship with both the Chromium focus fix and the main-side key guard (recommended); (b) fix only.

---

## 8. Limits

- No build, no run; Chromium 160/162 checked by single files only. Windows untested by anyone.
- Gate attack test claims rest on a report whose code and raw results are missing.
- The SameSite concern (N1) is reasoning about Chromium's same-site rules for browser-initiated navigations, not a measurement.

---

## Challenge review

**Reviewer:** adversarial re-check, 2026-12-19, read-only. Each of the 16 key claims was checked against the repo, the port branch `erfana/46-x-y` and public sources. Result: **13 confirmed, 2 weak, 1 refuted.**

### Refuted

| Claim | Evidence |
|---|---|
| "Host receives **36** forwarded guest events plus separate `will-frame-navigate` and `-ipc-message-host` forwarders" (§ 3, N3, G-9) | `webViewEvents` on `erfana/46-x-y` has **34** keys (33 on `v46.0.0-beta.5` + fix 6's `-will-enter-html-full-screen`). MEASURED – `git show erfana/46-x-y:lib/browser/web-view-events.ts \| grep -cE "^\s+('[^']+'\|[a-z-]+):"` → 34; same on `v46.0.0-beta.5` → 33. 34 + the 2 extra forwarders = 36, so the report appears to have double-counted. Fix the number in § 3, N3 and G-9 ("none of the 34 `webViewEvents`"). The rest of the claim (two separate forwarders, fix 6 added the internal event) holds. |

### Weak

| Claim | Why |
|---|---|
| "Gate code and raw results are not present … `.local/downloads/` does not exist" | Core point holds: no `probe-app-gate` or `results-hardened-final.json` under the user's home folder (depth 9, Library excluded) or `/tmp`. MEASURED. But `.local/downloads/` **does exist** – an empty folder dated 2026-12-18 18:30 (MEASURED – `ls -la .local/downloads`). So the evidence was deleted from that folder, not never placed there. Reword. |
| "Main window does not set `sandbox` explicitly" → "Set `sandbox: true` explicitly" because inheritance "only fires if `getLastWebPreferences().sandbox === true`" (§ 3, § 4.4) | The fact is true (MEASURED – `origin/develop:src/main/index.ts` ~212–220 has no `sandbox` key; CSP at `src/renderer/index.html:8` has no `object-src`/`frame-src`). The implied risk is not. With no `sandbox` key, Electron sets `sandboxed = !(nodeIntegration \|\| nodeIntegrationInWorker)` = true, and `SaveLastPreferences` writes `IsSandboxed()` into the last-prefs dict, so `getLastWebPreferences().sandbox === true` today and the guest **does** inherit it. MEASURED – `erfana/46-x-y:shell/browser/web_contents_preferences.cc:89-97, 403-410`. Setting it explicitly is good hardening, not a gap fix; present it that way. |

### Confirmed (with notes)

1. Attack tests ran on `46.0.0-nightly.20260924` = Chromium 155.0.8046.0, macOS arm64, no Erfana fixes. MEASURED (report header) + SOURCED (https://releases.electronjs.org/releases.json lists that nightly as `155.0.8046.0`). Note: a stock nightly does not contain PR #54314, so the test build was a PR build on that base – the header says so, fine.
2. PORT-REPORT's header "Nothing was compiled" is stale: § "Update 2026-12-18 – fix 6" records a macOS arm64 release build and `spec/webview.spec.ts` 0 failed / 126 passed. MEASURED. (Built on beta.5 + series `2e6a74a`, then a delta; not a clean build of the current tip `a7248f7215`.)
3. `will-attach-webview` gets the same `webPreferences` object that is then spread into `webContents.create`, and `params` is the same object read in the `did-attach` closure. MEASURED – `guest-view-manager.ts:94-145`. In-place mutation and `delete` work; reassigning the argument would not.
4. Dispatch is `(guest as any)[method](...)`, `guest.navigationHistory[...]`, `guest[property]`; counts 54 sync (46 + 8 history), 12 async, 6 properties. MEASURED – `web-view-methods.ts`, `guest-view-manager.ts:350-403`. `navigationHistory` is defined with `Object.defineProperty(this, …, { value: {...} })` (non-writable, non-configurable), but its inner object is a plain mutable object, so wrapping its methods in place works. MEASURED – `lib/browser/api/web-contents.ts:219`.
5. `SurfaceEmbedHost` binder is keyed only on the `webContents`'s `webviewTag`, for any frame; the `will-attach-webview` event is `{ sender, preventDefault, defaultPrevented }` with no frame. MEASURED – `electron_browser_client.cc:1947-1964`, `guest-view-manager.ts:95-105`.
6. Chromium 160: `AttachConnector` has `CHECK(surface_embed_)` and no token filter; 162.0.8222.0 adds `ContentIdFilter` and `validate_renderer_messages` (default `false`). MEASURED. Note: Electron 46 beta.5 (the port base) pins **160.0.8195.20**, not .45; `surface_embed_host.cc` is identical in both copies (MEASURED – `diff -rq` lists no difference for that file). beta.6 moved to .45 (SOURCED – releases.json).
7. `inert` (crbug 493315755) and focus hand-back (crbug 508638062) TODOs present in 160 and 162 at the lines given. MEASURED – grep.
8. Token written into an **open** shadow root. MEASURED – `web-view-impl.ts:39, 186`.
9. Spec 025 NFR-001/NFR-002 unchanged (no main-window `webviewTag` rule; "≤ 14 calendar days"); last spec change 2026-12-17 20:45 (`7bd7be8b`). MEASURED. ADR 0014 decisions 6 and 10 say they change both. MEASURED.
10. PR #54314: open, draft, 0 reviews, last commit and update 2026-09-24, head `d2ebbd30`; body lists "CSP `object-src` exemption for the internal type" as still open. SOURCED – `gh pr view 54314 -R electron/electron` (read only).
11. Electron checklist items 11–14 = `allowpopups`, verify options and params, limit navigation, limit new windows. SOURCED – https://www.electronjs.org/docs/latest/tutorial/security.
12. N1 (CSRF through fresh-loaded page-opened tabs) is correctly tagged INFERRED. It is supported: Electron `loadURL` options are `httpReferrer`, `userAgent`, `extraHeaders`, `postData`, `baseURLForDataURL` – no initiator (MEASURED – `docs/api/web-contents.md:1095-1103` on the port branch). The W3C Fetch Metadata spec says UI-started navigations get `Sec-Fetch-Site: none`, while context-menu opens of a page's link "should" be treated as site-controlled (SOURCED – https://w3c.github.io/webappsec-fetch-metadata/). The `SameSite=Strict` half is still unsourced reasoning – keep it INFERRED until G-20 runs.
13. Pointer guard disagreement: security note line 60 and T9 (line 96) say rebuild the 500 ms guard for DOM; migration map line 189 says "layer guard N/A for browser menus (DOM menus)". MEASURED.
14. Signing keys: kept as today (owner decision D-08).

### Missed by the report

- **N1 already exists today, on the context menu.** "Open link in new tab" / "Open image in new tab" (`TabContextMenu.ts:161,170` → `openInNewTab` → a main `loadURL`) loads a page-controlled address with no initiator on today's engine. The Fetch Metadata spec (above) says such opens should count as site-controlled. It needs a user click, so it is lower risk, but G-20 should cover this path on both engines, and any N1 fix should cover it too. MEASURED (code path) / INFERRED (cookie effect).
- **Electron 46 is not stable yet.** Latest is `46.0.0-beta.6` (2026-12-17, Chromium 160.0.8195.45); there is no 46 stable in releases.json. SOURCED – https://releases.electronjs.org/releases.json. The port is on beta.5. The security clock in ADR 0014 decision 6 and NFR-002's "a major Electron still supports" only start once 46 is stable. The plan needs a rebase to beta.6+ and a re-run.
- **`webpreferences` attribute has no allow-list.** `parseWebViewWebPreferences` passes **any** key through (`parse-features-string.ts:86-88`), including `webviewTag`. A guest given `webviewTag` would itself bind `SurfaceEmbedHost` and could attach other guests by token. The gate's overwrite (L3) covers this, but G-1 should assert `webviewTag: false` on the guest **by name**, not just deep-equal. MEASURED (code) / INFERRED (effect).
- **Frame check is skipped when the creating frame is unknown.** `getGuestForFrame` only checks `senderFrame` when `embedderFrame` is non-null, and `createGuest` gets `event.senderFrame ?? null`. A guest created with a null frame can be driven from any frame of the host. Low while the main window has no sub-frames; add to G-12. MEASURED – `guest-view-manager.ts:337, 407-422`.
- **A second renderer-reachable CHECK on 160.** `SetSurfaceEmbed` has `CHECK(!surface_embed_.is_bound())`, so a duplicate call also crashes the browser process. 162 turns this into `Validate(...)` too. N4 should list both. MEASURED – `160…/surface_embed_host.cc` `SetSurfaceEmbed`; `162…:133-136`. Even in 162's validate mode, `CHECK(!content_id.is_empty())` stays unconditional (line 149); mojo likely rejects an empty `UnguessableToken` before it arrives – INFERRED, not checked.
- **Upstream documents the remount problem.** The PR body lists "`display:none` detaches" as a 46.0 breaking change. That backs the L11 vs `display:none` conflict in § 4.2 with a primary source. SOURCED – PR #54314 body.
- Minor: the port branch's 8 commits are the PR, a `gn format` commit, fixes 1, 2, 3 and 6, the outline feature and the touch fix – not "PR + fixes 1–6". MEASURED – `git log erfana/46-x-y`.
