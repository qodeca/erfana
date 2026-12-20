# A0 early measurements – windows-x64

> Copied from `probes/a0/results-windows-x64.md` on the `test/a0-probes` branch of the `erfana-engine` repository. Paths such as `probes/a0/…`, `win/…` and `out/…` refer to that branch, not to this repository. Cross-OS summary: [README.md](README.md).

Build: `v46.0.0-beta.6-erfana.0` win32-x64, the local build that is published on that release (`electron-v46.0.0-beta.6-win32-x64.zip`). `process.versions.electron` = `46.0.0-beta.6`, `process.versions.chrome` = `160.0.8195.45`. Full `process.versions` and BUILD-INFO (`electron_patched_commit` `3fc7600357b1555c6544991fc418b23c30d1bee3`, `series_repo_commit` `952ad9bf90b81739c9aeb004752d3ce1db57fc6f`) are in `summary.json`. The series commit is the same as on linux-x64; the patched Electron commit differs because each machine applies the series itself.

Probe: the same `probes/a0/main.js`, `host.html` and `host.js`, plus a `win32` entry in its `PLATFORM` table. Every `<webview>` takes the Surface Embed path: its shadow root holds `STYLE` + `EMBED`, and the `<embed>`'s `data-content-id` equals the guest's `_getSurfaceEmbedToken()` (20 of 20, measurement 1).

## Where it ran

| Run | Screen | Measurements | Raw logs |
|---|---|---|---|
| real screen | Windows 11 Enterprise (build 26200), interactive desktop of a Remote Desktop session, 1636x1375 at 100 % scale; real input through `SendInput` (`win/a0-input.ps1`, no admin) | 1–5 | `out/win32-x64/` |

- The `win32` platform entry starts `win/a0-input.ps1` once per run. That PowerShell helper sends real keys and clicks with `SendInput`, takes the screenshot and lists the probe's own windows.
- Before every key and click, the helper checks that the foreground window belongs to the probe's main process. If it does not, the helper sends nothing and returns an error. No run hit this error.
- Clicks use `screen.dipToScreenPoint`, because `SendInput` needs physical pixels.
- The screenshot holds only the probe window's visible frame (DWM frame bounds). A native dialog over the window is inside that frame. The window list holds only the probe process's visible top-level windows.
- In the logs the method name `xdotool` stays as the key of measurement 3's real-input row. On Windows that row is `SendInput`. The summary field `xdotool` is empty on Windows.

How to run (from `probes/a0`, on an unlocked desktop, without touching the mouse or keyboard for about 5 minutes): `<unpacked Electron dir>\electron.exe . --out=out/win32-x64 --screen=real --build-info=<BUILD-INFO json> [--m=1,2,3,4,5]`.

## 1. O-3 shadow root timing (20 runs)

| Moment | `<embed>` in `webview.shadowRoot` | `data-content-id` set | real screen |
|---|---|---|---|
| right after `createElement('webview')` | yes | no | 20/20 embed, 0/20 id |
| right after `appendChild` | yes | no | 20/20 embed, 0/20 id |
| host `did-start-loading` (DOM event) | yes | yes | 20/20, 20/20 |
| main `did-attach-webview` (host read by `executeJavaScript` right after the event) | yes | yes, equals the guest's token | 20/20, 20/20 |

- The result is the same as on linux-x64. The `<embed>` is there at creation, and its `data-content-id` comes in the first shadow-root mutation after `appendChild`.
- Time from `appendChild` to `data-content-id`: median 1.8 ms, max 2.1 ms.
- Time from `data-content-id` to `did-start-loading`: median 2.2 ms, max 2.7 ms.
- Order seen in every run: `createElement` → `appendChild` → `shadow-mutation` (id set) → `did-start-loading` → `did-attach` → main `did-attach-webview` → `dom-ready`.

Raw: `m1.jsonl`.

## 2. O-2/P-1 attach count and guest state (20 runs per action)

