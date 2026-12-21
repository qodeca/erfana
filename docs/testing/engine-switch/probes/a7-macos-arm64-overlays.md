# A7 – DOM surfaces over the page, macOS arm64 (2026-12-20)

> The A7 rows (stacking, G-28, page click closes a menu, sash drag) run inside Erfana on its own engine with real OS clicks and keys. Cross-OS summary: [README.md](README.md).

Build: Erfana's own engine, Electron `46.0.0-beta.6` darwin-arm64 (each test prints `[A7 engine] darwin Electron 46.0.0-beta.6`), in the Tart e2e VM (1920 × 1200 at scale 1). App: branch `test/a7-overlays-macos` (A7, PR #631, merged with the macOS real-input helper of PR #630), `ERFANA_BROWSER_ENGINE=webview`.

Run: `caffeinate -dimsu env ERFANA_ENGINE=own npm run test:e2e -- --project=electron --repeat-each=10 e2e/browser-webview-overlays.e2e.ts`.

## Real input

`e2e/browser-webview-overlays.e2e.ts` uses HID-level `CGEvent`s on macOS (`e2e/utils/macosRealInput.ts`), as A4 does ([A4 on macOS](a4-macos-arm64-keys.md)): left and right clicks, Cmd+F and Escape. The helper gained a `rightclick` command for the page menu. As in A4 the spec takes the exclusive OS-focus lock, puts the window on the work area and parks the pointer in the screen's corner before the first click. The sash drag uses Playwright's mouse, as on Linux.

## Rows

| Row | What | Result |
|---|---|---|
| Stacking | Find bar (Cmd+F pressed in the page) and address suggestions: `document.elementFromPoint` at 9 points of each over the page | 20 of 20 runs: 9 of 9 points on the surface, 0 on the page, no still |
| Stacking, page menu | The menu from a real right-click: 9 points | 20 of 20 runs: 9 of 9 on the menu; the menu opens at the clicked point |
| G-28 | A real click on Reload 166–325 ms after the menu shows is dropped (menu stays, page not reloaded); after 500 ms the same click reloads the page | 20 of 20 runs |
| Page click | A real click into the page closes the open DOM menu and focuses the page | 20 of 20 runs |
| Sash | A splitter drag beside the page: the page follows mid-drag (573 → 621 or 627 px), stays shown, no still, still answers script | 20 of 20 runs |

## Mutations (does each test fail when the behaviour breaks?)

One VM run each, then reverted. Each mutation failed only its own test; the other three passed.

| Case | Mutation | Result |
|---|---|---|
| Stacking | `OverPage.tsx`: the find bar and suggestions render in place, not in the portal (`inDom` forced false) | failed: find bar `onPage` `Expected: 0`, `Received: 9` |
| G-28 | `usePagePointerGuard.ts`: `PAGE_POINTER_GUARD_MS = 0` | failed: the early click ran Reload – menu `Expected: visible`, `element(s) not found` |
| Page click | `DomMenuHost.tsx`: focus moving into the `<webview>` no longer closes the menu | failed: menu `Expected: hidden`, `Received: visible` |
| Sash | `useSplitterDragFreeze.ts`: a `<webview>` page is held by the drag freeze again | failed: page width `Expected: not 573` – it did not follow the drag |
