# Editor Documentation

Erfana edits a file in one place, the source code tab (Monaco Editor), and shows a Markdown file rendered in a second tab, the Markdown preview.

## Components

- [Monaco configuration](#monaco-configuration) - Editor settings and keyboard shortcuts
- [Markdown Preview](./markdown-preview.md) - Preview rendering and features
- [Toolbars](#toolbars) - The buttons of the source code tab and the Markdown preview
- [Export](./export.md) - PDF and DOCX export pipeline
- [Mermaid Viewer](./mermaid-viewer.md) - Diagram rendering, zoom and pan

## Key Features

### Source code tab and Markdown preview

| Tab | Component | Opens when | What it does |
|---|---|---|---|
| Source code (`<>` icon) | `SourceCodePanel.tsx` | A click on a file with no preview of its own, or **Open as source** for any text file | Edits and saves the file. The only editor in the app |
| Markdown preview | `MarkdownPreviewPanel.tsx` | A click on a `.md` or `.markdown` file | Shows the page, with comments and export. No text editing |

- A file has at most one tab of each kind, and both can be open at the same time.
- **Open as source** is in the project tree menu and is the last button of the Markdown, HTML and SVG preview toolbars. **Open preview** is the last button of the source code toolbar, only for a file that has a preview (`useOpenPreview.ts`).
- The preview follows the file on disk, so it shows an edit once the source code tab has saved it.
- `utils/fileKinds.ts` and `utils/resolvePanelKind.ts` decide which tab a file opens in; see [Project panel § File opening](../project-panel.md#file-opening).

### Export
From the Markdown preview tab:
- **PDF Export** - Print-optimized PDF with vector Mermaid diagrams, A4 page size
- **DOCX Export** - Word format with Mermaid diagrams as high-resolution PNG

### YAML Frontmatter
- Renders frontmatter as styled key-value table in preview
- Security-hardened parsing with size limits

### Preserve Line Breaks (v0.6.0)
Global setting to preserve single line breaks in markdown preview:
- Setting: `editor.preserveLineBreaks` (default: false, CommonMark compliant)
- When enabled, single newlines render as `<br>` tags (uses `remark-breaks` plugin)
- Toggle in Settings overlay under "Editor" section
- Changes apply immediately without reload

### Context Menu with Prompt Templates (v0.6.4-beta)
Right-click in the source code tab shows a context menu (Monaco's own menu is turned off with `contextmenu: false`): the prompt templates sent to the CLI agent in the terminal, then Cut, Copy and Paste.

**Features:**
- Prompts filtered by `area: code-editor`, `subArea: context-menu`
- Actions: Explain (direct), Modify/Ask (with input dialog), Visualize (with dropdown)
- The prompt items, Cut, Copy and Delete are disabled without a selection; Paste is always enabled. Delete removes the selection without touching the clipboard, the same edit as the Delete key, and every clipboard item shows its shortcut hint (#463)
- Menu dismisses on Escape, Tab, click outside, or action execution

**Templates** (5 editor-specific):
- `editor-explain.md` - Explain selected code/text
- `editor-modify.md` - Apply modifications
- `editor-ask.md` - Answer questions
- `editor-visualize.md` - Generate diagrams
- `editor-prompt.md` - Generic prompt

**Implementation files:**
- `src/renderer/src/components/ContextMenu/EditorContextMenu.tsx`
- `src/renderer/src/prompts/templates/editor-*.md` (5 files)

**Related:**
- [Prompt Templates](../prompts/README.md#editor-context-menu-area-code-editor---v064-beta)

### In-File Search (v0.6.3)
Unified search overlay activated via `Cmd/Ctrl+F` in the source code tab and the previews.

**Features**:
- Provider pattern: `MonacoSearchProvider` (editor), `PreviewSearchProvider` (preview)
- SearchBar with debounced search, case sensitivity toggle, whole word toggle
- Keyboard navigation: `Enter`/`Shift+Enter` for next/prev match, `Escape` to close
- One search per tab, connected by `fileTab/hooks/useEditorSearch.ts` (`useSourceSearch`, `usePreviewSearch`)
- CSS Highlight API with class-based fallback for preview highlighting

**Implementation files**:
- `src/renderer/src/stores/useSearchStore.ts` - Zustand search state
- `src/renderer/src/providers/search/` - Provider implementations
- `src/renderer/src/components/Search/SearchBar.tsx` - Search UI
- `src/renderer/src/hooks/useSearchKeyboard.ts` - Keyboard shortcuts

### Multi-File Support
- One source code tab and one preview tab per file
- Tab management with unsaved changes detection
- Independent state for each file

### Document Statistics
Real-time metrics in the bottom status bar of both tabs:
- Word count
- Character count
- Line count
- Reading time (200 wpm)
- Selection character count (source code tab only)

### Auto-Save
Source code tab only (`useSourceDocument.ts`):
- Triggers 2 seconds after last edit, and at least every 30 seconds during continuous typing. Every save that starts while the tab is still modified re-arms the 30-second save, so long typing sessions keep getting it (before v0.22.0 only the first one fired)
- A failed save is not retried on a timer: `useAutoSave` backs off until the next edit, so a write that cannot succeed (a missing folder, a full disk) no longer raises a fresh error toast every 30 seconds
- While the "file changed on disk" bar is showing for a tab with unsaved edits, autosave waits for the user's choice instead of writing over the newer file. It resumes as soon as the bar goes away – and then writes the local text over the outside change. **Dismiss is Keep My Version**, not "decide later": an icon button named "Dismiss – keeps your version" – see [File Watching § Conflict resolution UI](../file-watching/README.md#conflict-resolution-ui)
- Autosave never overwrites a change it has not seen: it sends the stamp of the version the tab last read, and main compares it with the file right before the rename (and before each retry or in-place write). If the file changed, nothing is written and the bar says "Not saved – … changed on disk since it was last read." An explicit Cmd/Ctrl+S, **Restore file** and a save from the conflict state write unconditionally. The one gap left is an outside write between that last check and the rename – no file lock – see [File Watching § Own saves](../file-watching/README.md#own-saves-478)
- A tab whose file can no longer be shown is read-only and autosave is off: the file is over 10 MiB, binary, UTF-16 or UTF-32, or cannot be read. The tab keeps the last good text and a notice says so; **Reload** tries again for too large and unreadable, and the next write to the file is picked up by itself
- An outside change reaches an unedited tab about 130–200 ms after the write finishes (75 ms size-stable wait, first change read at once, then at most every 200 ms in a burst); the cursor and scroll stay where they are, and the conflict bar shows once per burst. The full table is in [File Watching § Following a file](../file-watching/README.md#following-a-file-the-freshness-capability-478)
- Visual indicator during save; its timer is cleared when the tab closes
- Manual save with Cmd/Ctrl+S
- Saves are crash-safe: the file is written to a temporary file and swapped in when complete (see [File Watching § Use cases](../file-watching/README.md#use-cases))

### Saving before a project switch or close
Opening another project (picker or recent list) or closing the project first saves every edited tab (`editorSaveRegistry.flushAll({ skipConflicts: true })`, called from `ProjectTree/switchHelpers.ts`; each tab gets at most 10 seconds, `FLUSH_TAB_TIMEOUT_MS`). Each tab is saved under the rules of an autosave (`saveIfUnchanged`): only while the file on disk is still the version the tab read. A file that something changed or deleted meanwhile is never overwritten or brought back, also when the tab has not noticed yet (#718); the tab counts as not saved. The "Unsaved changes" prompt appears only for tabs that could not be saved and names their files ("notes.md could not be saved. Discard and switch project?"). Cancel keeps the project and autosave running; **Switch anyway** / **Close anyway** leaves those tabs unsaved, with no late write into the project being left.

### Loading a file
- `useLatestFileLoad` (`src/renderer/src/hooks/useLatestFileLoad.ts`) applies only the newest read, so switching files fast can no longer leave the wrong file's text on screen.
- A read that fails is never silent: the tab shows `EditorLoadError` (the file name, the reason and a **Try again** button) and an error toast. Before v0.22.0 a failed read left the tab reading "No file open".

### Uncontrolled editor value
`CodeEditor` mounts with `defaultValue`, never `value`, so Monaco owns its buffer. In controlled mode `@monaco-editor/react` replaced the whole buffer whenever the prop and the buffer differed, and a key typed between React's commit and that check was lost and the cursor jumped to the end – under load about half of a typed burst. `src/renderer/src/utils/monacoValueSync.ts` now decides for each new `content` whether it is the editor's own echo (never written back), already in the buffer, or an outside change (a reload, an accepted external change, "Reload from Disk"), which it applies as one minimal `pushEditOperations` edit, so the cursor and the undo stack survive. Detail: [File Watching § Own saves](../file-watching/README.md#own-saves-478).

## Implementation Files

### Panels (`src/renderer/src/components/Panels/`)
- `SourceCodePanel.tsx` - The source code tab: toolbar, editor, search, menu, statistics
- `useSourceDocument.ts` - Its document: load, follow on disk, autosave and every save
- `useOpenPreview.ts` - Whether the source code tab offers **Open preview**, and the action
- `MarkdownPreviewPanel.tsx` - The Markdown preview tab: page, comments, export, search
- `DocumentStatsBar.tsx` - Real-time word/character/line counts

### Shared tab parts (`src/renderer/src/components/Editor/fileTab/`)

**Components** (`components/`):
- `SourceCodeToolbar.tsx` - Toolbar of the source code tab
- `MarkdownToolbar.tsx` - Toolbar of the Markdown preview
- `toolbarParts.tsx`, `markdownToolbarCopy.ts` - What both toolbars share, and their labels
- `EditorErrorBoundary.tsx` - Error handling wrapper

**Hooks** (`hooks/`):
- `useEditorSearch.ts` - Connects each tab to the search bar
- `useExportHandlers.ts` - PDF/DOCX export handlers
- `usePreviewWidth.ts` - Full width of one preview tab

**Types:**
- `types.ts` - Shared TypeScript interfaces

### Core Components (`src/renderer/src/components/Editor/`)
- `CodeEditor.tsx` - Core Monaco editor wrapper
- `markdownFormatting.ts` - The Markdown format commands
- `MarkdownPreview.tsx` - Markdown-to-HTML preview rendering
- `MermaidDiagram.tsx` - Mermaid diagram rendering with zoom/pan
- `FrontmatterTable.tsx` - YAML frontmatter display

### Main Process Services (`src/main/services/`)
- `PdfService.ts` - PDF generation via Electron's printToPDF
- `DocxService.ts` - DOCX generation via `@turbodocx/html-to-docx`

### Pure Logic (`src/renderer/src/components/Panels/`)
- `fileTabPanel.logic.ts` - Pure functions (document statistics, file names, save rules)
- `autosaveGate.ts` - When an autosave may write

## Related Hooks (`src/renderer/src/hooks/`)
- `useAutoSave.ts` - Debounced auto-save with a 30-second safety save, back-off after a failed write, and `holdAutoSave()` for callers that must stop it for a while
- `useLatestFileLoad.ts` - Loads the tab's file and applies only the latest read; keeps the failure reason for `EditorLoadError`
- `useFileWatcher.ts` - The editor's adapter on the shared freshness tracker (#478): its update rule (an unedited tab takes the disk's text, an edited one holds the conflict), its save through the save add-on, and blocked content (too large, binary, another encoding, unreadable → read-only, autosave off), and it takes `INDICATOR_DURATION_MS` from `constants/fileWatch.ts` rather than owning it. The image viewer's sibling is `useFileChangeSubscription.ts` — see [File Watching](../file-watching/README.md#renderer-side-one-tracker-per-tab)
- `useEditorContextMenu.ts` - Context menu state and positioning
- `useKeyboardShortcuts.ts` - Cmd/Ctrl+S (save) and Cmd/Ctrl+W (close tab, confirming unsaved changes). The listener sits on `window` and every open tab stays mounted, so it takes an `enabled` flag that `SourceCodePanel` and `MarkdownPreviewPanel` wire to `useDockviewValue(props.api, DOCKVIEW_PANEL_ACTIVE)` (which follows `onDidActiveChange`) – only the active tab acts on a press
- `useEditorSaveRegistration.ts` - Registers the tab's save, conflict flag and autosave hold in `services/editorSaveRegistry.ts` under its panel id while the panel is mounted, so the HTML preview's tab move (#124) can save another tab by id. See [File Watching](../file-watching/README.md)

## Monaco configuration

### Editor settings

Monaco is configured in `CodeEditor.tsx`. The language comes from the file path (`getMonacoLanguage(filePath)`, so a `.html`, `.css` or `.ts` file gets its own tokenizer and anything unknown falls back to `plaintext`); the options set through `editor.updateOptions` include:

```typescript
{
  wordWrap: 'off',    // 'on' while the tab's Wrap lines button is on
  lineHeight: 20,     // compact
  fontSize: 13,       // compact
  padding: { top: 8, bottom: 8 },
  minimap: { enabled: false },
  rulers: [],
  contextmenu: false  // Erfana's EditorContextMenu replaces Monaco's
}
```

**Wrap lines** is off when a tab opens, belongs to that tab only and is not saved.

### Keyboard shortcuts

Monaco built-ins (when the editor has focus):

- Text editing: Cmd/Ctrl+C/V/X/Z (copy/paste/cut/undo)
- Multi-cursor: Alt+Click, Cmd/Ctrl+Alt+Up/Down
- Cmd/Ctrl+F is registered as a no-op Monaco command, so Monaco's own find widget never opens; the window-level `useSearchKeyboard.ts` handler opens the app search bar instead

Markdown commands that `CodeEditor.tsx` adds with `editor.addAction`, only for a Markdown file (`addCommand` would answer in every open editor):

- Cmd/Ctrl+B: bold (`**`)
- Cmd/Ctrl+I: italic (`*`)
- Cmd/Ctrl+K: insert link

Application-global shortcuts (outside Monaco's own keybindings):

- Cmd/Ctrl+B: toggle the Project panel (`AppDockLayout.tsx`, a `window` keydown listener) – the same chord as the editor's bold command above; see the Conflicts section of the shortcuts doc
- Cmd/Ctrl+F: open the app search bar (`useSearchKeyboard.ts`)
- Cmd/Ctrl+S: save (source code tab only), and Cmd/Ctrl+W: close the tab (`useKeyboardShortcuts.ts`, not Monaco; gated to the active tab)
- Cmd/Ctrl+Shift+N (New Window) and Cmd/Ctrl+T (New browser tab), with the reload and zoom keys: declared as an `accelerator` in `src/main/menu.ts`

There are no Cmd/Ctrl+O (open folder) or Cmd/Ctrl+N (new file) shortcuts.

See [Keyboard Shortcuts](../keyboard-shortcuts.md) for the complete list.

### Multi-file editing

Each source code tab has its own editor instance and stays mounted while the tab is open:

- Scroll position preserved per file
- Independent undo/redo stacks
- Separate modified states

### Imperative handle (`MonacoEditorHandle`)

`CodeEditor` exposes its API through `useImperativeHandle`, which is
what the toolbar, the search and the panel call:

- Formatting (from `markdownFormatting.ts`) – `formatBold`, `formatItalic`, `formatStrikethrough`, `formatCode`,
  `formatCodeBlock`, `insertLink`, `insertImage`, `insertHeading(level)`,
  `insertList(ordered)`
- Direct access – `getEditor`, `getMonaco`
- Go to a line – `setPositionAndReveal(line, column?)`

Note that `formatCodeBlock` is part of the handle but has no toolbar button.

## Toolbars

Both are in `src/renderer/src/components/Editor/fileTab/components/`. From left to right:

| Toolbar | Buttons |
|---|---|
| Source code (`SourceCodeToolbar.tsx`) | Formatting (Markdown files only), Find, the modified dot, the status, Wrap lines, Open preview |
| Markdown preview (`MarkdownToolbar.tsx`) | Select mode, Find, the comment tools, the status, Full width, Export to PDF, Export to Word, Open as source |

Full width follows the setting `markdownPreview.fullWidth` until the button sets
that one tab apart; the button never changes the setting.

### Formatting buttons

Each one calls the matching method on the `MonacoEditorHandle`:

| Button | Handle method | Result |
|---|---|---|
| Bold (Cmd/Ctrl+B) | `formatBold()` | `**text**` |
| Italic (Cmd/Ctrl+I) | `formatItalic()` | `*text*` |
| Strikethrough | `formatStrikethrough()` | `~~text~~` |
| Inline code | `formatCode()` | backtick-wrapped |
| Insert link (Cmd/Ctrl+K) | `insertLink()` | `[text](url)` |
| Insert image | `insertImage()` | `![alt](url)` |
| Heading 1 | `insertHeading(1)` | `# ` prefix |
| Bullet list | `insertList(false)` | `- ` prefix |
| Numbered list | `insertList(true)` | incremental numbers |

- Click a button to apply the formatting
- Select text first for the wrapping operations
- Works with both selections and bare cursor positions

### Narrow panels

Each toolbar is a `ToolbarOverflow` row (#461, after #451): when the panel is too
narrow, buttons move into a "More actions" (…) menu, rightmost first, except
that **Open as source** and **Open preview** move after every other button. A
separator moves with the button after it, and the menu separates the groups.
Select mode, the comment tools, the modified dot and the live status region are
pinned and never move; the spacer counts at its minimum width. In the menu Wrap
lines and Full width are checked items while they are on. Each Mermaid diagram's toolbar (`MermaidToolbar.tsx`) works the same
way, with the current direction checked. Contract: the Toolbar overflow card
(`docs/design-system/system/patterns/toolbar-overflow/`); design:
`docs/designs/editor-toolbar-overflow/`.

## Related Documentation
- [Prompt Templates](../prompts/README.md) - templates sent to the CLI agent in the terminal
- [UI Components](../ui-components.md) - Component architecture
- [Keyboard Shortcuts](../keyboard-shortcuts.md) - Application shortcuts