# A0 early measurements – linux-x64

> Copied from `probes/a0/results-linux-x64.md` on the `test/a0-probes` branch of the `erfana-engine` repository. Paths such as `probes/a0/…`, `linux/…` and `out/…` refer to that branch, not to this repository. Cross-OS summary: [README.md](README.md).

Build: `v46.0.0-beta.6-erfana.0` linux-x64, the local build that is published on that release (`electron-v46.0.0-beta.6-linux-x64.zip`). `process.versions.electron` = `46.0.0-beta.6`, `process.versions.chrome` = `160.0.8195.45`. Full `process.versions` and BUILD-INFO (`electron_patched_commit` `eb7b8ecce542ce6563272a41b2eafef782620de8`, `series_repo_commit` `952ad9bf90b81739c9aeb004752d3ce1db57fc6f`) are in each `summary.json`.

Probe: `probes/a0/main.js` (plain Electron main process), `host.html` + `host.js` (host page, `webviewTag: true`, sandboxed), guest page served from `http://127.0.0.1:<port>`. Every `<webview>` takes the Surface Embed path: its shadow root holds `STYLE` + `EMBED`, and the `<embed>`'s `data-content-id` equals the guest's `_getSurfaceEmbedToken()` (20 of 20, measurement 1).

## Where it ran

| Run | Screen | Measurements | Raw logs |
|---|---|---|---|
| xvfb | Docker (`linux/Dockerfile`, Ubuntu 24.04) on Fedora 45: Xvfb 1600x1000 + openbox, `--ozone-platform=x11`, xdotool 3.20160805.1 for real X input | 1–5 | `out/linux-x64-xvfb/` |
| real screen | Fedora 45 GNOME Wayland session on this machine, `--ozone-platform=wayland` | 1–3 | `out/linux-x64-real-wayland/` (+ `m3-repeat2/`, `m3-repeat3/`) |

The real-screen run has no xdotool (not installed on the host), so measurement 3's xdotool row, measurement 4 and measurement 5 ran under xvfb only. The real-screen logs say `not supported on linux` for the xdotool row; the true reason is that xdotool is missing.

How to run: `linux/run.sh <unpacked Electron dir> <BUILD-INFO json> <out dir> [--m=1,2,3,4,5]`.

## 1. O-3 shadow root timing (20 runs each screen)

| Moment | `<embed>` in `webview.shadowRoot` | `data-content-id` set | xvfb | real screen |
|---|---|---|---|---|
| right after `createElement('webview')` | yes | no | 20/20 embed, 0/20 id | 20/20 embed, 0/20 id |
| right after `appendChild` | yes | no | 20/20 embed, 0/20 id | 20/20 embed, 0/20 id |
| host `did-start-loading` (DOM event) | yes | yes | 20/20, 20/20 | 20/20, 20/20 |
| main `did-attach-webview` (host read by `executeJavaScript` right after the event) | yes | yes, equals the guest's token | 20/20, 20/20 | 20/20, 20/20 |

- The `<embed>` is there synchronously at creation, before the element is in the DOM. Only its `data-content-id` comes later, in the first shadow-root mutation after `appendChild`.
- Time from `appendChild` to `data-content-id`: median 1.1 ms, max 6.7 ms (xvfb); median 1.1 ms, max 1.5 ms (real screen).
- Time from `data-content-id` to `did-start-loading`: median 1.2 ms, max 10.2 ms (xvfb); median 1.1 ms, max 2.6 ms (real screen).
- Order seen in every run: `createElement` → `appendChild` → `shadow-mutation` (id set) → `did-start-loading` → `did-attach` → main `did-attach-webview` → `dom-ready`.

Raw: `m1.jsonl` (full timeline per run).

## 2. O-2/P-1 attach count and guest state (20 runs per action, each screen)

Per run: a new webview, text `typed-<n>` typed into the guest input (`webContents.insertText`), a random mark set in the guest, a counter ticking every 100 ms. Pass = 0 `did-attach-webview` during the action, the same guest webContents id, and mark, text and counter all kept.

