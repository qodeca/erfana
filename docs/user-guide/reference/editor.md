<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Edit text files

You edit files in the source code tab: a Monaco text editor with a Find bar, document statistics and, for Markdown files, formatting buttons. Previews show a file and never edit its text.

**On this page**

- [Source code tab](#source-code-tab)
- [Editor commands](#editor-commands)
- [Formatting toolbar](#formatting-toolbar)
- [Find bar](#find-bar)
- [Statistics bar](#statistics-bar)
- [Save and close](#save-and-close)

## Source code tab

**What it does:** Shows the text of a file, lets you change it, and [saves by itself](#save-and-close). **How to reach it:** depends on the file:

| File | How its source opens |
| --- | --- |
| A text file without a preview, such as `.json` or `.ts` | Select it in the project tree. |
| Markdown, HTML and SVG | Select **Open as source**, the last button of the preview toolbar. |
| Any text file | Right-click it in the project tree and choose **Open as source**. |

The source opens in a tab of its own, and the preview stays open. **Open preview**, the last button of the source toolbar, goes back; it shows only for a file that has a preview. The preview shows your changes once they are saved.

**Wrap lines** breaks long lines at the edge of the tab. It is off at first, so long lines scroll sideways, and it changes only the tab you are in. When the toolbar is too narrow, the buttons that do not fit are in its **More actions** (…) menu.

## Editor commands

**What they do:** Monaco's built-in editing commands work, such as multiple cursors, undo and redo, and line operations. **How to reach them:** Focus the editor. Right-click, or press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>, to open Erfana's context menu. Erfana provides its own Find bar, not Monaco's find widget.

**Context menu items:** **Explain**, **Ask**, **Change**, **Prompt** and **Visualize** send the selected text to the CLI agent in the terminal. **Cut**, **Copy**, **Paste** and **Delete** stand above them, each with its shortcut. Every item except **Paste** needs a text selection; **Delete** removes the selected text without copying it. For the steps, see [Turn a selection into a prompt](../how-to/turn-a-selection-into-a-prompt.md).

## Formatting toolbar

**What it does:** Apply **Bold**, **Italic**, **Strikethrough**, **Inline Code**, **Insert Link**, **Insert Image**, **Heading 1**, **Bullet List**, or **Numbered List** to the selection. **How to reach it:** Open a Markdown file in its [source code tab](#source-code-tab), then select the toolbar control. Other file types have no formatting buttons or formatting shortcuts. With the editor focused, <kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd>, <kbd>⌘I</kbd> / <kbd>Ctrl+I</kbd> and <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd> apply bold, italic and link.

![Screenshot of the Markdown formatting toolbar.](../images/edit-and-preview/formatting-toolbar.png)

## Find bar

**What it does:** Searches the open document, and closes when you go to another tab; use next and previous controls, **Case sensitive**, and **Whole word**. **How to reach it:** <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>. <kbd>Enter</kbd> and <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd> move between matches, <kbd>Esc</kbd> closes it. With the find bar focused, <kbd>⌥⌘C</kbd> / <kbd>Alt+C</kbd> toggles case sensitivity and <kbd>⌥⌘W</kbd> / <kbd>Alt+W</kbd> whole word. See the [find-bar shortcut table](keyboard-shortcuts.md#editor-and-markdown-preview).

## Statistics bar

**What it does:** Shows word, character and line counts, and estimated reading time. When text is selected in the editor, it also shows the selection length. **How to reach it:** Look at the bottom of any source code tab or Markdown preview. Only the source code tab shows the selection length.

![Screenshot of the document statistics bar showing word, character, line and selection counts.](../images/edit-and-preview/stats-bar.png)

## Save and close

**What it does:** Autosave writes after two seconds idle and during continued editing at least every 30 seconds. <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> saves the active buffer; <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> closes the active tab. An unsaved tab asks before closing. If the file changes outside Erfana, a tab with no unsaved edits reloads it automatically; a tab with unsaved edits asks you to choose **Reload from Disk** or **Keep My Version**. While a tab shows its file as deleted, autosave waits; <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> still writes the file back.
