<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Comment on a preview

Leave a comment on part of an HTML page or a Markdown document, then ask an agent in the terminal to act on it. Erfana saves each comment inside the file, right before the part it is about, so the comment travels with the file through git and an agent reading the file sees it.

**Before you start:** comments are on by default. Check **Comments in HTML preview** or **Comments in Markdown preview** in [Settings > Comments](../reference/settings.md#comments). You comment in the preview, not in the source code tab.

## Comment on a part of the document

1. Select **Select mode** in the preview toolbar, or press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>. (<kbd>⌥⌘M</kbd> / <kbd>Ctrl+Alt+M</kbd> still works for one more release.)
2. Select the part you want to comment on: a paragraph, list item or heading in Markdown, any element of an HTML page. The part keeps its outline and gets a small **…** button at one corner. A press inside the selected part selects the part under the pointer. You can also use the arrow keys: the first one selects the outlined part, and each later one moves the selection – <kbd>↑</kbd> to the part around it, <kbd>↓</kbd> to the first part inside, <kbd>←</kbd> and <kbd>→</kbd> to the parts beside it.
3. Select **…**, or press <kbd>Enter</kbd>. The **Select menu** opens.
4. Choose **Add comment**. A dialog opens in the middle of the window, with a box that shows the part, its line and the file. The first time, enter your name in **Before your first comment** and select **Continue**.
5. Type the comment and select **Comment**, or press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>. A comment icon marks the part you commented on.

The same menu holds the prompt actions **Explain**, **Ask**, **Change** and **Prompt**, which send the part to the agent in the terminal you used last. In Select mode, words that already have a comment can be selected too: their **…** button opens the menu with **Open thread** first. The part stays selected after you send, so the next action takes a single press on **…**. <kbd>Esc</kbd> closes the menu, then clears the selection, then leaves Select mode. **Add comment** is greyed out on a part that can't take a comment, such as the Markdown frontmatter or an element a script added to an HTML page.

In Select mode a right-click on what is selected opens the same menu; anywhere else it does nothing. Outside it, a right-click in a preview offers only **Copy** and **Select all**: comments start from Select mode.

## Comment on selected words

1. Turn on Select mode and drag across some words in the preview. Dragging selects the words and opens nothing.
2. Select the **…** button just after the last selected word. The **Select menu** opens for the words; choose **Add comment**.
3. Type the comment and select **Comment**. The words are underlined in the preview.

To comment on fewer words, select them in **Comment on specific words** in the comment window. To comment on the whole part instead, choose **Comment on the whole paragraph** (the item names the part). If the selected words are not in the file as written – for example, a script on the page added them – Erfana saves the comment on the whole part and says so.

## Find and sort comments

1. Select the comment count in the preview toolbar, such as **7 comments**, to open the **Comments** list.
2. Select **Open**, **Resolved** or **Problems** to choose which comments to show. **Problems** lists comments Erfana cannot read or change, such as ones edited by hand.
3. Select the sort button, such as **Sort: File order**, and choose **File order**, **Changed first** or **Latest activity**.
4. To hide the icons and underlines in the preview, clear **Show comment icons and underlines**.

## Step through open comments

In an open comment thread, select **Previous comment** or **Next comment** next to the title, or press <kbd>⌥F9</kbd> / <kbd>Alt+F9</kbd> for the next one and <kbd>⌥⇧F9</kbd> / <kbd>Alt+Shift+F9</kbd> for the previous one. The window shows where you are, such as **3 of 12**. **Resolve and next** resolves the comment and moves on; **Reply and resolve** sends your reply and resolves the comment in one step.

## Work with a comment

Open a comment by selecting its icon, or its row in the **Comments** list. The thread opens in the same centred dialog, titled **Comment thread**, with the earlier comments above the reply field. A new comment on the same part starts from the Select menu, not from the thread. Then:

- **Reply:** type in the **Reply** field and select **Reply**, or press <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd>.
- **Edit:** select **…** next to a message, choose **Edit**, change the text and select **Save changes**.
- **Copy the text:** select **…** next to a message and choose **Copy text**, for example to paste it into an agent.
- **Resolve:** select **Resolve** when the work is done. The comment moves to **Resolved** in the **Comments** list.
- **Reopen:** select **Resolved** in the **Comments** list, open the comment and select **Reopen**.
- **Delete:** select **…** next to a message, choose **Delete**, then **Delete comment**. If it is the first message and has replies, the button is **Delete conversation**, and it removes them too. If the file is in git, old versions still keep the comment.

### After an agent changes the file

When an agent changes the file, Erfana compares each comment with what it was about.

1. Select the comment count in the preview toolbar, then choose **Changed first** in the sort button.
2. Open a comment marked **Changed** or **Words changed**. The window shows what the text was and what it is now.
3. If the change is right, select **Resolve**. If not, write what is still wrong and select **Reply**, then ask the agent again.

A comment marked **Not found** means Erfana can't find the part it was about, which often means the part was rewritten or removed. The comment stays in the file, so you can still reply to it or resolve it. If an agent removed comments from the file, a note above the list says how many; select **Show** to read them.

### Resolve or delete several comments

To resolve the comments an agent has dealt with, select **Open** in the **Comments** list, then **Resolve all changed comments**. Erfana lists each comment with what changed. Check the list, then select the button that confirms it, such as **Resolve 3 comments**.

To clear finished comments from the file, select **Resolved**, then **Delete all resolved comments**, and confirm the same way. This can't be undone in Erfana.

## Repair a damaged comment

When someone edits a comment's readable lines by hand but leaves its data line intact, Erfana can repair those lines from the data.

1. In the **Comments** list, select **Problems** and open the comment.
2. Select **Repair comment**. Erfana shows each differing line as **What you see now** and **Saved copy**.
3. Select **Repair comment**. When only the status line differs, choose **Mark resolved** or **Keep open** instead.

Nothing in the data changes, and Erfana never repairs a comment on its own.

## If something goes wrong

- **Comments are paused and a band shows above the preview.** The file has unsaved changes in its source code tab. The band has one button: select **Save** with your file's name. If the file also changed on disk, the button is **Go to source code** in Markdown or **Go to tab** in HTML, so you can choose what to keep. If the file was deleted, **Save** doesn't write it again; it changes to that same button.
- **Erfana says the file has unsaved changes in another window.** Save it in that window, then try again. In Markdown, your comment waits in the window, and **Save** stays so you can try again.
- **Erfana did not save the comment and says it would change how the file looks.** A comment in that place would change how the Markdown file renders. Comment on the whole parent part, or on a nearby paragraph – your text is kept.
- **Add comment is greyed out.** The part can't take a comment: a Markdown file's frontmatter (the settings at the top of the file), or an element a script added to an HTML page, which is not in the file as written. The item stays in its place in the menu.
- **The file is too large for comments.** A Markdown file over 2 MB, or one nested very deeply, still opens in the preview, but Erfana shows no comments for it and takes no new ones. See [Markdown preview § Comments](../reference/markdown-preview.md#comments).
- **A site build fails on a file with comments.** Erfana saves comments as HTML comments, which strict MDX refuses. Set the tool to read `.md` files as plain Markdown. Docusaurus builds these files with its default settings, but without a `description` in the frontmatter, a comment at the top of the file can show as the page description.

## Related

- [Markdown preview reference § Comments](../reference/markdown-preview.md#comments)
- [HTML preview reference § Comments](../reference/html-preview.md#comments)
- [Settings reference § Comments](../reference/settings.md#comments)
- [Keyboard shortcuts](../reference/keyboard-shortcuts.md)
