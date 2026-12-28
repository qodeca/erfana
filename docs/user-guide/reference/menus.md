<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Use menus

The app menu provides window, editing and view commands. Right-click menus act on the tab, tree item or selected text beneath the pointer; unavailable actions are disabled. Most right-click menus also open from the keyboard: press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>, or the <kbd>Menu</kbd> key, on the focused tab, tree row, editor, terminal or text field, then use the arrow keys and <kbd>Enter</kbd> – see [keyboard shortcuts](keyboard-shortcuts.md#menus).

**On this page**

- [Erfana menu (macOS)](#erfana-menu-macos)
- [File menu](#file-menu)
- [Edit menu](#edit-menu)
- [View menu](#view-menu)
- [Window menu](#window-menu)
- [Tab context menu](#tab-context-menu)
- [Project tree context menus](#project-tree-context-menus)
- [Editor and preview context menus](#editor-and-preview-context-menus)
- [Terminal and text-box context menus](#terminal-and-text-box-context-menus)

## Erfana menu (macOS)

**What it does:** **About** shows app information; **Hide**, **Hide Others** and **Show All** use macOS window management, and **Quit** quits the app. **How to reach it:** the **Erfana** menu in the system menu bar. **Limits:** macOS only; Windows puts **Exit** in **File**, and Linux puts **About** and **Quit** there.

## File menu

**What it does:** **New Window** (<kbd>⇧⌘N</kbd> / <kbd>Ctrl+Shift+N</kbd>) opens another Erfana window. **New browser tab** (<kbd>⌘T</kbd> / <kbd>Ctrl+T</kbd>) opens a tab of the [built-in browser](built-in-browser.md#opening-a-browser-tab). **Open project** lets you choose a project folder; while a project is open, the item is **Change project** and works like the button in the [project header](../how-to/open-a-project.md#change-or-close-a-project). On Windows, **Exit** quits the app; on Linux, **About** shows app information and **Quit** quits the app. **How to reach it:** **File** in the app menu. Opening a project that is already open in another window focuses that window instead.

## Edit menu

**What it does:** **Undo**, **Redo**, **Cut**, **Copy**, **Paste**, and **Select All** act on the control that has the focus: a text field, the source code tab or a web page. **How to reach it:** **Edit** in the app menu. The menu shows the keys of your operating system.

## View menu

**What it does:** **Reload** and **Force Reload** load the page again when an HTML preview is on screen, else they redraw the app; **Toggle Developer Tools** opens or closes developer tools; **Actual Size**, **Zoom In**, **Zoom Out** change zoom; **Toggle Full Screen** changes the window display. Reload also closes the project open in that window; open it again from Recent Projects. **How to reach it:** **View**. Zoom keys are <kbd>⌘0</kbd>, <kbd>⌘+</kbd>, <kbd>⌘-</kbd> / <kbd>Ctrl+0</kbd>, <kbd>Ctrl++</kbd>, <kbd>Ctrl+-</kbd>. When an HTML page has focus, zoom applies to that page first.

## Window menu

**What it does:** **Minimize** and **Zoom** manage the window; macOS also has **Bring All to Front**, while Windows and Linux have **Close**. Linux has **Maximize** in place of **Zoom**; choose it again to get the old size back. **How to reach it:** **Window** in the app menu. Platform window-management keys follow the operating system.

## Tab context menu

**What it does:** **Close** closes this tab, **Close Others** closes the other tabs, and **Close All** closes all tabs. **How to reach it:** right-click a tab. If files have unsaved changes, one question names them and offers **Save**, **Don't save** and **Cancel**.

![Screenshot of the tab context menu with Close, Close Others and Close All.](../images/the-window/tab-menu.png)

## Project tree context menus

**What they do:** Folder menus offer **Cut**, **Copy**, **Paste** (when the clipboard has items), **New File**, **New Folder**, **Rename**, **Import...**, **Delete**, and **Reveal in Finder** or **Reveal in Explorer** (Linux: **Reveal in File Manager**). File menus offer **Cut**, **Copy**, **Paste** (when the clipboard has items – it pastes into the file's folder), **Rename**, **Delete**, and the same platform-specific **Reveal** action. **Cut**, **Copy**, **Paste** and **Delete** show their shortcuts; the project folder's own row shows none, because those keys do not act on it. The menu of every text file starts with **Open as source**, which opens the [source code tab](editor.md#source-code-tab); an HTML file also has **Open in default browser**. **How to reach them:** right-click a file or folder in the tree. **Delete** asks for confirmation, then moves the item to the Recycle Bin on Windows, the Trash on macOS or the trash on Linux, where you can restore it. Deleting a folder also moves everything inside it. When the item cannot go there – a network drive, a WSL path, or no trash – a second prompt asks before **Delete permanently** removes it for good; **Cancel** keeps it. An item in use – a file open in another program, or a folder a terminal is working in – shows an error asking you to close it, and is not offered for permanent delete.

![Screenshot of the folder context menu in the project tree, from Cut to Reveal in Finder.](../images/organise-files/folder-menu.png)
![Screenshot of the HTML-file context menu with Open as source and Open in default browser.](../images/organise-files/html-file-menu.png)

Related issues: [#431](https://github.com/qodeca/erfana/issues/431).

## Editor and preview context menus

**What they do:** With selected text, the editor menu offers **Cut**, **Copy**, **Paste** and **Delete**, then **Explain**, **Ask**, **Change**, **Prompt** and **Visualize**. The clipboard items show their shortcuts. The prompt actions send text to the agent running in the terminal and press <kbd>Enter</kbd>. **How to reach them:** right-click in the editor. Without a selection the menu still opens, with the items that need one greyed out. See [prompt templates](prompt-templates.md).

Outside Select mode, a right-click in the Markdown preview or the HTML preview offers only **Copy** <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd> and **Select all** <kbd>⌘A</kbd> / <kbd>Ctrl+A</kbd>. **Copy** is greyed out when no words are selected. In the HTML preview this menu appears only while comments are turned on in [Settings > Comments](settings.md#comments).

In Select mode, in either preview or the built-in browser, a press of the mouse button selects an element and gives it a small **…** button; the button, or <kbd>Enter</kbd> on the selected element, opens the **Select menu**. So does a right-click on what is selected; anywhere else in Select mode a right-click does nothing. The menu holds only actions, in one order: **Open thread** when the words already have a comment, **Add comment**, then **Explain**, **Ask**, **Change** and **Prompt**, and in the Markdown preview **Visualize**. No item ends in "…": an item that needs more words opens a dialog. The built-in browser shows **Add comment** only on a project file (see [Select mode and send](built-in-browser.md#select-mode-and-send)). Where a menu reaches over a web page, the page stays on screen and live around it.

## Terminal and text-box context menus

**What they do:** The terminal menu offers **Copy** and **Paste**; on a web link also **Open link in new tab**, **Open link in system browser** and **Copy link address**, and on a file path **Open** and **Reveal in Finder** (Windows: **Reveal in Explorer**; Linux: **Reveal in File Manager**). Opened with the keyboard, it takes the link at the text cursor, else the one under the pointer; every text field – in dialogs, Settings, the search bar and comment boxes – offers **Cut**, **Copy**, **Paste**, and **Delete**, with their shortcuts. **Delete** removes the selected text without copying it. **How to reach them:** right-click in the relevant control, or press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> in a text field. Cut, Copy and Delete require a selection; a read-only field offers only **Copy**, and a password field never offers **Cut** or **Copy**.
