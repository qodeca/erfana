<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Preview an HTML page

HTML preview runs a project page with its CSS and JavaScript in a sandboxed view. It is on by default; [**Run HTML files**](settings.md#html-preview) can turn it off so files open as source.

**On this page**

- [Opening and limits](#opening-and-limits)
- [Toolbar and navigation](#toolbar-and-navigation)
- [Remote-host permission](#remote-host-permission)
- [Live refresh and frames](#live-refresh-and-frames)
- [Find, issues and stopped state](#find-issues-and-stopped-state)
- [Zoom and PDF](#zoom-and-pdf)
- [Comments](#comments)

## Opening and limits

**What it does:** Select an HTML file to run it. Files in `node_modules`, `dist`, `out`, `coverage` or `.git`, git-ignored files outside a dot folder, and files outside the project open as source. At most three pages run at once; other previews freeze to a still image until active again. **How to reach it:** select a project `.html` file. See [the walkthrough](../how-to/preview-an-html-page.md).

A Markdown preview is static: its sanitizer removes scripts, event handlers and iframes. An HTML preview runs the page's own scripts. Pages that need a build step or a dev server do not run as-is. A bare import such as `import 'react'` fails and shows as **Unresolved import** in Preview issues.

A page in a dot folder, such as `.claude/` or `.agents/`, runs like any other page. A page can never open or load files that can hold secrets, such as `.env`, `.git`, `.ssh`, keys and sign-in files: Preview issues then shows **Blocked secret file**. The full list is in [closed paths](../../html-preview/README.md#closed-paths).

Message boxes of the page (`alert`, `confirm` and `prompt`) do nothing here. To see them, open the page in a browser.

Related issues: [#74](https://github.com/qodeca/erfana/issues/74), [#234](https://github.com/qodeca/erfana/issues/234), [#254](https://github.com/qodeca/erfana/issues/254).

## Toolbar and navigation

**What it does:** **Back** returns to the previous page; **Open links in this tab** changes link behavior; **Find** searches the page; the permission chip shows remote-host status; **Open in default browser** opens the page outside Erfana; **Export to PDF** saves it; **Open as source**, always the last button, opens its text in the [source code tab](editor.md#source-code-tab). **How to reach it:** toolbar above the page. When the preview is narrower than 510 px, **Export to PDF** and the two buttons that open the page in a browser are hidden: use <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> to export, and the file's menu in the project tree to open the default browser. Make the panel wider to get the buttons back. Back and Forward are <kbd>⌘[</kbd> and <kbd>⌘]</kbd> / <kbd>Alt+←</kbd> and <kbd>Alt+→</kbd>. The tab keeps up to 50 history entries; external links ask before opening.

![Screenshot of the HTML preview toolbar.](../images/html-preview/toolbar.png)

With **Open links in this tab** off, the default, a plain link opens the target page in a new tab. With it on, a link replaces this page. Every tab starts in new-tab mode again after a restart.

Related issues: [#122](https://github.com/qodeca/erfana/issues/122).

## Remote-host permission

**What it does:** A page requesting a remote host shows a permission band. Select **Allow**, then **Confirm** to approve it for this project. **How to reach it:** the band above the page. Approved origins are saved in `.erfana/settings.json`; there is no in-app revoke control. This approval is separate from the global **Run HTML files** switch.

- **What is approved:** an origin – scheme, host and port, such as `https://cdn.example.com` or `http://localhost:8080`. Plain `http://`, IP addresses, `localhost` and single-label names can be approved.
- **What it allows:** the origin can serve scripts, stylesheets, images, fonts and media to the page, and the page can send requests to it. It is never allowed as a frame.
- **Who it applies to:** every HTML page in the project. If `.erfana/settings.json` is committed, everyone who clones the project gets the same approval.
- **To revoke:** remove the origin from `htmlPreview.allowlist.origins` in `.erfana/settings.json`, then close and reopen the preview. The list is read each time a preview opens.
- **Hosts that cannot be approved:** IPv6 addresses and names with an invalid part, such as an underscore or an empty part. Their row shows the reason, for example **IPv6 cannot be allowed** or **Not a valid host name**, and has no **Allow** button.
- **Invalid file:** if `.erfana/settings.json` cannot be read or parsed, or its allowlist block is invalid, Preview issues shows **Invalid allowlist host** and no origin is approved. An unknown allowlist version shows **Unsupported allowlist version**. Fix the file, then reopen the preview.

Related issues: [#77](https://github.com/qodeca/erfana/issues/77), [#81](https://github.com/qodeca/erfana/issues/81), [#86](https://github.com/qodeca/erfana/issues/86), [#108](https://github.com/qodeca/erfana/issues/108), [#115](https://github.com/qodeca/erfana/issues/115), [#116](https://github.com/qodeca/erfana/issues/116).

## Live refresh and frames

**What it does:** A change to a single stylesheet refreshes in place; HTML, JavaScript or other changes reload the page. A preview watches up to 16 files. Same-project frames can nest to three levels, with up to 50 frames per page. **How to reach it:** save a watched project file while its page is open. Remote or disallowed frames are blocked and can appear in Preview issues.

## Find, issues and stopped state

**What they do:** **Find** searches the page; **Preview issues** reports script errors, blocked hosts, links and frames. A stopped preview offers **Reload** and **Open as source**. **How to reach them:** **Find** is in the toolbar; the Preview issues count badge sits on the preview tab. Press <kbd>Enter</kbd> or <kbd>Space</kbd> on the focused page area to enter the page, and <kbd>Esc</kbd> to return to the toolbar; <kbd>Esc</kbd> closes an open find bar first.

## Zoom and PDF

**What they do:** **View > Actual Size / Zoom In / Zoom Out** apply to the focused page. Their shortcuts are <kbd>⌘0</kbd>, <kbd>⌘+</kbd> and <kbd>⌘-</kbd> / <kbd>Ctrl+0</kbd>, <kbd>Ctrl++</kbd> and <kbd>Ctrl+-</kbd>. With focus inside the page, <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> exports it to PDF rather than saving HTML source. **How to reach them:** the View menu, or **Export to PDF** in the toolbar.

## Comments

**What it does:** Leave a comment on a section of the page. The comment is saved inside the `.html` file, right before the section, so it travels with the file through git and a coding agent reading the file sees it. A comment icon marks each commented section, and commented words are underlined; the **Comments** drawer lists every comment as **Open**, **Resolved** or **Problems**, sorted by **File order**, **Changed first** or **Latest activity**. **How to reach it:** select **Select mode** in the toolbar or press <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> (<kbd>⌥⌘M</kbd> / <kbd>Ctrl+Alt+M</kbd> still works for one more release), then select an element or press <kbd>Enter</kbd>. That selects it: it keeps its outline and gets a small **…** button at one corner; a press inside the selected element selects the element under the pointer. Select **…**, or press <kbd>Enter</kbd>, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> or the Menu key: the **Select menu** opens with **Add comment**, then **Explain**, **Ask**, **Change** and **Prompt**. The prompt actions paste the element's file, its place in the page and an excerpt of its HTML into the terminal you used last and press <kbd>Enter</kbd>, as in every tab. The file and its line go first, on lines Erfana checked; the element, its place in the page, any selected words and the HTML excerpt – last, indented – sit in a block marked as untrusted ([what the agent receives](prompt-templates.md#what-the-agent-receives)). As in the built-in browser, Erfana does not send to a terminal where only a shell runs. A violet label at the top of the page names the element by its kind and name, such as **Select mode · Button “Dark mode” · Esc to leave**. With nothing selected, the first arrow key selects the outlined element; each later one moves the selection and its **…** button – <kbd>↑</kbd> to the parent (up to `<body>`; out of a frame, to its `<iframe>`), <kbd>↓</kbd> always to the first element inside, and <kbd>←</kbd> and <kbd>→</kbd> (or <kbd>⇧Tab</kbd> / <kbd>Shift+Tab</kbd> and <kbd>Tab</kbd>) to the previous and next sibling – and scrolls it into view. At an end nothing changes. Pointing moves only the outline, never the selection; while the pointer stays inside an element the keys reached, the outline stays on it. To comment on words, drag across them in Select mode and select the **…** button after the last word: **Add comment** comments on those words. **Add comment** is greyed out on an element that is not in the file as written – a script built it. In Select mode a right-click on what is selected opens the same menu; anywhere else it does nothing. Outside it, a right-click shows the page's own basic menu, with no comment or prompt items. <kbd>Esc</kbd> closes the menu first, then clears the selection, then leaves Select mode. After a send the element stays selected, ready for the next action. Step-by-step, including stepping through comments and repairing a damaged one: [Comment on a preview](../how-to/comment-on-a-preview.md). The first comment asks for your name; change it, or turn comments off, in [Settings > Comments](settings.md#comments).

While a source code tab in this window holds unsaved changes to the file, Reply and Resolve pause and a band above the page says so, with **Save** and your file's name, or **Go to tab** when the file also changed on disk. Select mode and the icons stay, and a new comment can be written but not saved until the file is. Full detail, limits and when comments are unavailable: [HTML preview § Comments](../../html-preview/README.md#comments).
