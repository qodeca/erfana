# A0 early measurements – macOS arm64

> Copied from `probes/a0/results-macos-arm64.md` on the `test/a0-probes` branch of the `erfana-engine` repository. Paths such as `probes/a0/…`, `macos/…` and `out/…` refer to that branch, not to this repository. The rows marked "not measured – needs Accessibility permission" were measured later: [macos-arm64-real-input.md](macos-arm64-real-input.md). Cross-OS summary: [README.md](README.md).

Build: `v46.0.0-beta.6-erfana.0` darwin-arm64, the local build that is published on that release (`electron-v46.0.0-beta.6-darwin-arm64.zip`). `process.versions.electron` = `46.0.0-beta.6`, `process.versions.chrome` = `160.0.8195.45`. Full `process.versions` and BUILD-INFO (`electron_patched_commit` `522d5ffd934a4718db2e790f2d023bc41d991033`, `series_repo_commit` `f150360ba9c3e814062c1a750835fa9b74b28eb8`) are in each `summary.json`.

Probe: the same `probes/a0/main.js`, `host.html`, `host.js` as the Linux run, plus a `darwin` entry in its `PLATFORM` table. Every `<webview>` takes the Surface Embed path: its shadow root holds `STYLE` + `EMBED`, and the `<embed>`'s `data-content-id` equals the guest's `_getSurfaceEmbedToken()` (20 of 20, measurement 1).

## Where it ran

| Run | Screen | Measurements | Raw logs |
|---|---|---|---|
| real screen | macOS 27.2 (build 26B123), Apple Silicon, logged-in desktop, 3840x2160 display; the probe window on the screen next to other apps; run under `caffeinate -dimsu` | 1–3, 5 (4 not measured) | `out/darwin-arm64/` (+ `m3-repeat2/`, `m3-repeat3/`, `m5/`) |

Real key and click input on macOS goes through `osascript` System Events, which needs the Accessibility permission for the process that starts the probe. `AXIsProcessTrusted()` (asked without a prompt) returned `false`, so the probe sent no System Events input at all and no setting was changed. Rows that need real input say "not measured – needs Accessibility permission". Screenshots (`screencapture -x -R <window rect>`) and the window list (`CGWindowListCopyWindowInfo`) worked.

How to run: `macos/run.sh <Electron.app> <BUILD-INFO json> <out dir> [--m=1,2,3,4,5]`.

## 1. O-3 shadow root timing (20 runs)

| Moment | `<embed>` in `webview.shadowRoot` | `data-content-id` set | real screen |
|---|---|---|---|
| right after `createElement('webview')` | yes | no | 20/20 embed, 0/20 id |
| right after `appendChild` | yes | no | 20/20 embed, 0/20 id |
| host `did-start-loading` (DOM event) | yes | yes | 20/20, 20/20 |
| main `did-attach-webview` (host read by `executeJavaScript` right after the event) | yes | yes, equals the guest's token | 20/20, 20/20 |

- The `<embed>` is there synchronously at creation; its `data-content-id` is set in the first shadow-root mutation after `appendChild`.
- Time from `appendChild` to `data-content-id`: median 1.8 ms, max 2.2 ms.
- Time from `data-content-id` to `did-start-loading`: median 1.9 ms, max 2.3 ms.
- Order seen in every run: `createElement` → `appendChild` → `shadow-mutation` (id set) → `did-start-loading` → `did-attach` → main `did-attach-webview` → `dom-ready`.

Raw: `m1.jsonl`.

## 2. O-2/P-1 attach count and guest state (20 runs per action)

Per run: a new webview, text `typed-<n>` typed into the guest input (`webContents.insertText`), a random mark set in the guest, a counter ticking every 100 ms. Pass = 0 `did-attach-webview` during the action, the same guest webContents id, and mark, text and counter all kept. Focus before typing: `webview.focus()` + `gi.focus()` (no real click, see above).

| Action | `did-attach-webview` per action | Same guest | Guest state kept | Pass |
|---|---|---|---|---|
| (a) ancestor `display:none` 500 ms, then back | 0 (20/20) | 20/20 | 20/20 | 20/20 |
| (b) ancestor `visibility:hidden` 500 ms, then back | 0 (20/20) | 20/20 | 20/20 | 20/20 |
| (c) `appendChild` to another parent (dockview group move) | 1 (20/20) | 0/20 | 0/20 | 0/20 |
| (d) `remove()`, 300 ms, re-add to the same parent | 1 (20/20) | 0/20 | 0/20 | 0/20 |

For (c) and (d) the old guest webContents is destroyed in 20/20 runs and a new guest loads the page from scratch: input empty, mark `null`, counter restarted. Same numbers as linux-x64.

Raw: `m2.jsonl`.

## 3. K0 keys (20 keys `a`–`t` per method, 3 runs)

Focus first: `webview.focus()` + `gi.focus()`. Each row's log shows guest `document.hasFocus()` = true and `activeElement` = the input before the keys.

| Method | `before-input-event` fires on | Text lands in guest input | Host DOM `keydown` | real screen |
|---|---|---|---|---|
| osascript System Events (real input) | – | – | – | not measured – needs Accessibility permission (3 of 3 runs) |
| host `webContents.sendInputEvent` | host only (20/20) | 0/20 | 20 | same result, 3 of 3 runs |
| guest CDP `Input.dispatchKeyEvent` | neither (20/20) | 20/20 | 0 | same result, 3 of 3 runs |

- Host `sendInputEvent` keys stay in the host page: they never reach the focused guest.
- Guest CDP keys skip `before-input-event` on both sides and land 20/20 in all 3 runs (the Linux real-screen run had one 0/20 run; not seen here).
- Which webContents real keys reach on macOS is not measured.

Raw: `m3.jsonl`, `m3-repeat2/m3.jsonl`, `m3-repeat3/m3.jsonl`.

## 4. Fix 2: `inert` and focus hand-back

Not measured – needs Accessibility permission. The measurement needs a real click into the guest and real keys `x` and `y`; the summary records `{"err":"not measured – needs Accessibility permission"}`.

## 5. `confirm('x')` from the guest (10 runs)

Without real key input the dialog cannot be answered, so after 5 s the probe removes the `<webview>` (destroys the guest) and records what that does.

| Check | Result |
|---|---|
| Returned within 500 ms | 0/10 |
| Dialog visible 500 ms after the call | 10/10: a native panel over the host window, text `x`, buttons `Cancel` and `OK` (`m5/m5-run*.png`); the window list shows one extra untitled `Electron` window 410x246 at 485,293 (10/10) |
| Returned without user action within 5 s | 0/10 |
| Return value after Return | not measured – needs Accessibility permission |
| After the `<webview>` is removed (guest destroyed 10/10) | `confirm` never returned (0/10); the dialog window is still listed (10/10) and still visible in the screenshot (`m5/m5-run*-after-remove.png`); the host page still answers `executeJavaScript` (10/10) |

- The window list showed exactly one dialog window at every check in runs 0–9. Whether runs 1–9 each opened a new dialog or the run-0 dialog stayed on screen cannot be told from these logs.
- After the probe app exited, no `Electron` window was left in the window list.

Raw: `m5/m5.jsonl`, `m5/m5-run0.png` … `m5/m5-run9-after-remove.png`.
