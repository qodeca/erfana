<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Markdown preview and Mermaid

Cases for the rendered view of a Markdown file: text, links, pictures, find, comments, prompts and Mermaid diagrams. The rules come from the guide: [Markdown preview](../../user-guide/reference/markdown-preview.md), [Comment on a preview](../../user-guide/how-to/comment-on-a-preview.md) and [Work with Mermaid diagrams](../../user-guide/how-to/work-with-mermaid-diagrams.md). How to run and report: [Manual test scenarios](./README.md).

**Safe agent.** The cases that send a prompt do not need a real agent. Type `cat` in the terminal and press <kbd>Enter</kbd>. `cat` is a running program, so Erfana sends to it, and it only prints the text. Stop it with <kbd>⌃C</kbd> / <kbd>Ctrl+C</kbd>.

## PV-S1 – Read a Markdown file

**Start:** the test project is open, `md/guide.md` is open. **Covers:** PV-01, PV-02, PV-03, SET-01.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S1.1 | 1 | Agent | Select **Preview Only** in the toolbar | The page shows a heading, **bold**, *italic*, `code`, ~~deleted~~ text, a table, a done and an open task, a quote and a code block. No Markdown signs are left |
| PV-S1.2 | 2 | Agent | Look at the top of the page | A box **Frontmatter** with **2 fields** and a table: `title` and `tags`. The YAML is not shown as text |
| PV-S1.3 | 3 | Agent | Open `md/many-fields.md` in **Preview Only**. Select **Show … more fields**, then **Show less** | The hidden fields open, then fold again |
| PV-S1.4 | 3 | Agent | Open `md/bad-yaml.md` in **Preview Only** | A box **Invalid frontmatter** shows the YAML as text. The rest of the page is drawn |
| PV-S1.5 | 1 | Agent | In `md/guide.md`, go to **Raw HTML** | "Bold by HTML" is bold. The script did not run: no element or title says "bad" |
| PV-S1.6 | 1 | Agent | Select **Button** under **Raw HTML**, if there is one | No alert opens |
| PV-S1.7 | 2 | Agent | Read the first paragraph with **Preserve line breaks** off (**Settings > Editor**) | "This line follows a single line break." is in the same line as the sentence before it, or wraps only at the edge |
| PV-S1.8 | 2 | Agent | Turn **Preserve line breaks** on and go back to the file | The sentence starts on a new line. Turn the setting off again after the case |
| PV-S1.9 | 2 | Agent | Select **Split Vertical (Side by Side)**, then type a new word in the editor | The preview shows the word at once. Undo the edit |
| PV-S1.10 | 2 | Agent | In a terminal of the system, add a line to `md/guide.md` while the file is open and has no edits | The preview shows the new line without a click |
| PV-S1.11 | 1 | Agent | In **Preview Only** click the page and press <kbd>⌘A</kbd> / <kbd>Ctrl+A</kbd>, then right-click the text | Only the document is selected, not the file list or the tabs. **Copy** in the menu is not grey |
| PV-S1.12 | 1 | Agent | Scroll `md/guide.md` to the middle, select another tab, then go back | The page is at the same place |

## PV-S2 – Follow links

**Start:** `md/guide.md` in **Preview Only**, at **Links**. **Covers:** PV-04.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S2.1 | 1 | Agent | Select **Jump to the end** | The page scrolls to the heading "The end" in the same tab |
| PV-S2.2 | 1 | Agent | Select **Second file** | `second.md` opens in a tab in Erfana |
| PV-S2.3 | 2 | Agent | Select **Second file, a heading** | `second.md` opens and shows "Target heading" |
| PV-S2.4 | 2 | Agent | Select **HTML page** | `index.html` opens in Erfana as a running page |
| PV-S2.5 | 1 | Agent | Select **Local web page** in `md/links.md` | The address opens in the default browser of the system. No browser tab opens in Erfana |
| PV-S2.6 | 1 | Agent | Point at **Bad link**, then select it | It is not a link. The tooltip says "This link has been blocked for security reasons". Nothing opens |
| PV-S2.7 | 2 | Agent | Select **Missing file** | A message **File Not Found**: "Cannot find: missing.md". The tab does not change |
| PV-S2.8 | 1 | Agent | Select **Outside the project** in `md/links.md` | A message **Invalid Link**: "Link points outside project directory". Nothing opens |
| PV-S2.9 | 3 | Agent | Point at **Local web page**, **Mail** and **Phone** in `md/links.md`; do not select them | The tooltips start with "Open in browser:", "Send email to:" and "Call:" |
| PV-S2.10 | 3 | Agent | Click **Second file** with the middle mouse button | `second.md` opens in Erfana, not in the system browser |

