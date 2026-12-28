<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Use the project tree

The left project panel shows files and folders in the open project. It offers creation, import, filtering and Git status, and works with the mouse or the keyboard.

**On this page**

- [Toolbar and filter](#toolbar-and-filter)
- [Git badges and status](#git-badges-and-status)
- [Special files and visibility](#special-files-and-visibility)
- [File actions](#file-actions)
- [Keyboard navigation](#keyboard-navigation)
- [Large projects](#large-projects)

## Toolbar and filter

**What they do:** **Create new markdown file**, **Create new folder**, **Import a file** and **Refresh** act on the tree or the selected folder. The toolbar buttons are icons; these labels are their tooltips, and the **Refresh** tooltip also shows its shortcut. The filter switches between **All files** and **Markdown only**; while **Markdown only** is on, the panel header says so. **How to reach them:** Project panel toolbar. To show the filter, select the funnel button in the panel header (**File filter**). Select a folder before importing with <kbd>⇧⌘I</kbd> / <kbd>Ctrl+Shift+I</kbd>; refresh with <kbd>⌥⌘R</kbd> / <kbd>Ctrl+Alt+R</kbd>.

The tree follows files that other programs, such as an agent in the terminal, add or remove. While Erfana runs one of its own file operations, it pauses that watch; when the operation ends, it reloads the tree once if something changed outside in the meantime. **Refresh** reloads the tree whenever you want.

Related issues: [#210](https://github.com/qodeca/erfana/issues/210).

## Git badges and status

**What they do:** File and folder badges show changed or untracked content. The status bar under the tree shows the branch, counts such as `M1` (one modified file), and **Clean** when there are no changes. A detached HEAD shows as **HEAD (detached)**. **How to reach them:** Open a Git project. Git status lists at most 10,000 changed files; past that, a warning icon says **Too many changes - showing first 10,000 files**. Polling fallback and interval are in [Settings](settings.md#git-status).

![Screenshot of the project tree with Git badges on changed files and the branch and change counts in the status bar.](../images/organise-files/tree.png)

## Special files and visibility

**What they do:** Sensitive-file and symlink icons distinguish those entries. Hidden patterns in `.erfana/settings.json` can extend or replace the built-in tree list; the watcher has its own ignore list. **How to reach them:** See [per-project settings](settings.md#per-project-settings). A hidden tree item may still exist on disk.

## File actions

**What they do:** Drag an item to another folder to move it; use Cut, Copy and Paste for file operations. A cut item is dimmed until you paste it. Dropping an item where it already is – on a sibling or on its own folder – does nothing. Drop from Finder or File Explorer and choose **Move**, **Copy** or **Import**. **Import** is offered only when at least one dropped file can be imported, and a drop of more than 100 files is refused with **Too many files** before that question. **Move** then asks once more in a system box that names the files and their folders, because the originals are removed from where they were; **Cancel** moves none of them. A large group is confirmed in boxes of ten files, and if any box is cancelled or cannot be shown, none of the drop's files are moved. A name clash offers **Skip**, **Keep both** or **Replace**; inside the project, by drag or paste, **Cancel** or **Replace**. **Replace** sends the old item to the Trash (Windows: the Recycle Bin). Open tabs follow a file that you rename or move here; deletion requires confirmation. File and folder names cannot contain `/ \ : * ? " < > |`. **How to reach them:** Drag onto the tree or use the [file and folder menus](menus.md#project-tree-context-menus). **Reveal in Finder** is labeled **Reveal in Explorer** on Windows and **Reveal in File Manager** on Linux.

## Keyboard navigation

**What it does:** The tree is one stop in the <kbd>Tab</kbd> order. Inside it, the arrow keys move between rows and open or close folders, <kbd>Enter</kbd> opens a file, or opens or closes a folder and selects it, and typing the first letters of a name jumps to it. <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> opens the focused row's menu. **How to reach it:** Press <kbd>Tab</kbd> until the tree has focus; the full list is in [keyboard shortcuts](keyboard-shortcuts.md#project-tree). Moving with the arrows does not change the selected folder; <kbd>Enter</kbd> does. The selected folder is the row with the lime edge, and it is where paste, **Create new markdown file** and import go. Opening a file does not select it.

## Large projects

**What it does:** The tree draws only the rows on screen, so a folder with thousands of files opens and scrolls without stalling the window. Build and cache folders that Erfana does not watch (such as `dist`, `build`, `.venv`, `.next` and `coverage`) still appear, but their contents are read only when you expand them. A project with more than 50,000 entries opens too: the remaining folders are read when you expand them. **How to reach it:** Expand a folder. While it is read, a **Loading…** line sits under it; **Could not read this folder** means the read failed. With **Markdown only** on, unread build folders stay hidden. To leave a big folder out of Erfana entirely, use [excluded folders](settings.md#excluded-folders). An excluded folder is never read when the tree loads, and changes inside it do not reach the tree.

Related issues: [#60](https://github.com/qodeca/erfana/issues/60), [#208](https://github.com/qodeca/erfana/issues/208), [#211](https://github.com/qodeca/erfana/issues/211).