Before each action: a real click on the guest input, then `typed-<n>` typed with `webContents.insertText`. Pass = 0 `did-attach-webview` during the action, the same guest webContents id, and mark, text and counter all kept.

| Action | `did-attach-webview` per action | Same guest | Guest state kept | Pass (real screen) |
|---|---|---|---|---|
| (a) ancestor `display:none` 500 ms, then back | 0 (20/20) | 20/20 | 20/20 | 20/20 |
| (b) ancestor `visibility:hidden` 500 ms, then back | 0 (20/20) | 20/20 | 20/20 | 20/20 |
| (c) `appendChild` to another parent (dockview group move) | 1 (20/20) | 0/20 | 0/20 | 0/20 |
| (d) `remove()`, 300 ms, re-add to the same parent | 1 (20/20) | 0/20 | 0/20 | 0/20 |

For (c) and (d) the old guest webContents is destroyed in 20/20 runs, and a new guest loads the page from scratch: the input is empty, the mark is `null` and the counter restarts. This is the same as on linux-x64.

Raw: `m2.jsonl`.

## 3. K0 keys (20 keys `a`–`t` per method)

Focus first: a real `SendInput` click on the guest input. Each row's log shows guest `document.hasFocus()` = true and `activeElement` = the input before the keys.

| Method | `before-input-event` fires on | Text lands in guest input | Host DOM `keydown` | real screen |
|---|---|---|---|---|
| `SendInput` (real Windows input, 40 ms between keys) | guest only (20/20) | 20/20 | 0 | measured |
| host `webContents.sendInputEvent` | host only (20/20) | 0/20 | 20 | measured |
| guest CDP `Input.dispatchKeyEvent` | neither (20/20) | 20/20 | 0 | measured |

- The result is the same as linux-x64 xvfb. Real keys go straight to the guest's webContents, and the host's `before-input-event` does not see them.
- The CDP keys landed 20/20 in this run, and in an earlier trial run of measurement 3 alone. The 0/20 CDP result from the Linux real-screen run did not occur on Windows.

Raw: `m3.jsonl`.

## 4. Fix 2: `inert` and focus hand-back (20 runs)

Per run: a real click into the guest input → `inert` on the webview's ancestor (`#A`) → `SendInput` key `x` → host `hostInput.focus()` → `SendInput` key `y` → `inert` off.

| Check | Result |
|---|---|
| Guest input had focus before `inert` (guest `hasFocus` true, `activeElement` = input) | 20/20 |
| Setting `inert` takes focus from the guest (guest `hasFocus` false; host `activeElement` `WEBVIEW` → `BODY`) | 20/20 |
| Real key `x` reaches the guest while `inert` | 0/20; the host page gets the `keydown` instead (20/20; host `activeElement` is `BODY`) |
| After `hostInput.focus()`: host `activeElement` = `hostInput`, guest `hasFocus` false | 20/20 (guest `activeElement` stays `gi`, but its document has no focus) |
| Real key `y` after host focus lands in | host input 20/20, guest 0/20 |

The result is the same as linux-x64 xvfb.

Raw: `m4.jsonl`.

## 5. `confirm('x')` from the guest (10 runs)

| Check | Result |
|---|---|
| Returned within 500 ms | 0/10 |
| Dialog visible 500 ms after the call | 10/10: a native dialog over the host window (window class `#32770`, title `a0-probes`, 366x125, owned by the probe process), text `x`, buttons `OK` and `Cancel` (`m5-run*.png`) |
| Returned without user action within 5 s | 0/10: it waited until the probe pressed Return (`SendInput`) |
| Return value after Return | `true` 10/10 |
| Time from call to return | 5068–5096 ms; this is the probe's own wait (500 ms + screenshot + 4.5 s) before it pressed Return, not a timeout in Electron |

Raw: `m5.jsonl`, `m5-run0.png` … `m5-run9.png`.
