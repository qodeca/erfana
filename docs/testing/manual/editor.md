<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Manual tests: editor

Cases for writing text: view modes, formatting, find, statistics, saving and files that change on the disk. The rules and the columns are in the [README](./README.md). The files are in [Test data](#test-data). The preview itself is in [Markdown preview and Mermaid](./markdown-preview.md).

**Outside** means a terminal or another program that is not Erfana. "On the disk" means: check with `cat` outside.

**Keep a tab unsaved.** Autosave writes after 2 seconds. To have time, delete the file outside, wait for **(deleted)** on the tab, then type: autosave waits while the file is gone. To get a conflict, then make the file again outside with other text.

## ED-S1 – View modes

**Start:** `editor-test` is open and no file is open. **Covers:** ED-02, ED-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S1.1 | 2 | Agent | Open `basic.md` from the tree. | It opens in **Preview Only** |
| ED-S1.2 | 2 | Agent | Select **Editor Only**, **Split Horizontal (Preview Top)**, **Split Vertical (Side by Side)** and **Preview Only**. | In order: the editor only; the preview above the editor; the editor left of the preview; the preview only. The active button is marked each time |
| ED-S1.3 | 3 | Agent | Open `script.js`. | It opens in the editor, not in a preview |
| ED-S1.4 | 1 | Agent | In **Editor Only** type `mode-1` and select **Split Vertical**, then **Preview Only**, then **Editor Only**, all at once. | The text `mode-1` is in every view, and after 3 seconds on the disk |
| ED-S1.5 | 2 | Agent | In **Split Vertical** type a new heading. | The preview shows it after a moment |
| ED-S1.6 | 2 | Agent | Open `long.md` in **Split Vertical**. Scroll the editor to **Section 40**. | The preview shows **Section 40** |
| ED-S1.7 | 2 | Agent | Scroll the preview to **Section 10**. | The editor shows **Section 10** |
| ED-S1.8 | 2 | Agent | Do ED-S1.6 in **Split Horizontal**. | Both panes show **Section 40** |
| ED-S1.9 | 3 | Agent | Drag the line between the panes. Then scroll the editor. | The panes change their size, and they still scroll together |
| ED-S1.10 | 2 | Agent | Make the window narrow. Open the **More actions** (…) menu of the toolbar. | The buttons that do not fit are in the menu, and **Preview Only** works from there |
| ED-S1.11 | 3 | Agent | Open `empty.md` in each view. | No view shows an error, and you can type in the editor |

## ED-S2 – Write and edit

**Start:** `edit.md` is open in **Editor Only**. **Covers:** ED-01, KEY-13, KEY-14.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S2.1 | 1 | Agent | Type `Zażółć gęślą jaźń – 你好` in a new line. Wait 3 seconds. | The text in the editor and on the disk is exactly the same |
| ED-S2.2 | 2 | Agent | Press <kbd>F1</kbd>, type `sort lines asc` and press <kbd>Enter</kbd> with the lines `c`, `a`, `b` selected. | The command list opens, and the lines are `a`, `b`, `c` |
| ED-S2.3 | 2 | Agent | Put the text cursor in `apple` and press <kbd>⌘D</kbd> / <kbd>Ctrl+D</kbd> two times. Type `pear`. | Two places change to `pear` at the same time |
| ED-S2.4 | 2 | Agent | Put the text cursor in line 2 and press <kbd>⌥↓</kbd> / <kbd>Alt+↓</kbd>, then <kbd>⌥↑</kbd> / <kbd>Alt+↑</kbd>. | The line moves down, then back |
| ED-S2.5 | 3 | Agent | Hold <kbd>⌥</kbd> / <kbd>Alt</kbd> and click two places. Type `x`. | `x` shows in both places |
| ED-S2.6 | 3 | Agent | Select a line and press <kbd>⌘/</kbd> / <kbd>Ctrl+/</kbd> two times. | The line becomes a comment, then normal text |
| ED-S2.7 | 1 | Agent | Type three lines. Press <kbd>⌘Z</kbd> / <kbd>Ctrl+Z</kbd> until the file is as before, then <kbd>⇧⌘Z</kbd> / <kbd>Ctrl+Shift+Z</kbd>. | The lines go away and come back |
| ED-S2.8 | 1 | Agent | Type a line, wait for autosave, then press undo. | Undo still works after a save |
| ED-S2.9 | 2 | Agent | Select a word. Copy it, move, paste it. Cut it and paste it again. | The word is in each place that you pasted |
| ED-S2.10 | 2 | Agent | Copy text in another program and paste it into the editor. Copy text in the editor and paste it in the other program. | The text is the same both ways, with its line breaks |
| ED-S2.11 | 1 | Agent | Select text, press <kbd>⌘X</kbd> / <kbd>Ctrl+X</kbd> and then undo. | The text comes back |
| ED-S2.12 | 3 | Agent | Click in the text. Look for a second find window of the editor after <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>. | Only the find bar of Erfana shows |

## ED-S3 – Formatting

**Start:** `edit.md` is open in **Editor Only**. Undo after each case. **Covers:** ED-03, KEY-12.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S3.1 | 2 | Agent | Point at each formatting button. | **Bold**, **Italic**, **Strikethrough**, **Inline Code**, **Insert Link**, **Insert Image**, **Heading 1**, **Bullet List**, **Numbered List** and **Find**. **Bold**, **Italic**, **Insert Link** and **Find** show a shortcut |
| ED-S3.2 | 2 | Agent | Select `apple` and use **Bold**, **Italic**, **Strikethrough** and **Inline Code**, with undo between them. | `**apple**`, `*apple*`, `~~apple~~` and `` `apple` `` |
| ED-S3.3 | 2 | Agent | Select `apple` and use **Insert Link**, undo, then **Insert Image**. | `[apple](url)`, then `![apple](url)` |
| ED-S3.4 | 2 | Agent | Select one full line and use **Heading 1**. | The line starts with `#` and a space |
| ED-S3.5 | 2 | Agent | Select the lines `c`, `a`, `b` and use **Bullet List**, undo, then **Numbered List**. | `- c`, `- a`, `- b`, then `1. c`, `2. a`, `3. b` |
| ED-S3.6 | 2 | Agent | Select `apple` and press <kbd>⌘I</kbd> / <kbd>Ctrl+I</kbd>, undo, then <kbd>⌘K</kbd> / <kbd>Ctrl+K</kbd>. | `*apple*`, then `[apple](url)` |
| ED-S3.7 | 3 | Agent | With no selection use **Insert Link** in an empty line. | `[link text](url)` |
| ED-S3.8 | 2 | Agent | Look at the toolbar in all four views. | The formatting buttons show only in **Editor Only** and **Split Vertical** |
| ED-S3.9 | 1 | Agent | Use **Bold** and wait 3 seconds. | The change is on the disk: a toolbar change is saved like typed text |

## ED-S4 – Find

**Start:** `find.md` is open in **Editor Only**. **Covers:** ED-04, KEY-09, KEY-10, KEY-11.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S4.1 | 2 | Agent | Press <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> and type `cat`. | The matches are marked, and the bar says **1 of 5** |
| ED-S4.2 | 2 | Agent | Press <kbd>Enter</kbd> two times, then <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd> once. | **3 of 5**, then **2 of 5**, and the view goes to each match |
| ED-S4.3 | 3 | Agent | Press <kbd>Enter</kbd> on the last match. | The first match is next |
| ED-S4.4 | 2 | Agent | Select **Case sensitive** (`Aa`). | **4** matches are left |
| ED-S4.5 | 2 | Agent | Select **Whole word** (`ab`) also. | **3** matches are left |
| ED-S4.6 | 2 | Agent | With the find field focused press <kbd>⌥⌘C</kbd> / <kbd>Alt+C</kbd> and <kbd>⌥⌘W</kbd> / <kbd>Alt+W</kbd>. | Each key turns its option off or on, and no letter is typed into the field |
| ED-S4.7 | 2 | Agent | Type `zebra`. | **No results**, and the next and previous buttons are greyed out |
| ED-S4.8 | 2 | Agent | Press <kbd>Esc</kbd>. | The bar and the marks go away, and the focus is back in the text |
| ED-S4.9 | 2 | Agent | Search `cat` and click in the editor. Press <kbd>⌘G</kbd> / <kbd>Ctrl+G</kbd>, then <kbd>⇧⌘G</kbd> / <kbd>Ctrl+Shift+G</kbd>. | The next match, then the one before it |
| ED-S4.10 | 2 | Agent | Select `Dog` in the text and press <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>. | `Dog` is in the find field |
| ED-S4.11 | 2 | Agent | Search `a.c` and then `(`. | Only the exact text matches: `.` does not mean "any letter", and no error shows |
| ED-S4.12 | 2 | Agent | Select **Preview Only** and search `cat`. | The matches are marked in the preview, and next and previous work |
| ED-S4.13 | 2 | Agent | With the find bar open and some matches, select another Markdown tab, then press <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> | The find bar closes with the first tab. In the second tab it opens empty, with no count of the old file |
| ED-S4.14 | 1 | Agent | With the find bar open, type in the find field and wait 3 seconds. | The text of the file does not change |

## ED-S5 – Statistics bar

**Start:** `stats.md` is open in **Editor Only**. **Covers:** ED-05.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S5.1 | 2 | Agent | Read the bar under the text. | **Words: 5**, **Characters: 23**, **Lines: 2**, **Reading time: 1 min** |
| ED-S5.2 | 2 | Agent | Select `one two`. | The bar also shows **Selected: 7 chars** |
| ED-S5.3 | 2 | Agent | Click in the text so that nothing is selected. | The selection part goes away |
| ED-S5.4 | 2 | Agent | Add the word `six` at the end. | **Words: 6** |
| ED-S5.5 | 3 | Agent | Open `empty.md`. | No error shows, and the word count is 0 |

## ED-S6 – Right-click menu

**Start:** `edit.md` is open in **Editor Only**, and an agent runs in the terminal. **Covers:** ED-06, KEY-13, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S6.1 | 2 | Agent | Select a line and right-click it. | **Cut**, **Copy**, **Paste** and **Delete** with shortcuts, then **Explain**, **Ask**, **Change**, **Prompt** and **Visualize** |
| ED-S6.2 | 2 | Agent | Right-click with no selection. | The menu opens. Only **Paste** can be used |
| ED-S6.3 | 2 | Agent | Select `apple`, use **Cut**, move the text cursor and use **Paste** in the menu. | `apple` is at the new place only |
| ED-S6.4 | 1 | Agent | Copy `keep-me`. Select `apple` and use **Delete** in the menu. Paste. | `apple` is gone, and the pasted text is `keep-me` |
| ED-S6.5 | 2 | Agent | Press undo after **Delete**. | The text comes back |
| ED-S6.6 | 2 | Agent | Press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> in the text. | The menu opens under the text cursor |
| ED-S6.7 | 2 | Agent | Select a line and use **Explain**. | The prompt with the file and the line is in the terminal and is sent |
| ED-S6.8 | 2 | Agent | Select a line, use **Ask**, then press <kbd>Esc</kbd>. | The dialog closes and nothing is sent to the terminal |

## ED-S7 – Save

**Start:** `edit.md` and `basic.md` are open in **Editor Only**. **Covers:** ED-08, APP-12, KEY-07, KEY-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S7.1 | 1 | Agent | Type `auto-1`. Wait 4 seconds and do not press a key. | `auto-1` is on the disk, and the unsaved marker is gone |
| ED-S7.2 | 1 | Person | Type without a break of 2 seconds for 40 seconds. Read the file outside while you type. | After at most about 30 seconds a part of the new text is on the disk |
| ED-S7.3 | 1 | Agent | Type `hand-1` and press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> at once. | `hand-1` is on the disk |
| ED-S7.4 | 1 | Agent | Delete both files outside and type in both tabs. Press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> in `edit.md`. | Only `edit.md` comes back on the disk: the key saves only the tab in front |
| ED-S7.5 | 2 | Agent | With two saved tabs, press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd>. | One tab closes, the one in front |
| ED-S7.6 | 1 | Agent | Keep `edit.md` unsaved. Press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd>. | **Unsaved Changes** says **File "edit.md" has unsaved changes. Close anyway?** |
| ED-S7.7 | 1 | Agent | Press <kbd>Enter</kbd> at once in that dialog. | The tab stays open with the text |
| ED-S7.8 | 1 | Agent | Press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> again and select **Close Without Saving**. | The tab closes, and the text is not written to the disk |
| ED-S7.9 | 1 | Agent | Type a word and select another tab at once. Wait 4 seconds. | The word is on the disk: a tab in the back is saved too |
| ED-S7.10 | 1 | Mac | Run `chmod 555 locked` outside. Type in `locked/file.md` and wait 5 seconds. | **Save failed** says that the changes are still in the editor, or the text is on the disk. It never shows as saved when it is not |
| ED-S7.11 | 1 | Mac | After a failed save run `chmod 755 locked` and type one more letter. Wait 4 seconds. | The full text is on the disk |
| ED-S7.12 | 1 | Agent | Open `crlf.md`, change one word and save. Run `git diff --stat` outside. | Only one line changed: the line ends of the other lines are the same |
| ED-S7.13 | 2 | Agent | Open `basic.md`, select each view, change nothing and close it. | `git status` shows no change for the file |
| ED-S7.14 | 2 | Agent | Change text in `link.md`, a link to `basic.md`, and wait 4 seconds. | `basic.md` has the change, and `link.md` is still a link |

## ED-S8 – The file changes on the disk

**Start:** `basic.md` is open in **Editor Only**. **Covers:** APP-13, ED-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S8.1 | 1 | Agent | With no unsaved text run `echo "line from outside" >> basic.md` outside. | The tab shows the new line by itself, with no question |
| ED-S8.2 | 1 | Agent | Delete the file outside. Type `mine`. Make the file again outside with `echo theirs > basic.md`. | The notice **basic.md changed on disk.** has **Reload from Disk** and **Keep My Version** |
| ED-S8.3 | 1 | Agent | Wait 35 seconds and do not select a button. | The file on the disk still says `theirs`: autosave waits |
| ED-S8.4 | 1 | Agent | Select **Reload from Disk**. | The editor shows `theirs`, and the tab has no unsaved marker |
| ED-S8.5 | 1 | Agent | Do ED-S8.2 again and select **Keep My Version**. Wait 4 seconds. | The editor and the disk have your text with `mine` |
| ED-S8.6 | 2 | Agent | Do ED-S8.2 again and select the cross button. Wait 4 seconds. | It does the same as **Keep My Version**: your text is on the disk |
| ED-S8.7 | 1 | Agent | Delete the file outside with no unsaved text. | The tab shows **(deleted)**. The notice says **basic.md was deleted, renamed or moved on disk.** with **Restore file** and **Close tab** |
| ED-S8.8 | 1 | Agent | Select **Restore file**. | The file is on the disk again with the text of the tab |
| ED-S8.9 | 1 | Agent | Delete the file, type a word and wait 10 seconds. | The file does not come back by itself, and the text stays in the tab |
| ED-S8.10 | 2 | Agent | Then press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>. | The file is on the disk with your word, and **(deleted)** goes away |
| ED-S8.11 | 2 | Agent | Delete the file with no unsaved text, then run `git restore basic.md` outside. | The tab shows the file again by itself |
| ED-S8.12 | 1 | Agent | In a split view scroll `long.md` to the middle. Run `echo end >> long.md` outside. | The text is updated and the view stays at the same place |
| ED-S8.13 | 1 | Agent | Delete the file outside, type a word and select **Close tab** in the notice. Select **Cancel**, then do it again and select **Close Without Saving**. | The app asks **Unsaved Changes** first. After **Cancel** the tab and your word are still there |

## ED-S9 – Files that the editor cannot show

**Start:** `editor-test` is open. **Covers:** ED-01, ED-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S9.1 | 2 | Agent | Open `binary.md`. | The tab says that the file does not contain text Erfana can show, and it has **Try again** |
| ED-S9.2 | 2 | Agent | Open `utf16.md`. | The tab says that the file uses a text encoding Erfana cannot show (UTF-16 or UTF-32) |
| ED-S9.3 | 2 | Agent | Open `big.md` (11 MB). | The tab says that the file is too large to show here and gives the limit of 10 MB |
| ED-S9.4 | 1 | Agent | Open `grow.md` in **Editor Only**. Outside run `cp big.md grow.md`. Try to type. | The notice says that the file is too large. The last text stays, and the tab is read-only |
| ED-S9.5 | 1 | Agent | Wait 5 seconds, then check the size of `grow.md` outside. | It is still 11 MB: Erfana did not write the old text over it |
| ED-S9.6 | 2 | Agent | Outside run `echo small > grow.md`. Select **Reload** if the notice is still there. | The tab shows `small`, and you can type again |
| ED-S9.7 | 2 | Agent | Open `basic.md`, then outside run `cp binary.md basic.md`. | The notice says that the file no longer contains text Erfana can show, and there is no **Reload** button |
| ED-S9.8 | 2 | Agent | Open `limit.md` (9 MB), select **Editor Only**, type one word and wait 5 seconds. | The word is on the disk, and the window still answers |

## ED-S10 – After a project change or a restart

**Start:** `editor-test` is open with `edit.md` in **Editor Only**. **Covers:** ED-08, APP-12.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| ED-S10.1 | 1 | Agent | Type `before-switch`, change to another project at once, then come back and open `edit.md`. | The text has `before-switch` |
| ED-S10.2 | 1 | Agent | Type `before-close`, wait 4 seconds, close the window and start the app again. Open `edit.md`. | The text has `before-close` |
| ED-S10.3 | 2 | Agent | After a project change press undo in the newly opened `edit.md`. | Nothing changes, and the file does not become empty |
| ED-S10.4 | 3 | Agent | Open `edit.md` again after ED-S10.2. | It opens in **Preview Only**, as each new tab does |

## Test data

Make the folder `editor-test` outside the repository. Run `git init` and commit.

| File | Content |
|---|---|
| `basic.md` | `# Basic`, an empty line, `First line.`, `Second line.` |
| `edit.md` | The lines `apple one`, `apple two`, `plum`, an empty line, `c`, `a`, `b` |
| `find.md` | The lines `cat`, `a cat and a Cat`, `cats`, `the last cat`, `Dog`, `a.c abc (x)` |
| `stats.md` | `printf 'one two three\nfour five' > stats.md` (no line end at the end) |
| `empty.md` | Empty: `: > empty.md` |
| `script.js` | `console.log('hello')` |
| `long.md` | `for i in $(seq 1 60); do printf '## Section %s\n\nText of section %s.\n\n' $i $i; done > long.md` |
| `link.md` | A link: `ln -s basic.md link.md` |
| `crlf.md` | Windows line ends: `printf 'one\r\ntwo\r\nthree\r\n' > crlf.md`. Run `git config core.autocrlf false` first |
| `locked/file.md` | One line |
| `binary.md` | `head -c 2000 /dev/urandom > binary.md` |
| `utf16.md` | `echo text \| iconv -f UTF-8 -t UTF-16 > utf16.md` |
| `big.md`, `limit.md` | 11 MB and 9 MB of text: `yes 'some words in a line' \| head -c 11000000 > big.md` (`9000000` for `limit.md`) |
| `grow.md` | One line |
