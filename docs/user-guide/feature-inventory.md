<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Feature inventory for the user guide (#138)

This is the checklist the guide is reviewed against. Every row names the reference page that must
cover it. The final column links to the section covering that feature (acceptance criterion 1).

**How it was built** (2026-09-25):

- Sources read: `docs/features/README.md`, `docs/keyboard-shortcuts.md`, `docs/settings.md`,
  `docs/html-preview/README.md`, `docs/prompts/README.md`, `docs/terminal/README.md`, and
  `specs/registry.json`.
- Code swept: `src/renderer/src/` and `src/main/`.
- Checked in code: every setting, every context menu, `src/main/menu.ts`, every keyboard handler,
  every dialog, and every panel toolbar.
- Refreshed 2026-10-25 for v0.22.0: rows APP-19 to APP-21, TREE-17, TERM-12, TERM-13, SET-13 to
  SET-15, KEY-26 and KEY-27 were added, and APP-02, APP-16, TREE-07 and IMP-03 were updated.
- Re-checked against the code 2026-10-29: labels, defaults, limits and source paths.

**Out of scope, on purpose:** the spec registry has only one kind of user-facing entry – `draft`
specs for work not yet shipped. Those are the graph engine (004–008), multi-CLI prompt optimisation
(013) and Google Drive links (020), and the guide leaves them out. The two shipped registry specs,
media transcription (009) and LiteParse import (021), are covered below. Most shipped features are
tracked as GitHub issues, not specs.

Platforms: **M** macOS, **W** Windows, **L** Linux x64. "all" means all three. Erfana has downloads for macOS and
Windows, and [Linux packages](../build/linux.md) in every release after v0.30.0-beta.1.
Source paths are relative to `src/renderer/src/` (**R/**), `src/main/` (**M/**) or `src/shared/`
(**S/**).

## App, windows and projects

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| APP-01 | Welcome screen: version, "Open a project folder to start editing", Open / Change project | all | R/components/Panels/WelcomePanel.tsx | [reference/the-erfana-window](./reference/the-erfana-window.md#welcome-and-home) |
| APP-02 | Recent projects: as many as fit the window's height, 50 remembered; open, remove from list; keyboard: one Tab stop, arrows, Home/End, Enter or Space | all | WelcomePanel.tsx, S/constants.ts | [how-to/open-a-project](./how-to/open-a-project.md#open-a-folder) |
| APP-03 | Home tab | all | R/components/Panels/WelcomeTab.tsx | [reference/the-erfana-window](./reference/the-erfana-window.md#welcome-and-home) |
| APP-04 | Open, change and close a project (project panel header) | all | R/components/ProjectTree/ProjectTree.tsx | [how-to/open-a-project](./how-to/open-a-project.md#open-a-folder) |
| APP-05 | Terminal opens on each project load; may stay closed after user closes it during that project | all | R/hooks/useAutoOpenTerminal.ts | [reference/terminal](./reference/terminal.md#opening-and-session-state) |
| APP-06 | Left activity bar: Project, Settings; Search is hidden | all | R/components/ActivityBar/activityBarConfig.ts | [reference/the-erfana-window](./reference/the-erfana-window.md#activity-bars) |
| APP-07 | Right activity bar: Terminal (hidden without a project) | all | activityBarConfig.ts | [reference/the-erfana-window](./reference/the-erfana-window.md#activity-bars) |
| APP-08 | New Window: a separate instance; a project already open elsewhere focuses that window | all | M/utils/spawnNewInstance.ts, M/services/ProjectLockService.ts | [how-to/work-in-several-windows](./how-to/work-in-several-windows.md#open-and-close-windows) |
| APP-09 | Dock menu New Window | M | M/index.ts | [how-to/work-in-several-windows](./how-to/work-in-several-windows.md#open-and-close-windows) |
| APP-10 | New Window on the app icon: jump list (Windows), icon menu (Linux) | W, L | M/index.ts, electron-builder.yml | [reference/windows-differences](./reference/windows-differences.md#keyboard-and-menus) |
| APP-11 | Quit confirmation: Save / Don't save / Cancel once for all unsaved files, then a question about a busy terminal; a failed save keeps Erfana open | all | R/hooks/useQuitHandler.ts, R/utils/quitUnsavedTabs.ts, R/utils/quitHelpers.ts | [how-to/work-in-several-windows](./how-to/work-in-several-windows.md#open-and-close-windows) |
| APP-12 | Autosave: 2 s after typing stops, at least every 30 s; not a setting | all | R/components/Panels/useSourceDocument.ts | [reference/files-erfana-keeps](./reference/files-erfana-keeps.md#autosave) |
| APP-13 | File changed on disk: Reload from Disk / Keep My Version | all | R/components/FileConflictNotification/ | [how-to/edit-and-preview-markdown](./how-to/edit-and-preview-markdown.md#choose-a-view) |
| APP-14 | Crash screen: Restart Erfana, Open logs folder, error details, copy | all | R/components/RootErrorBoundary/RootErrorFallback.tsx | [reference/troubleshooting](./reference/troubleshooting.md#erfana-stopped-unexpectedly) |
| APP-15 | Panel "unavailable" state after a panel error | all | PanelErrorBoundary | [reference/troubleshooting](./reference/troubleshooting.md#panel-unavailable) |
| APP-16 | Logs in `~/.erfana/logs/`, kept 7 days, at most 5 older files per log; `crash.log`; Open from Settings | all | M/services/LoggingService.ts | [reference/files-erfana-keeps](./reference/files-erfana-keeps.md#logs) |
| APP-17 | Tabs: close, middle-click close, unsaved marker, "(deleted)" | all | R/components/Tabs/ | [reference/the-erfana-window](./reference/the-erfana-window.md#tabs) |
| APP-22 | **Hidden tabs** button at the end of the tab strip: a list of the tabs that are not fully in view | all | R/components/DockLayout/components/TabOverflowMenu.tsx | [reference/the-erfana-window](./reference/the-erfana-window.md#tabs) |
| APP-18 | No auto-update: new versions come from GitHub Releases | all | (no updater in M/) | [reference/files-erfana-keeps](./reference/files-erfana-keeps.md#new-versions) |
| APP-19 | Toasts: errors and actionable toasts stay until closed, warnings at least 8 s, pause on hover or focus, Esc closes, repeats show "×N", at most 5 sticky | all | R/components/Toast/toastDwell.ts, toastStack.ts | [reference/troubleshooting](./reference/troubleshooting.md#error-messages) |
| APP-20 | Project switch or close saves edited tabs first; asks only about tabs that could not be saved | all | R/components/ProjectTree/switchHelpers.ts | [reference/the-erfana-window](./reference/the-erfana-window.md#welcome-and-home) |
| APP-21 | Drive roots, network-share roots, system and credential folders refused as projects | all | M/utils/pathSecurity.ts, M/utils/systemPathBlock.ts | [reference/troubleshooting](./reference/troubleshooting.md#a-folder-cannot-be-opened-as-a-project) |

## Project tree

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| TREE-01 | Toolbar: Create new markdown file, Create new folder, Import a file, Refresh | all | ProjectTree.tsx | [reference/project-tree](./reference/project-tree.md#toolbar-and-filter) |
| TREE-02 | Filter: All files / Markdown only | all | R/components/ProjectTree/ProjectTree.tsx | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| TREE-03 | Git badges on files and folders | all | ProjectTree/GitStatusBadge.tsx | [reference/project-tree](./reference/project-tree.md#git-badges-and-status) |
| TREE-04 | Git status bar: branch, "Clean", detached HEAD, 10,000-file cap | all | ProjectTree/GitStatusBar.tsx | [reference/project-tree](./reference/project-tree.md#git-badges-and-status) |
| TREE-05 | Sensitive-file and symlink icons | all | ProjectTreeNode.tsx | [reference/project-tree](./reference/project-tree.md#special-files-and-visibility) |
| TREE-06 | Drag to move between folders | all | R/hooks/useDragDropTree.ts | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| TREE-07 | Drop from Finder/Explorer: Move / Copy / Import; over 100 files refused first; Move confirmed in a native box (groups of 10) | all | Dialog/DropModeDialog.tsx, M/services/ExternalMoveConfirmer.ts | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| TREE-08 | Name clash: Skip / Keep both / Replace | all | Dialog/ConflictDialog.tsx | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| TREE-09 | Cut / copy / paste files | all | ProjectTree.tsx | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| TREE-10 | Folder right-click menu (**Cut**, **Copy**, **Paste**, **New File**, **New Folder**, **Rename**, **Import...**, **Delete**, **Reveal in Finder** or its platform equivalent) | all | ProjectTree/context-menu/strategies.tsx, commands.tsx | [reference/menus](./reference/menus.md#project-tree-context-menus) |
| TREE-11 | File right-click menu: Open as source for every text file; HTML files add Open in default browser | all | same | [reference/menus](./reference/menus.md#project-tree-context-menus) |
| TREE-12 | Reveal in Finder / Reveal in Explorer / Reveal in File Manager | all (label per OS) | commands.tsx | [reference/project-tree](./reference/project-tree.md#file-actions) |
| TREE-13 | Delete moves the item to the Recycle Bin / Trash; a second prompt before a permanent delete when it cannot go there | all | context-menu/treeDelete.ts | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| TREE-14 | Keyboard navigation: one Tab stop, arrows, Home/End, Enter, type-ahead, <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> (#88) | all | ProjectTree/treeKeyboard.ts | [reference/project-tree](./reference/project-tree.md#keyboard-navigation) |
| TREE-15 | Hidden patterns and watcher ignore list (per-project settings) | all | S/ipc/project-settings-schema.ts | [reference/settings](./reference/settings.md#per-project-settings) |
| TREE-16 | Excluded folders: `files.exclude` in the global and the project settings file (project adds to global); excluded paths are not shown, read or watched; `.erfana` is never excluded; git status unaffected | all | S/ipc/files-exclude-schema.ts, M/utils/excludeMatcher.ts | [reference/settings](./reference/settings.md#excluded-folders) |
| TREE-17 | Large folders: only visible rows drawn; ignored build folders and folders beyond the first 50,000 rows read on expand; Loading… / Could not read this folder | all | ProjectTree/visibleRows.ts, TreePlaceholderRow.tsx, M/services/FileService.ts | [reference/project-tree](./reference/project-tree.md#large-projects) |

## Editor

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| ED-01 | Monaco editor: F1 command palette, multi-cursor, standard commands | all | R/components/Editor/CodeEditor.tsx | [reference/editor](./reference/editor.md#editor-commands) |
| ED-02 | Source code tab: every file without a preview opens here; Markdown, HTML and SVG open here with **Open as source**, and **Open preview** goes back | all | Panels/SourceCodePanel.tsx, R/utils/fileKinds.ts | [reference/editor](./reference/editor.md#source-code-tab) |
| ED-03 | Formatting toolbar: Bold, Italic, Strikethrough, Inline Code, Insert Link, Insert Image, Heading 1, Bullet List, Numbered List; only in the source code tab of a Markdown file | all | SourceCodeToolbar.tsx | [reference/editor](./reference/editor.md#formatting-toolbar) |
| ED-04 | Find bar: next/previous, case sensitive, whole word | all | R/components/Search/SearchBar.tsx | [how-to/edit-and-preview-markdown](./how-to/edit-and-preview-markdown.md#choose-a-view) |
| ED-05 | Statistics bar: words, characters, lines, reading time, selection | all | R/components/Panels/DocumentStatsBar.tsx | [reference/editor](./reference/editor.md#statistics-bar) |
| ED-06 | Editor right-click menu: prompt templates, Cut, Copy, Paste, Delete | all | R/components/ContextMenu/EditorContextMenu.tsx | [reference/menus](./reference/menus.md#editor-and-preview-context-menus) |
| ED-08 | Save / Don't save / Cancel on closing a tab with unsaved changes | all | R/utils/closeUnsavedTab.ts | [how-to/edit-and-preview-markdown](./how-to/edit-and-preview-markdown.md#choose-a-view) |
| ED-09 | **Wrap lines** button: long lines scroll sideways until it is on; for this tab only | all | SourceCodeToolbar.tsx | [reference/editor](./reference/editor.md#source-code-tab) |

## Markdown preview and Mermaid

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| PV-01 | GitHub-style Markdown, safe raw HTML | all | R/components/Editor/MarkdownPreview.tsx | [reference/markdown-preview](./reference/markdown-preview.md#markdown-and-frontmatter) |
| PV-02 | Frontmatter shown as a table | all | FrontmatterTable.tsx | [reference/markdown-preview](./reference/markdown-preview.md#markdown-and-frontmatter) |
| PV-03 | Preserve line breaks option | all | Settings | [reference/settings](./reference/settings.md#editor) |
| PV-04 | Links: anchors, project files inside the app, external links to the OS, unsafe links blocked | all | MarkdownPreview.tsx | [reference/markdown-preview](./reference/markdown-preview.md#links) |
| PV-05 | Preview right-click menu outside Select mode: Copy and Select all only; Copy disabled without a selection | all | ContextMenu/basicPreviewMenu.ts | [reference/menus](./reference/menus.md#editor-and-preview-context-menus) |
| PV-06 | Project images (relative path) shown and refreshed on change; outside, absolute and `file:` images show alt text (#71) | all | Editor/MarkdownImage.tsx | [reference/markdown-preview](./reference/markdown-preview.md#images) |
| PV-07 | Comments in the Markdown preview, saved in the `.md` file: Select mode and its Select menu (comment items and prompts), comments on selected words, icons and underlines, the Comments list, threads; read-only while the editor has unsaved changes | all | M/services/comments/, S/markdownComments/, R/components/Comments/, Editor/markdownComments/ | [reference/markdown-preview](./reference/markdown-preview.md#comments) |
| PV-08 | **Full width** button: the page fills the preview pane; for this tab only, starts from the setting (SET-18) | all | MarkdownToolbar.tsx, hooks/usePreviewWidth.ts | [reference/markdown-preview](./reference/markdown-preview.md#full-width) |
| MM-01 | Mermaid diagrams with a toolbar: direction buttons, View fullscreen | all | MermaidToolbar.tsx | [how-to/work-with-mermaid-diagrams](./how-to/work-with-mermaid-diagrams.md#view-a-diagram) |
| MM-02 | Mermaid error box with "Report this error to Claude Code" | all | MermaidDiagram.tsx | [how-to/work-with-mermaid-diagrams](./how-to/work-with-mermaid-diagrams.md#view-a-diagram) |
| MM-03 | Full-screen diagram viewer: zoom, fit, reset, directions | all | Editor/DiagramViewer/DiagramViewer.tsx | [how-to/work-with-mermaid-diagrams](./how-to/work-with-mermaid-diagrams.md#view-a-diagram) |
| MM-04 | Diagram chat ("Edit diagram"), send with <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | all | Editor/DiagramViewer/ChatBubble.tsx | [how-to/work-with-mermaid-diagrams](./how-to/work-with-mermaid-diagrams.md#view-a-diagram) |

## Image viewer

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| IMG-01 | Formats: PNG, JPEG, GIF, WebP, SVG, BMP, ICO | all | S/ipc/image-formats.ts | [reference/image-viewer](./reference/image-viewer.md#supported-formats-and-information) |
| IMG-02 | Info: dimensions, size, format, last updated | all | ImageViewerToolbar.tsx | [reference/image-viewer](./reference/image-viewer.md#supported-formats-and-information) |
| IMG-03 | Zoom, fit, full screen | all | same | [how-to/view-and-export-images](./how-to/view-and-export-images.md#view-and-export-an-image) |
| IMG-04 | Export as PNG, as PDF, copy to clipboard | all | ImageViewerExportControls.tsx | [how-to/view-and-export-images](./how-to/view-and-export-images.md#view-and-export-an-image) |
| IMG-05 | Live refresh, "Reloaded from disk"; deleted-file banner ("deleted, renamed or moved on disk") with Close tab; 100-file watch cap | all | ImageViewerPanel.tsx, ImageViewerBanner.tsx | [how-to/view-and-export-images](./how-to/view-and-export-images.md#view-and-export-an-image) |
| IMG-06 | Mouse and keys: wheel, drag, double-click, + = - 0 F arrows Esc | all | imageViewer.logic.ts | [reference/keyboard-shortcuts](./reference/keyboard-shortcuts.md#image-and-diagram-viewers) |
| IMG-07 | Image paths selected in the terminal open in the viewer | all | R/utils/resolvePanelKind.ts | [reference/terminal](./reference/terminal.md#file-links-and-dropped-files) |

## HTML preview

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| HP-01 | Live page with CSS and JavaScript; 3 run at once, others freeze to a still | all | M/services/preview/, S/constants.ts | [how-to/preview-an-html-page](./how-to/preview-an-html-page.md#open-and-navigate-a-page) |
| HP-02 | Files in node_modules, dist, out or coverage, git-ignored files outside a dot folder, secret files and `.erfana` open as source; other dot folders preview | all | M/services/preview/previewExclusion.ts, S/previewClosedPaths.ts | [reference/html-preview](./reference/html-preview.md#opening-and-limits) |
| HP-03 | Toolbar: Back, Open links in this tab, Find, permission chip, Open as source, Open in default browser, Export to PDF | all | HtmlPreviewPanel/components/ | [reference/html-preview](./reference/html-preview.md#toolbar-and-navigation) |
| HP-04 | Remote-host permission: Allow → Confirm; saved per project; cannot be removed in the app (#86) | all | PreviewBandRow.tsx, PreviewBandConfirm.tsx | [how-to/preview-an-html-page](./how-to/preview-an-html-page.md#open-and-navigate-a-page) |
| HP-05 | Preview issues list (script errors, blocked hosts, links, frames) | all | PreviewFailureBadge.tsx | [reference/html-preview](./reference/html-preview.md#find-issues-and-stopped-state) |
| HP-06 | Links in place or new tab; 50-entry history; external links ask first | all | S/preview-limits.ts, M/ipc/preview/externalLinkConsent.ts | [how-to/preview-an-html-page](./how-to/preview-an-html-page.md#open-and-navigate-a-page) |
| HP-07 | Frames from the same project, 3 levels, 50 per page | all | S/preview-limits.ts | [reference/html-preview](./reference/html-preview.md#live-refresh-and-frames) |
| HP-08 | Auto-refresh: CSS in place, HTML/JS reload; 16 watched files per preview | all | M/services/preview/PreviewReloadPolicy.ts, S/constants.ts | [reference/html-preview](./reference/html-preview.md#live-refresh-and-frames) |
| HP-09 | Page zoom (View menu, <kbd>⌘+</kbd> <kbd>⌘-</kbd> <kbd>⌘0</kbd> / <kbd>Ctrl++</kbd> <kbd>Ctrl+-</kbd> <kbd>Ctrl+0</kbd>) | all | M/menu.ts | [reference/html-preview](./reference/html-preview.md#zoom-and-pdf) |
| HP-10 | Stopped preview with Reload | all | HtmlPreviewPanel/hooks/usePreviewPanelActions.ts | [reference/troubleshooting](./reference/troubleshooting.md#html-preview-stopped-or-reports-issues) |
| HP-11 | Keyboard into and out of the page (Enter/Space, Esc); Back/Forward keys | all (keys differ) | S/previewNavKeys.ts | [reference/keyboard-shortcuts](./reference/keyboard-shortcuts.md#html-preview) |
| HP-12 | Off-switch: **Run HTML files** setting | all | Settings/sections/HtmlPreviewSection.tsx | [reference/settings](./reference/settings.md#html-preview) |
| HP-13 | Comments on page elements, saved in the `.html` file: Select mode and its Select menu (comment items and the four HTML preview prompts, sent with Enter), pins, the Comments drawer, threads in the centred comment dialog | all | M/services/comments/, M/services/preview/comments/, R/components/Comments/, HtmlPreviewPanel/comments/ | [reference/html-preview](./reference/html-preview.md#comments) |
| HP-14 | Comments on selected words in Select mode, the drawer's filter and sort, stepping through comments, Rebuild from data | all | R/components/Comments/, M/services/preview/comments/ | [how-to/comment-on-a-preview](./how-to/comment-on-a-preview.md) |

## Built-in browser

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| BRW-01 | New browser tab: strip button, File > New browser tab, Cmd/Ctrl+T; Open in browser tab from the HTML preview | all | R/components/Tabs/NewBrowserTabButton.tsx, M/menu.ts, PreviewToolbarTools.tsx | [reference/built-in-browser](./reference/built-in-browser.md#opening-a-browser-tab) |
| BRW-02 | Address bar rules, DuckDuckGo search fallback, refused schemes, local files as `file://` | all | S/browser/addressInput.ts | [reference/built-in-browser](./reference/built-in-browser.md#address-bar) |
| BRW-03 | Two toolbar rows with app tooltips: navigation and address; Select mode, find, page width, last capture, DevTools, system browser, Clear and Forget, zoom | all | BrowserPanel/NavigationRow.tsx, BrowserPanel/PickRow.tsx, BrowserPanel/ZoomControl.tsx, BrowserPanel/ClearDataMenu.tsx | [reference/built-in-browser](./reference/built-in-browser.md#navigation-and-the-page-tools) |
| BRW-04 | Select mode and send: violet label, Select menu, centred prompt dialog, keyboard start target and siblings, text selection, bare-shell guard, Add comment on project files, Open last capture | all | BrowserPanel/PickRow.tsx, BrowserPanel/SelectMenu.tsx, BrowserPanel/SelectLabelRow.tsx, BrowserPanel/BrowserCommentDialog.tsx, M/services/terminal/promptGuard.ts | [reference/built-in-browser](./reference/built-in-browser.md#select-mode-and-send) |
| BRW-05 | Permissions, sign-in box, keyring notices, pop-up blocker, certificate page, not-responding row | all | BrowserPanel/stripRows.logic.ts, M/services/browser/site/keyringStrip.ts | [reference/built-in-browser](./reference/built-in-browser.md#permissions-and-sign-in) |
| BRW-06 | Clear browsing data and Forget this project's browser data | all | BrowserPanel/ClearDataDialog.tsx, BrowserPanel/ForgetDataDialog.tsx | [reference/built-in-browser](./reference/built-in-browser.md#clear-and-forget-browsing-data) |
| BRW-07 | What is stored, sent and logged | all | M/services/browser/ | [reference/browser-data-handling](./reference/browser-data-handling.md) |
| BRW-08 | Downloads from a page: save dialog, warning for a file that can run programs, several-files question, **Show in folder**, no saving in `.erfana` | all | M/services/browser/downloads/BrowserDownloads.ts | [reference/built-in-browser](./reference/built-in-browser.md) |

## Terminal

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| TERM-01 | Built-in terminal running your shell and any CLI agent; bundled Cascadia Mono font | all | R/components/Panels/TerminalPanel.tsx | [how-to/run-an-agent-in-the-terminal](./how-to/run-an-agent-in-the-terminal.md#start-an-agent) |
| TERM-02 | Header buttons: Scroll to bottom, Restart terminal, Lock scroll to bottom, Maximize terminal | all | TerminalPanel.tsx | [reference/terminal](./reference/terminal.md#header-controls) |
| TERM-03 | Screen / window / area capture; path pasted into the terminal | all | M/services/screenshot/ | [how-to/send-a-screenshot-or-photo-to-the-agent](./how-to/send-a-screenshot-or-photo-to-the-agent.md#capture-an-image) |
| TERM-04 | macOS Screen Recording permission dialog: Close / Relaunch Erfana / Open Screen Recording settings | M | Dialog/ScreenPermissionDialog.tsx | [how-to/send-a-screenshot-or-photo-to-the-agent](./how-to/send-a-screenshot-or-photo-to-the-agent.md#capture-an-image) |
| TERM-05 | Erfana's own window picker and area overlay (Windows, Linux X11); display picker (all) | all | Dialog/WindowPickerDialog.tsx, ScreenSelectDialog.tsx | [reference/windows-differences](./reference/windows-differences.md#keyboard-and-menus) |
| TERM-06 | Camera photo: camera picker, Mirror preview (per camera), JPEG path pasted | all | Dialog/CameraDialog.tsx | [how-to/send-a-screenshot-or-photo-to-the-agent](./how-to/send-a-screenshot-or-photo-to-the-agent.md#capture-an-image) |
| TERM-07 | Clickable file paths, in the project or outside it (incl. `@path`, `~/path`, `file://`, `:line-line`), picker when several match | all | R/hooks/useTerminalFileLinks.ts, Dialog/FilePickerDialog.tsx | [reference/terminal](./reference/terminal.md#file-links-and-dropped-files) |
| TERM-08 | Drop files to insert escaped paths | all | useTerminalDragDrop.ts | [reference/terminal](./reference/terminal.md#file-links-and-dropped-files) |
| TERM-09 | Right-click menu: Copy, Paste, and the items of a link or a file path | all | ContextMenu/TerminalContextMenu.tsx | [reference/menus](./reference/menus.md#terminal-and-text-box-context-menus) |
| TERM-10 | "Terminal not available": Recheck, Copy fix command | all | TerminalStatusContent.tsx | [reference/troubleshooting](./reference/troubleshooting.md#terminal-not-available) |
| TERM-11 | Clean agent environment: Claude Code runs as a top-level session | all | M/services/TerminalService.ts | [Start your own agent](./how-erfana-works-with-agents.md#start-your-own-agent) |
| TERM-12 | Restart terminal asks first while Claude Code runs, output follows input, or a program runs | all | TerminalPanel/restartGuard.ts | [reference/terminal](./reference/terminal.md#header-controls) |
| TERM-13 | Removed 2026-11-05 – screen-reader support dropped (#440); was screen-reader mode: Auto / On / Off | – | – | – |
| TERM-14 | Web links: selecting one opens a browser tab, Cmd/Ctrl-click the system browser | all | TerminalPanel/terminalLinks.ts | [reference/terminal](./reference/terminal.md#web-links) |
| TERM-15 | Paste or drop of page-written or outside text with a line break or control character asks first | all | R/utils/terminalPasteGuard.ts, TerminalPanel/terminalPasteGuardAddon.ts | [reference/terminal](./reference/terminal.md#copy-and-paste) |

## Claude Code status bar

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| CC-01 | Context meter while `claude` runs: model, 200k/1M badge, %, coloured bar (under 30 %, 30–60 %, 60 %+) | all | TerminalPanel/components/ClaudeStatusBar.tsx | [reference/claude-code-status-bar](./reference/claude-code-status-bar.md#model-and-context-meter) |
| CC-02 | Tooltip: exact tokens, "(inferred)" window | all | same | [reference/claude-code-status-bar](./reference/claude-code-status-bar.md#tooltip-and-limits) |
| CC-03 | Reads Claude Code's own transcripts only; never writes its config | all | M/services/claudeStatus/ | [Read Claude Code status](./how-erfana-works-with-agents.md#read-claude-code-status) |
| CC-04 | Limits: a deployment that caps a 1M model lower is still badged 1M (#48); on Windows the meter uses the terminal's start folder, so it hides after `cd` before `claude` | all | M/services/claudeStatus/ClaudeWindowDetector.ts, process/WinClaudeProcessDetector.ts | [reference/claude-code-status-bar](./reference/claude-code-status-bar.md#tooltip-and-limits) |

## Prompt templates

| ID | Feature | Changes the file? | Source | Guide section |
|---|---|---|---|---|
| PT-01 | Explain (preview and editor) | no | R/prompts/templates/explain.md, editor-explain.md | [reference/prompt-templates](./reference/prompt-templates.md#explain) |
| PT-02 | Change (formerly Modify) | **yes** | modify.md, editor-modify.md | [reference/prompt-templates](./reference/prompt-templates.md#change) |
| PT-03 | Ask | no | ask.md, editor-ask.md | [reference/prompt-templates](./reference/prompt-templates.md#ask) |
| PT-04 | Visualize (22 diagram types) | **yes** | visualize.md, editor-visualize.md | [reference/prompt-templates](./reference/prompt-templates.md#visualize) |
| PT-05 | Prompt (free text) | depends on your text | prompt.md, editor-prompt.md | [reference/prompt-templates](./reference/prompt-templates.md#prompt) |
| PT-06 | Mermaid bug report | **yes** | mermaid-bug-report.md | [reference/prompt-templates](./reference/prompt-templates.md#mermaid-bug-report) |
| PT-07 | Change Mermaid direction | **yes** | mermaid-change-direction.md | [reference/prompt-templates](./reference/prompt-templates.md#change-mermaid-direction) |
| PT-08 | Diagram chat | **yes** | mermaid-chat.md | [reference/prompt-templates](./reference/prompt-templates.md#diagram-chat) |
| PT-09 | Organize import (runs after import and transcription) | **yes** (moves and renames it) | organize-import.md | [reference/prompt-templates](./reference/prompt-templates.md#organize-import) |
| PT-10 | Templates are sent to the terminal and run at once | – | template frontmatter `autoExecute: true` | [Send selected text](./how-erfana-works-with-agents.md#send-selected-text) |

## Import, transcription, export

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| IMP-01 | Import dialog: OCR on/off, 31 languages, page screenshots, DPI 72/150/300; parse at most 1,000 pages, screenshot first 100; options kept for the session | all | R/components/DocumentImport/DocumentImportDialog.tsx | [how-to/import-a-document](./how-to/import-a-document.md#import-a-file) |
| IMP-02 | Supported formats: PDF, images and Office documents (LiteParse; Office needs LibreOffice), text and code files, audio and video | all | M/services/import/converters/ | [reference/import-and-transcription](./reference/import-and-transcription.md#import-documents) |
| IMP-03 | LibreOffice required / unsafe location dialog with Open import tools | all | R/hooks/useImport.ts | [how-to/import-a-document](./how-to/import-a-document.md#import-a-file) |
| IMP-04 | Large-file warning: Import anyway / Skip | all | useImport.ts | [reference/import-and-transcription](./reference/import-and-transcription.md#import-documents) |
| IMP-05 | After import: file opens and the organize-import prompt runs | all | DocumentImportDialog.tsx | [how-to/import-a-document](./how-to/import-a-document.md#import-a-file) |
| TR-01 | Transcription dialog: 31 languages incl. auto-detect, progress, retry | all | R/components/Transcription/TranscriptionDialog.tsx | [how-to/transcribe-audio-or-video](./how-to/transcribe-audio-or-video.md#transcribe-media) |
| TR-02 | Audio mp3 wav m4a ogg flac; video mp4 mov avi mkv webm flv wmv | all | S/constants.ts | [reference/import-and-transcription](./reference/import-and-transcription.md#transcribe-audio-or-video) |
| TR-03 | Backends: OpenAI API (audio leaves the machine) or local whisper.cpp (offline) | local: M, W x64 | Settings | [how-to/transcribe-audio-or-video](./how-to/transcribe-audio-or-video.md#transcribe-media) |
| TR-04 | Recordings over 8 minutes are split into chunks | all | S/constants.ts | [reference/import-and-transcription](./reference/import-and-transcription.md#transcribe-audio-or-video) |
| EX-01 | Markdown to PDF and Word, from the preview | all | MarkdownToolbar.tsx, M/services/PdfService.ts | [how-to/export-to-pdf-or-word](./how-to/export-to-pdf-or-word.md#export-markdown) |
| EX-02 | HTML page to PDF (toolbar or <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>) | all | HtmlPreviewPanel | [how-to/export-to-pdf-or-word](./how-to/export-to-pdf-or-word.md#export-markdown) |
| EX-03 | Image to PNG / PDF / clipboard | all | ImageViewerExportControls.tsx | [how-to/view-and-export-images](./how-to/view-and-export-images.md#view-and-export-an-image) |

## Settings

| ID | Setting | Control and default | Guide section |
|---|---|---|---|
| SET-01 | Editor > Preserve line breaks | checkbox, off | [reference/settings](./reference/settings.md#editor) |
| SET-02 | Git status > Enable polling fallback | checkbox, on | [reference/settings](./reference/settings.md#git-status) |
| SET-03 | Git status > Polling interval | 3/5/7/10 s, 5 s | [reference/settings](./reference/settings.md#git-status) |
| SET-04 | Logging > Log level | Trace…Fatal, Info | [reference/settings](./reference/settings.md#logging) |
| SET-05 | Logging > Logs folder, Open | path + button | [reference/settings](./reference/settings.md#logging) |
| SET-06 | Transcription > Backend | OpenAI / Local, OpenAI | [reference/settings](./reference/settings.md#transcription) |
| SET-07 | Transcription > OpenAI API key, Remove key | password field | [reference/settings](./reference/settings.md#transcription) |
| SET-08 | Transcription > Whisper model | Tiny…Large, Base | [reference/settings](./reference/settings.md#transcription) |
| SET-09 | Transcription > Model status, Download model | status + button | [reference/settings](./reference/settings.md#transcription) |
| SET-10 | HTML preview > Run HTML files | checkbox, on | [reference/settings](./reference/settings.md#html-preview) |
| SET-11 | Per project `.erfana/settings.json`: `watcher.ignoreList`, `tree.hiddenPatterns` (extend/replace), `htmlPreview.allowlist.origins` | JSON file | [reference/settings](./reference/settings.md#per-project-settings) |
| SET-12 | Settings overlay: gear icon, Esc closes, no shortcut | – | [reference/settings](./reference/settings.md#editor) |
| SET-13 | Import tools: PDF, images, Office (LibreOffice found / not found / unsafe), install hint per OS, Check again | status list + button | [reference/settings](./reference/settings.md#import-tools) |
| SET-14 | Removed 2026-11-05 – screen-reader support dropped (#440); was Terminal > Screen reader mode | – | – |
| SET-15 | Transcription > Cancel a model download | button while downloading | [reference/settings](./reference/settings.md#transcription) |
| SET-16 | Comments > Comments in HTML preview, Your name, Your email (optional) | checkbox, on; two text fields, empty | [reference/settings](./reference/settings.md#comments) |
| SET-17 | Comments > Comments in Markdown preview | checkbox, on | [reference/settings](./reference/settings.md#comments) |
| SET-18 | Editor > Full width Markdown preview | checkbox, off | [reference/settings](./reference/settings.md#editor) |
| SET-19 | Terminal > Font size | 10/11/12/13/14/16/18/20/24 px, 12 px | [reference/settings](./reference/settings.md#terminal) |

## Keyboard shortcuts

Every row goes into `reference/keyboard-shortcuts.md` with macOS and Windows columns.

| ID | Keys (macOS / Windows) | Action | Scope | Guide section |
|---|---|---|---|---|
| KEY-01 | <kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd> | Show or hide the Project sidebar (in the source of a Markdown file it makes text bold instead) | global | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-02 | <kbd>⌘J</kbd> / <kbd>Ctrl+J</kbd> | Show or hide the terminal | global | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-03 | <kbd>⇧⌘M</kbd> / <kbd>Ctrl+Shift+M</kbd> | Maximize the terminal | global | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-04 | <kbd>⌥⌘R</kbd> / <kbd>Ctrl+Alt+R</kbd> | Refresh the project tree | global | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-05 | <kbd>⇧⌘I</kbd> / <kbd>Ctrl+Shift+I</kbd> | Import into the selected folder | tree | [Shortcuts](./reference/keyboard-shortcuts.md#project-tree) |
| KEY-06 | <kbd>⌘X</kbd> <kbd>⌘C</kbd> <kbd>⌘V</kbd> / <kbd>Ctrl+X</kbd> <kbd>Ctrl+C</kbd> <kbd>Ctrl+V</kbd> | Cut, copy, paste files | tree | [Shortcuts](./reference/keyboard-shortcuts.md#project-tree) |
| KEY-07 | <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd> | Save; in an HTML preview, export PDF | active tab | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-08 | <kbd>⌘W</kbd> / <kbd>Ctrl+W</kbd> | Close tab | active tab | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-09 | <kbd>⌘F</kbd> / <kbd>Ctrl+F</kbd> | Find | editor, preview, HTML page | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-10 | <kbd>⌘G</kbd> <kbd>⇧⌘G</kbd> / <kbd>Ctrl+G</kbd> <kbd>Ctrl+Shift+G</kbd> | Next, previous match | editor | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-11 | <kbd>Enter</kbd>, <kbd>⇧Enter</kbd> / <kbd>Shift+Enter</kbd>, <kbd>Esc</kbd>; <kbd>⌥⌘C</kbd> <kbd>⌥⌘W</kbd> / <kbd>Alt+C</kbd> <kbd>Alt+W</kbd> | Next, previous, close, case-sensitive and whole-word toggles in the find bar | find bar | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-12 | <kbd>⌘I</kbd> <kbd>⌘K</kbd> / <kbd>Ctrl+I</kbd> <kbd>Ctrl+K</kbd> | Italic, insert link | editor, Markdown files only | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-13 | <kbd>⌘C</kbd> <kbd>⌘X</kbd> <kbd>⌘V</kbd> / <kbd>Ctrl+C</kbd> <kbd>Ctrl+X</kbd> <kbd>Ctrl+V</kbd> | Copy, cut, paste text | editor | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-14 | <kbd>F1</kbd>; <kbd>⌘/</kbd> / <kbd>Ctrl+/</kbd>; <kbd>⌥↑</kbd> <kbd>⌥↓</kbd> / <kbd>Alt+↑</kbd> <kbd>Alt+↓</kbd>; <kbd>⌘D</kbd> / <kbd>Ctrl+D</kbd>; hold <kbd>⌥</kbd> / <kbd>Alt</kbd> and select | Monaco commands | editor | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-15 | <kbd>⌘C</kbd> / <kbd>Ctrl+C</kbd> with a selection; <kbd>⌃⇧C</kbd> <kbd>⌃⇧V</kbd> / <kbd>Ctrl+Shift+C</kbd> <kbd>Ctrl+Shift+V</kbd> | Terminal copy and paste (<kbd>⌃C</kbd> / <kbd>Ctrl+C</kbd> without a selection interrupts) | terminal | [Shortcuts](./reference/keyboard-shortcuts.md#terminal) |
| KEY-16 | <kbd>⌘[</kbd> <kbd>⌘]</kbd> / <kbd>Alt+←</kbd> <kbd>Alt+→</kbd> | HTML preview Back / Forward | HTML preview | [Shortcuts](./reference/keyboard-shortcuts.md#html-preview) |
| KEY-17 | <kbd>Enter</kbd> or <kbd>Space</kbd>, then <kbd>Esc</kbd> | Into the HTML page and back out | HTML preview | [Shortcuts](./reference/keyboard-shortcuts.md#html-preview) |
| KEY-18 | <kbd>+</kbd> <kbd>=</kbd> <kbd>-</kbd> <kbd>0</kbd> <kbd>F</kbd>, arrows, <kbd>Esc</kbd> | Image zoom, reset, fit, pan, leave full screen | image viewer | [Shortcuts](./reference/keyboard-shortcuts.md#image-and-diagram-viewers) |
| KEY-19 | <kbd>+</kbd> <kbd>=</kbd> <kbd>-</kbd> <kbd>0</kbd> <kbd>F</kbd> | Diagram zoom, reset, fit | diagram viewer | [Shortcuts](./reference/keyboard-shortcuts.md#image-and-diagram-viewers) |
| KEY-20 | <kbd>⌘Enter</kbd> / <kbd>Ctrl+Enter</kbd> | Submit prompt dialog, send diagram chat | dialogs | [Shortcuts](./reference/keyboard-shortcuts.md#dialogs-and-file-picker) |
| KEY-21 | <kbd>↑</kbd> <kbd>↓</kbd> <kbd>Enter</kbd> <kbd>Esc</kbd> | File picker | file picker | [Shortcuts](./reference/keyboard-shortcuts.md#dialogs-and-file-picker) |
| KEY-22 | <kbd>Esc</kbd> | Close settings, dialogs, full screen | – | [Shortcuts](./reference/keyboard-shortcuts.md#dialogs-and-file-picker) |
| KEY-23 | <kbd>⇧⌘N</kbd> / <kbd>Ctrl+Shift+N</kbd> | New Window | menu | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-24 | <kbd>⌘0</kbd> <kbd>⌘+</kbd> <kbd>⌘-</kbd> / <kbd>Ctrl+0</kbd> <kbd>Ctrl++</kbd> <kbd>Ctrl+-</kbd> | Actual size, zoom in, zoom out | menu | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-25 | <kbd>⌘M</kbd> <kbd>⌘H</kbd> <kbd>⌘Q</kbd> <kbd>⌃⌘F</kbd> / <kbd>Ctrl+M</kbd> <kbd>Alt+F4</kbd> <kbd>F11</kbd> | Window management | OS | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-26 | <kbd>⇧F10</kbd> / <kbd>Shift+F10</kbd> or <kbd>Menu</kbd>; then arrows, <kbd>Home</kbd> <kbd>End</kbd>, <kbd>Enter</kbd> or <kbd>Space</kbd>, type-ahead, <kbd>Esc</kbd> or <kbd>Tab</kbd> | Open and use any right-click menu | menus | [Shortcuts](./reference/keyboard-shortcuts.md#menus) |
| KEY-27 | <kbd>Esc</kbd> on a focused toast | Close the message | toasts | [Shortcuts](./reference/keyboard-shortcuts.md#app-and-windows) |
| KEY-28 | <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> (and <kbd>⌥⌘M</kbd> / <kbd>Ctrl+Alt+M</kbd> for one more release); <kbd>Esc</kbd> | Turn HTML Preview Select mode on, or open its Select menu; leave it | HTML preview | [Shortcuts](./reference/keyboard-shortcuts.md#html-preview) |
| KEY-29 | <kbd>⌘E</kbd> / <kbd>Ctrl+E</kbd> (and <kbd>⌥⌘M</kbd> / <kbd>Ctrl+Alt+M</kbd>); arrow keys, <kbd>Tab</kbd>, <kbd>Enter</kbd> | Markdown Select mode and the keyboard picker | Markdown preview | [Shortcuts](./reference/keyboard-shortcuts.md#editor-and-markdown-preview) |
| KEY-30 | <kbd>⌥F9</kbd> <kbd>⌥⇧F9</kbd> / <kbd>Alt+F9</kbd> <kbd>Alt+Shift+F9</kbd> | Next and previous open comment, from anywhere in the panel | both previews | [Shortcuts](./reference/keyboard-shortcuts.md#html-preview) |

## Menus and dialogs

| ID | Feature | Platforms | Source | Guide section |
|---|---|---|---|---|
| MENU-01 | Erfana menu: About, Hide, Hide Others, Show All, Quit | M | M/menu.ts | [reference/menus](./reference/menus.md#erfana-menu-macos) |
| MENU-02 | File: New Window; Open project or Change project; Exit (Windows); About, Quit (Linux) | all | M/menu.ts | [reference/menus](./reference/menus.md#file-menu) |
| MENU-03 | Edit: Undo, Redo, Cut, Copy, Paste, Select All | all | M/menu.ts | [reference/menus](./reference/menus.md#edit-menu) |
| MENU-04 | View: Reload, Force Reload, Toggle DevTools, zoom, full screen | all | M/menu.ts | [reference/menus](./reference/menus.md#view-menu) |
| MENU-05 | Window: Minimize, Zoom (Linux: Maximize), Bring All to Front (macOS) / Close (Windows, Linux) | all | M/menu.ts | [reference/menus](./reference/menus.md#window-menu) |
| MENU-06 | Tab right-click: Close, Close Others, Close All | all | R/components/Tabs/useTabContextMenu.tsx | [reference/menus](./reference/menus.md#tab-context-menu) |
| MENU-07 | Text-box right-click in every text field: Cut, Copy, Paste, Delete | all | ContextMenu/TextareaContextMenu.tsx | [reference/menus](./reference/menus.md#terminal-and-text-box-context-menus) |
| DLG-01 | New file, new folder, rename dialogs | all | Dialog/NewFileDialog.tsx, NewFolderDialog.tsx, RenameDialog.tsx | [how-to/organise-project-files](./how-to/organise-project-files.md#manage-files) |
| DLG-02 | External link confirmation (native message box) | all | HTML preview | [how-to/preview-an-html-page](./how-to/preview-an-html-page.md#open-and-navigate-a-page) |

## Mismatches

Found while building the inventory. The guide documents what the **code** does. Items 1 and 6
were resolved in [#142](https://github.com/qodeca/erfana/issues/142) and
[#143](https://github.com/qodeca/erfana/issues/143); items 2–5, 7 and 8 in
[#144](https://github.com/qodeca/erfana/issues/144). The guide itself uses
current source behavior. Item 9 is answered from the code.

1. **Find bar keys** (#142, resolved). `R/components/Search/SearchBar.tsx` now handles the
   platform-specific case-sensitive and whole-word chords named by its tooltips.
2. **Image viewer keys** (#144, resolved). `docs/keyboard-shortcuts.md` and
   `docs/features/README.md` #12 now say `0` resets and `F` fits; the guide's
   [`reference/image-viewer.md`](./reference/image-viewer.md) says no key enters full screen (`Esc`
   only exits one).
3. **HTML preview setting label** (#144, resolved). The user-guide settings reference and the app both
   say **Run HTML files**; `docs/settings.md` no longer names a label.
4. **Screen permission buttons** (#144, resolved). `docs/terminal/README.md` and
   `docs/features/README.md` #3 now name **Open Screen Recording settings**, **Relaunch Erfana** and
   **Close**.
5. **Tree right-click menu** (#144, resolved). `docs/features/README.md` #2 now names Import…, Reveal,
   Open as source and Open in default browser; `docs/project-panel.md` and the guide already did.
6. **Tooltips on Windows** (#143, resolved). Activity-bar tooltips use `formatShortcut` for
   platform-specific modifier glyphs.
7. **Auto-execute** (#144, resolved). `docs/prompts/README.md` no longer describes a review step;
   every template has `autoExecute: true`, so the prompt runs at once.
8. **Agent wording** (#144, resolved). `docs/features/README.md` items 1 and 4, `docs/prompts/README.md`
   and the other contributor pages now send prompt templates to the CLI agent in the terminal rather
   than claiming AI text operations. The guide attributes prompts to the CLI agent in the terminal.
9. **<kbd>⌘B</kbd> / <kbd>Ctrl+B</kbd> in the editor.** In a Markdown file it makes the selection bold. The editor binds the key in
   `R/components/Editor/CodeEditor.tsx`, so the sidebar does not toggle there.
