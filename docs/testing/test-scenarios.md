# Test scenarios

Pre-defined test scenarios for Erfana using Circuit Electron MCP. For full MCP API, see docs/testing/README.md.

For manual tests of the whole app on a real screen, see [manual test scenarios](./manual/README.md).

## Prerequisites

1. Build: `npm run build`
2. Verify: `ls -la out/main/index.js`
3. Circuit Electron MCP configured

> **Seven of these ten are now covered end-to-end.** Each heading below names
> its owning spec where one exists. Run the manual version when you want a human
> look at the surface; the spec is what actually gates a regression. Scenarios 1,
> 2 and 10 have no owning spec and remain genuinely manual.

## UI scenarios

### 1. Application launch

**Goal**: Verify Erfana launches with all core UI panels

**Verify**:
- Window opens
- Project panel (left)
- Terminal panel (right)
- Toolbar visible
- No errors

**MCP**: `app_launch` → `wait_for_selector(.app-dock-layout)` → `screenshot` → `evaluate` panel existence → `close`

### 2. File tree navigation

**Goal**: Test file tree interaction and markdown opening

**Verify**:
- Project tree renders
- Folders expand/collapse
- Clicking .md opens its preview in the center
- Tab shows filename

**MCP**: `app_launch` → `wait_for_selector(.project-tree)` → `click` folder → `click` file → `screenshot` → `evaluate` tab state

### 3. Markdown formatting toolbar

*Automated: `e2e/markdown-toolbar.e2e.ts`*

**Goal**: Verify toolbar buttons insert correct markdown

**Verify**:
- Buttons visible in the source code tab, not in the preview
- Bold button: `**text**`
- Italic: `*text*`
- Code: `` `text` ``
- Heading: `# text`

**MCP**: `app_launch` → `click_by_text("README.md")` → `click` **Open as source** → `click` toolbar buttons → `evaluate` editor content → `screenshot`

### 4. Source code tab and Markdown preview

*Automated: `e2e/markdown-toolbar.e2e.ts` and `e2e/source-code-tab.e2e.ts`*

**Goal**: Go from the preview of a Markdown file to its source and back

**Verify**:
- A click on the file opens the preview, with no editor
- **Open as source** opens a second tab with the text in Monaco
- **Open preview** goes back to the first tab; no third tab opens
- Text typed in the source shows in the preview after the save

**MCP**: `app_launch` → open file → `click` **Open as source** → `type` text → `click` **Open preview** → `evaluate` preview content → `screenshot` each tab

### 5. Auto-Save

*Automated: `e2e/editor-save.e2e.ts` (asserts the write against real disk)*

**Goal**: Verify auto-save with dirty indicator

**Verify**:
- Edit triggers dirty indicator
- Auto-save after 2000 ms (the `useAutoSave` debounce; see `docs/editor/README.md`)
- Indicator clears
- File persisted on disk

**MCP**: `app_launch` → open file as source → `type` changes → `evaluate` dirty state → wait past the 2000 ms debounce (about 2.5 s) → `evaluate` the indicator cleared → `fs_read_file` verify content

## Interaction scenarios

### 6. Keyboard shortcuts

*Automated: `e2e/workspace-layout.e2e.ts` (panel toggles) and `e2e/tab-lifecycle.e2e.ts` (close)*

**Goal**: Test global shortcuts (Cmd/Ctrl+B, Cmd/Ctrl+J)

**Verify**:
- Cmd+B toggles left sidebar
- Cmd+J toggles right panel
- State persists

**MCP**: `app_launch` → `keyboard_press('b', ['ControlOrMeta'])` → `screenshot` → `evaluate` visibility

### 7. Context menu operations

*Automated: `e2e/file-operations.e2e.ts`*

**Goal**: Test file/folder operations via context menu

**Verify**:
- Right-click shows menu
- New File creates file
- Rename updates name
- Delete removes item

**MCP**: `app_launch` → navigate tree → `click` right → `click_by_text("New File")` → `type` name → confirm → `fs_read_file` verify

### 8. Multi-file tabs

*Automated: `e2e/tab-lifecycle.e2e.ts`*

**Goal**: Test tab management

**Verify**:
- Multiple files open in tabs
- Clicking tab switches content
- Close button works
- Welcome tab persists

**MCP**: `app_launch` → open 3 files → `click` tabs → `evaluate` active panel → `click` close buttons

### 9. Document statistics

*Automated: `e2e/markdown-toolbar.e2e.ts`*

**Goal**: Verify the document statistics bar under the editor (word/char count)

**Verify**:
- Stats appear in the `DocumentStatsBar` footer of the source code tab and the preview
- Update on typing
- Accurate counts

**MCP**: `app_launch` → open file as source → `type` text → `wait` debounce → `evaluate` stat values

### 10. Panel protection

**Goal**: Verify protected panels can't close

**Verify**:
- Welcome tab has no close button
- Protected tabs non-draggable
- Activity bar toggles work

**MCP**: `app_launch` → `evaluate` Welcome tab attributes → try drag → `keyboard_press` shortcuts

## Tips

- Use `compressScreenshots: true, screenshotQuality: 75` for efficiency
- `wait_for_selector` with 5s timeout prevents flakes
- `snapshot()` for accessibility tree debugging
- Cleanup: Always call `close({ sessionId })` after tests

## Related

- [Testing README](./README.md) – Setup and commands
- [Circuit Electron MCP](https://github.com/Circuit-App/circuit-electron-mcp) – Full API docs
