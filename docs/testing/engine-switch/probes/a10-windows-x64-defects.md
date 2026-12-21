# A10 – the four spike defects, Windows x64 (2026-12-21)

> The A10 tests (touch leak, right-click menu, tab drag, `alert`/`confirm`, and G-27's stuck tree drag) run inside Erfana on its own engine with real OS clicks, drags and keys. Linux results: [`03-app-migration.md` § 10 "As built (A10)"](../../../engine/plan/03-app-migration.md). macOS: [a10-macos-arm64-defects.md](a10-macos-arm64-defects.md). Cross-OS summary: [README.md](README.md).

Build: Erfana's own engine, Electron `46.0.0-beta.6` win32-x64 (each test prints `[A10 engine] win32 Electron 46.0.0-beta.6`), in the Hyper-V e2e VM. App: branch `feature/a10-defects-windows` (A10, PR #644, with the macOS path from `test/a10-defects-macos` and the Windows path added), `ERFANA_BROWSER_ENGINE=webview`.

Run: `ERFANA_ENGINE=own npm run test:e2e:windows-vm -- --project=electron e2e/browser-webview-defects.e2e.ts --repeat-each=5` – **25 passed (2.8m)**, none skipped.

## Real input

The spec's per-OS switch (`real`) gains its Windows branch: user32 `SendInput` through `e2e/utils/windowsRealInput.ts`, at physical pixels (`screen.dipToScreenPoint`). As in A7 the spec takes the exclusive OS-focus lock on Windows and puts the window on the primary display's work area before the first click (Windows cascades each new window to the right). The drags press, move in 20 steps and release, as on Linux and macOS.

The helper gained one command, `windows <pid>`: the process's visible top-level windows – handle, owner (`GW_OWNER`), place, size in physical pixels, and whether it is the OS foreground window (`EnumWindows`).

## Rows

| Test | What was measured (5 of 5 runs each) | Result |
|---|---|---|
| Touch | Phone, Tablet, both landscapes and Full width: a real click in Erfana's window, one in the page, one in the window again. Page `["pointerdown:mouse"]`, window `["pointerdown:mouse","pointerdown:mouse"]` at every preset; `maxTouchPoints` 0, no `ontouchstart`, no coarse pointer in the page or the window | 5 of 5 |
| Right-click menu | 3 points each at Full width and at Phone: the menu's top-left is 0 px from the click at Full width (15 of 15) and −1 px in x and y at Phone (15 of 15) – within 2 px | 5 of 5 |
| Tab drag | Press on the page's own tab, drag onto the page, release: `data-dragging` goes back to `false`, the page took no press, and the next click is the page's (`["pointerdown:mouse"]`) | 5 of 5 |
| G-27 tree drag | A project-tree row dragged and released over the page: the tree's drag ends, the page took no press and takes the next click, its URL unchanged | 5 of 5 |
| `alert` / `confirm` | See below | 5 of 5 |

A9's G-27 record (`e2e/browser-webview-behaviour.e2e.ts`, "G-27 (record)") on the same build: `treeDragStillOpen: false` in 3 of 3 runs, where A9 recorded `true` before A10 ([a9/windows-x64.md](../a9/windows-x64.md)).

### What the box is on Windows

A **window of its own**, owned by Erfana's window: each call adds a visible top-level window to Erfana's main process whose owner (`GW_OWNER`) is Erfana's window – 366 × 125 (`confirm` "OK"), 494 × 125 (`confirm` "Cancel") and 412 × 125 (`alert`) physical px, 5 of 5 each. While it is shown the page's call has not returned, also after a main-process `setImmediate` turn.

The box is not always the OS foreground window when it opens, and Windows gives the foreground to no background process, so the input helper cannot bring it there with `SetForegroundWindow` (measured: 4 of 5 runs failed that way). The spec clicks the box's title bar for real, as a person would, then sends the key.

| Call | Key | Returned |
|---|---|---|
| `confirm` | Return | `true` (5 of 5) |
| `confirm` | Escape | `false` (5 of 5) |
| `alert` | Escape | returned (5 of 5) |

Unlike macOS, Escape closes the one-button `alert` on Windows, so the spec keeps Escape there (as on Linux).

## Mutations (does each test fail without the fix?)

| Fix | Mutation | Result |
|---|---|---|
| `strayRelease.ts` (G-27) | `WebviewSurface.ts` `guestInputFeature`: `handStrayReleasesToWindow` not called | **"tab drag" failed 5 of 5** – `#erf-page-host` `data-dragging` `Expected: "false"`, `Received: "true"`; **"G-27 tree drag" passed 5 of 5** |

As on macOS, the stray-release hand-off is proven on Windows by the tab-drag test, not by the G-27 test: the project-tree drag ended without the hand-off in 5 of 5 runs. Inferred, not verified: Windows' own drag loop takes the release of an HTML drag, so it never goes to the page. Which A10 change ended the tree drag that A9 recorded as stuck on Windows was not measured here.

Not run here: the `pageHostDrags.ts` mutation, the touch and right-click-menu mutations (neither defect had a code fix in A10), and the spec on a physical screen.
