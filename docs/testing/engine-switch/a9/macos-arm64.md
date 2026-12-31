# A9 behaviour checks – macos-arm64

Results of task A9 of the engine switch plan (`03-app-migration.md` P9) on macOS: how a page in the `<webview>` page host behaves for dialogs, zoom, full screen (G-18), downloads, permissions and drag types (G-27). Every check is a test in [`e2e/browser-webview-behaviour.e2e.ts`](../../../../e2e/browser-webview-behaviour.e2e.ts). The Linux and Windows results are in [linux-x64.md](linux-x64.md) and [windows-x64.md](windows-x64.md).

> **Since 2026-12-24 a page in full screen no longer fills the window.** It fills its own area, under the address bar (OD-4, 025-FR-019). The full-screen rows below record the behaviour before that fix.

This is a development run on a beta build, so by the evidence rule in `04-security.md` § 6 it does not count as release evidence for G-18; it records what the build does today.

**Fixed in engine fix 7 (2026-12-22, `v46.0.0-beta.6-erfana.2`, macOS only):** the stuck states below came from Electron answering "still full screen" during the OS full-screen animation and never re-sending the state after it (erfana-engine PR #6). The engine now re-sends the full-screen state to the window and each `<webview>` page when the OS animation ends. Measured in the Tart VM, G-18 `--repeat-each=20` with the old workaround removed: 20 passed. The workaround (`pageFullscreenExit.ts`) and its `executeJavaScript` exception are removed, and the macOS `test.fail` is lifted. Failure kind 3 (a denied window request taking effect later) did not appear in those runs; its engine cause is still open as a separate item. The record below is the measurement from before the fix.

## Where it ran

| Item | Value |
|---|---|
| Build | `v46.0.0-beta.6-erfana.0` darwin-arm64, `electron-v46.0.0-beta.6-darwin-arm64.zip`, sha256 `c8ffc088ab39fe7bbbbf1adcf130e972c14cf63edd0b45ffb46ab2e2701dcbbc` (installed by `scripts/install-engine.mjs` from `electron-engine.lock.json`) |
| Screen | The Tart e2e VM (macOS, 1920×1200 virtual display), headless ([e2e-testing.md § macOS VM](../../e2e-testing.md#macos-in-a-virtual-machine-tart)) |
| Command | `ERFANA_ENGINE=own npm run test:e2e -- --project=electron e2e/browser-webview-behaviour.e2e.ts --repeat-each=N` |

## Results

| Check | Result | Runs |
|---|---|---|
| Dialogs, zoom, downloads, permissions, G-27 | Pass, as on Linux. One zoom run of 20 failed with `the OS would not make Erfana the key window` – the VM's window focus, not the page host. | 2 × 10 and 4 × 5 |
| **G-18** page full screen | Entering works: the `<webview>` element becomes the window's full-screen element and fills the window, and the OS window goes full screen (an animated move to its own Space, about 0.55 s). | – |
| **G-18** exit | **Fails** – known engine bug, see below. | 1 of 15 with the shipped fix and the test unchanged |

## G-18 on macOS: what was measured

### The stuck state

When Esc or the page's own `document.exitFullscreen()` arrives during the OS enter animation (the test presses Esc 0.1–0.3 s after entering), Electron leaves HTML full screen in main – `leave-html-full-screen` on the guest and the window – and the OS window leaves too (`leave-full-screen` at about 1.2 s), but **both documents keep their full-screen element for good**: the page stays drawn over the window and Esc reaches nothing that ends it. The page's own `exitFullscreen()` promise never settles. After the animation, the same exits work (probe: 4/4).

The Esc key-down never reaches the guest's `before-input-event` (only the key-up does): Electron takes it before Erfana's key guard (L10), which is not the cause.

Inferred, not verified (Electron's source was not read): Electron reports a window in an HTML full-screen transition as still full screen to its pages, and nothing re-sends the state after the transition.

### Controls tried (probe, Esc and page exit during the animation)

| Control | Result |
|---|---|
| Forward `leave-html-full-screen` to the element (`FORWARDED_EVENT_ALLOW_LIST`) | Still stuck |
| Grant the window `fullscreen` and `automatic-fullscreen` | Still stuck (both asked and granted) |
| Exit the guest's document after `leave-full-screen` | Page leaves, the window's element stays |
| **Exit the window's document after `leave-full-screen`** (shipped first as `pageFullscreenExit.ts`; removed when engine fix 7 made it unnecessary) | Both documents leave (4/4 probe cases) |
| Option A – `disableHtmlFullscreenWindowResize` on the window and Erfana calling `setFullScreen` (waiting for the OS events) | Documents leave at the end of the enter animation in the probe; the spec still fails (below). Not shipped. |

### The three failure kinds in the spec

| Run (`--repeat-each`) | G-18 passed | 1. Window exit hangs | 2. Second entry refused | 3. Denied window request takes effect later |
|---|---|---|---|---|
| Shipped fix only (2 × 5) | 0/10 | 1 | 6 | 3 |
| Option A + shipped fix (10) | 3/10 | 3 | 4 | 0 |
| Option A without it (10) | 3/10 | 5 | 2 | 0 |

1. **Window exit hangs** – the window's `exitFullscreen()` started after `leave-full-screen` never settles (logged at quit as `Could not end page full screen after the OS window left it {"error":"Render frame was disposed before the request completed"}`); the test fails with `Esc: page left full screen` (or, under option A, `Esc: the window left full screen` with `"element": "webview"`).
2. **Second entry refused** – a new page full screen about 1 s after leaving is refused: `TypeError: not granted`. It also happens with the window's own request removed (2 of 5), so that request is not the cause.
3. **Denied window request takes effect later** – see the security row.

### Security row: a denied window request takes effect later

| Item | Value |
|---|---|
| What | The test's check "the window's own request stays without effect": the window's `document.body.requestFullscreen()` (with a gesture) is denied by the default session and left unanswered by Electron (`own request after Esc: unanswered`). On macOS it then took effect after the page's second full screen: the window's full-screen element became `body`. |
| Seen | 3 of 10 runs with the shipped fix; 0 under option A (only 3 runs per batch reached that step, so not shown to be gone); never on Linux or Windows |
| Exact output | `Error: page exit: the window left full screen` – `-   "element": null,` `-   "fillsWindow": false,` `+   "element": "body",` `+   "fillsWindow": true,` |
| Impact | Erfana's own UI never asks for full screen, so only Erfana's own code could make that request; a page cannot. Still a breach of the G-18 rule; tracked with the engine bug. |

## Not covered here

- Whether a person sees the box (manual half, M8), and whether the full-screen area is the agreed one (G-18 is "e2e + manual").
- macOS on a physical Mac (only the Tart VM).
