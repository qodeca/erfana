<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# HTML preview

Cases for a project page that runs in Erfana: open, links, history, remote hosts, refresh, frames, find, zoom, PDF, reload, broken pages, safety and comments. The rules come from the guide, [HTML preview](../../user-guide/reference/html-preview.md), and from the detailed page [HTML preview](../../html-preview/README.md). How to run and report: [Manual test scenarios](./README.md).

**Before you start.** `remote.html` and `links.html` use the test server on port 8124. Start it with `python3 tools/server.py`. It uses the same port as the web pages of the [browser chapter](./browser-tab.md), so stop that server first. For the prompt cases type `cat` in the terminal and press <kbd>Enter</kbd>: it is a safe program that only prints what it gets.

## HP-S1 – Open a page

**Start:** the test project is open, no tab is open. **Covers:** HP-01, HP-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S1.1 | 1 | Agent | Select `index.html` in the tree | The page runs: a blue heading, a green picture and "JavaScript runs". Select **Add one**: the count is 1 |
| HP-S1.2 | 2 | Agent | Right-click `index.html` in the tree and select **Open as source** | The code opens in the editor. Nothing runs in it |
| HP-S1.3 | 1 | Agent | Select `dist/built.html` | It opens as source, not as a page |
| HP-S1.4 | 1 | Agent | Select `ignored/secret.html` (git ignores the folder) | It opens as source, not as a page |
| HP-S1.5 | 2 | Agent | Open `.hidden/page.html`, if the tree shows it | The page is not loaded. The issues list on the tab says **Excluded path** |
| HP-S1.6 | 2 | Agent | Open `plain.html`, `dark.html` and `empty.html` | A white page with black text, a dark page with light text, and an empty white page. No flash of another colour stays |
| HP-S1.7 | 2 | Agent | Open `zażółć gęślą #1 100%.html` and `UPPER.HTM` | Both pages run. The tab has the full name of the file or its start with an ellipsis |
| HP-S1.8 | 3 | Agent | Open `latin.html` | The heading says "Zażółć", as in a web browser |
| HP-S1.9 | 2 | Agent | Open `big.html` (27 MB) and wait 15 seconds | The page is not shown. The issues list says **Asset too large**. Erfana stays fast |
| HP-S1.10 | 1 | Agent | In `index.html` select **Add one** two times. Open three other pages, then go back to `index.html` | You see a picture of the page, then the page runs again. The count is 0, because only three pages run at once |
| HP-S1.11 | 2 | Agent | Open `index.html` in a second Erfana window | "This file is already previewed in another window." with the button **Open as source** |

## HP-S2 – Use the toolbar

**Start:** `index.html` is open and Select mode is off. **Covers:** HP-03.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S2.1 | 2 | Agent | Point at each toolbar button, from left to right | The tooltips are: **Select mode**, **Back**, **Open links in this tab**, **Find**, the comments, then the chip **0 blocked · 0 allowed**, **Open index.html in a browser tab**, **Open in default browser**, **Export to PDF** |
| HP-S2.2 | 2 | Agent | Select the chip | The list opens and says **No remote hosts requested**. <kbd>Esc</kbd> closes it |
| HP-S2.3 | 2 | Agent | Select **Open index.html in a browser tab** | A browser tab shows the page with a `file://` address. The preview stays open |
| HP-S2.4 | 1 | Agent | Select **Open in default browser** | The page opens in the browser of the system. Erfana shows no message |
| HP-S2.5 | 2 | Agent | Make the panel narrower step by step | No button is cut. **Export to PDF** goes first, then **Find**. <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> and <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> still work |

## HP-S3 – Follow links in the project

