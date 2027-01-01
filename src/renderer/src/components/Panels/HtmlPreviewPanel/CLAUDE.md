# HTML preview panel

Rules only. The reasons, the race conditions and the history are in
[panel-internals.md](../../../../../../docs/html-preview/panel-internals.md): read the matching section
before you change that part. Threat model: [docs/security.md](../../../../../../docs/security.md#html-preview).

**The fact behind most rules:** the page runs in a native `WebContentsView`. It paints above all DOM in its
rectangle, whatever the z-index, and takes the pointer there. DOM over the page is invisible unless the view is
hidden first or the DOM is drawn in the window's menu layer.

`HtmlPreviewPanel.tsx` is close to the line limit: put new logic in a hook under `hooks/`.

## Showing and hiding the page

- Only `OverlayGuardService` shows or hides a view (lint enforces it). A component registers with
  `useOccluder(kind, active)` and never calls `setVisibility`.
- The rule per panel: visible = active tab, nothing covers it, and no gate reason. Several previews are live
  at once; never look for "the" live one. If you turn dockview drag and drop on, fix the guard first.
- A reason that belongs to one panel (permission band, collapsed editor, comments drawer as a sheet) goes
  through the gate stores, not through the occluder store, which is global.
- In main, `setVisible(false)` runs in the same tick. Put no wait or I/O in front of it, and start no still-frame
  capture on the way out. Removing a view is the one place that waits for a capture.
- While a window edge is dragged, main hides the views itself (`previewResizeHold.ts`). The guard does not know, on purpose.
- A suspended panel has no view. Send it no visibility. "Limit reached" means the file is open in another window.

## Menus, toasts, find and badges over the page

- A new menu over the page uses the shared `ContextMenu`. It picks the menu layer or the hidden-page
  fallback (Windows, `ERFANA_MENU_LAYER=0`, or a layer that is not ready).
- Toasts stay bottom left. With the layer they are drawn above the page, without it they hide the page
  under them. A toast is never under a page. `Toast/toastPlacement.ts` decides; measure when you decide.
- The find bar floats over the live page and registers no occluder, because a still picture has no
  highlights. The strip of `SEARCH_BAR_INSET_PX` above the page is the fallback only.
- `PreviewFailureBadge` lives on the tab (`HtmlPreviewTab`), not in the panel. Keep the effect that closes it
  at zero failures above its early return, or the page stays hidden.
- In a store selector return the stored array, and use the module constant `NO_FAILURES` outside it. A new
  `[]` inside the selector loops.

## Bounds

- `usePreviewBounds` sends every rectangle, also the first one. Do not add another push to the panel.
- An inactive tab measures 0×0 and a rectangle sent before the view exists is lost. That is why the hook
  measures on every frame while the panel is visible and live. Keep that loop.
- A dropped update leaves a log line with a reason id (`PREVIEW_BOUNDS_DROP_REASON`). Keep that for new cases.
- The toolbar and the bands are flow siblings above the page area, never absolute, and their height is never
  a constant. They always render and never scroll with the page: a page must not be able to paint over
  Erfana's own security question.
- End-to-end specs use `HtmlPreviewPage` (`e2e/pages/html-preview.page.ts`). Only a test that checks the real
  rectangle sees a view of zero size.

## Keys, zoom and reload

- The page swallows keys. Main forwards only F, S, W, Escape, Back, Forward and Select mode. The panel handles
  them on its root and on its dockview group, not on `window`.
- Cmd/Ctrl+R is the exception on `window` (`usePreviewReloadKey`), for the active panel only. View > Reload
  arrives as `preview:reloadRequested` and calls the same function.
- Zoom belongs to the View menu. Do not forward the zoom keys, or one press zooms twice.
- Enter or Space on the placeholder enters the page. To leave it, main must first give native focus to the
  window; a DOM `focus()` alone cannot take the keyboard back. Focus never moves on a load or a mount.

## Links and tab identity

- A tab is its `params.filePath`, never its panel id: a link in the same tab keeps the id.
- A move to another document resets the blocked hosts and the still frame, not the failures. A `#section` step resets nothing.
- `EditorAreaSplitPanel` creates the one link router. Never create another.
- `confinePath` decides whether a link is allowed. `rawHref` only improves the label of a refusal.
- The question about an external link belongs to the window that asked, one at a time. A second click is
  refused, not queued, and every refusal shows a badge.

## Permission band

- Read the [permission band card](../../../../../../docs/design-system/system/components/permission-band/index.html)
  first. Edit the CSS here; `npm run design` copies it to the card.
- Never show a button that the page could cover. The host list opens at full height with
  `visibility: hidden`, waits until the page has moved, and then shows. After 300 ms without an answer the page
  is hidden. Do not use `display: none`, `opacity: 0` or conditional rendering for this.
- A hidden page cannot confirm a repaint. The time limit is fixed and does not restart. `unconfirmed` stays
  until the reader closes the list.
- A permission is an origin: scheme, host and port. `parsePreviewOrigin` alone decides what is valid. Never
  build one from `URL.origin`. Show the whole origin, a trailing dot included.
- Every host can be approved, also `localhost` and IP addresses; add no policy refusal. A row without a
  button takes its reason from `describeRefusal`.
- Main limits the list (`PREVIEW.MAX_BLOCKED_HOSTS_PER_VIEW`, `PREVIEW.MAX_BLOCKED_ORIGINS_PER_HOST`). The
  record of blocked hosts starts new with each page load.

## Background colour

- The placeholder and the view always have the same background (`previewBackdrop.ts` in main).
- Listen to `did-stop-loading`, not `did-finish-load`. Do not repaint on a reload. Use the page's colour, not white.
- Keep these listeners outside `pipeline.schedule()`, which drops events during many saves.

## Comments (`comments/`)

Design: [html-preview-comments.md](../../../../../../docs/designs/comments/html-preview-comments.md), changed by
[comments-v2.md](../../../../../../docs/designs/comments/comments-v2.md), and the screens in
`docs/designs/comments/html-comments/`. Change a `decided` screen before code that departs from it.

- The window, drawer and texts are shared with the Markdown preview (`components/Comments/`). Only this
  panel's layer and hooks are here.
- Comment text and names come from the file, so treat them as hostile. Render React text only: no
  `innerHTML`, no `dangerouslySetInnerHTML` (lint and a source test check it), and `<bdi>` around names.
- Reach the bridge through `commentGateway`, never directly.
- Outline, label and pins are drawn inside the page by the preload. Do not draw them in React. The keys of
  Select mode live there too; a picker key added here never fires. Escape in the panel's own toolbar is the exception.
- A comment window that opens from a page event needs native focus from main first (`commentEmit.ts`). A
  Playwright keyboard test cannot see a mistake here; use `focusState`.
- The comment window belongs to its tab: withhold it while the tab is hidden, and keep the typed text.
- A full-width drawer uses the panel gate `covered` (`useDrawerSheet`), not an occluder. Ignore a 0×0 measure.
- An open edit, confirmation or identity step registers with `useInnerStep`, so Escape closes that step first.
- Use `DialogButton` in the window, with one primary button per view. `ActionButton` is for the drawer.
- Above 200 rows the drawer renders only what is visible. Reach a row with `scrollToIndex`.
- While an editor tab has unsaved changes to the same file, comments pause (`useCommentDirtyGuard`). Match it by
  the project path that main returns.
- All texts are in `components/Comments/commentCopy.ts` and `commentCopyWords.ts`. Change them together with
  the design (§ 10.10).