## PV-S3 – Look at pictures

**Start:** `md/guide.md` in **Preview Only**, at **Pictures**. **Covers:** PV-06.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S3.1 | 1 | Agent | Look at **Local picture** | The picture from `assets/picture.png` is shown |
| PV-S3.2 | 1 | Agent | Look at the outside picture and point at it | A box with the words "Outside picture". The tooltip says "Image not shown: only images inside the project, linked by a relative path, are shown" |
| PV-S3.3 | 2 | Agent | Point at **Missing picture** | A box with these words. The tooltip says "Image not found" |
| PV-S3.4 | 2 | Agent | With the page open, copy `assets/green.png` over `assets/picture.png` on the disk | The picture changes by itself in a short time. Put the old file back |
| PV-S3.5 | 2 | Agent | Open `md/pictures.md`. Look at the web picture | It is shown (the local web server must run) |
| PV-S3.6 | 3 | Agent | In `md/pictures.md`, point at the picture of more than 16 MB | A box. The tooltip says "Image not shown: it is larger than 16 MB" |
| PV-S3.7 | 3 | Agent | Open `md/65-pictures.md` and go to the end | 64 pictures are shown. The last is a box: "Image not shown: a preview shows at most 64 images" |

## PV-S4 – Copy text

**Start:** `md/guide.md` in **Preview Only**, Select mode is off. **Covers:** PV-05, KEY-26.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S4.1 | 2 | Agent | Click a paragraph so that nothing is selected, then right-click it | The menu has only **Copy** and **Select all**. **Copy** is grey |
| PV-S4.2 | 1 | Agent | Double-click a word, right-click it, select **Copy**, then paste into a new file | The word is in the new file |
| PV-S4.3 | 2 | Agent | Right-click, select **Select all**, then press <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd> and paste into a new file | All text of the preview is pasted. No text of the toolbar or the tree is in it |
| PV-S4.4 | 2 | Agent | Click the page and press <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> | The same menu opens with the focus on its first item that can be used |
| PV-S4.5 | 3 | Agent | In the open menu press <kbd>↓</kbd>, <kbd>End</kbd>, <kbd>Home</kbd>, then <kbd>Esc</kbd> | The highlight moves. <kbd>Esc</kbd> closes the menu and nothing is copied |

## PV-S5 – Find in the preview

**Start:** `md/second.md` in **Preview Only**. **Covers:** KEY-09, KEY-11.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S5.1 | 1 | Agent | Press <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>, type `filler` | A bar opens at the top right of the page. It says **1 of 39** and all matches are marked |
| PV-S5.2 | 1 | Agent | Press <kbd>Enter</kbd> two times, then <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd> | The count goes to **2 of 39**, **3 of 39**, then back to **2 of 39**. The page scrolls to the match |
| PV-S5.3 | 2 | Agent | Clear the field and type `zzz` | The bar says **No results**. The arrows are grey |
| PV-S5.4 | 2 | Agent | Type `Filler`, then press <kbd>⌥⌘C</kbd> / <kbd>Alt+C</kbd> | **Aa** is on and the count stays **39**. With `filler` it is **No results** |
| PV-S5.5 | 2 | Agent | Turn **Aa** off, type `fill`, then press <kbd>⌥⌘W</kbd> / <kbd>Alt+W</kbd> | **ab** is on. The bar says **No results**, because "fill" is not a whole word here. Turn it off |
| PV-S5.6 | 2 | Agent | Press <kbd>Esc</kbd> | The bar closes, the marks go, and the focus is back in the page |

