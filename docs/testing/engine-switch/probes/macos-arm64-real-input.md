# A0 – macOS arm64, real input (addendum, 2026-12-20)

> Copied from `probes/a0/results-macos-arm64-real-input.md` on the `test/a0-probes` branch of the `erfana-engine` repository. Paths such as `out/…` and `main.js` refer to that branch, not to this repository. Cross-OS summary: [README.md](README.md).

Same build and probe as [`results-macos-arm64.md`](macos-arm64.md). This run had the Accessibility permission for the calling app, turned on by the owner for this run only, so `osascript` (System Events) real keys could be sent. Raw logs: `out/darwin-arm64-ax/` (m3–m5, real click), `out/darwin-arm64-ax2/` (m3–m4, real click twice), `out/darwin-arm64-ax3/` (m3–m4, `A0_FOCUS=element`).

## Focus by a real click does not reach the guest

A System Events `click at` on the guest input, once or twice, left the guest without focus (`guestHasFocus` false, active `BODY`) in every run. So in `ax` and `ax2` all keys went to the host. The focus for the rows below comes from `webview.focus()` + `gi.focus()` (env `A0_FOCUS=element`, new in `main.js`). A real mouse click by a person was not measured.

## 3. K0 keys (20 keys; focus by element focus, guest hasFocus true)

| Method | `before-input-event` fires on | Keys landing in guest | Host DOM `keydown` |
|---|---|---|---|
| `osascript` real keys | guest 20/20 | 20/20 | 0 |
| host `sendInputEvent` | host 20/20 | 0/20 | 20 |
| guest CDP | neither 20/20 | 20/20 | 0 |

## 4. Fix 2 (`inert`, focus hand-back), 20 runs, real keys

| Check | Result |
|---|---|
| guest focused before | 20/20 |
| `inert` takes focus away from the guest | 20/20 |
| `x` reaches the guest while inert | 0/20 |
| `y` lands after `hostInput.focus()` | host 20/20, guest 0/20 |

## 5. `confirm('x')` return value (10 runs, run `ax`)

| Check | Result |
|---|---|
| returned within 500 ms | 0/10 |
| value after a real Return | `true` 10/10 |
| call to return | 5594–5642 ms (includes the probe's own wait) |

Result: macOS matches linux-x64 and windows-x64 on K0, fix 2 and `confirm`. Open: focus by a real OS click into the guest on macOS (System Events clicks did not focus it).
