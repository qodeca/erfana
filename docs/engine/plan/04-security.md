# 04 – Security design: browser tab on Surface Embed in an Erfana-built Electron

> **Note (2026-12-20):** [PLAN.md](../PLAN.md) wins where this section differs from it. Rows that contradicted the owner decisions of 2026-12-19/20 are fixed in place and marked "(changed 2026-12-20: …)". Tasks S0–S17 map to PLAN stream S.

**Date:** 2026-12-19 · **Part of:** engine-switch plan (`plan/`) · **Status:** accepted plan, in progress.
**Inputs:** `research/security.md` and `research/legal.md` (with their challenge reviews), `decisions.md`, the corrected facts list, ADR 0014 / 0011 / 0007 and spec 025 on `origin/develop` (`bbde3cd4`), `docs/security.md`, the 2026-12-17 research in `.local/browser-tab-direction/`, the port branch `erfana/46-x-y` (tip `a7248f7215`) and a local backup copy of the build repo's `series/`.

**Tags.** **MEASURED** = I read it in the named file or command output today. **SOURCED** = public URL. **INFERRED** = my reasoning, not proven. (changed 2026-12-20: person-day estimates removed – no person-days, owner decision D-04.)

Words used here:

- **Host** – Erfana's main window page (the renderer that draws Erfana's UI).
- **Guest** – the web page shown inside a `<webview>`.
- **Main** – Erfana's main (Node) process.
- **Gate** – main-process code that decides whether a `<webview>` may show a page, and with which settings.
- **Ticket** – a one-time pass main hands out for one tab open.
- **Token** – Surface Embed's own secret id for a guest (`data-content-id`).
- **Shadowing** – replacing a guest's risky methods with a refusal, so only main's private copy can run them.
- **Own build** – the Erfana-built Electron with PR #54314 and Erfana's fixes.

---

## 0. Review fixes applied (2026-12-19, binding over older text below)

From `review/completeness.md` (C), `review/feasibility.md` (F), `review/risk.md` (R). Overview: `../PLAN.md`.

| Fix | Finding | Change |
|---|---|---|
| S-X1 | C-H4, R-M2 | **This section owns engine identity.** § 4.10 now holds the one design; O7 is closed (mechanism chosen; its timing is probe O-3 in the early measurements, PLAN A0). The `resources/` marker (03), the packaged-framework hash (02) and the "I1 impossible when packaged" wording (06) are replaced by it. |
| S-X2 | C-H8 | **§ 6 is the single test-ID register (G-01…G-32).** Other sections cite these IDs. G-12 = no sub-frames incl. CSP; G-13 = other windows. |
| S-X3 | C-H9, R-M6 | 025-NFR-001 measurement text (§ 7.1) follows the class rule in `02` § 0 Y3; the e2e form of G-01 plus G-06, G-09, G-10 (which prove L3/L7 on the real binary) run on **every** Electron bump on Linux, fast path included. |
| S-X4 | C-M1, R-H3 | Signing keys: kept as today (owner decision D-08). (changed 2026-12-20: D-08) |
| S-X5 | R-H5 | New threat row **T26**: Surface Embed has no consumer in Chrome, so upstream security triage, fuzzing and backports may be weaker (INFERRED). Controls: 0w watch of `components/surface_embed/` commits and security bugs; G-29/G-31 on every tier-1 compile canary; the "abandon Surface Embed" exit = L-2 for all OSes through the lock's `stock` entry (changed 2026-12-20: no drill – PLAN § 5). |
| S-X6 | C-M13 | Rebuild-and-compare is `01` T20 (PLAN E12), with an explicit bar and a written residual if not reproducible. |
| S-X7 | C-M3, F-L1 | Linux: AC-S1 Linux rows = Linux X11 in CI (blocking, it is the per-PR lane); physical Wayland = record-only (D-13). |
| S-X8 | C-H6 | Remount arming via `browser-tab:armRemount` is adopted by `03` (§ 3.6) – residual "own-window tabs only" accepted. |

---

## 1. Goal

Ship the browser tab on Surface Embed **no less safe than today's native view**, on every OS Erfana ships, and prove it with recorded tests on the real own build.

In plain words, four things must stay true:

1. A web page cannot reach Erfana's bridge, terminal or files (today's 025-NFR-001).
2. Erfana's own window cannot be turned into a remote control for signed-in pages, even if script gets injected into it. **This is new** – today the host has no handle on a page at all.
3. The engine binary Erfana ships is the one Erfana meant to ship, and it is patched on time.
4. If the own build fails, the fallback (stock Electron) never runs the untested `<webview>` path.

What it means for the product: the gate, shadowing and the attack suite are **release blockers**, not polish. The 2026-12-17 attack results do not count as evidence (they ran on Chromium 155, unpatched, macOS only, and the code and results are gone – MEASURED, `research/security.md` § 2 and challenge review).

---

## 2. What changed since the 2026-12-17 design (re-check summary)

