<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Keyboard shortcuts – implementation notes

The complete user list is the [keyboard shortcuts reference](./user-guide/reference/keyboard-shortcuts.md).

## Monaco editor

`CodeEditor.tsx` owns the Bold, Italic and Insert Link keybindings, added with `editor.addAction` only when the file is Markdown (`addCommand` would answer in every open editor). It registers `Cmd/Ctrl+F` as a no-op so `useSearchKeyboard` opens Erfana's find bar, and redirects `Cmd/Ctrl+G` and `Cmd/Ctrl+Shift+G` to the shared search store. Monaco's own find widget is not the user-facing search path.

`registerClipboardActions` in `monacoClipboardCommands.ts` re-registers Copy, Cut and Paste as Monaco actions backed by `textClipboard`, which reaches Electron's main-process clipboard under the renderer sandbox. `Cmd/Ctrl+S` and `Cmd/Ctrl+W` are panel shortcuts from `useKeyboardShortcuts`, with the [active-panel gate](#active-panel-gate) below. In the Markdown preview `Cmd/Ctrl+S` is taken but does nothing, because only the source code tab has something to save.

## Find bar

`SearchBar.tsx` handles its option chords on the find-bar input. The handler matches physical `KeyC` and `KeyW`, consumes key repeats, and leaves `AltGr` text entry alone on Windows. The [user shortcut table](./user-guide/reference/keyboard-shortcuts.md#editor-and-markdown-preview) records the macOS `Cmd+Option+C/W` and Windows `Alt+C/W` bindings; Whole word does nothing where a view does not support it.

The search store is one for the window. `useActivePanelSearch` therefore opens Find only in the active tab and closes it when that tab is left.

## Application menu

The three zoom items are explicit accelerators, not Electron zoom roles: `menu.ts` builds them with `zoomItem()` and routes each through `setPreviewZoomHandler` – a focused HTML preview takes the step first, otherwise the focused window's own web contents is zoomed (the header comment in `menu.ts` explains why `role: 'zoomIn'` cannot be used). **Reload** and **Force Reload** are routed the same way, through `setPreviewReloadHandler`: with the built-in roles, Cmd/Ctrl+R on a preview reloaded Erfana and closed the project. **File > New Window** (`CmdOrCtrl+Shift+N`) and **File > New browser tab** (`CmdOrCtrl+T`) are the other explicit accelerators. **File > Open project** and **Change project** (`menuProjectItems.ts`) have none; one of the two shows, depending on whether the window has a project. **Undo**, **Redo** and **Select All** (`menuEditItems.ts`) are Erfana's own items with the roles' labels and keys, because the roles do not reach the source editor: picked in the menu, the item also sends `app-menu:editCommand` to the window ([IPC patterns](./ipc-patterns.md)). Everything else uses Electron's standard roles (the macOS app menu's about/hide/hide-others/unhide/quit, cut/copy/paste, `toggleDevTools`, fullscreen, minimize, the Window-menu `zoom` role, `front` on macOS, and quit/close on Windows and Linux), so those accelerators are whatever Electron assigns.

## Active-panel gate

**Only the foreground tab acts.** The hook registers its listener on `window`,
and dockview keeps every opened panel mounted – so with N tabs open, one
keypress reaches N copies of the hook. Until this was fixed, a single
`Cmd/Ctrl+W` closed *every* tab and a single `Cmd/Ctrl+S` wrote *every* open
buffer to disk, including files the user had not chosen to save. The hook
therefore takes an `enabled` flag, and `SourceCodePanel` and `MarkdownPreviewPanel`
wire it to the panel's dockview active state
(`useDockviewValue(api, DOCKVIEW_PANEL_ACTIVE)`, which follows `onDidActiveChange`). Any future panel-level shortcut needs the same gate. The Window menu's `close` role exists only on Windows and Linux (`menu.ts`); it is a window-level binding on a different surface.

## Open dialogs

**Shortcuts stop behind an open dialog.** `modalShortcutGate.ts`, installed in `main.tsx`, is the first bubble-phase `keydown` listener on `window`. While a dialog or Settings is open it stops Cmd and Ctrl chords, so a key pressed in a dialog never acts on the tab behind it. A context menu does not count. A shortcut that listens in the capture phase runs before the gate and must ask `isModalOpen()` itself, as `useSearchKeyboard.ts` does.

## HTML preview

**Cmd/Ctrl+W** closes the active preview tab from both places: `usePreviewCloseKey.ts` listens on `window` while the focus is in Erfana's own controls, and main forwards the key from inside the page.

The running page is a native view that swallows every key, so the preview's shortcuts reach Erfana two ways: main forwards a closed list from inside the page (`PREVIEW_FORWARDED_SHORTCUTS` in `src/main/services/preview/previewInputForward.ts`, sent as `preview:forwardedShortcut` and routed by `usePreviewFindShortcuts`), and the panel root handles the Back and Forward keys while focus is in the panel's own chrome – its toolbar, find bar or banner (`usePreviewNavigation`).

### Focus transfer

`usePreviewPageEntry` follows the panel's dockview active state (`api.isActive`, via `onDidActiveChange`), so an inactive tab's placeholder – dockview keeps it mounted – is never in the tab order. The placeholder's accessible name says both ways: "HTML preview of page.html – press Enter to enter the page, Escape to come back". Focus moves only on that key press, never on a load.

### Navigation forwarding

**Back and Forward** come from one table for both processes, `src/shared/previewNavKeys.ts`, so main and the panel cannot disagree about which key is Back. They match the **physical** key (`KeyboardEvent.code`), not the typed character, so on macOS the key right of P is Back on every keyboard layout, and no other modifier may be down. They act only with focus inside the page or inside the panel's chrome: the panel root's `onKeyDown` is not a `window` listener, which meets the active-panel gate by construction – Monaco's `Cmd+[` and the terminal's `Alt+arrows` never reach it. The toolbar has a Back button but no Forward button (settled design): Back's tooltip names both keys.

**Zoom is not forwarded.** `Cmd/Ctrl+Plus`, `-` and `0` reach a focused preview through the View menu (see [Application menu](#application-menu)).

### Select mode (was comment mode)

Since #507 the previews' comment mode and the built-in browser's pick mode are one **Select mode**, with one chord: **Cmd+E** (macOS) or **Ctrl+E** (Windows, Linux) in all three tabs. One rule serves both processes, `matchSelectModeKey` in `src/shared/selectModeKey.ts` (typed `e` or physical `KeyE`, exactly Cmd on macOS or Ctrl elsewhere; a test pins it to the browser's pick binding in `src/shared/browser/browserKeys.ts`). It reaches each tab its own way:

- **Built-in browser** – main's key routing (`browserKeys.ts`, `pickShortcut`). The first press turns Select mode on; while it is on, a press opens the Select menu for the outlined element, outlining the keyboard start target first when nothing is outlined (plan D29).
- **HTML preview** – main forwards it from the page's `before-input-event` as `select-mode` (`previewInputForward.ts`); with focus in the chrome it is the panel's `onPanelKey` chain. `usePreviewSelectMode` turns the mode on, or, when it is on, sends the strict `preview:commentCommand` `select-menu`, which main hands to that panel's page as a one-shot `selectMenu` on `preview-page:commentState`.
- **Markdown preview** – the `window` listener in `useHostPointerKeys`, which acts only while the preview is the active tab, and leaves the key to an open modal dialog. It never acts in the source code tab.

The older chord, **Cmd+Option+M** / **Ctrl+Alt+M**, still toggles Select mode in both previews for one release (`matchCommentModeKey` in `src/shared/commentModeKey.ts`, matched on the **typed** key `m` with exactly those modifiers, so AltGr+M on a layout where that types a character keeps typing it; on macOS the physical `KeyM` stands in when Option changed the typed key). **Esc** leaves Select mode – after it has closed an open menu or dialog.

The preview Select-mode keys are one table for both previews; the browser's are in its [user reference](./user-guide/reference/built-in-browser.md#keyboard-shortcuts). The [user bindings](./user-guide/reference/keyboard-shortcuts.md#comments) live in the guide.

| Key | Where | What it does | Source |
| --- | --- | --- | --- |
| Left, Right; Tab, Shift+Tab | Select mode | Previous or next part at the same level; stops at either end and says so. Bare Left and Right only (#530): Alt+Left / Alt+Right stay Back and Forward, Shift extends a selection | `pickerStepOf` in `src/shared/comments/overlayCore/pickerKeys.ts` |
| Up, Down (Alt+Up, Alt+Down kept as aliases for one release) | Select mode | Parent; back the way Up came, else the first child | `pickerStepOf` |
| Enter | Select mode | Opens the Select menu for the outlined part (its **Add comment** opens the centred comment dialog) | `pickerStepOf` |
| Cmd/Ctrl+E | Select mode on | Opens the Select menu for the outlined or hovered part | `selectModeKey.ts` |
| Esc | Select mode | Closes an open menu first, then leaves the mode | `pickerStepOf` |
| Shift+F10 or the Menu key | Select mode, or focus on the preview outside it | Opens the Select menu; outside the mode, the basic menu – Copy, Select all (#530 A6) | `pickerStepOf`; [outside the mode](#dialog-shortcuts) |
| Alt+F9, Alt+Shift+F9 | Anywhere in the panel | Next or previous open comment; matched on the physical key | `src/shared/commentStepKey.ts` |

The comment dialogs – new comment, reply and thread – are the centred modal `BaseDialog` in both previews (#530 slice 7), so there is no F6 hand-off between a comment window and the preview any more.

In the built-in browser, **Shift+F10** and the **Menu key** are the pick `menu` action (`PICK_KEYS` in `browserKeys.ts`) and confirm like Enter; Up and Down refine the outline and Left and Right move to the previous and next sibling (`previous`, `next`) only before the menu opens, and inside the open menu Up and Down move between its items (plan D34). Tab leaves the page for the next part of the window. **F6** cycles the toolbar (both rows), the strip, the find row and the page, and wraps; there is no status-bar stop (#530).

## Image viewer

The image panel handles its own keys in `imageViewer.logic.ts`; the [user-facing bindings](./user-guide/reference/keyboard-shortcuts.md#image-and-diagram-viewers) live in the guide. The implementation uses `0` for 100% and `F` for Fit. Full-screen exit is handled by Escape. The full-screen diagram viewer (`DiagramViewer.tsx`) closes on Escape too, unless its edit panel is open.

## Dialog shortcuts

`BaseDialog` owns Escape and focus trapping where enabled. Native focus determines what Enter activates, so a focused Cancel button cancels. `CameraDialog` keeps shutter-on-Enter only when focus is outside a button, select or input; it checks that target before calling `preventDefault()`. `PromptDialog` submits on `Cmd/Ctrl+Enter`, leaving plain Enter for textarea newlines. `FilePickerDialog` handles arrows, Enter, Escape and copying the selected path; `ChatBubble` uses `Cmd/Ctrl+Enter` to send. User bindings are in the [dialog shortcut reference](./user-guide/reference/keyboard-shortcuts.md#dialogs-and-file-picker).

**Shift+F10** or the **Menu key** outside Select mode, focus in the HTML preview's page, opens Erfana's basic menu (Copy, Select all; #530 A6) for the selected words, the focused element, or the element at the middle of the view. The page's preload handles the key, because macOS fires no `contextmenu` for it, and main accepts the menu only within a second of a real press it recorded in `before-input-event`. The page keeps the key: if it cancels the key or the `contextmenu`, no menu opens ([security](security.md)).

## Context menus

Every context menu is the shared `ContextMenu` (`components/ContextMenu/ContextMenu.tsx`), which implements the decided [Menu card](design-system/system/components/menu/index.html): focus moves to the first item on open, roving tabindex, ↑ ↓ with wrap, Home / End, Enter / Space, typeahead, and Escape or Tab close it and return focus to the opener (#90). **Shift+F10** and the **Menu key** open the menu of the focused project-tree row (`ProjectTree/treeKeyboard.ts`), dock tab (`Tabs/useTabMenuKey.ts`, on dockview's `.dv-tab`), editor (a Monaco action, under the caret), terminal (`TerminalPanel/terminalMenuKey.ts`, at the cursor, with the items of the link at the text cursor, else of the link under the pointer – the shell no longer receives Shift+F10) and the dialog and diagram-chat text fields (`onKeyDownCapture`). Windows also sends a native `contextmenu` after the Menu key; `contextMenuKey.ts` drops that echo so the menu does not open twice. Every other `input` and `textarea` (Settings, the search bar, comment boxes) gets its menu from the one app-level `TextFieldContextMenuHost` (mounted in `App.tsx`), which listens on `window` for `contextmenu`, Shift+F10 and the Menu key and steps aside when an earlier handler called `preventDefault()` – so the fields above, Monaco and xterm keep their own menus.

### Clipboard items (#463)

Cut, Copy, Paste and Delete are built by one helper, `clipboardMenuItems` (`components/ContextMenu/clipboardMenuItems.tsx`), so the labels, icons and `formatShortcut` hints match in the editor, preview, text-field and tree menus. The terminal keeps its own Copy / Paste items, because its paste key differs per platform (`terminalPasteShortcut`).

| Item | macOS hint | Windows / Linux hint | Notes |
| --- | --- | --- | --- |
| Cut, Copy, Paste | ⌘X, ⌘C, ⌘V | Ctrl+X, Ctrl+C, Ctrl+V | |
| Delete (text) | ⌫ | Delete | Removes the selection; disabled without one; the clipboard is untouched |
| Delete (tree item) | ⌘⌫ | Delete | `isTreeDeleteKey` in `ProjectTree/treeKeyboard.ts`; runs the menu's own delete command (`deleteCommandFor`), confirmation included. Never on the project root row, never on an auto-repeat |

The tree's Cut, Copy and Paste keys act on the focused row – a file row too – and fall back to the selected folder; Paste on a file row (menu or key) lands in the file's folder (`PasteIntoParentFolderCommand`). The project root row shows no hints, because none of those keys act on it.

## DevTools

| Shortcut | Action |
|----------|--------|
| platform default for `toggleDevTools` | Toggle DevTools – Electron's `toggleDevTools` role in the View menu (`src/main/menu.ts`) |
| `F12` (development builds only) | Toggle DevTools (undocked) – `optimizer.watchWindowShortcuts` from `@electron-toolkit/utils`, attached to every window in `src/main/index.ts`. A packaged build does not use the helper and binds no `F12`; `watchPackagedShortcuts` (`src/main/menu.ts`) takes its place there |
| `CmdOrCtrl+R` / `CmdOrCtrl+Shift+R` | Reload and Force Reload of the active HTML preview tab, also while its page is hidden (`usePreviewReloadKey.ts`; `reloadItem()` and `setPreviewReloadHandler` in `menu.ts`). With no preview tab active: the window in a development build, nothing in a packaged one, where the key never reaches the menu. The View menu items, picked in the menu, reload the window there too |

`src/` sets no DevTools accelerator of its own and no inspect-element binding; the `toggleDevTools` role takes Electron's default. In `src/`, `Cmd/Ctrl+Shift+I` is the project tree's import-into-folder shortcut (see [project tree shortcuts](./user-guide/reference/keyboard-shortcuts.md#project-tree)).

## Conflicts

| Shortcut | Global handler | Monaco handler | Winner |
|----------|----------------|----------------|--------|
| `Cmd/Ctrl+B` | Toggle sidebar (`AppDockLayout.tsx`, bubble-phase `window` keydown listener) | Bold, in a Markdown file only – `CtrlCmd\|KeyB` → `formatBold()` (`CodeEditor.tsx`, `markdownFormatting.ts`) | Bold, while the editor of a Markdown file has focus |

In the source code tab of a Markdown file both handlers are registered, and Bold wins while the editor has focus: Monaco's keybinding service listens for `keydown` on the editor's own DOM node and, when a registered binding matches, calls `preventDefault()` and `stopPropagation()` (`standaloneServices.js` in the `monaco-editor` package), so the key never bubbles up to the `window` listener. Everywhere else, `Cmd/Ctrl+B` toggles the sidebar.

## Related

- [UI Components](./ui-components.md)
- [Editor](./editor/README.md)
- [Terminal](./terminal/README.md)
