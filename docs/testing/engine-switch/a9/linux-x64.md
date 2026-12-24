# A9 behaviour checks – linux-x64

Results of task A9 of the engine switch plan (`03-app-migration.md` P9): how a page in the `<webview>` page host behaves for dialogs, zoom, full screen (G-18), downloads, permissions and drag types (G-27). Every check is a test in [`e2e/browser-webview-behaviour.e2e.ts`](../../../../e2e/browser-webview-behaviour.e2e.ts); the numbers below are that file's annotations and the probes named in each row.

> **Since 2026-12-24 a page in full screen no longer fills the window.** It fills its own area, under the address bar (OD-4, 025-FR-019). The full-screen rows below record the behaviour before that fix.

This is a development run on a beta build, so by the evidence rule in `04-security.md` § 6 it does not count as release evidence for G-18; it records what the build does today.

## Where it ran

| Item | Value |
|---|---|
| Build | `v46.0.0-beta.6-erfana.0` linux-x64, `electron-v46.0.0-beta.6-linux-x64.zip`, sha256 `6b8eaf4ed6b689a0f331ead2ce4560a4259190a0bb4d62d5ec79c5c4e6ad7512` (installed by `scripts/install-engine.mjs` from `electron-engine.lock.json`) |
| Screen | Xvfb 1920×1080 with openbox, in the e2e Docker image (`ERFANA_ENGINE=own bash scripts/e2e-linux.sh`) |
| Window | 1400×900 before full screen |
| Command | `ERFANA_ENGINE=own bash scripts/e2e-linux.sh --project=electron e2e/browser-webview-behaviour.e2e.ts --repeat-each=3` – 18 passed; `e2e/browser-webview-*.e2e.ts` once – 18 passed |

## Results

| Check | Result | Runs |
|---|---|---|
| **G-18** page full screen | The `<webview>` element becomes the window's full-screen element; the `<embed>` in its shadow root fills the window at (0, 0); the page's own `innerWidth × innerHeight` is the window's, 1920×1080. The OS window goes full screen too: window bounds 1920×1080 at (0, 0), equal to the display. No Erfana UI is visible. | 3/3 |
| G-18 host gains nothing | While the page is full screen, `window.open` from the window returns `null` and opens no window; `navigator.clipboard.writeText` from the window is refused and the clipboard keeps its old text. | 3/3 |
| G-18 exit | Esc in the page and the page's own `document.exitFullscreen()` both end it: the page, the window's document and the OS window all leave full screen. Afterwards the window's own `requestFullscreen()` (with a gesture) never resolves and changes nothing. | 3/3 each |
| G-18 permissions | During page full screen the default session is asked `automatic-fullscreen` (check) and `fullscreen` (request) for the window, and both are denied by Erfana's handler – yet the page still goes full screen and leaves it as above. A grant for the window's `fullscreen` changes nothing, so none is added. | probe, 1 run |
| **G-27** tree drag onto a page | The page sees 1–3 `pointermove` and one `pointerup`; no `dragenter`, `dragover` or `drop`, no `dataTransfer` types, no project path; the page does not navigate. The project tree drags with pointer events (dnd-kit), not HTML drag and drop, so there is no drag data to leak. Real X input (`xdotool`); the test first checks the tree's drag really started. | 3/3 |
| G-27 side effect | The release lands in the page, so the tree never sees it: its drag stays open (the dragged row keeps `data-dragging="true"`, the drag picture stays on screen). Recorded for A10, not fixed here. (Fixed in A10: main hands that release back to the window – `browser-webview-defects.e2e.ts` "G-27 tree drag".) | 3/3 |
| Dialogs | `alert` and `confirm` open Electron's box parented to Erfana's window (3 of 3 boxes); the page waits in the call until the box is answered; `confirm` returns `true` for OK and `false` for Cancel. `prompt()` opens no box and throws `prompt() is not supported.` | 3/3 |
| Zoom | The View menu's Zoom In moves the window to level 1 and leaves the page at 100%; a load after it keeps the site level; Actual Size returns both. A window `setZoomLevel(1)` leaves the guest at level 0 (probe), so the guest does not follow its window on this build and Erfana adds nothing for it. | 3/3 |
| Downloads | A guest's download asks where to save, writes the file (4096 bytes) and names it in a notice for its tab. | 3/3 |
| Permissions | A guest's `camera` request ("ask") is a strip prompt in its panel and is granted on Allow; `midi` ("deny") is refused without a prompt; the guest counts as a registered view. | 3/3 |

## Test-harness note

Playwright answers every page dialog itself over CDP when no `dialog` listener is registered: `confirm` then returns `false` within a few milliseconds while Electron's box is still open. Measured on both engines and in a plain top-level window, so it is the harness, not the page host. The dialog test registers a listener that never answers.

## Not covered here

- macOS and Windows: not run.
- Whether a person sees the box (manual half, M8), and whether the full-screen area is the agreed one (G-18 is "e2e + manual").
