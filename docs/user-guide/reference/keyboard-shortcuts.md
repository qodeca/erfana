<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Use keyboard shortcuts

These are Erfana's app and panel shortcuts. The active panel matters: an editor command acts on the foreground tab, and a terminal command acts in the terminal.

Each box is one key combination, written the way the system shows it: on macOS with the symbols ⌃ Control, ⌥ Option, ⇧ Shift and ⌘ Command, on Windows spelled out with +. Outside the tables, macOS comes first: <kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd>.

**On this page**

- [App and windows](#app-and-windows)
- [Project tree](#project-tree)
- [Editor and Markdown preview](#editor-and-markdown-preview)
- [Terminal](#terminal)
- [HTML preview](#html-preview)
- [Image and diagram viewers](#image-and-diagram-viewers)
- [Dialogs and file picker](#dialogs-and-file-picker)
- [Menus](#menus)

## App and windows

| Action | macOS | Windows |
| --- | --- | --- |
| Show or hide Project sidebar | <kbd>⌘B</kbd> | <kbd>Ctrl+B</kbd> |
| Show or hide terminal | <kbd>⌘J</kbd> | <kbd>Ctrl+J</kbd> |
| Maximize terminal | <kbd>⇧⌘M</kbd> | <kbd>Ctrl+Shift+M</kbd> |
| Refresh project tree | <kbd>⌥⌘R</kbd> | <kbd>Ctrl+Alt+R</kbd> |
| New Window | <kbd>⇧⌘N</kbd> | <kbd>Ctrl+Shift+N</kbd> |
| New browser tab (with the focus in the tab area) | <kbd>⌘T</kbd> | <kbd>Ctrl+T</kbd> |
| Actual size; zoom in; zoom out | <kbd>⌘0</kbd>; <kbd>⌘+</kbd>; <kbd>⌘-</kbd> | <kbd>Ctrl+0</kbd>; <kbd>Ctrl++</kbd>; <kbd>Ctrl+-</kbd> |
| Minimize; hide; quit | <kbd>⌘M</kbd>; <kbd>⌘H</kbd>; <kbd>⌘Q</kbd> | <kbd>Ctrl+M</kbd>; none; **File > Exit** |
| Close window; full screen | Use the window close control; <kbd>⌃⌘F</kbd> | <kbd>Alt+F4</kbd>; <kbd>F11</kbd> |
| Move through recent projects on the Welcome tab; open one | <kbd>↑</kbd>; <kbd>↓</kbd>; <kbd>Home</kbd>; <kbd>End</kbd>; <kbd>Enter</kbd> or <kbd>Space</kbd> | Same |
| Close a message (toast) that has focus | <kbd>Esc</kbd> | Same |

The terminal shortcuts do nothing until a project is open. While the terminal has the focus, <kbd>⌘T</kbd> / <kbd>Ctrl+T</kbd> opens no browser tab: the terminal keeps the key. App shortcuts also do nothing behind an open dialog. While you edit a Markdown file as source, <kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd> makes text bold instead of toggling the sidebar. The View zoom commands zoom a focused HTML page first; otherwise they zoom the Erfana window. **Settings** has no opening shortcut: select the gear. <kbd>Esc</kbd> closes it. <kbd>Tab</kbd> reaches the recent-projects list as one stop. Closing a message puts focus back where it was.

## Project tree

| Action | macOS | Windows |
| --- | --- | --- |
| Import into selected folder | <kbd>⇧⌘I</kbd> | <kbd>Ctrl+Shift+I</kbd> |
| Cut; copy; paste selected files | <kbd>⌘X</kbd>; <kbd>⌘C</kbd>; <kbd>⌘V</kbd> | <kbd>Ctrl+X</kbd>; <kbd>Ctrl+C</kbd>; <kbd>Ctrl+V</kbd> |
| Delete the focused file or folder (asks first) | <kbd>⌘⌫</kbd> or <kbd>Delete</kbd> | <kbd>Delete</kbd> |
| Move to the previous or next row | <kbd>↑</kbd>; <kbd>↓</kbd> | Same |
| Move to the first or last row | <kbd>Home</kbd>; <kbd>End</kbd> | Same |
| Open a closed folder; on an open folder, move to its first item | <kbd>→</kbd> | Same |
| Close an open folder; otherwise move to the parent folder | <kbd>←</kbd> | Same |
| Open a file; open or close and select a folder | <kbd>Enter</kbd> | Same |
| Jump to a row by name | Type its first letters | Same |
| Open the row's menu | <kbd>⇧F10</kbd> or the <kbd>Menu</kbd> key | <kbd>Shift+F10</kbd> or the <kbd>Menu</kbd> key |

Cut, copy and paste act on the tree only while the tree has focus, so they never copy a folder you picked earlier when you meant the text selected elsewhere. They act on the focused row – a file too – and pasting on a file puts the item in that file's folder. <kbd>Delete</kbd> asks for the same confirmation as the menu's **Delete**; it does nothing on the project folder's own row or while you type in a text field. The whole tree is a single <kbd>Tab</kbd> stop: <kbd>Tab</kbd> enters it on the last row you used, and the next <kbd>Tab</kbd> leaves it. The arrow keys move focus without changing the selected folder; <kbd>Enter</kbd> or the pointer selects one. The row menu works like every other menu – see [Menus](#menus). Refresh and import are ignored while typing in a text field; import also needs a selected folder.

## Editor and Markdown preview

| Action | macOS | Windows |
| --- | --- | --- |
| Save active document; close active tab | <kbd>⌘S</kbd>; <kbd>⌘W</kbd> | <kbd>Ctrl+S</kbd>; <kbd>Ctrl+W</kbd> |
| Find; next; previous | <kbd>⌘F</kbd>; <kbd>⌘G</kbd>; <kbd>⇧⌘G</kbd> | <kbd>Ctrl+F</kbd>; <kbd>Ctrl+G</kbd>; <kbd>Ctrl+Shift+G</kbd> |
| Bold; italic; insert link (source of a Markdown file only) | <kbd>⌘B</kbd>; <kbd>⌘I</kbd>; <kbd>⌘K</kbd> | <kbd>Ctrl+B</kbd>; <kbd>Ctrl+I</kbd>; <kbd>Ctrl+K</kbd> |
| Copy; cut; paste text | <kbd>⌘C</kbd>; <kbd>⌘X</kbd>; <kbd>⌘V</kbd> | <kbd>Ctrl+C</kbd>; <kbd>Ctrl+X</kbd>; <kbd>Ctrl+V</kbd> |
| Delete selected text | <kbd>⌫</kbd> | <kbd>Delete</kbd> |
| Undo; redo; toggle comment | <kbd>⌘Z</kbd>; <kbd>⇧⌘Z</kbd>; <kbd>⌘/</kbd> | <kbd>Ctrl+Z</kbd>; <kbd>Ctrl+Shift+Z</kbd>; <kbd>Ctrl+/</kbd> |
| Move line; select next match; add cursor | <kbd>⌥↑</kbd> or <kbd>⌥↓</kbd>; <kbd>⌘D</kbd>; hold <kbd>⌥</kbd> and select | <kbd>Alt+↑</kbd> or <kbd>Alt+↓</kbd>; <kbd>Ctrl+D</kbd>; hold <kbd>Alt</kbd> and select |
| Command palette | <kbd>F1</kbd> | <kbd>F1</kbd> |

Toggle comment, move line, select next match, add cursor and the command palette are built into the Monaco editor component, not defined by Erfana.

<kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd> makes text bold while you edit a Markdown file in the [source code tab](editor.md#source-code-tab). Anywhere else it shows or hides the Project sidebar. Find next and previous with <kbd>⌘G</kbd> and <kbd>⇧⌘G</kbd> also work only while the editor has focus; in the find bar, use the keys below.

In the find bar, <kbd>Enter</kbd> moves to the next match, <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd> to the previous match, and <kbd>Esc</kbd> closes it. These option keys work while the find bar has focus:

| Option | macOS | Windows |
| --- | --- | --- |
| Toggle **Case sensitive** | <kbd>⌥⌘C</kbd> | <kbd>Alt+C</kbd> |
| Toggle **Whole word** | <kbd>⌥⌘W</kbd> | <kbd>Alt+W</kbd> |

**Whole word** does nothing in a view that does not support it.

## Comments

These keys work the same in the [HTML preview](html-preview.md#comments) and in the [Markdown preview](markdown-preview.md#comments). Select mode in the [built-in browser](built-in-browser.md#select-mode-and-send) uses <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>, the arrow keys, <kbd>Enter</kbd>, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> and <kbd>Esc</kbd> the same way. The source code tab has no Select mode and no comment keys.

| Action | macOS | Windows |
| --- | --- | --- |
| Turn Select mode on; leave it | <kbd>⌘E</kbd>; <kbd>Esc</kbd> | <kbd>Ctrl+E</kbd>; <kbd>Esc</kbd> |
| Turn Select mode on or off (kept for one more release) | <kbd>⌥⌘M</kbd> | <kbd>Ctrl+Alt+M</kbd> |
| In Select mode: select the part under the pointer | Mouse button | Mouse button |
| In Select mode: select the outlined part (the first arrow or <kbd>Enter</kbd> with nothing selected) | <kbd>↑</kbd>, <kbd>↓</kbd>, <kbd>←</kbd>, <kbd>→</kbd> or <kbd>Enter</kbd> | <kbd>↑</kbd>, <kbd>↓</kbd>, <kbd>←</kbd>, <kbd>→</kbd> or <kbd>Enter</kbd> |
| In Select mode: select the previous or next part at the same level | <kbd>←</kbd>; <kbd>→</kbd>, or <kbd>⇧Tab</kbd>; <kbd>Tab</kbd> | <kbd>←</kbd>; <kbd>→</kbd>, or <kbd>Shift+Tab</kbd>; <kbd>Tab</kbd> |
| In Select mode: select the outer part; the first part inside | <kbd>↑</kbd>; <kbd>↓</kbd> (<kbd>⌥↑</kbd>; <kbd>⌥↓</kbd> kept for one more release) | <kbd>↑</kbd>; <kbd>↓</kbd> (<kbd>Alt+↑</kbd>; <kbd>Alt+↓</kbd> kept for one more release) |
| In Select mode: open the Select menu for the selected part | <kbd>Enter</kbd>, <kbd>⇧F10</kbd> or <kbd>⌘E</kbd> | <kbd>Enter</kbd>, <kbd>Shift+F10</kbd>, the Menu key or <kbd>Ctrl+E</kbd> |
| In Select mode: close the menu, then clear the selection, then leave | <kbd>Esc</kbd> | <kbd>Esc</kbd> |
| Outside Select mode: open the preview's basic menu (**Copy**, **Select all**) | <kbd>⇧F10</kbd> | <kbd>Shift+F10</kbd> or the Menu key |
| Next or previous open comment, with focus anywhere in the panel | <kbd>⌥F9</kbd>; <kbd>⌥⇧F9</kbd> | <kbd>Alt+F9</kbd>; <kbd>Alt+Shift+F9</kbd> |
| Save a comment or send a reply | <kbd>⌘Enter</kbd> | <kbd>Ctrl+Enter</kbd> |

Every arrow moves the selection – its outline and its **…** button – and pointing with the mouse moves only the outline. <kbd>↓</kbd> always selects the first part inside; at an end nothing changes; in the built-in browser the violet label says why for a few seconds, such as **Nothing inside to select**. In the built-in browser <kbd>Tab</kbd> leaves the page instead of moving to the next part.

A comment, a reply and a thread open in a dialog in the middle of the window. It keeps focus until you close it with <kbd>Esc</kbd>, **Cancel** or by saving.

## Terminal

| Action | macOS | Windows |
| --- | --- | --- |
| Copy selection; paste | <kbd>⌘C</kbd>; <kbd>⌘V</kbd> | <kbd>Ctrl+C</kbd>; <kbd>Ctrl+V</kbd> |
| Explicit copy; paste | <kbd>⌃⇧C</kbd>; <kbd>⌃⇧V</kbd> | <kbd>Ctrl+Shift+C</kbd>; <kbd>Ctrl+Shift+V</kbd> |
| Paste (also) | – | <kbd>Shift+Insert</kbd> |
| Interrupt without selected text | <kbd>⌃C</kbd> | <kbd>Ctrl+C</kbd> |

On macOS the explicit copy and paste keys and the interrupt key use the Control key (⌃), not Command (⌘). On Windows and Linux, <kbd>Ctrl+C</kbd> copies text you selected in the terminal itself. With no selection, or when a full-screen program shows its own, it interrupts the program; use <kbd>Ctrl+Shift+C</kbd> there. Other keys go to the shell or program running in the terminal, so what they do depends on that program.

## HTML preview

| Action | macOS | Windows |
| --- | --- | --- |
| Back; Forward | <kbd>⌘[</kbd>; <kbd>⌘]</kbd> | <kbd>Alt+←</kbd>; <kbd>Alt+→</kbd> |
| Find; export PDF; close tab | <kbd>⌘F</kbd>; <kbd>⌘S</kbd>; <kbd>⌘W</kbd> | <kbd>Ctrl+F</kbd>; <kbd>Ctrl+S</kbd>; <kbd>Ctrl+W</kbd> |
| Enter page; return to toolbar | <kbd>Enter</kbd> or <kbd>Space</kbd>; <kbd>Esc</kbd> | Same |

For comment keys, see [Comments](#comments).

## Image and diagram viewers

| Action | macOS | Windows |
| --- | --- | --- |
| Image zoom in/out; reset; fit | <kbd>+</kbd> or <kbd>=</kbd>; <kbd>-</kbd>; <kbd>0</kbd>; <kbd>F</kbd> | Same |
| Image pan; leave full screen | Arrow keys; <kbd>Esc</kbd> | Same |
| Diagram zoom in/out; reset; fit | <kbd>+</kbd> or <kbd>=</kbd>; <kbd>-</kbd>; <kbd>0</kbd>; <kbd>F</kbd> | Same |
| Close the full-screen diagram; with its edit panel open, close only the panel | <kbd>Esc</kbd> | Same |

In the image viewer, the wheel zooms around the pointer, dragging pans, and double-selecting toggles fit and 100%. <kbd>F</kbd> fits the image; it does not enter full screen. <kbd>Home</kbd> is not a reset binding.

## Dialogs and file picker

| Action | macOS | Windows |
| --- | --- | --- |
| Submit prompt or send diagram chat | <kbd>⌘Enter</kbd> | <kbd>Ctrl+Enter</kbd> |
| Close or cancel | <kbd>Esc</kbd> | <kbd>Esc</kbd> |
| Move through file picker; choose file | <kbd>↑</kbd> or <kbd>↓</kbd>; <kbd>Enter</kbd> | Same |

In ordinary dialogs, <kbd>Enter</kbd> activates the focused button, even when it is **Cancel**. Prompts that delete, discard or quit open with focus on **Cancel**, so pressing <kbd>Enter</kbd> straight away keeps everything as it was. The question about unsaved changes opens on **Save** instead, unless the file also changed on disk; <kbd>Tab</kbd> moves focus and <kbd>Space</kbd> activates the focused control. The file picker also copies a selected path with <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd>.

## Menus

| Action | macOS | Windows |
| --- | --- | --- |
| Open the menu of the focused row, tab, editor, terminal or text field | <kbd>⇧F10</kbd> or the <kbd>Menu</kbd> key | <kbd>Shift+F10</kbd> or the <kbd>Menu</kbd> key |
| Move to the previous or next item; first or last item | <kbd>↑</kbd>; <kbd>↓</kbd>; <kbd>Home</kbd>; <kbd>End</kbd> | Same |
| Choose the focused item | <kbd>Enter</kbd> or <kbd>Space</kbd> | Same |
| Jump to an item by name | Type its first letters | Same |
| Close the menu | <kbd>Esc</kbd> or <kbd>Tab</kbd> | Same |

The <kbd>Menu</kbd> key works on every platform, on keyboards that have one. A menu opens with focus on its first item, and closing it puts focus back where it was. Greyed-out items can be reached but do nothing. **Cut**, **Copy**, **Paste** and **Delete** have the same names and shortcuts in every menu – the editor, the preview, the project tree and every text field – and the shortcut shown is the one that works on your platform. In the editor the menu opens under the text cursor, in the terminal at the terminal cursor. While the terminal has focus, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> opens the menu and is not sent to the program running there.
