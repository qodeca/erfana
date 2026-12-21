# A0 early measurements – results

Results of task A0 of the [engine switch plan](../../../engine/PLAN.md): how a Surface Embed `<webview>` behaves on Erfana's own Electron build before any page-host or key-routing code is written. The decisions these numbers force are in [a0-design-notes.md](../../../engine/a0-design-notes.md).

All runs used `v46.0.0-beta.6-erfana.0` (Electron `46.0.0-beta.6`, Chromium `160.0.8195.45`). Each file holds its OS's exact build commits; the macOS build was made from a different series commit than the Linux and Windows builds.

## Files

| File | What it holds |
|---|---|
| [linux-x64.md](linux-x64.md) | Plain-Electron probe on Linux: Xvfb in Docker (measurements 1–5) and a real GNOME Wayland screen (1–3) |
| [windows-x64.md](windows-x64.md) | Plain-Electron probe on Windows 11, real `SendInput` input (measurements 1–5) |
| [macos-arm64.md](macos-arm64.md) | Plain-Electron probe on macOS without the Accessibility permission (measurements 1–3, 5) |
| [macos-arm64-real-input.md](macos-arm64-real-input.md) | macOS addendum with real `osascript` keys: K0, fix 2, `confirm()` return value |
| [p1-erfana-macos-arm64.md](p1-erfana-macos-arm64.md) | P-1 inside Erfana (spike branch) on macOS: tab switch, group move, split, maximise, hide panel |
| [a4-macos-arm64-keys.md](a4-macos-arm64-keys.md) | A4 inside Erfana on macOS (own engine, Tart VM, real `CGEvent` keys): G-16, G-17, K9, L10, the T4.2 K0 re-probe, and the mutations that prove each test |
| [a7-macos-arm64-overlays.md](a7-macos-arm64-overlays.md) | A7 inside Erfana on macOS (own engine, Tart VM, real `CGEvent` clicks and keys): stacking, G-28, page click closes a menu, sash drag, and the mutations that prove each test |
| [a10-macos-arm64-defects.md](a10-macos-arm64-defects.md) | A10 inside Erfana on macOS (own engine, Tart VM, real `CGEvent` clicks, drags and keys): touch, right-click menu, tab drag, G-27 tree drag, `alert`/`confirm` as a sheet, and the mutations of the two fixes |
| [a10-windows-x64-defects.md](a10-windows-x64-defects.md) | A10 inside Erfana on Windows (own engine, Hyper-V VM, real `SendInput` clicks, drags and keys): touch, right-click menu, tab drag, G-27 tree drag, `alert`/`confirm` as an owned window, and the stray-release mutation |

## Cross-OS summary

Each cell cites the table it comes from; "–" means not run on that OS.

| Question | Linux x64 | Windows x64 | macOS arm64 |
|---|---|---|---|
| **O-3** `<embed>` in the shadow root at `createElement`; `data-content-id` set after `appendChild`, before `did-start-loading` (§ 1) | 20/20 on both screens | 20/20 | 20/20 |
| O-3 `appendChild` → `data-content-id`, median / max (§ 1) | 1.1 / 6.7 ms (xvfb); 1.1 / 1.5 ms (Wayland) | 1.8 / 2.1 ms | 1.8 / 2.2 ms |
| **O-2** ancestor `display:none` or `visibility:hidden`, then back: attaches, guest and state kept (§ 2 a, b) | 0 attaches, kept 20/20 | 0 attaches, kept 20/20 | 0 attaches, kept 20/20 |
| O-2 `<webview>` moved to another parent, or removed and re-added (§ 2 c, d) | 1 attach; guest destroyed and reloaded 20/20 | same, 20/20 | same, 20/20 |
| **P-1** in Erfana: tab switch, group move, split, maximise, hide panel ([p1](p1-erfana-macos-arm64.md)) | – | – | 0 attaches, state kept, 50/50 |
| **K0** real OS keys: `before-input-event` fires on (§ 3) | guest only 20/20 (xdotool, xvfb); not run on Wayland | guest only 20/20 (`SendInput`) | guest only 20/20 (`osascript`, [real input](macos-arm64-real-input.md)) |
| K0 host `webContents.sendInputEvent` (§ 3) | host only; 0/20 reach the guest | host only; 0/20 | host only; 0/20 |
| K0 guest CDP `Input.dispatchKeyEvent` (§ 3) | skips both hooks; lands 20/20 on xvfb, and in 2 of 3 Wayland runs (0/20 in 1) | skips both hooks; lands 20/20 | skips both hooks; lands 20/20 in 3 of 3 runs |
| **Fix 2** `inert` takes focus from the guest, blocks real keys, hands focus back to the host (§ 4) | 20/20 (xvfb) | 20/20 | 20/20 ([real input](macos-arm64-real-input.md)) |
| **`confirm()`** from the guest (§ 5) | native dialog, blocks until answered, `true` after Return, 10/10 (xvfb) | native dialog `#32770`, blocks, `true` 10/10 | native panel, blocks, `true` 10/10 ([real input](macos-arm64-real-input.md)); if the guest is removed, the dialog stays and `confirm` never returns (10/10) |

Not measured in A0: `alert()`, frame misses during a sash drag (P-1's second criterion in [plan/03 § 3.3](../../../engine/plan/03-app-migration.md#33-renderer-page-host)), P-1 inside Erfana on Linux and Windows, real keys on the Linux Wayland screen, and focus by a real OS click on macOS.
