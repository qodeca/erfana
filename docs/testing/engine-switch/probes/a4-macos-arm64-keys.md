# A4 – keys and focus inside Erfana, macOS arm64 (2026-12-20)

> The A4 key rows (G-16, G-17, K9, L10) and the T4.2 re-probe of K0, run inside Erfana on its own engine with real OS keys. Cross-OS summary: [README.md](README.md).

Build: Erfana's own engine `v46.0.0-beta.6-erfana.0` darwin-arm64 (Electron `46.0.0-beta.6`, as pinned by `electron-engine.lock.json`), installed by `ERFANA_ENGINE=own npm ci` in the Tart e2e VM (macOS 26.6.2, 1920 × 1200 at scale 1). App: branch `test/a4-keys-macos` (A4, PR #626; the VM engine fix, PR #623; the Windows real-key path, PR #629), `ERFANA_BROWSER_ENGINE=webview`. The 20-run results below are from the merged spec (80 of 80 tests passed in 15.6 min); the mutations ran on the macOS-only version before the merge, whose assertions are the same.

Run: `caffeinate -dimsu env ERFANA_ENGINE=own npm run test:e2e -- --project=electron --repeat-each=20 e2e/browser-webview-keys.e2e.ts`.

## Real keys in the VM

- **`CGEvent` works.** The Cirrus Labs image grants the Tart guest agent Accessibility and PostEvent; `CGPreflightPostEventAccess()` is `true` for a process started by `tart exec`. The tests post HID-level key and mouse events through `e2e/utils/macos-real-input.swift` (`e2e/utils/macosRealInput.ts`), each key held 20 ms.
- **`osascript` does not.** System Events `keystroke` from `tart exec` failed with `execution error: System Events got an error: AppleEvent timed out. (-1712)`: the guest agent has no Automation grant for System Events, the consent prompt cannot be answered headless, and the attempt left a denied row in the guest's TCC database.
- **A real click focuses the page.** Unlike the A0 System Events clicks ([real input](macos-arm64-real-input.md)), a `CGEvent` click on the page's field focuses it (G-16's control step passed in every run).

## Rows

| Row | What | Result |
|---|---|---|
| G-16 | Page field focused by a real click → Erfana focuses the address bar by code, then the find row (Cmd+F pressed in the page), → 20 real letters each | 20 of 20 runs: each step's 20 letters reach Erfana's control, 0 the page |
| G-16 hand-back | Enter in the address bar → focus back on the page → real keys reach it | in the G-16 runs above |
| K9 | Settings opened by code over a focused page → 20 real letters | in the G-16 runs above: 0 letters in the page |
| G-17 | Page calls `focus()` every 40 ms for 10 s while the user types into the address bar | 20 of 20 runs: 0 letters in the page, all in the address bar, more than 150 pulls each run |
| L10 | Keys sent straight into the page's `webContents` (`sendInputEvent`) while Erfana holds focus: dropped; after a real click in the page: arrive | 20 of 20 runs |

## T4.2 – which `webContents` gets the keys (K0 inside Erfana)

Key-downs counted by main-process `before-input-event` listeners on the window's `webContents` and on the page's (`<webview>` guest), 20 real letters per state:

| State | Window's `before-input-event` | Page's `before-input-event` | Letters in the page field |
|---|---|---|---|
| Page field focused by a real click | 0 | 20 | 20 |
| Erfana focused its address bar by code | 20 | 0 | 0 more |

Both rows held in 20 of 20 runs (the test asserts the exact counts). Same as A0's K0 on all three OSes: real keys go to whichever side holds focus, and the window's `before-input-event` does not see keys typed into a focused page.

## Mutations (does each test fail when the behaviour breaks?)

One VM run each, then reverted.

| Case | Mutation | Result |
|---|---|---|
| L10 | `keyGuard.ts`: the guard never drops a key | L10 failed: `Expected: ""`, `Received: "xx"` |
| G-16 | `useBrowserPageFocus.ts`: no `pageHostLayer.focus` after `focusPage` (no hand-back to the page element) | G-16 failed at the hand-back: `Expected: "WEBVIEW"`, `Received: "BODY"` |
| K9 | `SettingsOverlay.tsx`: no initial focus on the Close button | **G-16 still passed** |
| K9 | `browserViewBounds.ts`: the page stays shown under the dialog | **G-16 still passed** |
| K9 | Both of the two above | G-16 failed at K9: `Expected: not "WEBVIEW"` – the page kept focus with Settings open |
| G-17 | Main follows the page's `focus` event into the page element (`keyGuard.ts` `onFocus`) | **G-17 still passed** – the page's `focus()` calls raised no `focus` event in main while Erfana held focus |
| G-17 | Stand-in for a broken fix 2: the page element takes the window's focus every 40 ms once typing starts (`pageHostLayer.ts`) | G-17 failed: the typed letters did not reach the address bar |

K9 has two independent defences on this engine – the dialog takes focus, and the page under it is hidden – and the test fails only when both are gone. G-17's "0 letters" depends on Chromium fix 2 alone: no Erfana code sees the page's `focus()` attempts, so the failing mutation is a stand-in, not a change to the real defence.
