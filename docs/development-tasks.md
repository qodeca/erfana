# Common Development Tasks

## Adding New IPC Channel

Never import `ipcMain` in a handler module: ESLint (`no-restricted-imports` in `eslint.config.mjs`) allows it only in `src/main/ipc/registry.ts`, whose `registerHandle` / `registerOn` wrappers reject any sender that is not the app's own top-level renderer. The newest complete example is `browser:openFile` (#124) – copy its gates and payloads. It imports global services; a new service is passed in, as in step 3.

1. Name the channel in `src/shared/ipc/<domain>-channels.ts`:
   ```typescript
   export const MY_CHANNELS = {
     /** renderer → main, `ipcMain.handle` → `MyResponse`. */
     DO_SOMETHING: 'my:doSomething'
   } as const
   ```
   (Model: `src/shared/ipc/browser-channels.ts`.)

2. Define the payloads with Zod in `src/shared/ipc/<domain>-schema.ts` – `.strict()` so extra keys are rejected, plus the bridge interface the preload will expose:
   ```typescript
   export const MyRequestSchema = z.object({ filePath: z.string().min(1).max(4096) }).strict()

   export type MyResponse =
     | { success: true }
     | { success: false; errorCode: MyErrorCode; error: string }

   export interface MyBridge {
     doSomething(filePath: string): Promise<MyResponse>
   }
   ```
   (Model: `src/shared/ipc/browser-schema.ts` – request schema, a closed list of error codes, a `.strict()` response union and `BrowserBridge`.)

3. Add the handler in `src/main/ipc/<domain>-handlers.ts`. Gate the sender **before** parsing the payload, validate with `safeParse`, and return a code plus its `ERROR_MESSAGES` text – never a raw error, which may carry a path:
   ```typescript
   import { registerHandle } from './registry'
   import { isTrustedSender } from './senderValidation'

   function refuse(code: MyErrorCode): MyResponse {
     return { success: false, errorCode: code, error: ERROR_MESSAGES[code] }
   }

   export function registerMyHandlers(myService: MyService): void {
     registerHandle(MY_CHANNELS.DO_SOMETHING, async (event, request: unknown): Promise<MyResponse> => {
       if (!isTrustedSender(event)) return refuse(ErrorCode.MY_INVALID_REQUEST)

       const parsed = MyRequestSchema.safeParse(request)
       if (!parsed.success) return refuse(ErrorCode.MY_INVALID_REQUEST)

       try {
         return await myService.doSomething(parsed.data.filePath)
       } catch (error) {
         logger.error('My handler error', redactedLogError(error))
         return refuse(ErrorCode.MY_FAILED)
       }
     })
   }
   ```
   `registerHandle` already applies the process-wide app-sender gate; `isTrustedSender` (`senderValidation.ts`) adds the exact renderer URL, top-level frame only. Use `registerOn` for fire-and-forget `send` channels. (Model: `src/main/ipc/browser-handlers.ts`.)