| Action | `did-attach-webview` per action | Same guest | Guest state kept | Pass (xvfb) | Pass (real screen) |
|---|---|---|---|---|---|
| (a) ancestor `display:none` 500 ms, then back | 0 (20/20) | 20/20 | 20/20 | 20/20 | 20/20 |
| (b) ancestor `visibility:hidden` 500 ms, then back | 0 (20/20) | 20/20 | 20/20 | 20/20 | 20/20 |
| (c) `appendChild` to another parent (dockview group move) | 1 (20/20) | 0/20 | 0/20 | 0/20 | 0/20 |
| (d) `remove()`, 300 ms, re-add to the same parent | 1 (20/20) | 0/20 | 0/20 | 0/20 | 0/20 |

For (c) and (d) the old guest webContents is destroyed in 20/20 runs and a new guest loads the page from scratch: input empty, mark `null`, counter restarted. The numbers are the same on both screens.

Raw: `m2.jsonl` (state before and after, guest ids, per run).

## 3. K0 keys (20 keys `a`–`t` per method)

Focus first: xvfb uses a real xdotool click on the guest input; the real screen uses `webview.focus()` + `gi.focus()`. Each row's log shows guest `document.hasFocus()` = true and `activeElement` = the input before the keys.

| Method | `before-input-event` fires on | Text lands in guest input | Host DOM `keydown` | xvfb | real screen |
|---|---|---|---|---|---|
| xdotool (real X input) | guest only (20/20) | 20/20 | 0 | measured | not run (no xdotool) |
| host `webContents.sendInputEvent` | host only (20/20) | 0/20 | 20 | measured | same result, 3 of 3 runs |
| guest CDP `Input.dispatchKeyEvent` | neither (20/20) | 20/20 | 0 | measured | 20/20 in 2 of 3 runs; 0/20 in 1 run |

- Real keys go straight to the guest's webContents: the host's `before-input-event` does not see them.
- Host `sendInputEvent` keys stay in the host page: they never reach the focused guest.
- Guest CDP keys skip `before-input-event` on both sides.
- In the first real-screen run (after measurements 1 and 2 in the same app), the 20 CDP keys did not land: guest `hasFocus` was true, `sendCommand` raised no error, and there were 0 guest `keydown`s. The 2 repeats (`m3-repeat2`, `m3-repeat3`, measurement 3 alone) landed 20/20. Cause not found.

Raw: `m3.jsonl`.

## 4. Fix 2: `inert` and focus hand-back (20 runs, xvfb)

Per run: real click into the guest input → `inert` on the webview's ancestor (`#A`) → xdotool key `x` → host `hostInput.focus()` → xdotool key `y` → `inert` off.

| Check | Result |
|---|---|
| Guest input had focus before `inert` (guest `hasFocus` true, `activeElement` = input) | 20/20 |
| Setting `inert` takes focus from the guest (guest `hasFocus` false; host `activeElement` `WEBVIEW` → `BODY`) | 20/20 |
| Real key `x` reaches the guest while `inert` | 0/20; the host page gets the `keydown` instead (20/20; host `activeElement` is `BODY`) |
| After `hostInput.focus()`: host `activeElement` = `hostInput`, guest `hasFocus` false | 20/20 (guest `activeElement` stays `gi`, but its document has no focus) |
| Real key `y` after host focus lands in | host input 20/20, guest 0/20 |

Raw: `m4.jsonl`.

## 5. `confirm('x')` from the guest (10 runs, xvfb)

| Check | Result |
|---|---|
| Returned within 500 ms | 0/10 |
| Dialog visible in the screenshot 500 ms after the call | 10/10: a native window over the host window, text `x`, buttons `Ok` and `Cancel` (`m5-run*.png`) |
| Returned without user action within 5 s | 0/10: it waited until the probe pressed Return (xdotool) |
| Return value after Return | `true` 10/10 |
| Time from call to return | 5072–5095 ms; this is the probe's own wait (500 ms + screenshot + 4.5 s) before it pressed Return, not a timeout in Electron |

Raw: `m5.jsonl`, `m5-run0.png` … `m5-run9.png`.
