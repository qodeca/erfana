<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Preview an HTML page

Open an HTML file to run its page in Erfana. Approve a remote host only when you trust it.

**Before you start:** check that **Run HTML files** is on in **Settings** > **HTML preview**. It is on by default.

## Open and navigate a page

1. Select an HTML file in the project tree. It opens as a running page.
2. To see or edit the code, select **Open as source**, the last button of the preview toolbar. The same item is in the file's right-click menu in the project tree.
3. Use the other toolbar buttons: **Back**, **Find**, **Open in default browser** and **Export to PDF**.
4. For a remote host, select the blocked count in the toolbar, such as **1 blocked · 0 allowed**. Then select **Allow**, and **Confirm** only after reviewing the host.

![Screenshot of a live HTML page in the preview.](../images/html-preview/live-page.png)
![Screenshot of the preview toolbar's permission band, with Allow and Confirm for a blocked remote host.](../images/html-preview/remote-host-band.png)
![Screenshot of the preview issues list showing one script error.](../images/html-preview/problems.png)
![Screenshot of the project tree context menu for an HTML file, with Open as source.](../images/organise-files/html-file-menu.png)

> [!NOTE]
> Approved remote hosts are saved in the project's `.erfana/settings.json`. You cannot remove them in the app.

## Comment on a section

1. Select **Select mode** in the toolbar, or press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd>.
2. Select a section, then select the small **…** button at its corner, and choose **Add comment** in the **Select menu**. The first time, enter your name in **Before your first comment** and select **Continue**.
3. Type the comment and select **Comment**. It is saved inside the `.html` file, and a comment icon marks the section.

To comment on selected words, find and sort comments, or step through them, see [Comment on a preview](comment-on-a-preview.md). See also [HTML preview reference § Comments](../reference/html-preview.md#comments).

## What happens next / If something goes wrong

Select the issue count on the preview tab. It lists each problem the page hit, such as script errors, blocked hosts, blocked links and refused frames. If the preview stops running, select **Reload**.

## Related

- [HTML preview reference](../reference/html-preview.md)
- [Settings reference](../reference/settings.md)
