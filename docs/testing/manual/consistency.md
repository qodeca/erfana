<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Same look and behaviour

Cases that compare the parts of Erfana. One control must have the same place, icon, name, size, tooltip, menu and keys in each part. The rules come from the [design system](../../design-system/README.md). How to run and report: [Manual test scenarios](./README.md).

**How to compare.** Take a screenshot of each part at the same window size and put them side by side. In this chapter "the three views" are the Markdown preview (`md/comments.md`, **Preview Only**), the HTML preview (`comments.html`) and the browser tab (the test page). A difference is a **FAIL**, unless the case or a design card names it. Write the parts and both values in the result.

## UX-S1 – Toolbars

**Start:** the three views are open. **Covers:** PV-05, HP-03, BRW-03. **Design:** [toolbar](../../design-system/system/components/toolbar/index.html), [toolbar overflow](../../design-system/system/patterns/toolbar-overflow/index.html), [icon](../../design-system/system/components/icon/index.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S1.1 | 2 | Agent | Compare **Select mode** in the three views | The same icon and name. It is the first tool of its row (the second row in the browser tab) |
| UX-S1.2 | 2 | Agent | Compare the find button | The same icon, size and key in the tooltip |
| UX-S1.3 | 2 | Agent | Compare the comment count in both previews | The same icon, number style and tooltip form, such as "3 comments" |
| UX-S1.4 | 2 | Agent | Compare **Back** and **Forward** in the HTML preview and the browser tab | The same icon and place. Known difference: the HTML preview has Forward only as a key |
| UX-S1.5 | 2 | Agent | Compare the reload tool in the HTML preview and the browser tab | The same way to reload. Known difference: the HTML preview has a key and a menu item, but no button |
| UX-S1.6 | 2 | Agent | Compare the zoom controls of the browser tab and the image viewer | The same icons and order: smaller, number, larger. The number resets the zoom in both |
| UX-S1.7 | 3 | Agent | Measure buttons and icons in all toolbars | All buttons have one size and all icons have one size |
| UX-S1.8 | 2 | Agent | Compare **Export to PDF** in the Markdown preview and the HTML preview | The same icon, name and place at the end of the row |
| UX-S1.9 | 2 | Agent | Make each view narrow | No button is cut in half. Each hidden tool has another way: a menu or a key |

## UX-S2 – Tooltips

**Start:** as UX-S1. **Covers:** HP-03, BRW-03. **Design:** [tooltip](../../design-system/system/components/tooltip/index.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S2.1 | 2 | Agent | Point at one button in each toolbar, in the tree header and in the terminal header | The same box, text size and delay |
| UX-S2.2 | 2 | Agent | Compare how a key is written: **Select mode**, **Find**, **Back**, **Reload** | The same form everywhere, such as `Name (⌘F)` on macOS and `Name (Ctrl+F)` on Windows |
| UX-S2.3 | 2 | Agent | Point at a grey button in each view | Each tooltip gives the reason |
| UX-S2.4 | 2 | Agent | Look where the tooltip opens | It does not cover the button. It is never under a page |
| UX-S2.5 | 3 | Agent | Move the focus to a button with <kbd>Tab</kbd>, then press <kbd>Esc</kbd> | The tooltip opens on focus and <kbd>Esc</kbd> closes it |

## UX-S3 – Menus

**Start:** the three views, a terminal, an image and the tree. **Covers:** PV-05, BRW-01, MENU-06, MENU-07, KEY-15, KEY-26. **Design:** [menu](../../design-system/system/components/menu/index.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S3.1 | 1 | Agent | Open the right-click menu in: both previews, the browser page, the editor, the terminal, a text field, the tree, a tab | Each part has a menu of Erfana. No part has the grey menu of the system, and none opens nothing |
| UX-S3.2 | 2 | Agent | Compare **Copy**, **Paste**, **Cut** and **Select all** in all of them | The same names, icons, order and keys |
| UX-S3.3 | 2 | Agent | Look for menus where some items have an icon and some have none | None. In one menu all actions have an icon or none has |
| UX-S3.4 | 2 | Agent | Compare the letters: `Close Others` and `Select all` | Sentence case everywhere. Known fault: the tab menu has **Close Others** and **Close All**, and the tree menu has **New File** and **Import...**. Write FAIL until they change |
| UX-S3.5 | 2 | Agent | Compare a link menu in the browser page and in the terminal | **Open link in new tab**, **Open link in system browser**, **Copy link address**, in this order |
| UX-S3.6 | 1 | Agent | Open each menu with <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> | It opens at the element with the focus. <kbd>↓</kbd>, <kbd>Home</kbd>, <kbd>End</kbd>, <kbd>Enter</kbd> and <kbd>Esc</kbd> work the same |
| UX-S3.7 | 2 | Agent | Press the first letter of an item in three different menus | The highlight goes to this item in each |
| UX-S3.8 | 2 | Agent | Open a menu at the right and bottom edge of the window | The whole menu is visible |

## UX-S4 – Select mode

**Start:** the three views; Select mode is on in each. **Covers:** PV-07, HP-13, BRW-04, KEY-28, KEY-29. **Design:** [select bubble](../../design-system/system/components/select-bubble/index.html), [interaction](../../design-system/system/foundations/interaction.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S4.1 | 2 | Agent | Compare the violet label | The same place, colour and form: **Select mode · name · Esc to leave** |
| UX-S4.2 | 2 | Agent | Compare the outline and the **…** button on a selected paragraph | The same colour, thickness and corner |
| UX-S4.3 | 1 | Agent | Open the menu in each | **Explain**, **Ask**, **Change**, **Prompt** have the same order and icons. **Add comment** is first where it exists. Only Markdown has **Visualize** |
| UX-S4.4 | 1 | Agent | Press <kbd>↑</kbd>, <kbd>↓</kbd>, <kbd>→</kbd>, <kbd>←</kbd> in each | Parent, first inside, next, previous in all three |
| UX-S4.5 | 1 | Agent | Press <kbd>Esc</kbd> step by step in each | Menu, selection, mode: three steps in all three |
| UX-S4.6 | 2 | Agent | Right-click the selected part in each, then another part | The same result in all three: the Select menu opens at the pointer on the selected part, and nothing opens on another part |
| UX-S4.7 | 2 | Agent | Press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> with a part selected in each | The Select menu opens in all three |
| UX-S4.8 | 1 | Agent | Open **Ask** in each | The same dialog: title, field, hint, **Send**, and the line with the name of the terminal |
| UX-S4.9 | 1 | Agent | Send with only a shell in the terminal, from each view and from a diagram | The same message **Prompt not sent** with the same words |

## UX-S5 – Comments

**Start:** both previews with one open, one resolved and one changed comment. **Covers:** PV-07, HP-13, HP-14, KEY-20, KEY-30. **Design:** [drawer](../../design-system/system/patterns/drawer/index.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S5.1 | 2 | Agent | Compare the two **Add comment** dialogs and the two threads | The same title, fields, buttons and hints |
| UX-S5.2 | 2 | Agent | Compare the two **Comments** lists | The same filters, sort choices, tags and empty texts |
| UX-S5.3 | 2 | Agent | Compare the icon beside a part and the underline of words | The same icon, colour and place |
| UX-S5.4 | 1 | Agent | Compare the two blocks in the files | The same form: `<!-- erfana:comment v1`, `status:`, `comment by`, `@data` |
| UX-S5.5 | 2 | Agent | Press <kbd>⌥F9</kbd> / <kbd>Alt+F9</kbd> in both | The next thread opens in both |

## UX-S6 – Find bar

**Start:** `md/second.md`, `long.html`, the long web page, a Markdown file in the editor. The terminal has no find of its own. **Covers:** KEY-09, KEY-11.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S6.1 | 1 | Agent | Press <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> in each part | A bar opens at the top right of this part, with the focus in its field |
| UX-S6.2 | 2 | Agent | Compare the bars | The same order: field, options, count, up, down, close |
| UX-S6.3 | 2 | Agent | Look at **Aa** and **ab** | An option that a part does not support is grey with a reason, or is not there. Known difference: the browser tab has none |
| UX-S6.4 | 2 | Agent | Search `zzz` in each | **No results**, the same words |
| UX-S6.5 | 1 | Agent | Press <kbd>Enter</kbd>, <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd>, <kbd>Esc</kbd> in each | Next, previous, close in all |

## UX-S7 – Links

**Start:** a file with the same web link in each part. **Covers:** PV-04, HP-06, BRW-01, DLG-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S7.1 | 2 | Agent | Click a web link in the Markdown preview, the HTML preview and the terminal | Write what each does. Known difference: system browser at once; a question first; a browser tab |
| UX-S7.2 | 1 | Agent | Click a `javascript:` link in both previews and type it in the browser tab | It never runs, in no part |
| UX-S7.3 | 2 | Agent | Click a link to a missing file in both previews | Both tell you that the file was not found, in the same way |
| UX-S7.4 | 2 | Agent | Click a link to a project file with <kbd>⌘</kbd> / <kbd>Ctrl</kbd> held, in both previews | The file opens in a new tab or its own tab. The current tab stays |

## UX-S8 – Zoom

**Start:** the three views, an image, a full-screen diagram. **Covers:** HP-09, BRW-03, MM-03, IMG-03, IMG-06, KEY-18, KEY-19, KEY-24.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S8.1 | 1 | Agent | Press <kbd>⌘+</kbd> / <kbd>Ctrl++</kbd> and <kbd>⌘0</kbd> / <kbd>Ctrl+0</kbd> in the HTML preview and the browser tab | Only the page changes. Erfana keeps its size |
| UX-S8.2 | 2 | Agent | Press <kbd>⌘+</kbd> / <kbd>Ctrl++</kbd> in the Markdown preview | The whole window changes. This is the rule in the guide |
| UX-S8.3 | 2 | Agent | Press <kbd>+</kbd>, <kbd>-</kbd>, <kbd>0</kbd>, <kbd>F</kbd> in the image viewer and in a full-screen diagram | The same result in both |
| UX-S8.4 | 1 | Agent | Press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> in the HTML preview and in the browser tab | Only the page loads again in both. The project never closes |

## UX-S9 – Tabs, empty states and errors

**Start:** one tab of each kind. **Covers:** HP-05, HP-10, BRW-05, MM-02, MENU-06. **Design:** [tabs](../../design-system/system/components/tabs/index.html), [states](../../design-system/system/patterns/states/index.html), [feedback](../../design-system/system/components/feedback/index.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S9.1 | 2 | Agent | Compare the tabs | The same height, close button and tooltip form. The menu has the same items |
| UX-S9.2 | 2 | Agent | Compare a file icon in the tab and in the tree | The same icon for the same kind of file |
| UX-S9.3 | 2 | Agent | Compare a stopped HTML preview and a crashed or hung browser page | Both say what happened in plain words and have **Reload** |
| UX-S9.4 | 2 | Agent | Compare the empty states: no comments, empty browser tab, no project, no file open | One short sentence that says what to do next, in the same style and place |
| UX-S9.5 | 2 | Agent | Delete an open image, a Markdown file and an HTML page on the disk | Each tab tells you that the file is gone. No old content is shown as if it was new |
| UX-S9.6 | 2 | Agent | Cause one error message in each part | The same box, place and icon. An error stays until you close it |

## UX-S10 – Dialogs

**Start:** the project is open. **Covers:** KEY-20, KEY-22, MM-03. **Design:** [dialog](../../design-system/system/patterns/dialog/index.html), [button](../../design-system/system/components/button/index.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S10.1 | 2 | Agent | Compare these dialogs: new file, delete, add comment, ask, clear browsing data, close an unsaved tab | The same place of the title, close button and buttons. **Cancel** is always called **Cancel** |
| UX-S10.2 | 1 | Agent | Press <kbd>Esc</kbd> in each | It closes and nothing is changed |
| UX-S10.3 | 1 | Agent | Look at the focus in dialogs that delete | It is on **Cancel**, and the button that deletes is named after the action |
| UX-S10.4 | 2 | Agent | Press <kbd>Tab</kbd> many times in an open dialog | The focus stays in the dialog |
| UX-S10.5 | 2 | Agent | Close a dialog with <kbd>Esc</kbd> | The focus goes back to the control that opened it |
| UX-S10.6 | 2 | Agent | Press <kbd>Esc</kbd> in **Settings**, in the full-screen image and in a full-screen diagram | **Settings** and the image close. Known difference: the diagram stays open and closes only with its close button |
| UX-S10.7 | 1 | Agent | Open a dialog over the HTML preview and over the browser tab | The dialog is over the page in both |

## UX-S11 – Focus, colours and words

**Start:** any project. **Covers:** KEY-27. **Design:** [focus](../../design-system/system/foundations/focus.html), [theme](../../design-system/system/foundations/theme.html), [writing](../../design-system/system/foundations/writing.html).

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| UX-S11.1 | 1 | Agent | Press <kbd>Tab</kbd> through toolbars, tree, tabs, terminal header and settings | Each control shows the same focus ring |
| UX-S11.2 | 2 | Agent | Look at corners of buttons, menus, dialogs and messages | All corners are square |
| UX-S11.3 | 2 | Agent | Read all labels in the three views and in **Settings** | Sentence case, no long dash (U+2014), no ellipsis at the end of a menu item or a button. The known faults of UX-S3.4 count here too |
| UX-S11.4 | 2 | Agent | Compare the words for one thing in all parts, such as "Select mode", "browser tab", "comment" | One name for one thing |
| UX-S11.5 | 2 | Agent | Set the system to a light theme | Erfana stays dark. Pages keep their own colours |
| UX-S11.6 | 2 | Agent | Move the focus to a message and press <kbd>Esc</kbd> | Only this message closes |

## Test data

| File | Content |
|---|---|
| `md/comments.md`, `md/second.md`, `md/guide.md` | See the [Markdown preview chapter](./markdown-preview.md) |
| `comments.html`, `long.html`, `hang.html`, `links.html` | See the [HTML preview chapter](./html-preview.md) |
| `web/index.html`, `web/long.html`, `web/hang.html` | See the [browser chapter](./browser-tab.md) |
| `assets/picture.png` | Any small picture |
| A long terminal text | `seq 1 500` in the terminal |