4. Call the register function once at startup in `src/main/index.ts`, beside the others (`registerBrowserHandlers()` is there), and pass the service in: `registerMyHandlers(myService)`. See [Adding Service Class](#adding-service-class).

5. Give the bridge a `MyBridge` contract in the schema file, and expose it from a preload module `src/preload/myBridge.ts` typed as that contract, sending the channel constant:
   ```typescript
   export const myBridge: MyBridge = {
     doSomething: (filePath) => ipcRenderer.invoke(MY_CHANNELS.DO_SOMETHING, { filePath })
   }
   ```
   and reference it from the `api` object in `src/preload/index.ts` (`my: myBridge`). `Api = typeof api` is exported from there, so there is no second declaration to keep in step (`fileBridge.ts`, `terminalBridge.ts` are the model).

6. Add a gateway, `src/renderer/src/services/myGateway.ts`, typed as the same contract (`fileGateway.ts` is the model), list it in `RENDERER_GATEWAY_FILES` in `eslint.config.mjs`, and call it from the renderer:
   ```typescript
   const result = await myGateway.doSomething(filePath)
   ```
   Renderer code never reads `window.api` itself: its type does not list the bridges, and ESLint rejects any read outside the gateways – see [IPC patterns § Renderer gateways](./ipc-patterns.md#renderer-gateways).

7. Add the channel to the index in [IPC patterns](./ipc-patterns.md) and any new codes to [Error codes](./error-codes.md).

## Adding Panels

### Adding Splitview Panel (Sidebar)

For fixed sidebars (Project, Terminal) that don't need tabbing:

**Wrapper Pattern** (recommended for panels with headers/controls):

1. Create wrapper component with header + controls, wrapping the panel's content in a `PanelErrorBoundary`:
   ```typescript
   const MyPanel = (props: ISplitviewPanelProps) => {
     const [showControl, setShowControl] = useState(true)
     // SAFE accessor: the panel needs the path only to key the boundary, which
     // is not worth making it unrenderable outside the provider.
     const projectPath = useProjectManagementContextSafe()?.projectPath ?? null

     return (
       <div className="my-panel">
         <div className="panel-header">
           <MyIcon />
           <span>Panel Label</span>
           <ChevronDown onClick={() => setShowControl(!showControl)} />
         </div>
         {showControl && <div className="control-panel">{/* Controls */}</div>}
         <PanelErrorBoundary key={projectPath ?? 'none'} componentName="My panel">
           <MyContentComponent {...props} />
         </PanelErrorBoundary>
       </div>
     )
   }
   ```

   > **The `key` is not optional.** Without it a panel that threw while project A was open keeps showing "unavailable" after the user switches to project B – React reuses the same boundary instance and error state survives the content swap. Key the boundary by whatever scopes its content (the project path for project-scoped panels; a document or terminal id elsewhere) so a new scope remounts it clean. The boundary itself is what turns a defect in one panel into a degraded panel rather than a blank window (#60). `PanelErrorBoundary` lives in `src/renderer/src/components/Panels/PanelErrorBoundary.tsx`; see [UI Components – Error containment](./ui-components.md#error-containment).

2. Register in `splitviewComponents` in `AppDockLayout.tsx`:
   ```typescript
   const splitviewComponents = {
     myPanel: MyPanel
   }
   ```

3. Add to splitview layout in `onSplitviewReady`:
   ```typescript
   event.api.addPanel({
     id: 'my-panel',
     component: 'myPanel',
     minimumSize: 170,
     maximumSize: 600
   })
   ```

**Example**: See `ProjectPanel.tsx` (wrapper – header, filter controls, and the `<PanelErrorBoundary key={projectPath ?? 'none'} componentName="Project tree">` around the tree) + `ProjectTree.tsx` (content)

### Adding Dockview Panel (Editor Tab)

For editor tabs that should appear in the center area:

1. Create panel component:
   ```typescript
   const MyEditorPanel = (props: IDockviewPanelProps) => {
     return (
       <PanelErrorBoundary key={props.params.filePath} componentName="My editor">
         <div>My Editor Content</div>
       </PanelErrorBoundary>
     )
   }
   ```

   > Note: dockview panels are **not** contained by default – a throw here escalates straight to the root error boundary and replaces the whole window with the recovery screen. Wrap the panel's content in `PanelErrorBoundary` as above, keyed by whatever scopes it (the file path for a document panel), so the failure degrades to that one tab; without the key a tab that failed on file A still reads "unavailable" after the user opens file B in it. Same rule and rationale as the Splitview path above (#60) – see [UI Components – Error containment](./ui-components.md#error-containment).

   > **Content that must keep its mount** when its scope changes keys the boundary by its own identity and passes the scope as `resetKey` instead. The HTML preview tab is the case (#124): a tab moves to another page inside the same native view, so a key on the file would remount it and destroy the view and its history. `EditorAreaSplitPanel.tsx` therefore renders `<PanelErrorBoundary key={props.params?.panelId || props.api.id} resetKey={props.params?.filePath ?? null} …>`. A changed `resetKey` clears a stuck fallback without a remount, a focus move or a counted retry.

   > Note: panel content is non-selectable by default – dockview applies `user-select: none` to panel chrome and the rule cascades into your component. To make a data-bearing surface inside your panel selectable, add its selector to the grouped rule in `src/renderer/src/styles/utilities.css` and add a row to `src/renderer/src/styles/userSelect.audit.test.ts`. See [Text selection policy](./ui-style-guide.md#text-selection-policy) for the decision rules and the CSS-module exception (`.metadataItem` / `.errorMessage` in `ImageViewerPanel.module.css` stay in-place because build-time class-name hashing prevents the central selector from matching them).

2. Register in `editorComponents` inside `EditorAreaSplitPanel`
   (`src/renderer/src/components/DockLayout/components/EditorAreaSplitPanel.tsx`):
   ```typescript
   const editorComponents = {
     myEditor: MyEditorPanel
   }
   ```

3. Open programmatically via DockviewApi:
   ```typescript
   dockviewApi.addPanel({
     id: 'my-editor-1',
     component: 'myEditor',
     title: 'My File',
     params: { filePath: '/path/to/file' }
   })
   ```

4. If your panel needs to survive – or be skipped by – a "close all editor tabs"
   sweep, match it by a **constant**, not a string literal. The welcome panel is
   the existing case: its id lives in `src/renderer/src/constants/panels.ts` as
   `WELCOME_PANEL_ID` (`'_center-placeholder'`), and `EditorAreaSplitPanel`,
   `components/Tabs/tabOperations.ts` and `stores/useProjectStore.ts` all import
   it rather than retyping the string – which is exactly what they used to do.
   Add a new constant beside it if your panel needs the same treatment. Ids for
   ordinary file panels are derived, not hard-coded: see
   `src/renderer/src/utils/openFileInPanel.ts`.

5. If your panel holds a **savable buffer**, register it with
   `useEditorSaveRegistration(panelId, save, hasConflict, holdAutosave)`
   (`src/renderer/src/hooks/useEditorSaveRegistration.ts`), as
   `useSourceDocument` does. The preview move coordinator saves other tabs by
   panel id through `editorSaveRegistry`
   (`src/renderer/src/services/editorSaveRegistry.ts`) when the user answers
   **Save** in the `UnsavedChangesDialog`. The registry is fail-safe: an
   unregistered id saves nothing and answers `false`, so the move is abandoned
   and the edits stay in their tab – a same-tab page move can never complete
   past an unregistered dirty editor.

**Note**: The center `EditorAreaSplitPanel` contains the DockviewReact instance. File opening happens via `dockviewApi` passed through params.

See: [Architecture](./architecture.md#hybrid-layout-architecture) | [UI Components](./ui-components.md#panel-communication)

## Adding import converters

The import pipeline uses `ConverterRegistry` to match file extensions to converters implementing `IConverter`. Built-in converters: `LiteParseConverter` (PDF/Office/image), `TextConverter`, `AudioConverter`, `VideoConverter`.

1. Create converter in `src/main/services/import/converters/MyConverter.ts` implementing `IConverter` (see `src/main/services/import/types.ts` for the interface)
2. Register in `registerBuiltInConverters()` in `src/main/services/import/ConverterRegistry.ts`
3. Export from `src/main/services/import/index.ts`

**Configurable converters**: If your converter needs per-import options, implement `IConfigurableConverter` and the `createConfigured(options)` method. `ImportService` detects this via the `isConfigurableConverter()` type guard – no `instanceof` checks needed.

**Dynamic extensions**: If extensions depend on runtime tool availability, use `ConverterRegistry.updateConverterExtensions(category, extensions)` after detection completes, and `removeConverterExtensions` when the tool is gone. `ImportToolStatusService` (`src/main/services/import/ImportToolStatusService.ts`, #250) is the model: it wraps `DependencyDetector`, keeps the registry in step with what was found, and re-runs the probe when **Settings > Import tools > Check again** asks, so a tool installed after launch is picked up without a restart.

**External programs**: a converter that hands work to an outside program must not run one found in the open project, a temporary folder, a network path or a relative `PATH` entry. `conversionToolGuard.ts` does this for LibreOffice: `LiteParseConverter` calls `findUntrustedConversionTool` before each Office conversion and refuses when the answer is unsafe. Follow the same pattern for a new tool.

**Example**: See `LiteParseConverter.ts` (document import with OCR) or `AudioConverter.ts` (transcription).

See: [API Services – Features](./api-services-features.md) for service documentation

## Adding Service Class

1. Create `src/main/services/MyService.ts`:
   ```typescript
   export class MyService {
     constructor(private config: Config) {}

     async doWork(): Promise<Result> {
       // Implementation
     }
   }
   ```

2. Create it once in a wiring file – a file that only builds services and connects them – and pass it to the handlers that need it:
   ```typescript
   // src/main/index.ts
   const myService = new MyService(config)
   registerMyHandlers(myService)
   ```
   The HTML preview and the built-in browser have their own wiring files: `src/main/ipc/preview/buildPreviewGraph.ts` and `src/main/services/browser/browserAppSetup.ts`. Many older services export a global instance (`export const fileService = …`); do not add another.

## Using SettingsService

SettingsService provides persistent storage using electron-store.

**Pattern**: All methods are async due to dynamic ES Module import.

```typescript
import { settingsService } from '../services/SettingsService'

const recent = await settingsService.getRecentProjects()
```

Writing the last project path is not done in a handler: `ProjectService` calls `settingsService.setLastProjectPath(newPath)` when a project opens (`src/main/services/ProjectService.ts`).

**Why Dynamic Import**: electron-store v11+ is an ES Module. See [Troubleshooting – electron-store import error](./troubleshooting.md#electron-store-import-error).

## Working with Panel State

Sidebar state lives in `useActivityBarStore` (`src/renderer/src/stores/useActivityBarStore.ts`), a Zustand store with the `persist` middleware. The localStorage key is `erfana-activity-bar-state`; `partialize` persists only `leftActivePanel`, `rightActivePanel`, `leftWidth` and `rightWidth` (`null` for an active panel means that sidebar is hidden). `terminalUserClosed` and `terminalExpanded` are ephemeral and never written.

### Reading Panel State

```typescript
// Inside a component – subscribe to the store
const leftActivePanel = useActivityBarStore((s) => s.leftActivePanel) // 'project' | null
const leftWidth = useActivityBarStore((s) => s.leftWidth)             // number (px)

// Outside React (tests, devtools) – read the persisted slice directly
const raw = localStorage.getItem('erfana-activity-bar-state')
const { state } = JSON.parse(raw) // zustand/persist wraps the slice in { state, version }
console.log(state.rightActivePanel) // 'terminal' | null
console.log(state.rightWidth)       // number (px)
```

### Updating Panel State

```typescript
// Use the store actions – they persist automatically
const { togglePanel, setActivePanel, setSidebarWidth } = useActivityBarStore.getState()

togglePanel('project', 'left')        // open/close the left sidebar
setActivePanel('terminal', 'right')   // open the terminal on the right
setSidebarWidth(360, 'left')          // width in px (no-op when unchanged)
```

`AppDockLayout` mirrors the store into the splitview: it calls `panel.api.setVisible(...)` on the `left-sidebar` / `terminal-panel` splitview panels when an activity-bar button is clicked, and writes resize events back with `setSidebarWidth`.

### Resetting Panel State

```typescript
// Clear state to force defaults on next load
// (left: 'project' open at 300px; right: hidden at 300px)
localStorage.removeItem('erfana-activity-bar-state')
```

### Adding New Protected Panel

There is no `protectedPanels` / `protectedTitles` list any more. A sidebar panel is "protected" by being driven from the activity bar instead of a dockview tab:

1. Add an entry to `activityBarPanels` in `src/renderer/src/components/ActivityBar/activityBarConfig.ts` (`id`, `icon`, `label`, `side`, `dockviewPanelId`, `order`, optional `keyboardShortcut`, `requiresProject`, `badge`).
2. Register the matching splitview panel in `AppDockLayout` and extend `handleActivityBarClick` so the new `side`/`id` pair toggles it with `panel.api.setVisible(...)` and `togglePanel(id, side)`.
3. Persistence and keyboard toggling then come from the store and the activity bar for free.

See: [UI Components](./ui-components.md#panel-toggle-system)

## Creating Prompt Templates

Add prompt templates to the markdown preview context menu. A template renders text and sends it to the CLI agent running in the terminal; Erfana itself adds no AI.

### 1. Create Template File

Create `src/renderer/src/prompts/templates/your-template.md`:

```markdown
---
area: markdown-preview
subArea: context-menu
name: Summarize
icon: list
targetPanel: terminal
sendDirectly: false
---
{{#if fileRef}}{{fileRef}}

{{/if}}Summarize this text in 2-3 sentences:

---
{{selectedText}}
---
```

### 2. Validate Schema

Template automatically validates against Zod schema:
- `area` (required): one of `markdown-preview`, `code-editor`, `global`, `diagram-viewer`, `browser`, `html-preview`
- `subArea` (optional): specific location – `context-menu`, `toolbar`, `command-palette`, `mermaid-error`, `mermaid-direction` or `chat`
- `id` (optional): stable identifier; without it the id is slugified from `name` (see [Known issues – Template ID system](./known-issues.md#template-id-system))
- `name` (required): Display name in UI
- `icon` (required): Lucide icon name (e.g., "list", "sparkles", "maximize2")
- `targetPanel` (optional): "terminal" (default: "terminal")
- `sendDirectly` (optional): Send immediately without review (default: false)
- `autoExecute` (optional): press Enter after pasting into the terminal (default: false)
- `requiresInput` (optional): ask the user for input before rendering (default: false); `inputLabel` and `inputPlaceholder` label the field
- `mutatesDocument` (optional, v0.10.0): Set to `true` if the template edits the source file in place; otherwise omit. When `true`, the canonical apply-to-document footer is composed onto the rendered prompt at the render funnel (`panelUtils.executePromptTemplate` → `composePromptTemplate` from `prompts/previewCaptureFooter.ts` → `withPromptFooter` from `prompts/browserCaptureFooter.ts`, which uses `withApplyFooter` from `prompts/applyFooter.ts` for every non-browser template) — the body must NOT also say "return only the code block" / "no commentary" / "no explanation" or the competing instruction will re-introduce the non-determinism the footer exists to prevent. Also add `'filePath'` to the template's entry in `PROMPT_REQUIREMENTS` (`prompts/validation.ts`) so the footer's `{{fileRef}}` can never render empty. See [docs/prompts/README.md § Mutation prompts and the apply-to-document footer](./prompts/README.md#mutation-prompts-and-the-apply-to-document-footer).

### 3. Use Template Variables

Available variables:
- `{{selectedText}}` - Selected text from markdown source
- `{{filePath}}` - File path
- `{{startLine}}`, `{{endLine}}` - Line numbers
- `{{fileRef}}` - File reference: `@/path/file.md:10-20`
- `{{lineRange}}` - Formatted: "line 10" or "lines 10-20"

### 4. Use Conditionals & Helpers

```handlebars
{{#if fileRef}}
  Content shown only if fileRef exists
{{/if}}

{{formatLineRange startLine endLine}}  # "line 42" or "lines 42-58"
{{basename filePath}}                   # Filename only
{{truncate selectedText 100}}           # First 100 chars
```

### 5. Test Template

1. HMR will auto-reload template in dev mode
2. Right-click markdown selection in preview
3. Verify new template appears in context menu
4. Test prompt rendering with various selections

See: [Prompt Templates](./prompts/README.md) for detailed documentation

## Executing Prompt Templates Programmatically

Use the centralized `executePromptTemplate()` function to trigger prompts from UI buttons, keyboard shortcuts, or event handlers.

### Basic Usage

```typescript
import { executePromptTemplate } from '../utils/panelUtils'
import type { PromptVariables } from '../prompts/types'

// Prepare template variables
const variables: PromptVariables = {
  selectedText: 'User selected text',
  filePath: '/path/to/file.md',
  startLine: 10,
  endLine: 20,
  lineRange: 'lines 10-20',
  fileRef: '@/path/to/file.md:10-20',
  userInput: 'Optional user input from dialog'
}

// Execute template by ID
const success = await executePromptTemplate('explain', variables)
```

### Example: Button Click Handler

```typescript
const handleExplainClick = async () => {
  const variables: PromptVariables = {
    selectedText: getCurrentSelection(),
    filePath: currentFile.path,
    startLine: selectionStart,
    endLine: selectionEnd,
    lineRange: formatLineRange(selectionStart, selectionEnd),
    fileRef: `@${currentFile.path}:${selectionStart}-${selectionEnd}`
  }

  await executePromptTemplate('explain', variables)
  // Prompt automatically sent to target panel (Terminal)
  // autoExecute, sendDirectly handled automatically
}
```

### With User Input Collection

For templates with `requiresInput: true` (like "modify"):

```typescript
const handleModifyClick = async () => {
  // Show input dialog first
  const userInput = await showUserInputDialog(selectedText)

  if (!userInput) return // User cancelled

  const variables: PromptVariables = {
    selectedText: getCurrentSelection(),
    filePath: currentFile.path,
    userInput,  // Pass user input to template
    // ... other variables
  }

  await executePromptTemplate('modify', variables)
}
```

### Benefits of Centralized Execution

- **Single Source of Truth**: All prompts use same execution logic
- **Automatic Handling**: `targetPanel`, `sendDirectly`, `autoExecute` handled automatically
- **Consistent Behavior**: Works same way from context menus, buttons, shortcuts
- **Easy Maintenance**: Update execution logic in one place

### Available Templates

Get template IDs dynamically:

```typescript
import { getAllPromptIds, getPromptsForArea } from '../prompts/registry'

// All templates
const allIds = getAllPromptIds()  // e.g. ['editor-explain', 'editor-modify', 'mermaid-bug-report', …]

// Templates for specific area
const contextMenuPrompts = getPromptsForArea('markdown-preview', 'context-menu')
```

**Implementation**: `panelUtils.ts:executePromptTemplate()`

See: [Prompt Templates](./prompts/README.md) for centralized prompt execution

## Testing on the screen

An agent tests the running app with the `ui-driver` MCP server from `.mcp.json`: [how to use it](./testing/ui-driver.md), [ten short scenarios](./testing/test-scenarios.md), [all manual cases](./testing/manual/README.md). To run code inside the app, write a Playwright test ([E2E testing](./testing/e2e-testing.md)).

**Common Selectors:** `.app-dock-layout`, `.project-tree`, `.monaco-editor`, `.preview-pane`, `[data-testid="activity-bar-btn-files"]`, `[data-testid="activity-bar-btn-terminal"]` (the activity-bar buttons' `title` carries the shortcut too, e.g. "Project (⌘B)", so match by test id)

See: [Testing Index](./testing/README.md) | [Test Scenarios](./testing/test-scenarios.md)

## Testing Auto-Refresh

File and directory watching provides automatic refresh on external changes: single files are watched with chokidar on every platform; the project tree is watched by a native recursive watcher on macOS and Windows and by chokidar on Linux ([File Watching § Watch backends](./file-watching/README.md#watch-backends-211)).

**Test Scenarios:**
- File content reload (75 ms write-finish wait) - modify file externally, expect auto-reload
- Conflict detection - unsaved changes + external modification shows conflict UI
- Directory tree refresh (75 ms collect + 200 ms throttle main side, 250 ms renderer debounce) - external file/folder create/delete/rename appear automatically; under a steady stream the refresh is held back at most max(1 s, twice a tree read), capped at 10 s (`DIRECTORY_WATCHER` in `src/renderer/src/components/ProjectTree/constants.ts`)
- Content-only edits (v0.22.0) - an in-place save, or a temp file renamed over the target, arrives as a `structural: false` batch: git badges update, the tree is **not** re-read ([measurement](./performance/watcher-structural-refresh.md))
- Pause/resume pattern - internal CRUD operations don't trigger duplicate refreshes

See: [File Watching](./file-watching/README.md) for detailed testing instructions

See: [Architecture](./architecture.md) | [IPC Patterns](./ipc-patterns.md) | [UI Components](./ui-components.md)
