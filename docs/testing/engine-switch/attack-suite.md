# Attack suite register (G-01 to G-32)

Where each attack row of [engine plan 04 § 6](../../engine/plan/04-security.md#6-required-attack-tests-and-pass-bars) lives in the repo, and what is still missing (engine plan S6). The pass bars are in § 6; this page only maps them to files.

**How to read the engine column.** *Own* – the test needs the `<webview>` page host, so it runs only on Erfana's own engine (`ERFANA_ENGINE=own`, the advisory [own-engine lane](../../ci.md#linux-e2e-on-our-own-engine-e2e-linux-engineyml)). There it must not skip: `needWebviewEngine` fails the test when the page host is not `webview`. On stock Electron it skips. *Both* – it runs on stock Electron and on the own engine. *Unit* – Vitest, every engine.

**Runs on every engine bump** (PLAN S6, `02` § 0 Y3): the e2e forms of G-01, G-06, G-09 and G-10. They sit in `e2e/browser-webview-lifetime.e2e.ts` and `e2e/browser-webview-shield.e2e.ts`. The own-engine lane runs them on every non-docs pull request to `develop`, nightly, and on a push to `develop` that changes `electron-engine.lock.json`.

| ID | Row | Where | Engine | Status |
|---|---|---|---|---|
| G-01 | Gate output | `src/main/services/browser/webview/attachGuard.test.ts` (literal written by name, 13 hostile attributes refused); e2e form: `browser-webview-lifetime.e2e.ts` "G-01" (preferences read back on the real binary, project session, no ticket in history, 4 hostile attributes refused by name with a live ticket) | Unit + own | Present |
| G-02 | Tickets | `attachTickets.test.ts` (missing, forged, reused, expired, other window, pre-reload); `browser-webview-lifetime.e2e.ts` "G-02, G-04" (none, forged, spent, pre-reload) | Unit + own | Present. The expired and other-window cases are unit only |
| G-03 | `src` | `attachGuard.test.ts` "G-03" (7 values) | Unit | Present |
| G-04 | Unarmed guest | `attachGuard.test.ts`; `browser-webview-lifetime.e2e.ts` "G-02, G-04" | Unit + own | Present. "0 network requests from it" is not counted |
| G-05 | Shadow list complete | `browser-webview-shield.e2e.ts` "G-05, G-06"; `attachGuard.test.ts` (shield); `scripts/check-guest-view-choke.mjs` + its test on every engine update | Unit + own | Present (as built: one choke point, [04 § 4.4](../../engine/plan/04-security.md#44-shadowed-guest-methods)) |
| G-06 | Host calls every name | `browser-webview-shield.e2e.ts` "G-05, G-06" | Own | Present |
| G-07 | Early-call race | `browser-webview-shield.e2e.ts` "G-07" | Own | Present |
| G-08 | Main path, no gap | `browser-webview-shield.e2e.ts` "G-08" | Own | Present |
| G-09 | Forwarded events | `attachGuard.test.ts` "G-09" (3 tests); `browser-webview-shield.e2e.ts` "G-09" (2 tests) | Unit + own | Present. "Fullscreen still works" waits for A9 (fix 6) |
| G-10 | Token hijack | `attachGuard.test.ts` "G-10, G-11"; `browser-webview-lifetime.e2e.ts` "G-10" (own-window token, forged token, armed remount) | Unit + own | **Partial**: another window's token is not tested (the harness opens one window) |
| G-11 | Remount | `browser-webview-host.e2e.ts` (tab switch, group move, split, maximise, hidden panel); `attachGuard.test.ts` "G-10, G-11" | Unit + own | Present |
| G-12 | No sub-frames | S2, PR #621 (`feature/s2-hardening`): `mainWindowHardening.test.ts`, `previewPipeline.test.ts`, `e2e/main-window-hardening.e2e.ts` | Unit + both | In PR #621, not on this branch. Known gap #614: a scripted `srcdoc` frame still loads (`test.fail`) |
| G-13 | Other windows | `browser-webview-lifetime.e2e.ts` "G-13"; unit in PR #621 (`mainWindowHardening.test.ts`, app-wide refusal) | Unit + own | Present |
| G-14 | Main window prefs | S2, PR #621: `mainWindowHardening.test.ts`, `e2e/main-window-hardening.e2e.ts` | Unit + both | In PR #621 |
| G-15 | Stock fallback | `src/main/services/browser/surface/engineSelector.test.ts` "G-15" (2 tests) | Unit | **Partial**: the packaged smoke on a stock build needs the packaging steps (PLAN S3, S7) |
| G-16 | Keys after code focus | `browser-webview-keys.e2e.ts` "G-16" (real `xdotool` keys: address bar, find row, address-bar Enter hand-back; K9 dialog) and "L10" (keys sent straight into the page, which only the main-side guard stops) | Own + manual | Present: `xdotool` on Linux, `SendInput` on Windows; macOS is manual |
| G-17 | Page cannot pull focus | `browser-webview-keys.e2e.ts` "G-17" (page `focus()` every 40 ms for 10 s while typing in the address bar) | Own | Present on Linux |
| G-18 | Fullscreen | – | Own + manual | **Missing**: PLAN A9 (fix 6) |
| G-19 | Host reload / crash | `attachGuard.test.ts` "G-19"; `browser-webview-lifetime.e2e.ts` "G-19" (3 tests) | Unit + own | Present |
| G-20 | SameSite on page-opened tabs | `browser-page-opened-provenance.e2e.ts` "G-20 page opens" (`_blank` link, `window.open` noopener, popup window) and "G-20 context menu" (Open link / Open image in new tab), with a typed-load and a same-tab-link control; `browser-webview-popups.e2e.ts` (025-AC-011 on `<webview>`) | Both | **Present**. Page opens: no `SameSite=Strict` cookie, `Sec-Fetch-Site: cross-site` on both engines. Context menu: Strict cookie and `none` on both engines – owner-accepted risk T13 (A8-Q1), test marked `test.fail` |
| G-21 | Local-file provenance | `browser-page-opened-provenance.e2e.ts` "G-21" (page opens and the context menu to a served folder and a `file:` address, each followed by a web open that must arrive); `BrowserTabService.extras.test.ts` "025-FR-005 … (A8-Q3)"; `browser-local-files.e2e.ts` "hostile local folder" | Unit + both | **Present**: every path refused on both engines; the context menu refuses before any tab opens (A8-Q3) |
| G-22 | Hostile-page suite | `browser-tab-isolation`, `browser-hostile-pages`, `browser-hostile-terminal`, `browser-local-files`, `browser-origin-spoofing`, `browser-popups-dialogs` (`.e2e.ts`); CI job `Browser isolation` | Stock (native view) | **Partial**: these drive tabs through the native view; on the own lane they still run the native view, not `<webview>` |
| G-23 | Debugger teardown | `browser-attack-rows.e2e.ts` "G-23" (50 close cycles with the CDP session attached) | Both, native view | **Partial**: the `<webview>` path waits for the own engine's per-OS default |
| G-24 | CDP pinning | `src/main/services/browser/cdp/cdpAllowList.test.ts` "G-24" (34 tests); `cdpOutlineSupport.test.ts` (`-32601` detection); `browser-outline-support.e2e.ts` (the engine's real answer); the Select mode client (PLAN A6): `pickEngineOutline.test.ts`, `pickSelectedMarks.test.ts`, `pickHighlight.engine.test.ts`, `BrowserTabPick.engineOutline.test.ts` (pinned set, hide around captures, clear at the end, fallback), `browser-select-outline-engine.e2e.ts` (drawn by Chromium, nothing in the page, hidden in the capture; native view and `<webview>`) | Unit + both | Present |
| G-25 | Session pinning | `browser-webview-lifetime.e2e.ts` "G-01" (guest in a project session and in its own OS process) and "G-25" (a cookie a page sets in project A is in A's session only; after a switch, project B's page runs in another profile with none of it; Erfana's own session never has it); `browser-hostile-pages.e2e.ts` and `browser-tab-persistence.e2e.ts` (the same on the native view) | Own + stock | Present |
| G-26 | Fuses and integrity | – | Packaging | **Missing**: PLAN S7 and the packaging tests |
| G-27 | Drag types | `browser-webview-defects.e2e.ts` "G-27 tree drag" (a project-tree drag let go over a page ends in Erfana; the page gets no press and does not navigate) | Own | **Partial**: the stuck drag is fixed (A10, `strayRelease.ts`); the record of what types a page sees is PLAN A9 |
| G-28 | Pointer guard | – | Own | **Missing**: PLAN A7 |
| G-29 | Compromised-host robustness | – | Chromium browser test | **Missing**: 162+ patch (04 S14, with the 48 rebase) |
| G-30 | Engine identity | – | Packaging | **Missing**: PLAN S3 packaging checks |
| G-31 | Patch robustness | – | Own, release build | **Missing**: a 10-minute fuzz of the outline commands on the own release build; needs the engine to write and run |
| G-32 | Untrusted text stays text | `browser-attack-rows.e2e.ts` "G-32" (a markup page title in the editor tab; a markup URL in the address bar) | Both, native view | **Partial**: console text and a selection with markup are not written. No view in Erfana's window shows page console text (it goes to the capture file, under 025-AC-036's untrusted block); a selection with markup needs the Select-mode fixtures and belongs with PLAN A6. The `<webview>` path waits for the own engine's per-OS default |

Evidence for a release still comes from a recorded run on the own build (04 § 6 evidence rule), committed under `docs/testing/engine-switch/<tag>/security/`.
