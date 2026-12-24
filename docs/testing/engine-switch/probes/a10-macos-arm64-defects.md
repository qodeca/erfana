# A10 – the four spike defects, macOS arm64 (2026-12-21)

> The A10 tests (touch leak, right-click menu, tab drag, `alert`/`confirm`, and G-27's stuck tree drag) run inside Erfana on its own engine with real OS clicks, drags and keys. Linux results: `03-app-migration.md` § 10 "As built (A10)". Cross-OS summary: [README.md](README.md).

Build: Erfana's own engine, Electron `46.0.0-beta.6` darwin-arm64 (each test prints `[A10 engine] darwin Electron 46.0.0-beta.6`), in the Tart e2e VM (1920 × 1200 at scale 1). App: branch `test/a10-defects-macos` (A10, PR #644, branch `feature/a10-spike-defects`, with the macOS path added), `ERFANA_BROWSER_ENGINE=webview`.

Run: `caffeinate -dimsu env ERFANA_ENGINE=own npm run test:e2e -- --project=electron --repeat-each=5 e2e/browser-webview-defects.e2e.ts` – **25 passed (1.9m)**, none skipped.

## Real input

`e2e/browser-webview-defects.e2e.ts` now has one per-OS switch (`real`): `xdotool` on Linux, HID-level `CGEvent`s on macOS (`e2e/utils/macosRealInput.ts`); Windows adds `SendInput` to the same switch. As in A4 and A7 the spec takes the exclusive OS-focus lock on macOS, puts the window on the work area and parks the pointer in the screen's corner before the first click.

The helper (`e2e/utils/macos-real-input.swift`) gained:

| Command | What |
|---|---|
| `down <x> <y>` | Move there, then press the left button (a drag's start) |
| `dragto <x> <y>` | A `leftMouseDragged` event: move with the left button held (a drag's step) |
| `up <x> <y>` | Release the left button there (a drag's end) |
| `windows <pid>` | The process's on-screen windows: number, layer, bounds (`CGWindowListCopyWindowInfo`; needs no Screen Recording grant) |

The drags press, move in 20 steps and release, as on Linux, so the test can wait for the drag to start between the third and fourth step.

## Rows

> **Since 2026-12-24 (`v46.0.0-beta.7-erfana.1`) touch is on at Phone and Tablet.** At every device preset a real click in the page is `pointerdown:touch` and `touchstart`, and the clicks in Erfana's window before and after it stay `pointerdown:mouse`. The Touch row below records the state before that.

| Test | What was measured (5 of 5 runs each) | Result |
|---|---|---|
| Touch | Phone, Tablet, both landscapes and Full width: a real click in Erfana's window, one in the page, one in the window again. Page `["pointerdown:mouse"]`, window `["pointerdown:mouse","pointerdown:mouse"]` at every preset; `maxTouchPoints` 0, no `ontouchstart`, no coarse pointer in the page or the window | 5 of 5 |
| Right-click menu | 3 points each at Full width and at Phone: the menu's top-left is 0 px from the click at Full width (15 of 15) and −1 px in x and y at Phone (15 of 15) – within 2 px | 5 of 5 |
| Tab drag | Press on the page's own tab, drag onto the page, release: `data-dragging` goes back to `false`, the page took no press, and the next click is the page's (`["pointerdown:mouse"]`) | 5 of 5 |
| G-27 tree drag | A project-tree row dragged and released over the page: the tree's drag ends, the page took no press and takes the next click, its URL unchanged | 5 of 5 |
| `alert` / `confirm` | See below | 5 of 5 |

### What the box is on macOS

A **sheet on Erfana's window**: each call fires the window's `sheet-begin` while the box is shown and `sheet-end` once it is answered, and the box is a separate on-screen window of Erfana's process, layer 0, 249–261 × 92–96 (the first `confirm`) and 250–253 × 138–140 (the second `confirm` and `alert`), near the middle of the 1400 × 900 window (for example `box 84 259×95 at 571,433 layer 0; Erfana's window 1400×900 at 0,30`). While it is shown the page's call has not returned, also after a main-process `setImmediate` turn.

| Call | Key | Returned |
|---|---|---|
| `confirm` | Return | `true` (5 of 5) |
| `confirm` | Escape | `false` (5 of 5) |
| `alert` | Return | returned (5 of 5) |
| `alert` | Escape | **not answered**: the sheet stayed and `alert` did not return in 15 s (first run, 1 of 1) |

A box with one button takes no Escape on macOS, so the spec answers the macOS `alert` with Return (Linux keeps Escape). Whether that is what a person expects is for M8, not measured here.

## Mutations (does each test fail without the fix?)

One VM run each with `--repeat-each=5`, then restored (`git diff` of `src/` empty afterwards).

| Fix | Mutation | Result |
|---|---|---|
| `pageHostDrags.ts` (tab drag) | `pageHostLayer.ts`: A3's `dragstart`/`dragend`/`drop` listeners back instead of `watchErfanaDrags` | **"tab drag" failed 5 of 5** – `#erf-page-host` `data-dragging` `Expected: "false"`, `Received: "true"`; the other 20 passed |
| `strayRelease.ts` (G-27) | `WebviewSurface.ts` `guestInputFeature`: `handStrayReleasesToWindow` not called | **"tab drag" failed 5 of 5** with the same error; **"G-27 tree drag" passed 5 of 5**; the other 15 passed |

So on macOS the stray-release hand-off is proven by the tab-drag test, not by the G-27 test: without it the release of a press on the tab, let go over the page, does not reach Erfana's window and the page host stays click-through. The project-tree drag is an HTML drag, and on macOS it ended without the hand-off in 5 of 5 runs (on Linux it failed 4 of 5). Inferred, not verified: macOS's own drag session takes the release of an HTML drag, so it never goes to the page.

Not run here: the touch and right-click-menu mutations (neither defect had a code fix in A10; Linux ran them), and the spec on a physical Mac screen.
