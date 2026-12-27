<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
-->

# File tabs

## Purpose

One rule for every file: a preview shows it and never edits it, and the source code tab is the one place that edits it.
A file type without a preview opens as text; a type with one (Markdown, HTML, SVG) opens as a page with **Open as
source** in the last corner of its toolbar, and the source code tab has **Open preview** in the same corner.

This design is a **record**: the owner shaped the UI in the running app on 2026-12-26, and the page was drawn afterwards
from the code. It also holds the smaller parts shaped in the same session: Full width for the Markdown preview, the
terminal's font size, the Home list and the File menu's project item.

## Cards it builds on

| Card | Status | What this design takes from it |
| --- | --- | --- |
| [Tabs](../../design-system/system/components/tabs/index.html) (`components/tabs/index.html`) | proposed | The width that follows the name, the unsaved dot that takes no width, the icon that tells the two tabs of one file apart |
| [Toolbar](../../design-system/system/components/toolbar/index.html) (`components/toolbar/index.html`) | proposed | Groups, separators, the spacer, the pressed look of a toggle, and the last corner |
| [Toolbar overflow](../../design-system/system/patterns/toolbar-overflow/index.html) (`patterns/toolbar-overflow/index.html`) | decided | What moves into “…” and in which order; Open as source and Open preview are raised, so they move last |
| [Permission band](../../design-system/system/components/permission-band/index.html) (`components/permission-band/index.html`) | decided | The HTML preview's row and its narrow tiers – changed on the owner's word on 2026-12-26 |
| [Menu](../../design-system/system/components/menu/index.html) (`components/menu/index.html`) | decided | The project tree's menu, its separators and its keyboard |
| [Rows and lists](../../design-system/system/components/row/index.html) (`components/row/index.html`) | decided | The Home list: one Tab stop, arrow keys between rows |
| [Form controls](../../design-system/system/components/form/index.html) (`components/form/index.html`) | decided | The checkbox and the select in Settings |
| [Terminal and code colours](../../design-system/system/foundations/terminal.html) (`foundations/terminal.html`) | proposed | The terminal's text size as a setting |
| [Empty, loading and error states](../../design-system/system/patterns/states/index.html) (`patterns/states/index.html`) | proposed | The delay before a loading text, its words, and the error state |

The owner agreed on 2026-12-26 to change the decided Permission band card: in the narrow row Open as source stays and
Open in default browser leaves with Export to PDF. Asked again the same day, after a measurement, the owner picked “Hide
Open in a browser tab”: that tool leaves with the other two. Find and Open as source stay.

## Screens

| Screen | Status | What it draws |
| --- | --- | --- |
| [`index.html`](index.html) | `proposed` | Everything named below, one static frame per state |

The status is `proposed` because the owner approved the running app and has not opened this page yet.

## States

- **Source code tab** – a Markdown file, another file, Wrap lines off and on, not saved, loading, load error.
- **Markdown preview tab** – Full width off and on; loading and load error as in the source code tab.
- **HTML preview** – full, narrow and minimal row. **Image viewer** – an SVG. Not drawn: a stopped HTML preview and an SVG that cannot be shown have no toolbar, so **Open as source** is a button of their own screen, after **Reload**, in the look those screens already had.
- **Project tree menu** – a text file (Open as source first), a file that holds no text (no such item).
- **Settings** – Full width Markdown preview off and on, Terminal font size.
- **Home** – a low and a tall window. **File menu** – Open project, Change project.

## Open decisions

None. The loading text came from a review after the session, not from the owner; it follows the States card.

## Developer handoff

- Source code tab: `Panels/SourceCodePanel.tsx`, `Editor/fileTab/components/SourceCodeToolbar.tsx`. Markdown preview:
  `Panels/MarkdownPreviewPanel.tsx`, `Editor/fileTab/components/MarkdownToolbar.tsx`. Words: `markdownToolbarCopy.ts`.
- HTML preview: `PreviewToolbarTools.tsx`, tiers in `PreviewNavControls.css`. Image viewer: `ImageViewerToolbar.tsx`.
- Which file has which tab: `utils/fileKinds.ts`, `utils/resolvePanelKind.ts`; `Panels/useOpenPreview.ts` asks them.
- Loading and load error: `Panels/FileLoadingState.tsx` (words and delay in `fileLoadingCopy.ts`), `EditorLoadError.tsx`.
- Tab width and the unsaved dot: `Tabs/EditorTab.css`.
- Settings: `Settings/sections/EditorSection.tsx`, `TerminalSection.tsx`, with their copy files.
- Home: `Panels/WelcomePanel.tsx`, `hooks/useFittingRows.ts`. File menu: `src/main/menuProjectItems.ts`.

## Design review

None yet.