**Start:** `links.html` is open. **Open links in this tab** is off. **Covers:** HP-06, KEY-16.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S3.1 | 1 | Agent | Select **Plain link** | `about.html` opens in a new tab. Select it again from `links.html`: the same tab is used |
| HP-S3.2 | 1 | Agent | Select **Open links in this tab**, then **Plain link** | The page changes in this tab. The other tab with the same page closes |
| HP-S3.3 | 1 | Agent | Select **Back**, then press <kbd>⌘]</kbd> / <kbd>Alt+→</kbd> and <kbd>⌘[</kbd> / <kbd>Alt+←</kbd> | The tab shows `links.html`, then `about.html`, then `links.html` |
| HP-S3.4 | 2 | Agent | Point at **Back** on the first page of a tab | It is grey and the tooltip says "no earlier page in this tab" |
| HP-S3.5 | 2 | Agent | With the link mode on, click **Plain link** with <kbd>⌘</kbd> / <kbd>Ctrl</kbd> held | It opens in a new tab |
| HP-S3.6 | 2 | Agent | With the link mode off, select **Self target**; go back; then select **Blank target** | The first opens in this tab, the second in a new tab |
| HP-S3.7 | 2 | Agent | Select **Jump to the end** | The page scrolls to "The end". No tab opens |
| HP-S3.8 | 2 | Agent | Open `pages/about.html` and select **Same page, lang=pl** | The page says "Query: ?lang=pl" in the same tab |
| HP-S3.9 | 2 | Agent | Select **Markdown**, **Image** and **In dist** | A Markdown tab, an image tab and a source tab open |
| HP-S3.10 | 2 | Agent | Select **Page cancels this link** | Nothing opens. The page says "cancelled" |
| HP-S3.11 | 2 | Agent | With the link mode on, go from `deep.html` to `gone.html` and then to `deep.html`. Delete `pages/gone.html` on the disk. Select **Back** | A notice says that the page was removed. The tab stays. The next **Back** goes one page further |
| HP-S3.12 | 2 | Agent | With unsaved edits in the source tab of `pages/about.html`, open this page in place in the preview | Erfana asks: save, do not save or cancel. **Cancel** changes nothing |

## HP-S4 – Refused and external links

**Start:** `links.html` is open. **Covers:** HP-05, HP-06, DLG-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S4.1 | 1 | Agent | Select **Dot folder**, **Outside project**, **Missing file**, **Data link** and **Download** | Nothing opens and no file is saved |
| HP-S4.2 | 2 | Agent | Select the number on the tab | A list **Preview issues** groups them, with labels such as **Excluded path**, **Path escaped the project**, **Missing local file** and **Blocked link** |
| HP-S4.3 | 1 | Agent | Select **Javascript link** | The page does not change its text to "JS link ran". The link is in the issues list |
| HP-S4.4 | 1 | Agent | Select **Local web page** | A question of the system: "Open this link outside Erfana?" with the address and the buttons **Cancel** and **Open** |
| HP-S4.5 | 1 | Agent | Select **Cancel** | Nothing opens and the page is the same. If the tool cannot use the box, mark the case **Person** |
| HP-S4.6 | 2 | Person | Select **Local web page**, then **Open** | The default browser shows the address |
| HP-S4.7 | 3 | Agent | Select **Mail**, then cancel the question | The question shows `mailto:test@example.com`. No mail program opens |

## HP-S5 – Allow a remote host

**Start:** `tools/server.py` runs. `.erfana/settings.json` has no allowed hosts. `remote.html` is open. **Covers:** HP-04.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S5.1 | 1 | Agent | Read the page and the output of the server | The remote picture, script and style are missing. The request failed. The server got no request |
| HP-S5.2 | 1 | Agent | Select the chip | It says **4 blocked · 0 allowed**. The list has `http://127.0.0.1:8124` and `http://localhost:8124` with **Allow**, and under **Cannot be allowed** the other two |
| HP-S5.3 | 2 | Agent | Read the two rows without a button | **IPv6 cannot be allowed** and **Not a valid host name** |
| HP-S5.4 | 1 | Agent | Select **Allow** beside `http://127.0.0.1:8124` | "Let this page load from http://127.0.0.1:8124?" with the text that the connection is not encrypted, and **Cancel** and **Confirm** |
| HP-S5.5 | 1 | Agent | Select **Cancel** | Nothing is allowed. `.erfana/settings.json` did not change |
| HP-S5.6 | 1 | Agent | Select **Allow**, then **Confirm** | The page loads again: picture, "Remote script: runs", red text. The chip counts 1 allowed. The file has the origin under `htmlPreview.allowlist.origins` |
| HP-S5.7 | 1 | Agent | Look at the frame in the page and at the issues list | The frame is empty. The list says **Blocked remote frame**: a host is never allowed as a frame |
| HP-S5.8 | 1 | Agent | Delete the origin from the file, then close and open the tab | The host is blocked again |
| HP-S5.9 | 1 | Agent | Write `{ "htmlPreview": ` in `.erfana/settings.json` (a broken file), then open the page again | All hosts are blocked. The issues list says **Invalid allowlist host** |
| HP-S5.10 | 2 | Agent | With the broken file select **Allow**, **Confirm** | The row says that it is not saved and to check the settings. The broken file is not overwritten. Put the right file back |

## HP-S6 – Refresh after a change on the disk

**Start:** `live.html` is open. The count is 2 and there is a word in the field. **Covers:** HP-08.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S6.1 | 1 | Agent | Change `background: gold` to `background: pink` in `assets/live.css` | The box is pink. The count and the word are still there |
| HP-S6.2 | 1 | Agent | Change "Version 1" to "Version 2" in `live.html` | The page loads again: "Version 2", the count is 0 |
| HP-S6.3 | 2 | Agent | Change the text "JavaScript runs" in `assets/app.js` | The page loads again and shows the new text |
| HP-S6.4 | 2 | Agent | Open `frames.html`, then change the text of `frames/level1.html` | The page loads again and the frame shows the new text |
| HP-S6.5 | 3 | Agent | Open `many-files.html`. Change the colour in `many/20.css` | The line 20 can stay the same, because only 16 files are followed. <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> shows the new colour |

## HP-S7 – Pages in frames

**Start:** no tab is open. **Covers:** HP-05, HP-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S7.1 | 1 | Agent | Open `frames.html` | Frames 1, 2 and 3 show their pages. The others are empty |
| HP-S7.2 | 2 | Agent | Open the issues list | The labels are **Blocked remote frame** (web and data), **Frame escaped the project**, **Excluded frame** (dist) and **Missing local file**. No label is missing |
| HP-S7.3 | 2 | Agent | In frame 1 select **move**, then **top** | The first changes only the frame. The second does nothing. The tab name stays |
| HP-S7.4 | 2 | Agent | Open `nested.html` | Levels 1, 2 and 3 are shown, level 4 is empty. The list says **Frame nested too deep** |
| HP-S7.5 | 2 | Agent | Open `many-frames.html` | 50 frames are shown. The list says how many are over the limit of 50 |

## HP-S8 – Find, zoom and PDF

**Start:** `long.html` is open (60 paragraphs with the word "needle"). **Covers:** HP-03, HP-09, KEY-07, KEY-09, KEY-11, KEY-24.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S8.1 | 1 | Agent | Select **Find** before you click the page. Type `needle` | The bar floats over the page. It shows a count such as **1 of 60** and the words are marked |
| HP-S8.2 | 1 | Agent | Press <kbd>Enter</kbd> two times, then <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd> | The count goes to 2, 3 and back to 2. The page scrolls to the match |
| HP-S8.3 | 2 | Agent | Type `needles`, one letter after the other | The current match does not jump forward with each letter. At the end **No results** is shown |
| HP-S8.4 | 2 | Agent | Press <kbd>Esc</kbd> | The bar closes and the marks go |
| HP-S8.5 | 1 | Agent | Click the page. Press <kbd>⌘+</kbd> / <kbd>Ctrl++</kbd> two times, <kbd>⌘-</kbd> / <kbd>Ctrl+-</kbd>, <kbd>⌘0</kbd> / <kbd>Ctrl+0</kbd> | Only the page gets larger, smaller and normal again. The toolbar and the tree keep their size |
| HP-S8.6 | 2 | Agent | Zoom this page with **View > Zoom In**, then open `print.html` | The other page has its normal size. Back in `long.html` the zoom is kept |
| HP-S8.7 | 1 | Agent | In `print.html` select **Export to PDF** and save | The dialog suggests the name of the page. A message **Preview exported** is shown. The PDF has "Text made by script" and two pages |
| HP-S8.8 | 2 | Agent | Click the page and press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>, then cancel the dialog | The same save dialog opens. After Cancel there is no message and no file |
| HP-S8.9 | 3 | Agent | Select **Export to PDF** two times quickly | Only one save dialog opens. The button is grey while it is open |

## HP-S9 – Load the page again

**Start:** `index.html` is open, the count is 3, and a Markdown tab is open. **Covers:** HP-10, MENU-04.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S9.1 | 1 | Agent | Click the page and press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> | Only the page loads again: the count is 0. The project and all tabs stay open |
| HP-S9.2 | 1 | Agent | Select **View > Reload** | The same |
| HP-S9.3 | 2 | Agent | Press <kbd>⇧⌘R</kbd> / <kbd>Ctrl+Shift+R</kbd> | The page loads again. The project stays open |
| HP-S9.4 | 1 | Agent | Select the chip of the toolbar, then press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> | The page loads again and the project stays open |
| HP-S9.5 | 1 | Agent | Open the list of issues of `errors.html` and press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> while it is open | The page or its message loads again. The project stays open |

## HP-S10 – A page that stops

**Start:** no unsaved work. **Covers:** HP-05, HP-10.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S10.1 | 1 | Agent | Open `hang.html`, select **Hang**, wait 30 seconds | A message covers the page: "The preview stopped running." with **Reload**. The tree and other tabs work |
| HP-S10.2 | 1 | Agent | Select **Reload** | The page "Page that hangs" is back and its button can be used |
| HP-S10.3 | 1 | Agent | Hang the page again and close its tab | The tab closes. In the process list of the system no Erfana process stays busy |
| HP-S10.4 | 1 | Agent | Open `live.html` and delete the file on the disk | The page goes and a message with **Reload** takes its place. The old page does not stay on top |
| HP-S10.5 | 1 | Agent | Put the file back | In about 2 seconds the page is shown without a click |
| HP-S10.6 | 1 | Agent | Open `errors.html` | "Page text stays on screen." is shown. The issues list has a **Script error** for "Test error from the page" and an **Unresolved import** for `react` |
| HP-S10.7 | 2 | Agent | Open the issues list, then press <kbd>Esc</kbd> | The list is over the page and can be read. <kbd>Esc</kbd> closes it and the number on the tab has the focus |
| HP-S10.8 | 2 | Agent | Go to `index.html` with the link in `errors.html` in this tab | The number of issues goes, because it belongs to the page on the screen |

## HP-S11 – Use only the keyboard

**Start:** `index.html` is open, the focus is on the first toolbar button. **Covers:** HP-11, KEY-08, KEY-16, KEY-17.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S11.1 | 1 | Agent | Press <kbd>Tab</kbd> until the page area has the focus, then <kbd>Enter</kbd> and <kbd>Tab</kbd> | The focus is in the page: **Add one** has the ring. <kbd>Space</kbd> adds one |
| HP-S11.2 | 1 | Agent | Press <kbd>Esc</kbd> | The focus is back in the toolbar, on the chip |
| HP-S11.3 | 2 | Agent | Press <kbd>Tab</kbd> to the page area, then <kbd>Space</kbd>, then <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>, <kbd>Esc</kbd>, <kbd>Esc</kbd> | The page has the focus, the find bar opens, closes, then the toolbar has the focus |
| HP-S11.4 | 1 | Agent | Open the page from the tree and press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> without a click in the page | The tab closes. The project stays open |
| HP-S11.5 | 3 | Agent | Click in the page, press <kbd>⌘]</kbd> / <kbd>Alt+→</kbd> and <kbd>⌘[</kbd> / <kbd>Alt+←</kbd> in a tab with no history | Nothing happens and no letter is typed in the page |

## HP-S12 – Text of the page

**Start:** `index.html` is open, Select mode is off, comments are on. **Covers:** HP-03, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S12.1 | 1 | Agent | Drag over "Home page", right-click it, select **Copy**, paste into a new file | "Home page" is pasted |
| HP-S12.2 | 2 | Agent | Click an empty place, then right-click | The menu has only **Copy** (grey) and **Select all**. The page stays on the screen and is not dark |
| HP-S12.3 | 2 | Agent | Select **Select all**, then press <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd> and paste | All text of the page is pasted, and no text of Erfana |
| HP-S12.4 | 2 | Agent | With the focus in the page press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> | The same menu opens. <kbd>Esc</kbd> closes it |

## HP-S13 – Safety of the running page

**Start:** `tools/server.py` runs and no host is allowed. **Covers:** HP-01, HP-05.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S13.1 | 1 | Agent | Open `sealed.html` and read the table | Each line says "refused", or "undefined" for Node and for the Erfana bridge. No line gives data of the computer |
| HP-S13.2 | 1 | Agent | Select **Try with a click**, then **Send form** | The results are the same. The server gets no request. No window opens |
| HP-S13.3 | 1 | Agent | In `dialogs.html` select **alert**, **confirm**, **print** and **full screen** | No box of the page, no print dialog and no full screen. Erfana works |
| HP-S13.4 | 2 | Agent | Select **dialog element**, then **Close** | The page's own dialog opens inside the page area only |
| HP-S13.5 | 2 | Agent | Select **script goes to About** | The page may change in this preview only. No other window opens |

## HP-S14 – Select a part of the page

**Start:** `comments.html` is open; `git status` is clean. **Covers:** HP-13, KEY-28.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S14.1 | 1 | Agent | Select **Select mode** and point at the paragraph | A violet outline is round it. The label at the top names it: **Select mode · Paragraph “The quick…” · Esc to leave** (the text can be cut) |
| HP-S14.2 | 1 | Agent | Click **Do not run in Select mode** | The button is selected and gets **…**. Its text does not change to "Clicked" |
| HP-S14.3 | 1 | Agent | Select **…** | The menu is over the page: **Add comment**, a line, **Explain**, **Ask**, **Change**, **Prompt**. The page stays on the screen |
| HP-S14.4 | 2 | Agent | Press <kbd>Esc</kbd> three times | The menu closes, the selection goes, the mode ends |
| HP-S14.5 | 1 | Agent | Press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>, then <kbd>↓</kbd>, <kbd>↑</kbd>, <kbd>→</kbd>, <kbd>←</kbd> | The first arrow selects the outlined part. Then: first part inside or parent, next, previous. The page scrolls to it |
| HP-S14.6 | 2 | Agent | Press <kbd>↑</kbd> until nothing changes | The last selected part is `<body>` |
| HP-S14.7 | 2 | Agent | Select a part and press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd>; close it; press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> | Each opens the Select menu for the selected part |
| HP-S14.8 | 2 | Agent | Right-click the selected part in Select mode, press <kbd>Esc</kbd>, then right-click another part | On the selected part the Select menu opens at the pointer. On another part nothing opens |
| HP-S14.9 | 2 | Agent | Select a part, scroll, then press <kbd>⌘+</kbd> / <kbd>Ctrl++</kbd> | Outline and **…** stay on the part |
| HP-S14.10 | 2 | Agent | In `frames.html` select the text in frame 1, then press <kbd>↑</kbd> until the frame is left | The `<iframe>` element is selected |
| HP-S14.11 | 2 | Agent | Press <kbd>⌘R</kbd> / <kbd>Ctrl+R</kbd> in Select mode | The page loads again and Select mode is off |

## HP-S15 – Comments in the file

**Start:** as HP-S14. The name is `Test User`. **Covers:** HP-13, HP-14, KEY-20, KEY-30.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S15.1 | 1 | Agent | Select the paragraph, **…**, **Add comment**, type `Shorter`, press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The dialog closes. An icon stands beside the part. The toolbar count is 1 |
| HP-S15.2 | 1 | Agent | Run `git diff comments.html` | One block `<!-- erfana:comment v1` stands right before the `<p>` and holds `Shorter`. No other line changed |
| HP-S15.3 | 1 | Agent | Open `comments.html` in a web browser | The comment is not shown and the page looks the same |
| HP-S15.4 | 1 | Agent | Select the icon, type `Done`, select **Reply and resolve** | The icon goes from the open ones. The file has the reply and `status: resolved by Test User` |
| HP-S15.5 | 2 | Agent | Open it from **Resolved**, select **Reopen**, then **…**, **Delete**, **Delete conversation** | The block is gone. `git diff` is empty |
| HP-S15.6 | 1 | Agent | In Select mode drag over "quick brown fox", select **…**, **Add comment**, save | The three words are underlined. The file has them in the line "comment is about the words" |
| HP-S15.7 | 2 | Agent | Leave Select mode and click the underlined words | The thread opens |
| HP-S15.8 | 2 | Agent | Select "A script built this element." and open the menu | **Add comment** is grey, because the element is not in the file as written |
| HP-S15.9 | 2 | Agent | Open **Folded part**, add a comment to its text, fold it, open the **Comments** drawer and select **Open** in the row | The fold opens and the thread is shown |
| HP-S15.10 | 2 | Agent | With three open comments press <kbd>⌥F9</kbd> / <kbd>Alt+F9</kbd> and <kbd>⌥⇧F9</kbd> / <kbd>Alt+Shift+F9</kbd> with the focus in the page | The threads open one after the other, such as **2 of 3** |
| HP-S15.11 | 2 | Agent | In the drawer sort by **Changed first** after you changed the text of a commented part on the disk | This comment is first and has the tag **Changed**. The window shows **Was** and **Now** |
| HP-S15.12 | 1 | Agent | Change the words under `comment by …` on the disk, not the `@data` line. Open it under **Problems** and select **Repair comment** two times | It is repaired. The thread is shown. No text says "removed" |
| HP-S15.13 | 1 | Agent | Cut the end of an `@data` line. Open the comment | The window says that it is damaged. **Delete damaged comment** asks first, then removes only this block |
| HP-S15.14 | 1 | Agent | Open `comments.html` as source, type a letter, go to the preview in less than two seconds | A band says "comments.html has unsaved changes. Save the file to change comments." with **Save comments.html**. Reply and Resolve wait |
| HP-S15.15 | 1 | Agent | Open `conflict.html` and point at **Select mode** | It is grey. The tooltip says "Select mode is unavailable: conflict.html has two versions mixed together. …" |
| HP-S15.16 | 2 | Agent | Select **Export to PDF** with comments on the page | The PDF has no comment icons |

## HP-S16 – Send a part to the agent

**Start:** `comments.html` is open and the terminal shows only the shell. **Covers:** HP-13.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S16.1 | 1 | Agent | Select the paragraph, **…**, **Explain** | **Prompt not sent** and how to start the agent. Nothing is in the terminal |
| HP-S16.2 | 1 | Agent | Run `cat` and choose **Explain** again | The prompt is sent with <kbd>Enter</kbd>. The file and the line are first. The HTML is in the part marked `ERFANA-UNTRUSTED` |
| HP-S16.3 | 1 | Agent | Choose **Ask**, type a question, press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The dialog in the middle closes and the question is in the terminal. The part is still selected |
| HP-S16.4 | 2 | Agent | Choose **Change** and press <kbd>Esc</kbd> | The dialog closes and nothing is sent |

## HP-S17 – Turn it off

**Start:** `index.html` is open. **Covers:** HP-12, SET-10.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S17.1 | 1 | Agent | Turn **Run HTML files** off in **Settings > HTML preview** | The tab says "“Run HTML files” is off in settings." with **Open as source**. The page does not run |
| HP-S17.2 | 2 | Agent | Select `plain.html` in the tree | It opens as source |
| HP-S17.3 | 1 | Agent | Turn the setting on | The page in the open tab runs again |
| HP-S17.4 | 2 | Agent | Turn **Comments in HTML preview** off with a commented page open | Select mode, the count, icons and underlines go at once. The file does not change |

## HP-S18 – Erfana over the page

**Start:** `index.html` is open in a narrow window. **Covers:** HP-01, MENU-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| HP-S18.1 | 1 | Agent | Open so many tabs that some are hidden. Go to a page and open the list of hidden tabs at the end of the strip | The whole list is over the page and can be read. A click on a row opens that tab |
| HP-S18.2 | 1 | Agent | Right-click the tab of the page | The menu is over the page, not under it. Its items have icons |
| HP-S18.3 | 2 | Agent | Open **Settings**, then the tab menu, then a message, each with the page on the screen | The page never covers them |
| HP-S18.4 | 2 | Agent | Make the panel larger and smaller, and close the terminal | The page follows the size. No old part of the page stays |
| HP-S18.5 | 2 | Agent | Close the project with the page open and open it again | No page is left on the screen after closing. The page can be opened again |

## Test data

All pages in the project folder use `assets/style.css`, if nothing else is said.

| File | Content |
|---|---|
| `index.html` | "Home page", `<p id="js">JavaScript does not run</p>`, a button **Add one** with a count, a field, `assets/green.png`, links to `pages/about.html`, `pages/deep.html` and `notes.md`. It loads `assets/app.js`, which writes "JavaScript runs" and counts |
| `live.html`, `assets/live.css` | As `index.html`, with a box "Version 1". The style is `.box { background: gold; padding: 20px; }` |
| `links.html` | Links with these names: **Plain link** (`pages/about.html`), **Blank target**, **Self target**, **Jump to the end**, **Markdown**, **Image**, **In dist**, **Git-ignored**, **Dot folder** (`.hidden/page.html`), **Outside project** (`../outside.html`), **Missing file**, **Javascript link** (changes the text to "JS link ran"), **Data link**, **Download** (`download` attribute), **Local web page** (`http://127.0.0.1:8124/external`), **Mail**, **Phone**, **Page cancels this link** (`preventDefault()` in a click handler of `window`) |
| `pages/about.html`, `deep.html`, `gone.html` | Three pages with links to each other. About shows `location.search` and has the link **Same page, lang=pl** |
| `dist/built.html`, `ignored/secret.html`, `.hidden/page.html` | One heading each. `.gitignore` has `ignored/`. Commit `dist/` |
| `plain.html`, `dark.html`, `empty.html` | One heading and one line; the same with `<meta name="color-scheme" content="dark">`; zero bytes |
| `zażółć gęślą #1 100%.html`, `UPPER.HTM`, `latin.html` | One heading each. `latin.html` is saved as ISO-8859-2 with `<meta charset="iso-8859-2">` and the heading "Zażółć" |
| `big.html` | A page of 27,000,000 letters: `python3 -c "print('<p>' + 'a' * 27000000)" > big.html` |
| `remote.html` | A picture, a script, a style and a `fetch` from `http://127.0.0.1:8124`; a picture from `http://localhost:8124`, `http://[::1]:8124` and `http://bad_name.test`; an `<iframe>` from `http://127.0.0.1:8124` |
| `tools/server.py`, `remote/` | A small Python server on `127.0.0.1:8124`. It serves `remote.css` (`.rcss` is red), `remote.js` (writes "Remote script: runs") and `remote.png` with the header `Access-Control-Allow-Origin: *`, and prints each request |
| `frames.html` | Nine frames: 1 `frames/level1.html`, 2 `srcdoc`, 3 `ignored/secret.html`, 4 web, 5 `data:`, 6 `../outside.html`, 7 `dist/built.html`, 8 missing, 9 `frames/link.html` (a symlink to `moved.html`) |
| `frames/level1.html` to `level5.html`, `nested.html` | Each level shows the next in an `<iframe>`. Level 1 has the links **move** (`moved.html`) and **top** (`target="_top"`). `nested.html` shows level 1 |
| `many-frames.html` | 55 small frames of `frames/moved.html?N` |
| `many-files.html`, `many/1.css` to `20.css` | 20 lines, each with its own style file that sets its colour |
| `long.html` | 60 headings and 60 paragraphs "Paragraph N with a needle." |
| `print.html` | "Before script", changed by a script to "Text made by script", and a second part with `break-before: page` |
| `errors.html` | "Page text stays on screen.", a missing picture and script, `throw new Error("Test error from the page")`, `import "react"` in a module, a link to `index.html` |
| `hang.html` | A button with `onclick="while(true){}"` |
| `dialogs.html` | Buttons for `alert`, `confirm`, `print`, full screen, a `<dialog>` and a script that goes to About |
| `sealed.html` | A script writes a table of tries: `localStorage`, cookie, `require`, `window.api`, `file:///etc/hosts`, a file outside the project, `.git/config`, a web socket, `window.open`, clipboard, notification, location, camera. A button tries again; a form sends to the test server |
| `comments.html` | A section with the paragraph "The quick brown fox jumps over the lazy dog.", a list, a button that changes its text to "Clicked", a `<details>` "Folded part", and an element that a script adds: "A script built this element." |
| `conflict.html` | One heading and the lines `<<<<<<< HEAD`, `<p>Ours</p>`, `=======`, `<p>Theirs</p>`, `>>>>>>> other` |