## PV-S6 – Select a part of the page

**Start:** `md/comments.md` in **Preview Only**; `git status` is clean. **Covers:** PV-07, KEY-29.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S6.1 | 1 | Agent | Select **Select mode** (first button of the toolbar). Move the pointer over the page | A violet label says **Select mode · Esc to leave**. The block under the pointer gets a violet outline and its name is in the label, such as **Paragraph, line 7** |
| PV-S6.2 | 1 | Agent | Click the paragraph | It keeps the outline and gets a small **…** button near its corner. No menu opens |
| PV-S6.3 | 2 | Agent | Point at **…** | The tooltip says **Actions** |
| PV-S6.4 | 1 | Agent | Select **…** | The menu has **Add comment**, a line, **Explain**, **Ask**, **Change**, **Prompt**, **Visualize**, in this order. The label says **Esc closes the menu** |
| PV-S6.5 | 2 | Agent | Press <kbd>Esc</kbd> three times, with a screenshot after each | First the menu closes, then the selection goes, then Select mode is off |
| PV-S6.6 | 2 | Agent | Turn Select mode on, select the paragraph, then point at another block | The outline follows the pointer, but **…** stays at the selected paragraph |
| PV-S6.7 | 2 | Agent | In Select mode right-click the selected block, press <kbd>Esc</kbd>, then right-click another block | On the selected block the Select menu opens at the pointer. On another block nothing opens |
| PV-S6.8 | 1 | Agent | Click the page, press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>, then <kbd>↓</kbd> | The mode turns on and the outlined block is selected |
| PV-S6.9 | 2 | Agent | Go to the list with the arrow keys. Press <kbd>↑</kbd>, <kbd>↓</kbd>, <kbd>→</kbd>, <kbd>←</kbd> | The selection goes to the block around it, to the first block inside, to the next and to the previous block. The page scrolls to it |
| PV-S6.10 | 2 | Agent | At the last item of the list press <kbd>→</kbd> | The selection stays where it is |
| PV-S6.11 | 1 | Agent | With a block selected press <kbd>Enter</kbd> | The Select menu opens. The same with <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> and with <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> |
| PV-S6.12 | 2 | Agent | Select the frontmatter box and open its menu | **Add comment** is there, but grey |
| PV-S6.13 | 2 | Agent | Select a block and scroll with the wheel | The outline and **…** stay on the block |
| PV-S6.14 | 2 | Agent | Open **Split Vertical (Side by Side)** and look at the toolbar | There is no **Select mode** button and no comment icon |
| PV-S6.16 | 3 | Agent | In **Preview Only** press <kbd>⌥⌘M</kbd> / <kbd>Ctrl+Alt+M</kbd> two times | The older key turns Select mode on and off too, for one more release |
| PV-S6.15 | 2 | Agent | In the split view, click into the editor and press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> | Select mode does not turn on |

## PV-S7 – Write and answer a comment