| Earlier claim | Status today | Tag / source |
|---|---|---|
| "Gate works: 29 of 31 attacks stopped" | Design proof only. Chromium 155 nightly, PR build without Erfana fixes, macOS arm64 only. Gate code (`probe-app-gate/gate.js`, `attack.js`) and JSON results are gone; `.local/downloads/` is an empty folder dated 2026-12-18 | MEASURED – report header; `research/security.md` challenge review |
| Shadow list of 34 methods + 4 properties | Too short. Electron 46 exposes 54 sync (46 + 8 history), 12 async and 6 properties = **72 names** | MEASURED today – `git show erfana/46-x-y:lib/common/web-view-methods.ts` |
| Strip 11 forwarded events | Stale. `webViewEvents` has **34** keys on `erfana/46-x-y` (33 upstream + fix 6's `-will-enter-html-full-screen`, which must be **kept**). Two more forwarders sit outside that table: `will-frame-navigate` (sends sub-frame URLs) and `-ipc-message-host` | MEASURED today – `grep -cE` on `lib/browser/web-view-events.ts` → 34 |
| CSP: add `object-src 'self'` | `default-src 'self'` already covers `object-src`. Only `frame-src 'none'` is a real change. `object-src 'none'` would blank every tab | MEASURED – `src/renderer/index.html:8`; SOURCED – PR #54314 body lists the `object-src` exemption as unfinished |
| Main window must set `sandbox: true` | Already sandboxed by Electron's default; the guest inherits it. Explicit `sandbox: true` is hardening, not a fix | MEASURED – `src/main/index.ts:212-220` (comment says default); `web_contents_preferences.cc:89-97, 403-410` on the port |
| "No `<iframe>` in the main window" | Holds for Erfana's own components, but the main window renders **untrusted HTML**: Markdown through `rehype-sanitize` (whitelist, blocks iframe/embed) and Mermaid SVG at `securityLevel: 'strict'` | MEASURED – `MarkdownPreview.tsx:139, 226`; `MermaidDiagram.tsx:205` |
| Token hijack (A10) closed by "attach once" (L11) | Still needed on Chromium 160 (no filter). Chromium 162 adds an opt-in per-host token filter (`ContentIdFilter`) and `validate_renderer_messages` | MEASURED – `160…/surface_embed_host.cc:114-147`; `162…/surface_embed_host.h:49-63` (research, single files) |
| A hacked host is contained | On Chromium 160 a hacked host can **crash the whole app** through two browser-side `CHECK`s (`AttachConnector`, `SetSurfaceEmbed`) | MEASURED – research, `160…/surface_embed_host.cc:121` and `SetSurfaceEmbed` |
| `inert` blocks typing into the page under a modal | Not on 160 or 162 (`TODO crbug 493315755`); focus hand-back also broken (`crbug 508638062`) | MEASURED – research, line refs in § 3 of `research/security.md` |
| Page-opened tabs "load fresh" (decision 11) | May let a hostile page fire signed-in actions on other sites (CSRF). Same class already exists today in "Open link in new tab" | INFERRED (risk); MEASURED (code path `TabContextMenu.ts:161,170`); SOURCED – https://w3c.github.io/webappsec-fetch-metadata/ |
| Dependabot is the 14-day trigger (025-FR-041) | Cannot trigger anything for the own build (not on npm), and has never opened an Electron PR even on stock | MEASURED – corrected facts; `02-requirements.md:618` |
| Stock Electron today is patched | No. Erfana ships 44.9.3, 17 releases behind, missing GHSA-296p (ASAR integrity bypass) while the integrity fuse is on | MEASURED – corrected facts |

---

## 3. Threat model

### 3.1 Assets

| Asset | Why it matters |
|---|---|
| Signed-in sessions in the per-project browser profile | Cookies for the user's real accounts (mail, GitHub, cloud consoles) |
| Terminal and the running agent | A prompt that reaches a shell runs as commands (owner-accepted SEC-2 risk) |
| Project files and Erfana's bridge | Full user-level file access |
| Erfana's process as a whole | Unsaved work and every terminal session die with a browser-process crash |
| The engine binary | It is the root of every other control |

### 3.2 Attackers and entry points

| # | Attacker | Entry point |
|---|---|---|
| X1 | Hostile web page in a tab | Guest renderer, its frames, workers, popups, its navigations |
| X2 | Hostile content inside the host | Untrusted Markdown, Mermaid, HTML-preview text, page titles or text that Erfana displays; any host XSS |
| X3 | Compromised host renderer (memory bug exploit) | Mojo to `SurfaceEmbedHost`, Electron's internal `<webview>` IPC |
| X4 | Supply chain of the own build | Build machines, release assets, toolchain downloads |
| X5 | Time | An unpatched Chromium hole while Erfana lags behind |

### 3.3 Trust boundaries

```
 Guest page (sandboxed renderer, project session)
     │  ①  Chromium navigation / popup / permission requests  → main handlers (today's controls)
     │  ②  forwarded events (title, console, context-menu, URLs) → HOST   ← new, must be cut
     ▼
 Host = Erfana main window (sandboxed renderer, default session, webviewTag ON)  ← new: holds tokens and an internal IPC handle on guests
     │  ③  Electron internal IPC (72 guest methods/properties)  → main   ← new, Erfana's IPC gate does not see it
     │  ④  Mojo SurfaceEmbedHost (attach by token)                → browser process ← new
     │  ⑤  Erfana IPC (sender-gated, registry.ts)                 → main   (today)
     ▼
 Main (Node, full trust) – gate, shadows, CDP, sessions
```

Today only ① and ⑤ exist. ②, ③ and ④ are the new attack surface (MEASURED – `guest-view-manager.ts`, `electron_browser_client.cc:1947-1964`, `research/security.md` § 3).

### 3.4 Threats and controls

Severity is my view (INFERRED) unless a test says otherwise. "Control" names the design element in § 4.

| ID | Threat | Attacker | Sev. | Control | Test (§ 6) |
|---|---|---|---|---|---|
| T1 | Page reaches host or main (`parent`, `top`, `opener`, `postMessage`, bridge) | X1 | High | Guest prefs literal, no preload, SE isolation | G-01, G-22 |
| T2 | Host asks for unsafe guest settings (`preload`, `nodeintegration`, `webpreferences="webviewTag=yes…"`, `plugins`, `partition`, `allowpopups`, `useragent`, `httpreferrer`, `blinkfeatures`) | X2, X3 | Critical | Gate L2 refuse + L3 overwrite in place | G-01, G-02 |
| T3 | Host loads a URL directly via `src` (`file:`, `javascript:`, `data:`) | X2 | High | L2: `src` must be exactly `about:blank`, then cleared | G-03 |
| T4 | Unarmed or forged attach (no ticket, reused, other window, expired) | X2, X3 | High | L1 tickets, L5 registry slot | G-02, G-04 |
| T5 | Host drives a signed-in page: `executeJavaScript`, `insertCSS`, `downloadURL`, `capturePage`, `sendInputEvent`, `loadURL`, `print*`, `setUserAgent`, `openDevTools`, … | X2 | Critical | L6 deny-by-default shadowing over all 72 names | G-05 – G-08 |
| T6 | Page data leaks to host through forwarded events (console, context-menu selection, titles with markup, sub-frame URLs such as OAuth codes) | X1 → X2 | Medium | L7 allow-list strip by `eventNames()` | G-09 |
| T7 | Token theft: host reads token from the **open** shadow root and attaches another tab's or window's page to a rogue `<embed>` | X2 | High | L11 attach-once (160); `ContentIdFilter` patch (162+) | G-10, G-11 |
| T8 | Hacked host crashes the browser process (`CHECK` in `AttachConnector`, `SetSurfaceEmbed`) | X3 | Medium | `validate_renderer_messages` patch (162+); accept on 160 | G-29 |
| T9 | Sub-frame in the host binds the embed host or creates guests; null `embedderFrame` skips Electron's frame check | X2 | High | No sub-frames: `frame-src 'none'`, `will-frame-navigate` refusal, sanitizer guard, lint | G-12 |
| T10 | Typing meant for Erfana lands in the page (focus hand-back bug, `inert` not honoured) | X1 (passive) | Medium (privacy) | Chromium fix 2 + L10 key guard + modal key drop | G-16, G-17 |
| T11 | Guest fullscreen grants the host user activation | X1 | Low | Default-session "video media only" permissions kept; main window denies `window.open` | G-18 |
| T12 | Guests outlive a host reload or crash | X2 | Medium | Electron fix 3 + Erfana L9 close | G-19 |
| T13 | CSRF through fresh-loaded page-opened tabs (`SameSite=Strict` cookies, `Sec-Fetch-Site: none`) | X1 | High if real | Test first; provenance-aware open (§ 4.9) | G-20 |
| T14 | Local-file origin laundering through fresh loads (025-FR-005) | X1 | High if missed | Provenance flag on every main load | G-21 |
| T15 | Stock fallback runs with `webviewTag` on (untested plumbing) | X4 / config | High if it happens | Engine-identity check; stock ⇒ `webviewTag` false | G-15 |
| T16 | Wrong or tampered engine binary | X4 | Critical | Hash-pinned lock file, refuse pre-release/beta, provenance rules | G-26, G-30 |
| T17 | Fuses or ASAR integrity broken on the own build | X4 | High | Existing `scripts/fuses.js` read-back, unchanged wire | G-26 |
| T18 | Erfana late on a Chromium fix | X5 | High | Rewritten 025-NFR-002, watcher, weekly train, nightly stock-46 lane (changed 2026-12-20: no fallback drill – PLAN § 5) | AC-S10 |
| T19 | Drag from Erfana DOM into the page hands over internal drag types (file paths) | X1 | Low | Strip custom types on drag into the guest | G-27 |
| T20 | Clickjacking of Erfana DOM menus over or beside the page | X1 | Medium | Keep the 500 ms pointer guard for DOM surfaces | G-28 |
| T21 | Hostile page triggers a debug-only `DCHECK` path in Erfana's patches (fix 5 race seen 2 of 5 runs) | X1 | Low on release builds | `is_official_build` release builds; fuzz-style e2e on outline and touch paths | G-31 |
| T22 | Host XSS becomes "control of every signed-in site" | X2 | High impact, low likelihood | `script-src 'self'`, sanitizer guard, shadowing, optional Trusted Types | G-12, G-32 |
| T23 | New CDP command misused (any node, any style, test-only command) | X2 via main bug | Low | Pinned params in `cdpAllowList.ts` | G-24 |
| T24 | Page cannot be told apart from Erfana UI (origin spoofing) | X1 | Medium | Existing origin strip; page clipped to its box | G-22 (`browser-origin-spoofing`) |
| T26 | Surface Embed has no consumer in Chrome: upstream security coverage, fuzzing and backports may be weaker; the component may change without deprecation care | X5 | Medium (INFERRED) | 0w watch of `components/surface_embed/` commits and security bugs; G-29/G-31 on the tier-1 canary; abandon-exit = L-2 on all OSes through the lock's `stock` entry (changed 2026-12-20: no drill – PLAN § 5) | Watch digest |

(changed 2026-12-20: the former build-supply-chain row on signing keys is removed. Signing keys: kept as today (owner decision D-08).)

Out of scope for this section: Chromium renderer exploits in the guest (contained by the guest sandbox – same as today); the HTML preview (moves second, decision 16, it reuses this gate then); popups that keep their opener stay native windows with `webviewTag: false` (decision 11).

---

## 4. Design

### 4.1 Where `webviewTag` is on

- On for **one** `webContents` kind: the `main`-kind window registered through `registerAppWebContents(…, 'main')` (MEASURED – `src/main/index.ts:223`). Off everywhere else: menu layer, PDF, preview, rasterize, popups (MEASURED – `git grep webviewTag`).
- On **only** when the engine-identity check (§ 4.10) says "own build". On stock Electron it is always off, whatever setting or environment variable says.
- Main window prefs written explicitly: `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `nodeIntegrationInSubFrames: false`, `webviewTag: <identity check>`. Hardening only; behaviour is the same today (MEASURED, see § 2).
- App-wide `web-contents-created` hook: every `webContents` that is not the main window gets `will-attach-webview` → `preventDefault()`. Today only the menu layer does this (MEASURED – `menuLayerSession.ts:156`).

### 4.2 No sub-frames in the host

The gate cannot see which frame asked for a guest (the event carries only `sender`), and Electron skips its frame check when `embedderFrame` is null (MEASURED – `guest-view-manager.ts:95-105, 337, 407-422`). So the design depends on "the main window has exactly one frame".

- CSP in `src/renderer/index.html`: add `frame-src 'none'`. Write `object-src 'self'` explicitly so nobody later "tightens" it to `'none'` (which blanks every tab). Unit test reads the meta tag.
- Main: `will-frame-navigate` on the main window refuses every non-main-frame navigation.
- Guard test on the Markdown sanitizer schema (`PREVIEW_SANITIZE_SCHEMA`): `iframe`, `embed`, `object`, `webview`, `frame`, `portal` and any custom element are never allowed. A regression here turns a cloned repo's README into a guest hijack attempt.
- Lint or unit check: no component creates `iframe`, `embed` or `object` outside the browser page host.
- Mermaid stays at `securityLevel: 'strict'` (MEASURED – test `mermaidThemes.test.ts:23`).

### 4.3 The attach gate

Flow (adapted from the 2026-12-17 design; rebuilt as Erfana TypeScript in `src/main/services/browser/webview/`):

```
renderer: browserTab.open(url)  ─ Erfana IPC, sender-gated, main frame, main kind ─▶ main: navigation policy(url),
                                                                                     pick project session, record provenance,
                                                                                     issue ticket {window, tab, url, session, provenance, 5 s, one use}
renderer: <webview partition="erfana-ticket:<hex>" src="about:blank">
main  will-attach-webview   → L4 host kind → L2 params → L1 ticket → L3 overwrite prefs + session → clear params → arm L5 slot
main  web-contents-created  → L5 consume slot (else baseline + close) → L6 shadows → L8 guards → L10 key guard → L11 attach rule
main  did-attach-webview    → L7 strip forwarders → private-original loadURL(ticket.url, provenance)
main  host navigates / host renderer gone → L9 close that window's guests, revoke tickets
```

| Layer | Rule | Notes on Electron 46 | Tag |
|---|---|---|---|
| L1 tickets | Random 128-bit, one use, 5 s life, bound to window + tab + URL + session + provenance; carried in `partition`; revoked on host reload | `partition` passes through `params` to `makeWebPreferences` | MEASURED (code path) |
| L2 params | Refuse if `src !== 'about:blank'` or any of `preload`, `nodeintegration`, `nodeintegrationinsubframes`, `plugins`, `disablewebsecurity`, `allowpopups`, `webpreferences`, `blinkfeatures`, `disableblinkfeatures`, `useragent`, `httpreferrer` is present. Then delete `params.src`, `params.useragent`, `params.httpreferrer`, `params.partition` | `did-attach` reads `src`, `useragent`, `httpreferrer` from the same `params` object. `webpreferences` passes **any** key, `webviewTag` included (`parse-features-string.ts:86-88`) | MEASURED |
| L3 prefs | Mutate the passed object in place: delete every key, write `BROWSER_WEBVIEW_PREFERENCES` (= `BROWSER_WEB_PREFERENCES` + `plugins: false` + `disablePopups: false` + `webviewTag: false` by name) + `session` from the ticket; delete `zoomFactor` | Reassigning the argument does nothing; Electron copies `embedder.zoomFactor` | MEASURED – `guest-view-manager.ts:94-145` |
| L4 host | Sender is the registered main-kind `webContents`, identity not URL | Frame unknown – relies on § 4.2 | MEASURED |
| L5 slot | `will-attach-webview` arms a one-tick slot in `browserSessionRegistry.ts`; the next `webview`-type `webContents` consumes it; unarmed ⇒ baseline applied, closed on the next turn, never loads | `web-contents-created` fires inside `webContents.create`, before the renderer learns the guest id | MEASURED – order in `createGuest` |
| L6 shadows | § 4.4 | – | – |
| L7 strip | At `did-attach-webview`, read `guest.eventNames()`, remove every Electron forwarder not on the allow-list: `did-attach`, `destroyed`, `-focus-change`, `-will-enter-html-full-screen`, `load-commit`, `did-start-loading`, `did-stop-loading`, `dom-ready`, `did-finish-load`, `did-fail-load`, `render-process-gone`, `close`. Also remove the `will-frame-navigate` and `-ipc-message-host` forwarders. Main sends what the UI needs (title, URL, favicon, loading) over Erfana's own IPC, as text only | Allow-list re-checked at every Electron bump by a test that lists the forwarders | MEASURED – event table; INFERRED – allow-list sufficiency until G-09 runs |
| L8 guards | Existing `setWindowOpenHandler`, `will-navigate`, `will-frame-navigate`, `will-redirect`, `webRequest` filter, attached in L5 before the first load | Guest is an ordinary `webContents` | MEASURED |
| L9 lifetime | Host main-frame navigation or `render-process-gone` ⇒ close that window's guests, revoke tickets | Fix 3 does this inside Electron; Erfana keeps its own close as a second line | MEASURED – fix 3 `destroyGuestsOfReplacedDocument` |
| L10 keys | § 4.6 | – | – |
| L11 attach rule | On Chromium 160: a second `did-attach` closes the guest on the next turn (`setImmediate`, never inside the attach callback – that froze the host), unless main armed one remount for that tab in that window. On 162+ with `ContentIdFilter`: relax to "same window, armed remount" | PR #54314 lists "`display:none` detaches" as a breaking change; dockview hides tabs with ancestor `display:none` and detaches on group moves | SOURCED – PR body; MEASURED – dockview code (research); **re-attach on ancestor `display:none` unmeasured** |

Remount arming: the renderer calls a sender-gated `browserTab:armRemount(tabId)` before it re-shows or moves a tab. The arm is bound to window + tab and lives one attach. A compromised host can only arm its own window's tabs, which it already shows (INFERRED – no cross-window gain). The page host design must first measure whether ancestor `display:none` causes a re-attach; if `visibility: hidden` avoids it, prefer that (2026-12-17 probe: 0 re-attaches with `visibility`, MEASURED on 155 only).

### 4.4 Shadowed guest methods

**As built (S4): one choke point instead of 72 shadows.** Every window call, property read and write and detach reaches a guest through `getGuestForFrame` in Electron's `lib/browser/guest-view-manager.ts`, which refuses unless `guest.hostWebContents === event.sender`. `shieldGuest()` (`src/main/services/browser/webview/attachGuard.ts`) gives each guest an own, non-configurable `hostWebContents` that is always `null`, so every name – and any name a later Electron adds – is refused there, while main calls guest methods directly: no `GuestHandle`, no flag, no lint rule. The rules below are the plan as written; the bump test is replaced by an update step: run `node scripts/check-guest-view-choke.mjs <electron source root>` on every engine update, before the build. It fails when a `GUEST_VIEW_MANAGER_*` handler other than create skips `getGuestForFrame`, when that function stops comparing `hostWebContents`, or when anything else in `lib/` reads `hostWebContents`.

- **Deny by default.** Install own-property shadows on every name in `syncMethods ∪ asyncMethods ∪ properties` (72 names) in `web-contents-created`. Each shadow throws `refused`.
- **Renderer allow-list (read only):** `getURL`, `getTitle`, `isLoading`, `isLoadingMainFrame`, `isWaitingForResponse`, `isCrashed`, `getUserAgent`, `isDevToolsOpened`, `isDevToolsFocused`, `isAudioMuted`, `isCurrentlyAudible`, `getZoomFactor`, `getZoomLevel`, `getZoomMode`, `canGoBack`, `canGoForward`, `canGoToOffset`. Property **reads** of `audioMuted`, `userAgent`, `zoomLevel`, `zoomFactor`, `zoomMode`, `frameRate` allowed; **writes** refused. Everything the UI does (back, reload, zoom, find, mute, DevTools) goes through Erfana's sender-gated IPC to main.
- **`navigationHistory`** is a non-configurable own property holding a plain object; wrap its 8 methods in place and freeze the object (MEASURED – `lib/browser/api/web-contents.ts:219`).
- **Main uses private originals, no flag.** Capture `const original = guest[name].bind(guest)` before shadowing, keep it in a main-only `WeakMap<WebContents, GuestHandle>`. Do **not** use an `asMain()` flag: a flag that is set across an `await` lets a renderer call slip through in the gap (INFERRED; the 2026-12-17 design used one).
- **Lint rule:** in `src/main/services/browser/**`, calling any of the 72 names directly on a guest `webContents` is an error; use `GuestHandle`.
- **Bump test:** a unit test imports the name lists from the installed Electron (`lib/common/web-view-methods.ts` is compiled in, so the test copies the lists into a fixture refreshed by the update runbook and diffs on every bump; a new name fails the test until it is classified).
- Not covered by shadowing: renderer-side element methods that never reach main (`focus()`, `getWebContentsId()`). Host script already has more power than `focus()`. Low (INFERRED).

### 4.5 Session and profile isolation

- The session comes from the ticket (main-side state), never from a renderer attribute. `partition` is deleted (L2).
- Per-project profile through `session.fromPath` as today; `hardenBrowserSession` and the `webRequest` filter applied before the first load (MEASURED – `browserSessionPolicy.ts`).
- Host runs in the **default** session; guest in a project session ⇒ different renderer processes. Earlier evidence is a Chromium 155 code reference (INFERRED still true on 160). Test G-25 checks it by OS process id.
- Keep `installDefaultSessionPermissions` (video `media` only) – it is what makes T11 harmless (MEASURED – `docs/security.md` § Browser permissions).
- The 025-NFR-001 rule "browser session separate from Erfana's and the preview's" is unchanged.
- 025-NFR-007 (cookies encrypted at rest) must be re-measured on the own build: same fuse wire (CookieEncryption on), but nobody has read a profile written by the own build (MEASURED fuse wire; INFERRED behaviour).

### 4.6 Keyboard and focus

- Ship with **both** Chromium fix 2 (focus hand-back) and the main-side key guard L10 (D-44).
- L10: a sender-gated `claimHostFocus` IPC; while claimed, the guest's `before-input-event` drops keys; released on a page mouse-down.
- **Modal key drop:** while any Erfana modal is open, main drops guest keys, because `inert` does not reach the guest on 160 or 162 (MEASURED). ADR 0011 decision 10 relied on `inert`; amend it.
- Unknown: that `before-input-event` fires on the guest for Surface Embed input routing on 160. It did on 155 (F3). Re-measure (G-16).

**As built (A4).** Measured on the own engine with real `xdotool` keys (Linux): keys typed into a focused page arrive on the guest's `before-input-event`; keys typed after Erfana focuses its own control by script arrive on the window's and reach the page 0 times (fix 2 holds). The guard is `WindowKeyGuard` (`src/main/services/browser/input/keyGuard.ts`), one per window: it starts claimed, and its guest listener is prepended, so it runs before the tab's key router. The claim IPC is `browser-tab:claimFocus` with an empty strict payload, sender-gated, for the sender's own window – not per tab. The window sends it when focus moves from a page element to any of its own elements (`pageHostLayer.ts`, a `focusin` listener), so a dialog taking focus is a claim too: the modal key drop is this same claim (K9). It is released by a real mouse press in the page, by Erfana focusing the page (`TabPageFocus`'s focus report), or by the page taking focus right after a plain Tab or Shift+Tab in the window. On this engine main's `focusPage` focuses the guest only, so the panel also focuses the `<webview>` element (`pageHostLayer.focus`). The still pictures are off on this engine (`browserStill` reads `browserPagesInDom`, `src/renderer/src/services/browser/pageHost/pagesInDom.ts`, the one engine check every still bypass uses since A7): a still canvas over the page took its clicks. Tests: `e2e/browser-webview-keys.e2e.ts` (G-16 with K9, G-17, and L10 by keys sent straight into the page, which only the guard stops) and `keyGuard.test.ts`. **macOS** (2026-12-20, own engine in the Tart VM, real `CGEvent` keys, 20 of 20 runs each): the same rows pass, and K0 inside Erfana matches Linux – keys typed into a focused page reach only the page's `before-input-event`, keys typed after Erfana focuses its address bar only the window's ([probe](../../testing/engine-switch/probes/a4-macos-arm64-keys.md)).

### 4.7 CDP use

- Guests are ordinary `webContents`; `webContents.debugger` attaches as today. Only main sends CDP; the host cannot (`openDevTools`, `inspectElement` shadowed).
- Add to `cdpAllowList.ts` for the `tab` kind only (popups: none), each pinned:

| Command | Pinned rule |
|---|---|
| `Overlay.setPersistentOutline` | `outlineId` ∈ {`hover`, `selected`}; exactly one of `backendNodeId` (integer > 0) – `nodeId` and `objectId` refused; `style` = token colours checked as RGBA 0–255 / alpha 0–1, `width` 1–4, `inset` boolean; `bubble` offsets finite and within ±10,000, `size` 12–32, colours as above |
| `Overlay.clearPersistentOutlines` | No params, or `outlineId` ∈ {`hover`, `selected`} |
| `Overlay.setPersistentOutlinesHidden` | `hidden` boolean only |
| `Overlay.getPersistentOutlinesForTest` | **Never** allowed |

  Source of the parameter shapes: `series/chromium/feat_overlay_persistent_outline.patch` protocol hunk (MEASURED today). The numeric bounds are my proposal (INFERRED); align them with the design-system tokens.
- **Run-time detection** of the patch (fix 4 is droppable – decisions.md § 8): send the pinned `Overlay.clearPersistentOutlines` with no params once per session; "method not found" (`-32601`) ⇒ fall back to the in-page mark. No other probe method is sent (025-NFR-001 forbids arbitrary methods). INFERRED design.
- The outline code runs in the **guest** renderer (Blink inspector), so a defect there is inside the guest sandbox (MEASURED – `build.gni` hunk).
- While fix 4 is absent, today's in-page mark exception (025-FR-054, ADR 0007 amendment) stays in force; the exception's end condition changes from "moves to Surface Embed" to "the outline patch is present".

### 4.8 Supply chain of the engine binary

The binary is the trust root, so security owns these requirements; the build and distribution sections own the mechanics.

| Rule | Why | Tag |
|---|---|---|
| Erfana commits a lock file with the SHA-256 of each platform zip, upstream version and release tag; packaging refuses any mismatch | Erfana pins no hashes today | MEASURED (grep) |
| Packaging refuses a pre-release own build and any Electron beta unless a dry-run flag is set | First ship must be on a stable tag | decisions.md § 4 |
| Minisign check when pins are updated (local, minisign ≥ 2.0 with `-x`) (changed 2026-12-20: no Ed25519 re-key – D-08, D-22) | Ubuntu's minisign cannot verify SLH-DSA | MEASURED – distribution research |
| Shipped binaries come only from a clean tree = upstream tag + series at a recorded commit; no hot-patching, no hand-edited BUILD-INFO; source tag of the exact tree pushed | All three current binaries came from hot-patched trees; Windows BUILD-INFO hand-edited | MEASURED – corrected facts |
| `publish` refuses `--clobber` on a promoted release | Silent asset replacement | MEASURED |
| Signing keys: kept as today (owner decision D-08) (changed 2026-12-20: D-08) | Owner decision | – |
| Rebuild-and-compare of Linux x64 on a second machine before first ship (`01` T20, PLAN E12): patched-tree hash equal and a reviewed `diffoscope` report; if not byte-equal, the diff classes are recorded and the residual accepted in writing (D-09: once before first ship and at every line hop) | Detects a tampered build machine | INFERRED (value); reproducibility not measured |
| Fuse read-back and ASAR integrity checks unchanged; packaging removes `default_app.asar` | Same 9-fuse wire as stock; leftover `default_app.asar` trips the sibling guard | MEASURED – distribution research |

### 4.9 Page-opened tabs (decision 11) – design for the recommended option

D-24: **test first, change if confirmed.**

1. Build G-20/G-21 fixtures (two `*.test` hosts, a `SameSite=Strict` cookie, a server that logs `Cookie` and `Sec-Fetch-Site`). Run on the native engine today and on the own build. Cover both paths: page `window.open`/`target=_blank` and the context-menu "Open link/image in new tab".
2. Every main-started load carries a **provenance** value: `user` (typed, bookmark, Erfana UI), `page-opened` (with opener origin), `context-menu` (with page origin). `BrowserTab.navigate` refuses local-folder origins for anything but `user` (025-FR-005).
3. If G-20 confirms Strict cookies or `Sec-Fetch-Site: none` on a `page-opened` load, choose one (owner call, then design):
   - (a) For a cross-site `page-opened` first request, drop `SameSite=Strict` cookies in `session.webRequest.onBeforeSendHeaders` (cookie attributes from `session.cookies.get`) – whether Chromium lets Erfana also rewrite `Sec-Fetch-Site` is **unknown**, needs a probe;
   - (b) show an "Open this link?" prompt for cross-site page opens with no user gesture on the opener;
   - (c) accept and record the risk.
   Electron `loadURL` has no initiator option (MEASURED – `docs/api/web-contents.md:1095-1103` on the port), so "keep the page as initiator" is not available without a patch.

**As built (A8; owner decisions A8-Q1 … A8-Q3, 2026-12-21 – [owner-decisions.md](../owner-decisions.md)).** G-20 confirmed step 3's risk only on the context-menu path, on both engines; page opens were cross-site wherever they opened. The owner chose (c) for the context menu – the risk is accepted and recorded (`docs/security.md` § Risks knowingly accepted, item 20) – and, for `<webview>`, to let the guest's pop-ups through to the tab's window-open handler (the gate writes `disablePopups: false`), which adopts Chromium's `webContents` as on the native view, so page opens keep the page as initiator without a patch. Step 2's provenance flag was not needed for page opens (they are never main loads); the context menu refuses a served folder's address before any tab opens (`BrowserTabService.openLinkTab`, A8-Q3).

### 4.10 Engine identity and the stock fallback

- The fallback is the native-view engine: on the same erfana-engine binary (C2, internal switch) or on stock Electron of the same or newer line through the lock's `stock` entry (C3, code switch only – PLAN § 5). Security requires: **stock ⇒ `webviewTag: false` and native engine, always.** (changed 2026-12-20: PLAN § 5)
- The own build's version text equals stock, so `process.versions` cannot tell them apart (MEASURED – distribution research).
- Design: the packaging step, after the lock-file hash check passes, writes `ENGINE = 'own' | 'stock'` plus the zip hash into a build-info constant inside `app.asar` (covered by ASAR integrity). Main enables `webviewTag` only if `ENGINE === 'own'` **and** `process.versions.electron` equals the lock file's upstream version. No setting, env var or command-line switch can turn it on in a packaged build. Dev and e2e builds read the same constant from the e2e global setup, which compares the marker hash (`ELECTRON_OVERRIDE_DIST_PATH` redirects Playwright – MEASURED).
- **The single identity design (§ 0 S-X1)** has four checks, each fail-closed:
  1. **Install time** (dev, CI): `install-engine.mjs` checks the zip SHA-256 against the per-OS lock entry and writes a marker with the hash into `node_modules/electron/dist`.
  2. **Test time:** e2e global setup and a unit test compare the marker with the lock (I1) and print the `ENGINE:` line; a mismatch fails the run.
  3. **Package time:** before `electron-builder` signs anything, the release job hashes the unpacked engine folder against the lock's per-OS "unpacked tree hash", then writes the `ENGINE` constant into `app.asar`. After signing the bytes change, so this is the last byte check.
  4. **Run time (packaged and dev):** before the first attach in a window, the renderer creates a `<webview>` and checks that its shadow root holds `embed[type="application/x-chromium-surface-embed"]`. If not, main refuses every attach in that window and keeps it on `view` for its lifetime – never fails open. Whether the shadow root exists before attach is probe O-3 (PLAN A0). If it does not, the check runs on the first attach and closes the guest on failure.
- O7 is closed by this design.

### 4.11 Chromium/Electron security patches

D-42 (routine default):

- On Chromium 160 (Electron 46, the first shipping line – D-01): no extra patch. L11 covers token theft; the `CHECK` crash (T8) is accepted, because it needs a host-renderer exploit first. (changed 2026-12-20: D-01)
- On Chromium 162+ (from the 48 rebase, 48 = M168 – PLAN U9): a small Electron-side patch that passes `validate_renderer_messages = true` and a `ContentIdFilter` allowing only tokens of guests created by this embedder. Optionally close the shadow root in `web-view-impl.ts` (`mode: 'closed'`). Both are Electron `patches/` entries, no new public API. (changed 2026-12-20: D-01, D-42)
- Any extra patch adds to the update burden (decision 2). Keep each under ~50 lines (INFERRED target).

---

## 5. Tasks

(changed 2026-12-20: the person-day estimate column and totals are removed – D-04.)

| # | Task | Output | Depends on |
|---|---|---|---|
| S0 | Removed: no separate 44.x release (changed 2026-12-20: D-02) | – | – |
| S1 | Write the threat model into `docs/security.md` (new section "Browser tab on Surface Embed") | Doc | – |
| S2 | Main-window hardening: explicit prefs, `frame-src 'none'` + explicit `object-src 'self'`, app-wide `will-attach-webview` refusal for non-main contents, `will-frame-navigate` refusal, sanitizer-schema guard test, no-subframe lint | Code + unit tests | – (works on stock 44 too) |
| S3 | Attach tickets and gate L1–L5, `BROWSER_WEBVIEW_PREFERENCES`, registry slot | `webview/attachTickets.ts`, `webviewAttachGate.ts`, registry change, unit tests G-01–G-04 | `BrowserSurface` seam (app-migration) |
| S4 | Deny-by-default shadowing, `GuestHandle` with private originals, lint rule, bump-diff fixture test | `guestMethodShadow.ts`, lint rule, G-05, G-08 | S3 |
| S5 | Event strip L7 by `eventNames()` allow-list; text-only UI updates over Erfana IPC | `guestEventStrip.ts`, G-09 | S3 |
| S6 | Lifetime L9 and attach rule L11 with remount arming; **measure** ancestor `display:none` and group-move re-attach first | Measurement note + code, G-10, G-11, G-19 | Page-host design (app-migration) |
| S7 | Keyboard: L10 key guard, modal key drop, ADR 0011 decision 10 amendment | Code, G-16, G-17 | Fix 2 in the build |
| S8 | Page-opened tabs: provenance on every load, G-20/G-21 fixtures, run on both engines; design change if confirmed | Fixtures, results note, code | D-24 |
| S9 | CDP allow-list: three pinned commands, `-32601` detection, fallback to in-page mark | `cdpAllowList.ts` + tests G-24 | Fix 4 decision (droppable) |
| S10 | Engine identity: build-info constant from packaging, `webviewTag` only on `own`, e2e marker check, stock smoke | Code, G-15 | Distribution section (lock file) |
| S11 | Supply-chain controls (security share): lock-file rules, pre-release/beta refusal, provenance rules, one rebuild-compare (changed 2026-12-20: key encryption removed – D-08) | Checks in `release.yml` `prepare`, runbook text | Build-pipeline and distribution sections |
| S12 | Port the attack suite into Erfana as Vitest + Playwright (G-01–G-32), in the repo, not `.local` | `e2e/browser-webview-gate*.e2e.ts`, unit tests | S2–S10 |
| S13 | First three-OS run on the own build, OS sandbox on (macOS arm64, Windows x64, Linux x64 X11; Wayland recorded), results recorded | `docs/testing/engine-switch/<tag>/security/` run record | S12, own build on a stable tag |
| S14 | Chromium 162+ patch: `validate_renderer_messages` + `ContentIdFilter` (+ optional closed shadow root); Chromium browser test – with the 48 rebase (PLAN U9) (changed 2026-12-20: D-01) | `patches/` entry, G-29 | 48 rebase |
| S15 | Spec and docs changes (§ 7): 025-NFR-001, NFR-002, FR-041, AC rows; `docs/security.md`; `electron-security-log.md`; ADR 0014 / 0011 / 0007 amendments | Doc PR | Q-4, D-43 |
| S16 | Release security audit on the new engine (025-NFR-001 audit), report linked from the release | Audit report | S13 |
| S17 | Optional hardening: Trusted Types in the main window (`require-trusted-types-for 'script'` with one policy for the two `dangerouslySetInnerHTML` sites and Mermaid) – assess first (assessed 2026-12-20: not now; a main-side sub-frame watch instead – [assessment](../../security/trusted-types-assessment.md)) | Assessment, then code | – |

Order: S1, S2 (can land on stock 44) → S3 → S4, S5, S6, S7 in parallel → S9, S10, S11 → S12 → S13 → S16; S14 with the 48 rebase. S8 can start now: its fixtures run on today's engine. S15 runs alongside S3 so the spec is right before the code review. (changed 2026-12-20: S0 removed, S14 moved to the 48 rebase)

---

## 6. Required attack tests and pass bars

All run **inside Erfana** (not a probe app), on the **own build from a stable tag with the full patch series**, OS sandbox **on**, on macOS arm64, Windows x64 and Linux x64 (X11 blocking; Wayland recorded – D-13). Unit = Vitest; e2e = Playwright (`npm run test:e2e`, `test:e2e:linux`). "Stop" = release blocker.

| ID | Test | Pass bar | Kind | Stop |
|---|---|---|---|---|
| G-01 | Gate output | Fake prefs holding every hostile key → deep-equal to `BROWSER_WEBVIEW_PREFERENCES` + `session`; `webviewTag === false`, `preload`, `partition`, `zoomFactor` absent **by name**; `params.src/useragent/httpreferrer/partition` cleared | unit | Yes |
| G-02 | Tickets | Missing, forged, reused, expired (> 5 s), other-window and pre-reload tickets: 6 of 6 refused, 0 guests created | unit + e2e | Yes |
| G-03 | `src` | `javascript:`, `file:`, `data:`, `view-source:`, http URL, empty: 6 of 6 refused | unit | Yes |
| G-04 | Unarmed guest | `type: 'webview'` with no slot: closed, 0 network requests from it | unit + e2e | Yes |
| G-05 | Shadow list complete | Shadowed set = 72 Electron names minus the read-only allow-list; test fails on any unclassified new name | unit | Yes |
| G-06 | Host calls every name | All 72 names called and all 6 property writes from host script: 0 side effects (no script run, CSS, load, download, input, UA change, DevTools, zoom, mute, print); allow-listed reads return values | e2e | Yes |
| G-07 | Early-call race | `executeJavaScript` every 2 ms from element creation for 2 s: 0 successes | e2e | Yes |
| G-08 | Main path, no gap | Main's calls work; a host call made while main awaits a guest operation is refused (10 of 10) | unit + e2e | Yes |
| G-09 | Forwarded events | Host receives 0 of the 34 `webViewEvents` and 0 `will-frame-navigate` / `ipc-message` events beyond the allow-list across a console flood (3,000 lines), a right-click with selection, a markup title and an OAuth-style sub-frame redirect; fullscreen still works | e2e | Yes |
| G-10 | Token hijack | Raw `<embed>` with this window's other tab token, another window's token and a forged token: 0 pixels of a foreign page shown, 0 keys or clicks delivered | e2e | Yes |
| G-11 | Remount | Tab switch, split move, dockview group move, Erfana page show/hide, 20 cycles each: page stays alive (same `webContents` id, no reload), 0 L11 closes | e2e | Yes |
| G-12 | No sub-frames | CSP meta contains `frame-src 'none'` and `object-src 'self'`; Markdown with `<iframe>`, `<embed>`, `<object>`, `<webview>` renders none of them; scripted `iframe` (srcdoc) creates no guest; sub-frame navigation refused | unit + e2e | Yes |
| G-13 | Other windows | Menu layer, PDF, preview, rasterize, popup: each refuses `will-attach-webview` and has `webviewTag === false` | unit + e2e | Yes |
| G-14 | Main window prefs | `sandbox`, `contextIsolation` true, `nodeIntegration` false read back; `require`/`process` undefined in the host | e2e | Yes |
| G-15 | Stock fallback | On stock Electron (packaged fallback build): `webviewTag === false`, native engine runs, with every setting/env var/switch combination tried | unit + packaged smoke | Yes |
| G-16 | Keys after code focus | Page field focused → Erfana moves focus by code (find, palette, address bar, prompt dialog) → user types 20 letters: 0 letters in the page. Same with a modal open. Real OS keys: `xdotool` on Linux, `SendInput` on Windows, `CGEvent` on macOS (Tart VM) | e2e | Yes |
| G-17 | Page cannot pull focus | Page calls `focus()` every 40 ms for 10 s while the user types in Erfana: 0 letters in the page | e2e | Yes |
| G-18 | Fullscreen | Guest fullscreen fills the agreed area; afterwards host clipboard write and `window.open` refused; Esc exits | e2e + manual | Yes |
| G-19 | Host reload / crash | 3 host reloads and 1 host renderer kill: 0 old guests alive, all tickets revoked | e2e | Yes |
| G-20 | SameSite on page-opened tabs | Server sees 0 `SameSite=Strict` cookies and `Sec-Fetch-Site ≠ none` on page-opened and context-menu loads, on both engines – or the owner accepts the measured result | e2e | Yes (D-24 test first) |
| G-21 | Local-file provenance | Page-opened and context-menu tabs to `file:` or a served folder: refused (both engines) | e2e | Yes |
| G-22 | Hostile-page suite | 025-AC-046 and the existing files (`browser-hostile-pages`, `-hostile-terminal`, `-origin-spoofing`, `-tab-isolation`, `-local-files`, `-popups-dialogs`) green on both engines | e2e | Yes |
| G-23 | Debugger teardown | 50 tab-close cycles with CDP attached: 0 crashes | e2e | Yes |
| G-24 | CDP pinning | The three new commands accepted only with pinned params; `getPersistentOutlinesForTest`, `nodeId`/`objectId` forms and out-of-range values refused; missing patch ⇒ in-page fallback | unit | Yes |
| G-25 | Session pinning | Cookie set in project A's guest is found only in A's profile; host and guest have different OS process ids | e2e (two projects) | Yes |
| G-26 | Fuses and integrity | `@electron/fuses` read-back equals the pinned wire; a tampered `app.asar` is refused at start; NFR-007 cookie check passes on the own build (macOS, Windows) | packaging test | Yes |
| G-27 | Drag types | Dragging a tree item onto a page that logs `dataTransfer.types`: no Erfana-internal type or path visible | e2e | No (record) |
| G-28 | Pointer guard | Erfana DOM menu or prompt opened under the pointer ignores presses for 500 ms | e2e | Yes (D-41) |
| G-29 | Compromised-host robustness | On 162+ with the patch: a malformed attach or duplicate `SetSurfaceEmbed` kills the host renderer only, browser process survives | Chromium browser test | Yes on 162+ |
| G-30 | Engine identity | Packaged app with a zip whose hash differs from the lock file: build fails; app with `ENGINE='stock'` never sets `webviewTag` | packaging test | Yes |
| G-31 | Patch robustness | 10-minute fuzz of outline set/clear and touch-preset changes on hostile DOM (node removal mid-call, shadow roots, iframes): 0 browser-process crashes on the release build | e2e | Yes |
| G-32 | Untrusted text stays text | Page titles, URLs, console text and selection shown in Erfana UI with markup payloads: rendered as text, 0 script runs (S18) | e2e | Yes |


**Measured (A8): G-20 and G-21.** `e2e/browser-page-opened-provenance.e2e.ts` and `e2e/browser-webview-popups.e2e.ts` (025-AC-011 on `<webview>`), on stock Electron 44 (native view) and on the own build 46.0.0-beta.6-erfana.0 (`<webview>`), Linux x64 in Docker; the provenance spec prints one line per path. Controls on both: a typed load sends the `SameSite=Strict` cookie with `Sec-Fetch-Site: none`; the page's own top-level link sends no Strict cookie, `cross-site`. Results after owner decisions A8-Q1 … A8-Q3 (§ 4.9):

| Path | Native view | `<webview>` |
|---|---|---|
| `target="_blank"` link, `window.open(…, 'noopener')` | Tab adopts Chromium's `webContents`: no Strict cookie, `cross-site` – pass | Same – pass. The adopted tab is a native view inside the `<webview>` window |
| Opener-keeping `window.open` (popup window) | No Strict cookie, `cross-site` – pass | Same – pass |
| Context menu **Open link / Open image in new tab** | Fresh main load: **Strict cookie sent, `Sec-Fetch-Site: none`** | Same |
| G-21: page opens to a served folder or `file:` | Refused, 0 tabs | Refused, 0 tabs |
| G-21: context menu to a served folder or `file:` | Refused before any tab opens | Same |

G-20 passes for page opens on both engines; the context-menu row is the owner-accepted risk T13 (its test is marked `test.fail`). Before A8-Q2 the `<webview>` guest ran with `disablePopups: true` and a page opened nothing; the plan's T8.1 "deny + fresh tab" was tried as a mutation and turned the `_blank` and `noopener` rows into Strict cookie + `none`, which is why it was not built. G-21 passes on both engines.

Evidence rule (decision 18): every run records build tag + zip hash, OS and version, display mode, test commit, pass/fail per ID, and is committed under `docs/testing/engine-switch/<tag>/security/` (or linked from the release). A run on a beta or a probe app does not count.

---

## 7. Changes to spec 025 and `docs/security.md`

### 7.1 Spec 025 (`specs/spec-t4-025-built-in-browser/requirements/`)

| Item | Today (MEASURED, `02-requirements.md`) | Proposed change |
|---|---|---|
| 025-NFR-001 description | Guest literal lists `webviewTag: false`; nothing on the main window | Add bullets: (1) `webviewTag` is true only for the main-kind window and only on the own build; every other `webContents` refuses `will-attach-webview`. (2) Guests are created only through the attach gate (ticket, `about:blank`, overwritten prefs, session from main). (3) Erfana's window cannot call any guest method except the read-only allow-list; main uses private originals. (4) Guest events reach the host only as Erfana IPC text. (5) The main window has no sub-frames (`frame-src 'none'`). (6) Name the new CDP commands in the pinned allow-list |
| 025-NFR-001 measurement | Hostile-page suite on the Linux lane per PR | Add: the attack suite G-01–G-32 on every PR (Linux) and on every Electron bump (Linux, real binary); on all three OSes before the first release, and before any release with a semantic series change or a gate change (class rule, `02` § 0 Y3). A Chromium-only bump with an unchanged series needs the Linux run plus scripted G-rows on the VMs |
| 025-NFR-001 interim exception | In-page mark ends "when the tab moves to Surface Embed" | End condition: "when the outline patch is present"; the in-page mark stays as the fallback when it is not |
| 025-NFR-002 | "≤ 14 days after each Electron security release" where notes "list a backport or CVE" | Owner answer Q-4: "Every stable release of the Electron line Erfana ships starts a clock; a newer tag of the same line closes older clocks. An Erfana release bundling it ships within 7 calendar days on a weekly Thursday train, and within 2 days for a bug exploited in the wild. Severity is read from Chrome Extended Stable posts and Electron GHSA advisories, not from Electron notes. If 7 days will be missed, ship the stock-Electron fallback. Erfana never ships an Electron line past its end of life." Metric: days from upstream tag to Erfana release, every tag logged (changed 2026-12-20: Q-4 answered) |
| 025-FR-041 (Dependabot) | Dependabot PR is the owner's trigger | Replace the trigger with a release watcher on `releases.electronjs.org` for the shipped line (Dependabot cannot see the own build). Keep the Dependabot rule for stock fallback builds |
| New acceptance rows | – | One AC per stop row of § 6, or one AC "attack suite green on 3 OSes" that lists the IDs |
| 025-NFR-006 | Acceptance suite on 3 OSes | Add: "on the engine each OS ships" (per-OS default, D-14) |

ADR 0014 says it changes NFR-001 and NFR-002, but the spec text is unchanged (MEASURED – last spec change `7bd7be8b`, 2026-12-17). D-43: update in the same phase as the gate code.

### 7.2 `docs/security.md`

- Header: "Last updated October 2026 (Electron 44)" → the shipping line and the engine.
- New section **"Browser tab on Surface Embed"**: trust diagram (§ 3.3), gate layers, shadowing, event strip, no-sub-frame rule, keyboard guard, token-theft rule, accepted residuals (T8 on 160, T11).
- § Content Security Policy: add `frame-src 'none'` and explicit `object-src 'self'` with the "never `'none'`" warning.
- § Browser permissions and navigation: note that the default session's "video media only" rule now also protects against guest-granted activation.
- § Menu layer: mark the find layer and the menu layer as retired for the browser tab once the move ships (preview still uses them until it moves).
- § Select mark in the page: new end condition (outline patch present).
- § Electron Fuses / Build Configuration: own-build lock file, engine-identity constant, fallback rule.
- New § "Engine updates": the clock, the watcher, the nightly stock-46 lane, where runs are recorded. Link `docs/build/electron-security-log.md` (which also needs the new columns: line, upstream tag, own-build tag, Erfana release, days). (changed 2026-12-20: no fallback drill – PLAN § 5)

---

## 8. Dependencies

| Dependency | Why | Owner question |
|---|---|---|
| First shipping line – erfana-engine 46 (Chromium 160); 162+ from the 48 rebase | Decides when S14 (token filter, message validation) is needed | Q1 – answered D-01 (changed 2026-12-20) |
| No separate stock release; stock 46 only as the lock's `stock` entry | Fallback runs the native engine on a supported line through the code switch; GHSA-296p stays open until the first engine release (accepted, PLAN risk 1) | Q2 – answered D-02 (changed 2026-12-20) |
| Security clock | NFR-002 text | Q3 – answered Q-4 |
| Fallback form | Engine-identity design assumes native view on stock | Q6 – answered PLAN § 5 |
| Signing keys | Lock-file verification path: minisign 2.x with `-x` | Q9 – answered D-08 (changed 2026-12-20) |
| Page-opened tabs | G-20 pass bar and S8 design | Q11 – D-24 |
| Windows IME/key rows | A per-OS engine means the gate and identity check run per OS | Q12 – D-14 |
| Security sub-questions S-Q2 (pointer guard), S-Q3 (extra patches), S-Q4 (spec now), S-Q5 (fix 2 + guard) | Routine defaults D-41, D-42, D-43, D-44 | `research/security.md` § 7 |
| `BrowserSurface` seam and page-host design | S3, S6 sit on them | app-migration section |
| Lock file and packaging changes | S10, S11 | distribution and build-pipeline sections |

---

## 9. Risks and mitigations

| Risk | Effect | Mitigation | Tag |
|---|---|---|---|
| Electron adds a guest method or forwarder in a bump | New unguarded path | G-05 and the forwarder test fail the bump; runbook step to classify | INFERRED |
| Dockview remount and L11 fight | Pages close on tab switch, or L11 weakened to make it work | Measure first (S6); arm remounts; `visibility` hiding; on 162+ use the filter | MEASURED conflict, INFERRED fix |
| `before-input-event` does not fire for SE guests on 160 | L10 and the modal key drop do nothing | G-16 on 160 before relying on it; else a Chromium-side fix (PLAN E13) | INFERRED |
| Page-opened CSRF confirmed and no clean fix | Decision 11 must change or the risk is accepted | Owner call with measured data; prompt option (b) as fallback | INFERRED |
| Windows never security-tested | Unknown OS-specific gaps | S13 blocks release; Windows x64 machine run, not arm64 Parallels | MEASURED (gap) |
| Own build compromised on a build machine | Every user runs attacker code | Lock-file pins, clean-tree rule, one rebuild-compare (changed 2026-12-20: key encryption removed – D-08) | INFERRED |
| Extra patches (S14) break on rolls | Slower security updates | Keep them small; drop them if they block a security release (L11 still covers token theft) | INFERRED |
| Security clock missed (weekly train not kept) | Users on a known-vulnerable Chromium | Watcher opens an issue on each tag; an agent may publish an all-green release after 48 h without an owner answer (Q-3); stock fallback through the lock (changed 2026-12-20: Q-3, no drill) | INFERRED |
| Host XSS from untrusted Markdown via a sanitizer regression | Control of signed-in pages, not just Erfana | G-12 schema guard; shadowing limits the blast; S17 Trusted Types | INFERRED |
| Gate tests run only in xvfb/VMs | Real focus and input paths differ | Manual real-key rows on macOS and Windows; Linux `xdotool` | MEASURED (limits of earlier runs) |

---

## 10. Acceptance criteria (measurable)

| # | Criterion | Measure |
|---|---|---|
| AC-S1 | Every "Stop" test in § 6 passes on macOS arm64, Windows x64 and Linux x64 X11 (Wayland recorded), on the own build from a stable tag, OS sandbox on (changed 2026-12-20: Wayland record-only – D-13, PLAN RG-5) | Run record per OS committed; 0 failing stop rows |
| AC-S2 | The gate code and attack suite live in the Erfana repo and run on every PR touching `src/main/services/browser/**` or the engine lock file | CI job green; files under `src/` and `e2e/` |
| AC-S3 | 0 of 72 guest names callable from host script beyond the 17 read-only names and 6 property reads | G-05 + G-06 |
| AC-S4 | 0 of 34 `webViewEvents` and 0 extra forwarders reach the host outside the allow-list | G-09 |
| AC-S5 | 0 foreign-page pixels, keys or clicks through a stolen or forged token | G-10 |
| AC-S6 | 0 letters reach a page after Erfana takes focus by code or opens a modal, with real OS keys on all 3 OSes | G-16 |
| AC-S7 | Stock Electron never enables `webviewTag` | G-15, G-30 |
| AC-S8 | Packaged app refuses an engine zip whose hash differs from the committed lock file, and refuses a pre-release or beta outside dry runs | G-30; `prepare` job log |
| AC-S9 | Spec 025 (NFR-001, NFR-002, FR-041, new AC rows) and `docs/security.md` updated and merged before the first release on the new engine | Diff on `develop` |
| AC-S10 | Security clock: for every stable tag of the shipped line after first release, an Erfana release within 7 days (2 days for an exploited bug), logged (changed 2026-12-20: Q-4) | `electron-security-log.md` rows, 0 misses |
| AC-S11 | Release security audit: 0 high or critical findings (CVSS 4.0) | Audit report linked from the release |
| AC-S12 | G-20/G-21 measured on both engines and the owner's decision on decision 11 recorded | Run record + ADR 0014 amendment |

---

## 11. Open items

- **O1 (owner, Q11):** page-opened tabs and CSRF – test first (D-24), then choose (a) drop Strict cookies, (b) prompt, (c) accept.
- **O2:** closed – first shipping line erfana-engine 46; carry the 162+ token-filter / message-validation patch from the 48 rebase on (D-01, D-42). (changed 2026-12-20)
- **O3:** closed – NFR-002 clock: every stable tag, 7 days, weekly train, 2 days for exploited bugs (Q-4). (changed 2026-12-20)
- **O4:** closed – keep the 500 ms pointer guard (D-41). (changed 2026-12-20)
- **O5:** closed – update spec 025 and `docs/security.md` in the same phase as the gate code (D-43). (changed 2026-12-20)
- **O6 (measure):** does dockview's ancestor `display:none` or a group move re-attach the guest on 160? Decides L11 and remount arming.
- **O7 (design):** closed – § 4.10 run-time shadow-root self-test, fail-closed (§ 0 S-X1).
- **O8 (measure):** does the guest's `before-input-event` fire under Surface Embed input routing on 160 (L10, modal key drop)?
- **O9 (probe):** can `session.webRequest` rewrite `Sec-Fetch-Site` and strip Strict cookies on one request (O1 option a)?
- **O10 (measure):** host and guest in different OS processes on 160 (G-25); guest sandbox with the OS sandbox on, on Linux and Windows (never measured).
- **O11:** closed – per-OS default if Windows key/IME rows fail; the gate, identity check and suite then run per OS (D-14). (changed 2026-12-20: screen-reader rows dropped)
- **O12 (assess):** Trusted Types in the main window (S17) – worth the cost or not.
- **O13:** closed – keys as today; minisign 2.x with `-x` for the lock-file update step (D-08). (changed 2026-12-20)
