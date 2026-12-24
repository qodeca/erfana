# A9 behaviour checks – windows-x64

Results of task A9 of the engine switch plan (`03-app-migration.md` P9) on Windows: how a page in the `<webview>` page host behaves for dialogs, zoom, full screen (G-18), downloads, permissions and drag types (G-27). Every check is a test in [`e2e/browser-webview-behaviour.e2e.ts`](../../../../e2e/browser-webview-behaviour.e2e.ts); the numbers below are that file's annotations. The Linux results are in [linux-x64.md](linux-x64.md).

> **Since 2026-12-24 a page in full screen no longer fills the window.** It fills its own area, under the address bar (OD-4, 025-FR-019). The full-screen rows below record the behaviour before that fix.

This is a development run on a beta build, so by the evidence rule in `04-security.md` § 6 it does not count as release evidence for G-18; it records what the build does today.

## Where it ran

| Item | Value |
|---|---|
| Build | `v46.0.0-beta.6-erfana.0` win32-x64, `electron-v46.0.0-beta.6-win32-x64.zip`, sha256 `b9c9b0f04dc16bb98736dfa5efe8e0c9757ee26d99db7f587561901ec00979e0` (installed by `scripts/install-engine.mjs` from `electron-engine.lock.json`) |
| Screen | The Windows e2e VM (Hyper-V, Windows 11), 1920×1080 primary display, the tests in the guest's interactive session ([e2e-windows-vm.md](../../e2e-windows-vm.md)) |
| Command | `ERFANA_ENGINE=own npm run test:e2e:windows-vm -- --project=electron e2e/browser-webview-behaviour.e2e.ts --repeat-each=3` – 18 passed |

## Results

| Check | Result | Runs |
|---|---|---|
| **G-18** page full screen | The `<webview>` element becomes the window's full-screen element and fills the window; the page's own `innerWidth × innerHeight` is the window's, 1920×1080. The OS window goes full screen too: window bounds 1920×1080 at (0, 0), equal to the display. | 3/3 |
| G-18 host gains nothing | While the page is full screen, `window.open` from the window returns `null` and opens no window; `navigator.clipboard.writeText` from the window is refused and the clipboard keeps its old text. | 3/3 |
| G-18 exit | Esc in the page and the page's own `document.exitFullscreen()` both end it: the page, the window's document and the OS window all leave full screen. Afterwards the window's own `requestFullscreen()` (with a gesture) is never answered and changes nothing. | 3/3 |
| G-18 no window grant | Erfana grants the window no full-screen permission (`automatic-fullscreen` is `deny` in `browserSessionPolicy.ts`), and the page still enters and leaves full screen as above – the same as on Linux. The permission requests themselves were not probed on Windows. | 3/3 |
| **G-27** tree drag onto a page | The page sees 4 `pointermove` and one `pointerup`; no `dragenter`, `dragover` or `drop`, no `dataTransfer` types, no project path; the page does not navigate. Real Windows input (`SendInput`, physical pixels through `screen.dipToScreenPoint`); the test first checks the tree's drag really started. | 3/3 |
| G-27 side effect | Before A10, as on Linux, the release landed in the page, so the tree never saw it: its drag stayed open (`treeDragStillOpen: true`). A10 fixed it (main hands the release back to the window, `strayRelease.ts`). On Windows with the A10 code (own engine `46.0.0-beta.6`): the drag ends (`treeDragStillOpen: false`), and the page sees 2–3 `pointermove` and no `pointerup`. A10's `e2e/browser-webview-defects.e2e.ts` asserts it on Windows too (G-27 row, real `SendInput` input, 5/5). | 3/3 |
| Dialogs | `alert` and `confirm` open Electron's box parented to Erfana's window (3 of 3 boxes); the page waits in the call until the box is answered; `confirm` returns `true` for OK and `false` for Cancel. `prompt()` opens no box and throws `prompt() is not supported.` | 3/3 |
| Zoom | The View menu's Zoom In moves the window to level 1 and leaves the page at zoom factor 1 (100 %); a load after it keeps the site level; Actual Size returns both. Erfana's window zoom leaves the page's zoom alone. | 3/3 |
| Downloads | A guest's download asks where to save, writes the file and names it in a notice for its tab. | 3/3 |
| Permissions | A guest's `camera` request ("ask") is a strip prompt in its panel and is granted on Allow; `midi` ("deny") is refused without a prompt; the guest counts as a registered view. | 3/3 |

## What differs from Linux

Nothing in the results. Before A10 the G-27 page saw 4 pointer moves instead of 1–3, because the Windows path sends every step of the drag as its own move.

On Windows the file takes the exclusive OS-focus lock (`needsOsFocus`): `SendInput` goes to the foreground window, and without the lock 1 of 3 G-27 drags never started because another worker's app was in front.

## Not covered here

- The `automatic-fullscreen` / `fullscreen` permission probe of the Linux page (one run there).
- macOS: not run.
- Whether a person sees the box (manual half, M8), and whether the full-screen area is the agreed one (G-18 is "e2e + manual").