**Start:** as PV-S6. The name in **Settings > Comments** is empty. **Covers:** PV-07, KEY-20, KEY-30.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S7.1 | 1 | Agent | Select the first paragraph, then **…**, **Add comment** | A dialog **Before your first comment** asks for **Name** and **Email (optional)** and says who can read them |
| PV-S7.2 | 2 | Agent | Clear **Name** and select **Continue** | The text "Enter a name to continue." is under the field. The dialog stays |
| PV-S7.3 | 1 | Agent | Type `Test User` and select **Continue** | A dialog **Add comment** in the middle of the window shows the block, `comments.md`, line 7, and the field **Your comment** |
| PV-S7.4 | 2 | Agent | Leave the field empty and point at **Comment** | The button is dimmed. The reason is "Write a comment first." |
| PV-S7.5 | 2 | Agent | Type `draft`, press <kbd>Esc</kbd>, then open **Add comment** on the same block | The dialog closes and nothing is saved. Your text is there again, with **Draft restored** |
| PV-S7.6 | 1 | Agent | Type `Make this shorter`, then press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The dialog closes. An icon stands beside the paragraph. The toolbar count is **1** |
| PV-S7.7 | 1 | Agent | Run `git diff md/comments.md` | One block starts with `<!-- erfana:comment v1` right before the paragraph and holds `status: open`, `Test User` and `Make this shorter`. No other line changed |
| PV-S7.8 | 1 | Agent | Select the comment icon. Type `Done` in **Reply** and select **Reply** | The dialog **Comment thread** shows both messages. The file has a line `reply by Test User` |
| PV-S7.9 | 2 | Agent | In the thread select **…** beside your first message, **Edit**, change the text, **Save changes** | The new text is shown with **edited**, and is in the file |
| PV-S7.10 | 3 | Agent | Select **…** beside a message, then **Copy text**. Paste into a new file | The text of the message is pasted |
| PV-S7.11 | 1 | Agent | Select **Resolve** | The icon goes from the open comments. The list has the comment under **Resolved**. The file says `status: resolved by Test User` |
| PV-S7.12 | 2 | Agent | Open the comment from **Resolved** and select **Reopen** | It is under **Open** again and the file says `status: open` |
| PV-S7.13 | 2 | Agent | Open the thread, select **…** beside the first message, **Delete**, then **Cancel** | Nothing is deleted |
| PV-S7.14 | 1 | Agent | Do it again and select **Delete conversation** | Icon and count go. `git diff md/comments.md` is empty |
| PV-S7.15 | 2 | Agent | Drag over "quick brown fox", select **…** after the last word, **Add comment**, save `Which fox?` | The three words are underlined. The file has the line `comment is about the words (when commented): "quick brown fox"` |
| PV-S7.16 | 2 | Agent | In Select mode click the underlined words and select **…** | The menu starts with **Open thread** |
| PV-S7.17 | 2 | Agent | Delete the comment on the words. Add comments to three blocks and open the first. Press <kbd>⌥F9</kbd> / <kbd>Alt+F9</kbd>, then <kbd>⌥⇧F9</kbd> / <kbd>Alt+Shift+F9</kbd> | The window shows **1 of 3**, then **2 of 3**, then **1 of 3** |
| PV-S7.18 | 2 | Agent | In an open thread with others after it select **Resolve and next** | The comment is resolved and the next open one is shown |
| PV-S7.19 | 3 | Agent | Paste 4,100 letters into **Your comment** | The counter shows it is over 4,000 and **Comment** cannot be used. The text is not cut |

## PV-S8 – Find comments in the list

**Start:** `md/comments.md` has three open comments and one resolved. **Covers:** PV-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S8.1 | 1 | Agent | Select the comment count in the toolbar | The **Comments** list opens beside the page. The page is narrower and not covered |
| PV-S8.2 | 2 | Agent | Select **Open**, **Resolved**, **Problems** | The numbers are 3, 1 and 0. **Problems** says "No comments have problems." |
| PV-S8.3 | 2 | Agent | Select the sort button, then **Latest activity** | The button says **Sort: Latest activity**. The newest comment is first |
| PV-S8.4 | 2 | Agent | Select a row in the list | The page scrolls to the block and the thread opens |
| PV-S8.5 | 2 | Agent | Clear **Show comment icons and underlines** | Icons and underlines go. The list stays. Turn it on again |
| PV-S8.6 | 2 | Agent | Under **Resolved** select **Delete all resolved comments**, then cancel the review | Nothing is deleted |
| PV-S8.7 | 2 | Agent | Do it again and select **Delete 1 comment** | **Resolved** is 0. The block is gone from the file. The open ones are still there |
| PV-S8.8 | 3 | Agent | In a file with no comments open the list | It says "No comments yet." and has a button **Turn on Select mode** that turns it on |
| PV-S8.9 | 2 | Agent | Close the list with its close button | The page has its full width again. The focus is on the comment count |

## PV-S9 – A file that changes under a comment

