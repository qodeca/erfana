<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Read the Markdown preview

A Markdown file opens as a preview, which renders GitHub-style Markdown, frontmatter, links and Mermaid diagrams. The preview never edits the text: **Open as source**, the last button of its toolbar, opens the [source code tab](editor.md#source-code-tab). Raw HTML is shown after unsafe parts are removed.

**On this page**

- [Markdown and frontmatter](#markdown-and-frontmatter)
- [Full width](#full-width)
- [Links](#links)
- [Images](#images)
- [Mermaid diagrams](#mermaid-diagrams)
- [Comments](#comments)

## Markdown and frontmatter

**What it does:** Headings, tables, lists, code and other GitHub-style Markdown are rendered. YAML frontmatter at the top becomes a table rather than document prose. A block that is broken, larger than 100 KB or holds more than 10,000 values shows as plain text instead. **How to reach it:** Select a Markdown file in the project tree. **Preserve line breaks** in [Settings](settings.md#editor) is off by default and can show single newlines as breaks.

![Screenshot of the Markdown preview showing YAML frontmatter rendered as a table.](../images/edit-and-preview/frontmatter.png)

## Full width

**What it does:** Lets the page fill the whole tab instead of keeping its reading width. **How to reach it:** Select **Full width** in the preview toolbar; select it again to go back. The button changes only the tab you are in and is not remembered. To start every preview at full width, turn on **Full width Markdown preview** in [Settings](settings.md#editor).

## Links

**What they do:** Heading anchors move within the document; links to project files open in Erfana – another Markdown file as a preview, a picture in the [image viewer](image-viewer.md), any other file, HTML included, as source; external URLs go to the operating system's browser. Unsafe destinations are blocked. **How to reach them:** Select a link in Preview. Outside Select mode, the right-click menu offers **Copy** and **Select all**; **Copy** is greyed out without a selection. The prompt templates are in Select mode – see [Comments](#comments).

## Images

**What they do:** An image inside the project, referenced by a path relative to the document (`![logo](./assets/logo.svg)`), is shown in the preview. It updates on its own shortly after the image file changes on disk – no need to reopen the tab. PNG, JPEG, GIF, WebP and SVG images up to 16 MB are shown, up to 64 per document. Web images (`http://` or `https://` addresses) load directly from the web. An image outside the project, an absolute path or a `file:` address is not loaded: the preview shows its alt text in a box instead, and hovering the box says why. **How to reach them:** Open a Markdown file with images in Preview.

## Mermaid diagrams

**What they do:** Fenced Mermaid code renders as a diagram. Its toolbar changes direction and opens the full-screen viewer, where you can zoom, fit, reset and use the **Edit diagram** chat to ask a terminal agent to change it. **How to reach them:** Open a file containing a Mermaid block in Preview; see [the walkthrough](../how-to/work-with-mermaid-diagrams.md). Invalid syntax shows an error box with a bug-report action; see [troubleshooting](troubleshooting.md#mermaid-diagram-rendering-error).

## Comments

**What it does:** Leave a comment on a paragraph, list item, heading or other block, or on words you select. The comment is saved inside the `.md` file as an HTML comment right before the block, so it does not show when the file is rendered, travels with the file through git, and a coding agent reading the file sees it. A comment icon marks each commented block, and commented words are underlined. The **Comments** list shows every comment in the file, filtered by **Open**, **Resolved** or **Problems** and sorted by **File order**, **Changed first** or **Latest activity**. **How to reach it:** select **Select mode** in the preview toolbar or press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> (<kbd>⌥⌘M</kbd> / <kbd>Ctrl+Alt+M</kbd> still works for one more release), then select a block or press <kbd>Enter</kbd>. That selects it: it keeps its outline and gets a small **…** button at one corner; a press inside the selected block selects the block under the pointer. With nothing selected, the first arrow key selects the outlined block; each later one moves the selection and its **…** button – <kbd>↑</kbd> to the block around it, <kbd>↓</kbd> always to the first block inside, and <kbd>←</kbd> and <kbd>→</kbd> (or <kbd>⇧Tab</kbd> / <kbd>Shift+Tab</kbd> and <kbd>Tab</kbd>) to the previous and next block at the same level – and scrolls it into view. At an end nothing changes. Pointing moves only the outline, never the selection. Select **…**, or press <kbd>Enter</kbd>, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> or the Menu key: the **Select menu** opens with **Add comment**, then **Explain**, **Ask**, **Change**, **Prompt** and **Visualize**, which send the block to the agent in the terminal you used last and press <kbd>Enter</kbd>. The file and the block's lines go first, on lines Erfana checked; the section, the element, any selected words and the block's source lines – last, indented – sit in a block marked as untrusted ([what the agent receives](prompt-templates.md#what-the-agent-receives)). If the file's name has characters Erfana can't put in a prompt, **Change** and **Visualize** are not sent and ask you to rename the file. If Erfana cannot find the block's lines in the file, **Change** and **Visualize** are not sent either and say so; **Explain**, **Ask** and **Prompt** still work. With words selected in Select mode, the **…** button after the last word opens the same menu, and **Add comment** comments on those words. In Select mode a right-click on what is selected opens the same menu; anywhere else it does nothing; outside it, a right-click offers only **Copy** and **Select all**. The label over the preview follows focus – **Select mode · Paragraph, line 3 · Esc to leave** on the content, **Esc closes the menu** in the menu. <kbd>Esc</kbd> closes the menu, then clears the selection, then leaves Select mode. After a send the block stays selected, ready for the next action. Step-by-step: [Comment on a preview](../how-to/comment-on-a-preview.md).

A new comment, a reply and a whole thread open in one dialog in the middle of the window, with a box that shows the block, its line and the file. <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> saves, <kbd>Esc</kbd> closes it. Turn Markdown comments off, or change your name, in [Settings > Comments](settings.md#comments).

| Limit | Behaviour |
| --- | --- |
| Where they show | Comment icons and the comment count show only in the preview. The source code tab shows a comment as the text saved in the file. |
| Unsaved changes | While the file's source code tab holds unsaved changes, comments are read-only and a band above the preview says so. Its button is **Save** and your file's name, or **Go to source code** when the file also changed on disk. |
| Frontmatter | The YAML frontmatter can't take a comment. In Select mode its menu shows **Add comment** greyed out. |
| Generated parts | A part between a tool's START and END markers can't take a comment; comment on the text before or after it. |
| How the file looks | Erfana tries up to 4 places for a comment and refuses to save if every one would change how the file renders. Your text is kept. |
| Site builders | A tool that reads `.md` files as strict MDX can refuse the file, because comments are saved as HTML comments. See [If something goes wrong](../how-to/comment-on-a-preview.md#if-something-goes-wrong). |
| File size | A file over 2 MB or 100,000 lines, or one nested very deeply (for example, lists or block quotes more than 32 levels deep), still opens in the preview, but Erfana shows no comments for it and takes no new ones. |
