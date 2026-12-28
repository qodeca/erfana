<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Use the Erfana window

Erfana opens a project beside the editor and terminal. The Home tab and activity bars remain the main navigation controls.

**On this page**

- [Welcome and Home](#welcome-and-home)
- [Activity bars](#activity-bars)
- [Tabs](#tabs)
- [Status bars](#status-bars)

## Welcome and **Home**

**What it does:** With no project, the welcome view shows the app version, **Open project**, and your recent projects, newest first. It shows as many as fit the height of the window, so a taller window shows more; Erfana remembers the last 50. You can reopen a recent project or remove it from the list. Use the mouse or the keyboard: <kbd>Tab</kbd> to the list, then the arrow keys and <kbd>Enter</kbd>. The **Home** tab remains available after opening a project. **How to reach it:** Launch Erfana or select the Home tab. The project panel also offers **Change project** and **Close project**. Closing a project returns to the welcome view; it does not delete the folder. Before switching or closing, Erfana saves every edited tab. It asks first only about tabs that could not be saved, such as a file that changed on disk, or when the terminal is busy.

## Activity bars

**What they do:** The left bar opens **Project** and **Settings**. The right bar opens **Terminal** when a project is open. **How to reach them:** Select the icons on the window edges. Search is hidden; it is not an available feature.

![Screenshot of the left and right activity bars with Project and Terminal tooltips.](../images/the-window/activity-bars.png)

The two tooltips are shown together only for this picture; in the app they appear one at a time.

## Tabs

**What they do:** Open files appear as tabs. A modified tab shows an unsaved marker; source code, Markdown preview and image tabs show **(deleted)** when their files disappear from disk. **How to reach them:** Select a tab; select its close control or middle-select it to close. Right-click for **Close**, **Close Others**, or **Close All**. A tab with unsaved changes asks before closing: **Save**, **Don't save** or **Cancel**. When not all tabs fit, the **Hidden tabs** button at the end of the strip lists the ones that are not fully in view. A tab follows its file when you rename or move the file in the project tree.

![Screenshot of the tab context menu with Close, Close Others, and Close All.](../images/the-window/tab-menu.png)

## Status bars

**What they do:** The [statistics bar](editor.md#statistics-bar) reports words, characters, lines, reading time and, in the source code tab, the selection; the project Git bar reports branch and status when the project is a Git repository. While Claude Code runs, a separate [Claude Code context meter](claude-code-status-bar.md) can appear. **How to reach them:** Open a text file, the project tree, or a Claude Code terminal session respectively.