**Start:** `md/comments.md` has one open comment on "Last paragraph of the page." and is in **Preview Only**. **Covers:** PV-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S9.1 | 1 | Agent | With another program change the words of the paragraph, not the comment block. Open the comment | The list has the tag **Changed**. The thread says "Someone changed this text after you commented." and shows **Was** and **Now** |
| PV-S9.2 | 2 | Agent | Under **Open** select **Resolve all changed comments**, then the button that confirms | The review lists the comment first. After it the comment is under **Resolved** |
| PV-S9.3 | 2 | Agent | Open a comment again, then delete the paragraph on the disk but keep the block | The comment has the tag **Not found**. It is still in the file and you can reply |
| PV-S9.4 | 1 | Agent | Delete the whole comment block on the disk | A note over the list says "1 open comment was removed from comments.md outside Erfana." **Show** lists its text |
| PV-S9.5 | 1 | Agent | Restore the comment. In the file, change only the words under `comment by …`, not the `@data` line. Open **Problems** | The comment is there as damaged. Its window has the button **Repair comment**. No text says that it was removed |
| PV-S9.6 | 1 | Agent | Select **Repair comment**, compare **What you see now** and **Saved copy**, then select **Repair comment** | The thread shows the old text. The words in the file are the saved ones. **Problems** is 0 |
| PV-S9.7 | 2 | Agent | Change only `status: open` to `status: resolved by Test User at 2026-01-01T00:00:00Z`. Open the comment, select **Repair comment**, then **Keep open** | The buttons are **Cancel**, **Keep open** and **Mark resolved**. After it the comment is under **Open** and the file says `status: open` |
| PV-S9.8 | 2 | Agent | Cut the last 20 letters of the `@data` line. Open the comment | "This comment is damaged, so Erfana can't read it. …" is shown. There is no **Repair comment**. **Delete damaged comment** asks first, then removes the block |

## PV-S10 – Unsaved edits and limits

**Start:** `md/comments.md` has one comment. **Covers:** PV-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S10.1 | 1 | Agent | In **Editor Only** type a letter, then select **Preview Only** in less than two seconds and take a screenshot | A band says "comments.md has unsaved changes. Save the file to change comments." with the button **Save comments.md**. It goes when autosave writes the file. If you are too slow, write **NOT RUN** |
| PV-S10.2 | 1 | Agent | Type in the editor and, before autosave, change the file on the disk. The conflict notice opens. Select **Preview Only** | The band says that the file changed outside Erfana. Its button is **Go to editor**. A comment cannot be saved |
| PV-S10.3 | 1 | Agent | Select **Go to editor**, then **Keep My Version** or **Reload from Disk** | The band goes and comments can be written again. The text you chose is in the file |
| PV-S10.4 | 2 | Agent | Open `md/two-megabytes.md` in **Preview Only** | The page opens. The tooltip of **Select mode** says that the file is too big or too complex for comments, with the limit 2 MB |
| PV-S10.5 | 2 | Agent | Run `chmod a-w md/comments.md`, then try to add a comment | It is refused with a reason that names the file. Your text is kept. Run `chmod u+w` after it |
| PV-S10.6 | 2 | Agent | Turn **Comments in Markdown preview** off in **Settings > Comments** | Select mode, count and icons go. The blocks in the file do not change. Turn it on again |

## PV-S11 – Send a block to the agent

**Start:** `md/comments.md` in **Preview Only**. The terminal shows only the shell. **Covers:** PV-07.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S11.1 | 1 | Agent | Select the first paragraph, **…**, **Explain** | Nothing is pasted. A message **Prompt not sent** says "Terminal shows a shell with nothing running. Start your agent there, then send again." |
| PV-S11.2 | 1 | Agent | Run `cat` in the terminal. Choose **Explain** again | The prompt is in the terminal and is sent. It names `md/comments.md` and line 7. The block text is inside a part marked `ERFANA-UNTRUSTED` |
| PV-S11.3 | 2 | Agent | After the send look at the page | The paragraph is still selected and Select mode is on |
| PV-S11.4 | 1 | Agent | Choose **Ask** | A dialog **Ask** opens in the middle with the block, the field **Your question** and a line "Sends to Terminal · cat" |
| PV-S11.5 | 2 | Agent | Press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> with an empty field | "Type an instruction first." is shown and nothing is sent |
| PV-S11.6 | 1 | Agent | Type `What is this?` and press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The dialog closes. The question and the block are in the terminal |
| PV-S11.7 | 2 | Agent | Choose **Change**, type `test text`, press <kbd>Esc</kbd>, then choose **Change** again | The dialog closes and nothing is sent. Your text is there again |
| PV-S11.8 | 2 | Agent | Choose **Visualize** | The dialog has **Diagram type** with **Flowcharts** chosen. Close it |
| PV-S11.9 | 2 | Agent | Close all terminals and choose **Explain** | **Prompt not sent**: "No terminal is open. Open one, start your agent, then send again." The message has a button that opens one |

