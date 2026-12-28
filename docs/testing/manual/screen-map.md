<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Screen map

Where each control is, for an agent that tests on a real screen. It was read from the source in December 2026 (after v0.24.1), not from the screen: a difference that you see is a finding for this page or for the app. How to run the cases: [Manual test scenarios](./README.md).

**On this page:** [Window](#window-and-side-bars) · [Project tree](#project-tree) · [Tabs and editor](#file-tab-and-its-toolbar) · [Markdown preview](#markdown-preview-toolbar) · [HTML preview](#html-preview-toolbar) · [Browser tab](#browser-tab) · [Select mode](#select-mode) · [Comments](#comments) · [Terminal, agent status bar](#terminal-panel-and-agent-status-bar) · [Messages](#messages) · [Dialogs](#dialogs) · [Settings](#settings) · [Mermaid](#mermaid-diagram-and-viewer) · [Image viewer](#image-viewer-toolbar)

"–" means none. Shortcuts are macOS / Windows. Numbers such as "3rd" count from the left with all buttons in the row. In a narrow panel, buttons move into **More actions** (three dots), so zoom in and read the tooltip before you click.

## Window and side bars

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Project | Left activity bar (window edge), top | Two sheets of paper; lime line at the left edge when open | **Project (⌘B)** / **Project (Ctrl+B)** | <kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd> |
| Settings, "the gear" | Left activity bar, bottom | Gear | **Settings** | – |
| Terminal | Right activity bar (window edge), top; only with a project | Prompt sign `>_`; lime line at the right edge when open | **Terminal (⌘J)** / **Terminal (Ctrl+J)** | <kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd> |
| Home | Tab with only an icon in the tab strip | House | **Home** | – |
| New browser tab, "the globe button" | Tab strip, right after the last tab; only with a project | Globe with a small plus | **New browser tab** | <kbd>⌘T</kbd> / <kbd>Ctrl+T</kbd>, only with the focus in the tab area |
| Hidden tabs | Right end of the tab strip; only while a tab is not fully in view | Button; it opens a menu below it with one item per hidden tab: icon and name, a check mark for the active tab | **Hidden tabs** | Arrow keys, <kbd>Enter</kbd>, <kbd>Esc</kbd> |
| Open project / Change project, import | Home, 1st and 2nd button; import only with a project | Folder / two boxes with an arrow; sheet with an arrow | **Open project** / **Change project**; **Import...** (tooltip **Import a file**) | – |
| Recent projects | Home, under the buttons; a click on a row opens it | Folder, name, path, time; cross at the right end | **Recent Projects**; cross: **Remove from recent projects** | Arrow keys, <kbd>Enter</kbd> |
| Status bar: statistics | Each panel has its own bar. This one: bottom of an editor tab, left; selection at the right | Text only | **Words:** • **Characters:** • **Lines:** • **Reading time:**, then **Selected:** | – |
| Status bar: Git | Bottom of the project panel: branch left, counts right | Branch icon; `M1`, `U1`, `D1`, `A1`, `!1`; a warning triangle at the end above 10,000 files | Branch or **HEAD (detached)**; **Clean** without changes; triangle: **Too many changes - showing first 10,000 files** | – |

## Project tree

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| File filter, "the funnel" | Panel header (row 1, title **Project**), right end. When the filter is on, the chip **Markdown only** is beside the title | Funnel | **Show Filter Options** / **Hide Filter Options** | – |
| Filter choice | Under row 2 after a click on the funnel; label **Show** | Two cells, the active one has a lime line below | **All files**, **Markdown only** | Arrow keys |
| Change project | Row 2 (project name at the left), 1st button | Two boxes with an arrow; a folder with no project | **Change project** / **Open project** | – |
| Close project | Row 2, 2nd | Cross | **Close project** | – |
| New file, new folder, import | Row 2, 3rd, 4th, 5th | Sheet with a plus; folder with a plus; sheet with an arrow | **Create new markdown file**; **Create new folder**; **Import a file** | Import: <kbd>⇧⌘I</kbd> / <kbd>Ctrl+Shift+I</kbd> |
| Refresh | Row 2, 6th | Round arrow; it turns while it works | **Refresh (⌥⌘R)** / **Refresh (Ctrl+Alt+R)** | <kbd>⌥⌘R</kbd> / <kbd>Ctrl+Alt+R</kbd> |
| Folder arrow | Left of a folder name; the whole row is the click target | Arrow right (closed), down (open) | – | <kbd>→</kbd>, <kbd>←</kbd> |
| Sensitive mark, symlink mark | Before the name | Warning triangle; chain link | **Sensitive file - may contain credentials**; symlink: – | – |
| Git badge | Right after the name | Folder: small coloured dot. File: letter in a coloured square: `M` peach, `U` pale yellow, `D` pink, `A` lavender, `R` purple, `!` rose | – | – |
| Row marks | Whole row | Lime line at the left edge: selected folder. Lime underline: file of the active tab. Dimmed: cut item | – | – |

## File tab and its toolbar

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Tab | Strip at the top of the middle area | Markdown preview: name only. Source code: `<>` first. HTML preview and browser: globe first. Image: picture icon first | Name and path | – |
| Dirty mark, "unsaved mark" | In a file tab, before the name; also in the toolbar of a source code tab, left of **Wrap lines** | Round light dot (toolbar: ●) | – | – |
| Close cross of a tab | Right end of the tab. Hidden until you point at the tab; always there on an unsaved file tab and on the active browser tab | Cross | **Close**; browser tab **Close (⌘W)** / **Close (Ctrl+W)** | <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> |
| Preview issues | HTML preview tab, between name and cross; only with issues | Triangle and a number | List **Preview issues** after a click | – |
| Format buttons | Source code tab of a Markdown file, 1st–9th | **B**; *I*; S with a line; `<>`; chain link; picture; H1; dots with lines; numbers with lines | **Bold (⌘B)** / **(Ctrl+B)**; **Italic (⌘I)** / **(Ctrl+I)**; **Strikethrough**; **Inline Code**; **Insert Link (⌘K)** / **(Ctrl+K)**; **Insert Image**; **Heading 1**; **Bullet List**; **Numbered List** | As in the tooltip |
| Find | Source code tab: after the format buttons, else first. Preview: after Select mode | Magnifying glass | **Find (⌘F)** / **Find (Ctrl+F)** | <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> |
| Save state | Toolbar, after the empty gap | Text | **Auto-saving...**, **Reloaded from disk** | <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> saves |
| Open preview | Source code tab of a Markdown, HTML or SVG file: last button, right corner, after a separator | Eye | **Open preview** | – |
| Wrap lines | Source code tab, right part, before **Open preview** | Arrow that turns back under a line; highlighted when on | **Wrap lines** | – |
| Full width | Markdown preview, left of the exports | Arrow with two heads ↔; highlighted when on | **Full width** | – |
| Open as source | Last button, right corner, after a separator: Markdown preview, HTML preview, and image viewer for an SVG only | Sheet with `<>` | **Open as source** | – |
| Exports | Markdown preview, before **Open as source** | Sheet with an arrow down; sheet with lines | **Export to PDF**; **Export to Word** | – |
| Find bar | Top right corner over the text or page | Field, **Aa**, **ab**, count, up, down, cross. Browser tab: no **Aa** and **ab** | **Case sensitive (⌥⌘C)** / **(Alt+C)**, **Whole word (⌥⌘W)** / **(Alt+W)** | <kbd>Enter</kbd>, <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd>, <kbd>Esc</kbd> |
| Notices | Strip under the toolbar | Triangle or (i), text, buttons at the right | File changed on disk: **Reload from Disk**, **Keep My Version**, cross (**Dismiss – keeps your version, like Keep My Version**). Others: **Restore file**, **Close tab**, **Reload** or a cross (**Dismiss**) | – |

## Markdown preview toolbar

**Find**, **Full width**, **Open as source** and the exports are in the table above. These are only here.

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Select mode | 1st | Pointer in a square | **Select mode (⌘E or ⌥⌘M)** / **Select mode (Ctrl+E or Ctrl+Alt+M)** | <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> |
| Comment count, "the comment list button" | 3rd, after **Find** | Two speech bubbles, a number when more than 0, ▲ and a number for damaged ones | **Comments** with none, else such as **3 comments** | – |
| Unsaved band | Strip under the toolbar | Text and one button | **Save {file}** or **Go to source code** | – |

## HTML preview toolbar

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Select mode | 1st | Pointer in a square | As in the Markdown preview | <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> |
| Back (no Forward button) | 2nd | Arrow left | Starts with **Back**; its second line names the Forward key | <kbd>⌘[</kbd>, forward <kbd>⌘]</kbd> / <kbd>Alt+←</kbd>, <kbd>Alt+→</kbd> |
| Open links in this tab | 3rd | Pointer with click lines | **Open links in this tab – off: links open a new tab** / **– on: links replace this page** | – |
| Find | 4th | Magnifying glass | **Find (⌘F)** / **Find (Ctrl+F)** | <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> |
| Comment count | 5th | Two speech bubbles and a number | As in the Markdown preview | – |
| Permission chip | After the empty gap, right part | Text with a small ▸ | Such as **0 blocked · 0 allowed** | – |
| Host list | Under the toolbar after a click on the chip | Rows with **Allow**; then **Cancel**, **Confirm** | **Blocked on load**, **Cannot be allowed**, **No remote hosts requested** | <kbd>Esc</kbd> |
| Open in a browser tab, open in the default browser | After the chip and a separator, 1st and 2nd | App window; box with an arrow out | **Open {file} in a browser tab**; **Open in default browser** | – |
| Export to PDF | Last | Sheet with an arrow down | **Export to PDF** | <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> in the page |

## Browser tab

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Back, Forward | Row 1, 1st and 2nd | Arrow left, arrow right | **Back (⌘[)**, **Forward (⌘])** / **Back (Alt+←)**, **Forward (Alt+→)** | As in the tooltip |
| Reload / Stop loading | Row 1, 3rd | Round arrow / cross while loading | **Reload (⌘R)** / **Reload (Ctrl+R)**; **Stop loading** | <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> |
| Address badge | Row 1, left end inside the address box | Icon and word; a narrow tab hides the word | **Not secure**, **File** | – |
| Address field | Row 1, rest of the row | Text field | **Search DuckDuckGo or type an address** | <kbd>⌘L</kbd> / <kbd>Ctrl+L</kbd> |
| Select mode | Row 2, 1st | Pointer in a square | **Select mode (⌘E)** / **Select mode (Ctrl+E)** | <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> |
| Find in page | Row 2, 2nd, after a separator | Magnifying glass | **Find in page (⌘F)** / **Find in page (Ctrl+F)** | <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> |
| Page width | Row 2, 3rd | Screen, phone or tablet, with a small arrow down | Starts with **Page width:** | – |
| Open last capture, DevTools, open in the system browser | Row 2, 4th–6th, after a separator | Clock with an arrow back; `</>`; box with an arrow out | **Open last capture**; **DevTools (F12)** or **Show DevTools (F12)**; **Open {host} in your system browser** | DevTools: <kbd>F12</kbd> |
| "Clear data" button, the eraser | Row 2, 7th, after a separator | Eraser with a small arrow down | **Clear data**; menu: **Clear browsing data**, **Forget this project's browser data** | – |
| Zoom | Row 2, right end | Minus, percent, plus | **Zoom out (⌘-)**, **Reset zoom to 100% (⌘0)**, **Zoom in (⌘+)**; Windows with **Ctrl+** | <kbd>⌘-</kbd>, <kbd>⌘0</kbd>, <kbd>⌘+</kbd> / <kbd>Ctrl+-</kbd>, <kbd>Ctrl+0</kbd>, <kbd>Ctrl++</kbd> |
| Refused address | Between row 2 and the page | Line of text | Such as **Browser tabs can't open this file.** | – |
| Site question, "strip" | Between row 2 and the page, one row each | Site, question, buttons; a cross at the right end for permissions and pop-ups | Camera, microphone: **Block**, **Allow once**, **Allow**. Pop-up: **Allow once**, **Always allow for this site**. Page hangs: **Wait**, **Reload**. Cross of a permission: **Blocks this request until the page reloads** | <kbd>Esc</kbd> in the row |

## Select mode

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Violet label | Top centre of the page; in the Markdown preview it moves to the bottom when the pointer is near the top | Dark text on violet; not clickable | **Select mode · Esc to leave**, with the part in the middle; **Esc closes the menu** | <kbd>Esc</kbd> |
| Outline | Around the part under the pointer, and around the selected part | Violet line | – | Arrow keys move the selection |
| Actions, "the … button" | Just outside a corner of the selected part: top right, else bottom right, top left, bottom left. After selected words: behind the last one | Small violet square with three dots | **Actions** | <kbd>Enter</kbd>, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> |
| Select menu | Opens from the … button | Icons and text | **Open thread** (commented words only), **Add comment** (not on web pages), **Explain**, **Ask**, **Change**, **Prompt**, **Visualize** (Markdown only) | Arrow keys, <kbd>Enter</kbd> |

## Comments

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Comment icon, "pin" | Top right corner of the commented part | Small filled speech bubble: two lines (1 comment), a number (2–9), **9+**, **!** (damaged), **+3** (more in a crowded row) | Markdown: such as **1 comment on paragraph, line 5. Open.** | <kbd>⌥F9</kbd> / <kbd>Alt+F9</kbd> for the next |
| Not found icon, "ghost" | Right margin, near the old place; Markdown only | Dashed, no fill | **Comment not found, line {n}. Open.** | – |
| Comment window, new | Centre of the window | Dialog **Add comment**, field **Your comment** | Bottom right: **Cancel**, **Comment** | <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> |
| Comment window, thread | Centre of the window | Dialog **Comment thread**, field **Reply** | Bottom left: **Open in file**, **Resolve**, **Reply and resolve** (with text); bottom right: **Cancel**, **Reply** | <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> |
| Comment list, "drawer" | Opens from the comment count, at the right of the preview; a narrow panel is covered whole | Title **Comments**, cross at the right | Filter: **Open**, **Resolved**, **Problems**, each with a number. Below: **Show comment icons and underlines**, **Sort: File order** (or **Changed first**, **Latest activity**) | – |

## Terminal panel and agent status bar

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Capture buttons | Header (title **Terminal**), 1st–4th | Photo camera; app window; dashed square; webcam (round, on a foot) | **Capture screen**; **Capture window**; **Capture area**; **Capture photo** | – |
| Maximize terminal | 5th | Two arrows out; arrows in when on | **Maximize terminal (⇧⌘M)** / **Maximize terminal (Ctrl+Shift+M)** | <kbd>⇧⌘M</kbd> / <kbd>Ctrl+Shift+M</kbd> |
| Lock scroll to bottom | 6th | Open padlock; closed when on | **Lock scroll to bottom** / **Disable scroll lock** | – |
| Restart terminal | 7th | Round arrow | **Restart terminal** | – |
| Scroll to bottom | Last | Arrow down to a line | **Scroll to bottom** | – |

**Agent status bar:** bottom of the terminal panel, under the text; only while Claude Code data exists. From left to right: model (**Opus 5**), window badge (**200k** or **1M**), meter (green, amber, red), percent (**42%**). Tooltip of the whole bar: such as **84k / 200k**, maybe with **(inferred)**.

## Messages

| Name | Where | Look | How long |
|---|---|---|---|
| Info or success message, "toast" | Bottom left corner of the window; several are stacked, the newest lowest | Box: icon, title, text, cross at the top right (no tooltip); **×2** after the title for a repeat | 3 seconds, unless its caller sets another time |
| Warning | Same place | Same | 8 seconds or more |
| Error, or a message with a button | Same place | Same, maybe with a button under the text | Until you close it: cross, or <kbd>Esc</kbd> when it has focus |

The time stops while the pointer or the focus is on the message. Take the screenshot of a success message at once.

## Dialogs

All are in the centre of the window over a dimmed, blurred background. A click outside closes the comment windows and **Add files**, not the others here.

| Name | Buttons, left to right | Focus at the start |
|---|---|---|
| Question that loses or stops something, such as **Active terminal session** or **Restart terminal?** | **Cancel**, then the action (**Quit**, **Restart**) | **Cancel** |
| Other question | **Cancel**, then the action | The action |
| Prompt (**Ask**, **Change**, **Prompt**, **Visualize**) | Cross at the top right; bottom: **Cancel**, **Send** | The text field |
| New file, new folder, rename | **Cancel**, then the action | The text field |
| **File already exists** | **Skip**, **Keep both**, **Replace** | **Skip** |
| **Add files** (drop) | **Move**, **Copy**, **Import** as large rows; **Cancel** below | **Move** |
| **Save changes to {file}?**, or **Save changes to 2 files?** with their names: closing tabs or quitting with unsaved changes | **Don't save** at the left edge; **Cancel**, **Save** at the right | **Save** |
| **Discard your changes to {file}?**: the same, when the file changed on disk | **Discard my changes** at the left edge; **Cancel** at the right | **Cancel** |

## Settings

It fills the window. There is **no list at the left**: all sections are on one page, so scroll.

- **Close settings** (cross): top right, or <kbd>Esc</kbd>.
- Sections from top to bottom: **Editor**, **Project tree**, **Terminal**, **Git status**, **Logging**, **Transcription**, **Import tools**, **HTML preview**, **Comments**.

## Mermaid diagram and viewer

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| Direction buttons, **View fullscreen** | Top right over the diagram, only while you point at it; **View fullscreen** is last | **TB**, **TD**, **BT**, **LR**, **RL** (fewer for some kinds); two arrows out | **Top to Bottom**, **Top Down**, **Bottom to Top**, **Left to Right**, **Right to Left**; **View fullscreen** | – |
| Close; Edit diagram, "the pencil" | Viewer: top right; bottom right | Cross; large filled square with a pencil | **Close**; **Edit diagram** | <kbd>Esc</kbd> closes the viewer; with the edit panel open, only the panel |
| Zoom group | Edit panel header, left. No zoom buttons before the panel is open | Minus lens, percent, plus lens, square corners, round arrow back | **Zoom out (-)**, **Zoom in (+)**, **Fit to screen (F)**, **Reset view (0)** | <kbd>-</kbd>, <kbd>+</kbd>, <kbd>F</kbd>, <kbd>0</kbd> |
| Terminal group | Edit panel header, last group, after the directions | Arrow down to a line, round arrow, padlock | **Scroll to Bottom**, **Restart Terminal**, **Lock scroll to bottom** | – |
| Send | Edit panel, bottom right | Paper plane | **Send (⌘Enter)** / **Send (Ctrl+Enter)** | <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> |

## Image viewer toolbar

| Name | Where | Look | Tooltip or text | Shortcut |
|---|---|---|---|---|
| File facts, status | Left, 1st–4th; status after the empty gap, before zoom | Text | **Dimensions**, **File size**, **Format**, **Last updated from disk**; status such as **Reloaded from disk** | – |
| Zoom | Right part, 1st–3rd | Lens with a minus; percent; lens with a plus | **Zoom out (-)**; **Reset zoom (0)**; **Zoom in (+)** | <kbd>-</kbd>; <kbd>0</kbd>; <kbd>+</kbd> |
| Fit | 4th | Two arrows in (not "leave full screen") | **Fit to view (F)** | <kbd>F</kbd> |
| Export and copy | 5th–7th, after a separator | Picture with an arrow down, sheet with an arrow down, two sheets | **Export as PNG**, **Export as PDF**, **Copy to clipboard** | – |
| Full screen | Last, after a separator | Two arrows out; a cross in full screen | **Full screen** / **Exit full screen (Escape)** | <kbd>Esc</kbd> leaves |
