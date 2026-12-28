<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Edit and preview Markdown

A Markdown file opens as a preview. To change its text, open it as source in a second tab. Erfana autosaves 2 seconds after you stop typing, and at least every 30 seconds while you keep typing. If a file changes outside Erfana while you have unsaved edits, choose **Reload from Disk** or **Keep My Version**. With no local edits, Erfana reloads the disk change automatically. The cross button (**Dismiss**) on that notice works like **Keep My Version**: it does not postpone the choice, and Erfana autosaves your text over the disk change about 2 seconds later.

**Before you start:** select a Markdown file in the project tree.

## Choose a view

1. Select **Open as source**, the last button of the preview toolbar. The text opens in its own tab.
2. Type your changes, or use the formatting buttons, such as **Bold** (<kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd>). To break long lines at the edge of the tab, select **Wrap lines**.
3. Select **Open preview**, the last button of the source toolbar, to go back to the preview. It shows your changes once they are saved.
4. Select **Find** (<kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd>) in either tab to search the open document.

![Screenshot of the formatting toolbar with the Bold tooltip.](../images/edit-and-preview/formatting-toolbar.png)
![Screenshot of the find bar with highlighted matches.](../images/edit-and-preview/find-bar.png)
![Screenshot of a file-changed-on-disk notice offering reload or keep-version choices.](../images/edit-and-preview/file-changed-on-disk.png)
![Screenshot of the unsaved-changes dialog for closing a tab.](../images/several-windows/unsaved-changes.png)

## What happens next / If something goes wrong

If you close a tab with unsaved changes, Erfana asks first. **Save** writes them and closes the tab, **Don't save** discards them, and **Cancel** keeps the tab open. When you close several tabs at once, one question names all the files. If a save fails, the tab stays open with your text.

If the file is deleted on disk, the source code tab says so and autosave waits. If the file comes back, for example after a branch switch, a tab without edits shows it again on its own. If you typed meanwhile, choose **Reload from Disk** or **Keep My Version**. To write your version back while the file is gone, press <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>. The notice's **Restore file** does the same, and **Close tab** closes the tab. A preview has nothing to write back, so it offers only **Close tab**. Use [troubleshooting](../reference/troubleshooting.md) for an unavailable panel.

If the file becomes one Erfana cannot show – over 10 MB, binary, saved as UTF-16 or UTF-32, or locked so it cannot be read – the tab keeps the last text it showed and says why. A source code tab also becomes read-only and stops autosaving. Select **Reload** to try again when the notice offers it; otherwise the tab updates by itself with the next change to the file. If Erfana stops following a file, the notice says "Auto-refresh stopped" and **Reload** starts again. When too many files are open to follow them all live, or the file is on a network drive or in WSL, a notice says so; the tab then checks for changes when you switch to it or to the window.

## Related

- [Editor reference](../reference/editor.md)
- [Markdown preview reference](../reference/markdown-preview.md)
- [Comment on a preview](comment-on-a-preview.md) – comments in the Markdown preview