## MM-S1 – Read a diagram

**Start:** `md/guide.md` in **Preview Only**, at **Diagram**. The terminal shows only the shell. **Covers:** MM-01, MM-02.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| MM-S1.1 | 1 | Agent | Look at the diagram | It is drawn on a light surface: Start, Choice, Good, Bad, with "yes" and "no" |
| MM-S1.2 | 2 | Agent | Point at the direction buttons over the diagram | The tooltips are words such as **Top to Bottom** and **Left to Right**. The button of the current direction is on |
| MM-S1.3 | 1 | Agent | Select **LR** | A message **Prompt not sent** is shown. The file does not change, because Erfana has no AI of its own |
| MM-S1.4 | 2 | Agent | Run `cat` in the terminal and select **LR** | The prompt in the terminal names the file and the lines of the diagram and asks for left to right |
| MM-S1.5 | 2 | Agent | With another program change `graph TD` to `graph LR` | The diagram is drawn again from left to right and **LR** is on. Put it back |
| MM-S1.6 | 3 | Agent | Open `md/diagrams.md` and look at the pie chart | It has **View fullscreen** but no direction buttons |
| MM-S1.7 | 1 | Agent | Go to **Broken diagram** in `md/guide.md` | A box **Mermaid Diagram Error:** shows the reason and a link **Mermaid documentation**. The rest of the page is drawn |
| MM-S1.8 | 1 | Agent | With `cat` in the terminal, select the bug button (**Report this error to Claude Code**) | The prompt has the file, the lines and the error text |
| MM-S1.9 | 2 | Agent | Correct the broken diagram on the disk | The error box goes and the diagram is drawn. Put the old text back |

## MM-S2 – Look at a diagram in full screen

**Start:** the good diagram of `md/guide.md`. **Covers:** MM-03, KEY-19.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| MM-S2.1 | 1 | Agent | Select **View fullscreen** | The diagram fills the window. A close button and the pencil button **Edit diagram** are there |
| MM-S2.2 | 2 | Agent | Press <kbd>+</kbd> two times, <kbd>-</kbd>, <kbd>0</kbd>, <kbd>F</kbd> | The diagram gets larger, smaller, goes back to its own size, then fits the window. The lines stay sharp |
| MM-S2.3 | 2 | Agent | Turn the mouse wheel, then drag the diagram | The wheel zooms and the drag moves it |
| MM-S2.4 | 2 | Agent | Press <kbd>+</kbd> until nothing changes, then open **Edit diagram** and look at the zoom number | It is **500%** and **Zoom in** is grey |
| MM-S2.5 | 2 | Agent | Select the close button | The same place of the Markdown page is shown |

## MM-S3 – Change a diagram with words

**Start:** the diagram in full screen. **Covers:** MM-04, KEY-20.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| MM-S3.1 | 1 | Agent | Select **Edit diagram** | A panel opens with zoom buttons, directions, the terminal and a field "Describe changes to this diagram..." |
| MM-S3.2 | 2 | Agent | Type `ab` | **Send message** is grey. With a third letter it can be used |
| MM-S3.3 | 1 | Agent | Run `cat` in the terminal, type `Add a step called Test` in the field and press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | The prompt with your words, the file and the lines is in the terminal. The field is empty |
| MM-S3.4 | 1 | Agent | Stop `cat` and send `Add a step` again | Nothing is pasted. **Prompt not sent** is shown |
| MM-S3.5 | 2 | Agent | Type `+ - 0 f` in the field | The letters are in the field. The diagram does not zoom |
| MM-S3.6 | 2 | Agent | Press <kbd>Esc</kbd> in the field | The panel closes. The full-screen view stays open |
| MM-S3.7 | 2 | Agent | With the panel open, change the diagram on the disk with another program | The full-screen view shows the new diagram without closing |

## PV-S12 – Keys that act on the tab

**Start:** `md/guide.md` in **Preview Only**, saved. A second tab is open. **Covers:** KEY-07, KEY-08, KEY-24.

| Case | P | Tool | Steps | Expected |
|---|---|---|---|---|
| PV-S12.1 | 2 | Agent | Click the page and press <kbd>⌘-</kbd> / <kbd>Ctrl+-</kbd>, then <kbd>⌘0</kbd> / <kbd>Ctrl+0</kbd> | The whole Erfana window gets smaller, then normal. A Markdown page has no zoom of its own |
| PV-S12.2 | 1 | Agent | Click the page and press <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> | This tab closes at once, without a question. The other tab stays |
| PV-S12.3 | 2 | Agent | Make an edit, then press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> in less than two seconds | The dot of unsaved changes goes and the text is on the disk |

## Test data

| File | Content |
|---|---|
| `md/guide.md` | Frontmatter `title: Test guide`, `tags: [one, two]`. A paragraph with bold, italic, code and deleted words, then on the next line "This line follows a single line break." **Links**: `[Jump to the end](#the-end)`, `[Second file](second.md)`, `[Second file, a heading](second.md#target-heading)`, `[HTML page](../index.html)`, `[Bad link](javascript:alert(1))`, `[Missing file](missing.md)`. A table, a done and an open task, a quote, a code block. **Pictures**: `![Local picture](../assets/picture.png)`, `![Outside picture](/etc/outside.png)`, `![Missing picture](nothing.png)`. **Raw HTML**: `<b>Bold by HTML</b> <script>document.title = "bad"</script><button onclick="alert(1)">Button</button>`. **Diagram** and **Broken diagram**: see below. A last heading **The end** |
| `md/second.md` | `# Second file`, then "Filler paragraph 1." to "Filler paragraph 39.", then `## Target heading` and one line |
| `md/comments.md` | See below. The first paragraph is on line 7 |
| `md/links.md` | `[Local web page](http://127.0.0.1:8124/)`, `[Outside the project](../../outside.md)`, `[Mail](mailto:test@example.com)`, `[Phone](tel:+48000000000)`. The file `outside.md` is beside the project folder |
| `md/many-fields.md` | Frontmatter with 30 lines `field1: 1` to `field30: 30`, then one paragraph |
| `md/bad-yaml.md` | Frontmatter with the line `title: "not closed`, then one paragraph |
| `md/pictures.md` | `![Web picture](http://127.0.0.1:8124/green.png)` and `![Too large](../assets/large.png)`. Copy `assets/green.png` to `web/`. `large.png` is any file of 17 MB: `head -c 17000000 /dev/zero > assets/large.png` |
| `md/65-pictures.md` | 65 lines `![Picture N](../assets/many/N.png)`, with an empty line between them. `mkdir assets/many`, then 65 copies of `green.png`, `1.png` to `65.png`: a picture used two times counts one time |
| `md/two-megabytes.md` | `python3 -c "print('A paragraph of text.\n\n' * 110000)" > md/two-megabytes.md` |
| `md/diagrams.md` | A `mermaid` block: `pie title Pets`, `"Dogs" : 3`, `"Cats" : 2` |
| `assets/picture.png`, `assets/green.png` | Two small pictures that look different |

`md/comments.md`:

```markdown
---
title: Comment page
---

# Comment page

The quick brown fox jumps over the lazy dog.

- Item one
- Item two

| A | B |
|---|---|
| 1 | 2 |

Last paragraph of the page.
```

The two diagrams of `md/guide.md`:

```text
graph TD
  A[Start] --> B{Choice}
  B -->|yes| C[Good]
  B -->|no| D[Bad]

graph TD
  A[Start --> 
```
