<!--
SPDX-License-Identifier: GPL-3.0-only
SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
-->

# Troubleshooting – contributor notes

For app recovery, terminal availability, preview and Mermaid errors, use the [user troubleshooting reference](./user-guide/reference/troubleshooting.md).

## Installation and setup

### A packaged Linux app opens no window

The usual cause is a Wayland session with no monitor connected. See [Linux packages – traps](./build/linux.md#traps).

### node-pty build failure

**Symptom:** Terminal panel unavailable, build fails during `npm install`

**Error:**

```text
ModuleNotFoundError: No module named 'distutils'
```

**Cause:** node-pty fails to build on Python 3.13 (its `distutils` module was removed). Only 3.13 fails.

**Solution:**

1. Use Python 3.12 (known good) or 3.14.x (3.14.3 verified):

   ```bash
   brew install python@3.12
   brew link python@3.12
   ```

2. Rebuild node-pty:

   ```bash
   npm rebuild node-pty
   ```

See [Known issues – node-pty build failure](./known-issues.md#node-pty-build-failure) and [CONTRIBUTING](../CONTRIBUTING.md#local-setup) for the full setup notes.

**Tracking:** <https://github.com/microsoft/node-pty/issues>

---

### Dockview CSS not loading

**Symptom:** Layout broken, panels not styled correctly

**Cause:** Incorrect import path for Dockview styles.

**Solution:**
Update import in your component:

```typescript
// ❌ WRONG
import 'dockview/dist/styles.css'

// ✅ CORRECT
import 'dockview/dist/styles/dockview.css'
```

**Files:** `src/renderer/src/components/DockLayout/AppDockLayout.tsx`

---

### electron-store import error

**Symptom:** `ERR_REQUIRE_ESM` error during startup

**Error:**

```text
ERR_REQUIRE_ESM: require() of ES Module not supported
```

**Cause:** electron-store v11+ is ES Module only, cannot use `require()`.

**Solution:**
All SettingsService methods are async and use dynamic `import()`:

```typescript
// ✅ CORRECT pattern
const lastPath = await settingsService.getLastProjectPath()

// ❌ WRONG (sync access not possible)
const lastPath = settingsService.getLastProjectPath()
```

**Pattern:** the constructor starts `import('electron-store')` and keeps the promise; every method awaits `ensureStore()` before touching the store.

**Files:** `src/main/services/SettingsService.ts`, all IPC handlers using settings

---

## Project tree unavailable

The project-scoped panel boundary is keyed by project path; see [user recovery](./user-guide/reference/troubleshooting.md#project-tree-unavailable) and [UI containment](./ui-components.md#error-containment). Logs carry `[PanelErrorBoundary]` entries.

## Terminal

### Terminal not available

**Symptom:** Terminal panel shows the "Terminal not available" message (node-pty did not load). A "Terminal error" panel is a different case: node-pty loaded but the shell could not start, and its message says why.

**Check:**

```typescript
const result = await window.api.terminal.isAvailable(terminalId)
if (!result.available) {
  // node-pty not available, check build logs
}
```

**Solution:** Rebuild node-pty

```bash
npm rebuild node-pty --build-from-source
```

**For Advanced Terminal Issues:** See [Terminal Troubleshooting](./terminal/troubleshooting.md) for comprehensive coverage of WebGL context loss, scroll issues, resize problems, and debugging tips.

---

## File system

### Files not auto-refreshing

**Symptom:** External file changes don't appear in Erfana

**Debug Steps:**

1. Check if file watcher is active:

   ```typescript
   // In DevTools, the watch counters should list the file:
   await window.api.fileWatch.getStats() // fileDetails: [{ path: '…/file.md', … }]
   ```

2. Check the write-finish wait (75 ms for an editor tab):

   ```bash
   # Edit file externally
   echo "test" >> file.md

   # Wait half a second
   # Should see: 📝 File changed externally: [redacted]/file.md
   ```

**Common Causes:**

- File is paused (during save operation)
- File path contains special characters
- Network file system (NFS/SMB) - may require polling

**What Erfana already does for network drives and WSL (#478):** a file on a network share or a `\\wsl$` path is followed in limited mode. The tab shows "Live refresh is limited for files on network drives and WSL. Erfana checks for changes when you switch to this tab or window." and checks the file on tab switch and window focus, and every 2 seconds while the tab is visible. If a tab shows "Auto-refresh stopped", **Reload** starts the watch again. macOS reports every volume as local, so a share there gets no limited notice.

**Solution for Network FS (only if the checks above are too slow):** the options below are the defaults of the single-file watch. The editor and image tabs replace the 300 ms with their profile's 75 ms (`src/shared/freshness/timingProfiles.ts`).

```typescript
// In src/main/services/watcher/singleFileWatch.ts (SINGLE_FILE_WATCH_OPTIONS)
const watcher = chokidar.watch(filePath, {
  ignoreInitial: true,
  awaitWriteFinish: { stabilityThreshold: 300 },
  usePolling: true,  // ADD THIS for network file systems (shipped value: false)
  interval: 1000     // Poll interval in ms
})
```

---

### Directory tree not updating

**Symptom:** New files/folders don't appear in project tree

**Debug Steps:**

1. Check directory watcher is active
2. Verify the debounce: the main-process directory watcher runs with `awaitWriteFinish: false` (`watcher/directoryWatchBuilders.ts`); the renderer debounces the resulting `directory-watch:changed` events by `DIRECTORY_WATCHER.DEBOUNCE_DELAY` (250 ms, `ProjectTree/constants.ts`)
3. Check whether the path is dropped: excluded (`files.exclude`), hidden (`tree.hiddenPatterns`, e.g. `.git`) or ignored (`watcher.ignoreList`: `node_modules`, build output, virtualenvs, …)

**Solution:**
If the file is in a dropped directory, create it elsewhere or change the list that drops it. One project path filter (`ProjectPathFilter`, `src/main/utils/projectPathFilter.ts`) decides this for the tree walk and both watcher backends: its `shouldDrop(rel)` tests the **project-relative** path against the exclude list, the hidden names and the ignore patterns (default ignore list: `DEFAULT_WATCHER_IGNORE_PATTERNS` in `src/shared/constants.ts`). The directory watcher asks it (`shouldDropAbs` / `shouldDropWatchRel` in `src/main/services/watcher/DirectoryWatcherCore.ts`) from chokidar's function-based `ignored` predicate (Linux, or `ERFANA_DIRECTORY_WATCHER=chokidar`), from the native watcher's `shouldDrop` option (macOS and Windows) and, as a backstop for every event, in `queueEvent` (`watcher/DirectoryWatcherEvents.ts`):

```typescript
// src/main/services/watcher/directoryWatchBuilders.ts (createChokidarWatcher)
chokidar.watch(dirPath, {
  persistent: true,
  ignoreInitial: true,
  ignored: (path: string) => shouldDropAbs(path), // project path filter (the service's shouldDropAbs)
  awaitWriteFinish: false,
  // ...
})
```

Per-project overrides go in `.erfana/settings.json` (`files.exclude`, `watcher.ignoreList`, `tree.hiddenPatterns`); `ProjectService` builds the filter when the project opens and hands it to the watcher with `setPathFilter`, so a change applies after the project is reopened.

---

### Duplicate refresh on file creation

**Symptom:** Project tree refreshes twice when creating file via UI

**Cause:** CRUD operation not wrapped in `withWatcherPause()`.

**Solution:** wrap the operation in `withWatcherPause()` (`src/renderer/src/components/ProjectTree/withWatcherPause.ts`), which pauses the directory watcher, runs the operation, and resumes the watcher afterwards – also when the operation throws:

```typescript
const createdFilePath = await withWatcherPause(
  projectPath,
  isInternalOperationRef,
  setLoading,
  async () => {
    const path = await window.api.file.createFile({ dirPath: targetPath, name: fileName })
    await refreshProjectTree()
    return path
  }
)
// Now: only ONE refresh (manual), not two
```

**Files:** `src/renderer/src/components/ProjectTree/withWatcherPause.ts`, callers in `src/renderer/src/hooks/useFileOperations.ts`, `src/renderer/src/components/ProjectTree/ProjectTree.tsx` and `src/renderer/src/components/ProjectTree/context-menu/commands.tsx` (through `ctx.withWatcherPause`)

---

## Markdown editing

### Preview not updating

**Symptom:** Preview pane shows stale content

**Cause:** React key prop missing or incorrect.

**Solution:**
Ensure `MonacoMarkdownEditor` is keyed by the view mode so it remounts when the layout changes (the file path is passed as a prop, not as the key):

```tsx
<MonacoMarkdownEditor
  key={`editor-${viewMode}`}  // Forces remount on view-mode change
  filePath={currentFile.path}
  // ...
/>
```

**Files:** `src/renderer/src/components/Panels/EditorContentLayout.tsx`

---

### Scroll sync not working

**Symptom:** Editor and preview scrolling not synchronized in split view

**Debug Steps:**

1. Check scroll map is built:

   ```typescript
   // In the renderer debug log, should see (useScrollSync.ts):
   Scroll map rebuilt: 296 entries
   ```

2. Verify data-line attributes in preview:

   ```html
   <p data-line-start="42" data-line-end="42">...</p>
   ```

**Common Causes:**

- React refs not initialized (check `editorRef.current` and `previewRef.current`)
- Scroll map empty (not built)
- View mode not a split view

**Solution:**
`useScrollSync` (`src/renderer/src/components/Editor/MarkdownEditorPanel/hooks/useScrollSync.ts`) exposes `rebuildScrollMap()`, which bails out unless both refs are set and the view is a split mode, then rebuilds after a double `requestAnimationFrame`. Ensure it is called after a view-mode or file change:

```typescript
const { rebuildScrollMap } = useScrollSync({ editorRef, previewRef, viewMode, currentFilePath })
```

---

## Mermaid diagram rendering error

See [user recovery](./user-guide/reference/troubleshooting.md#mermaid-diagram-rendering-error). Contributor detail: `MermaidDiagram.tsx` sends `mermaid-bug-report.md` to the terminal from the error box. `zenuml` is listed in `mermaidDirections.ts` but its package is not a dependency, so it errors.

## See also

- [Advanced Troubleshooting](./troubleshooting-advanced.md) - Terminal, Performance, UI/Layout, Development
- [Known Issues](./known-issues.md) - Complete list of known issues and workarounds
- [Architecture](./architecture.md) - System design and component overview
- [Development Tasks](./development-tasks.md) - Common development patterns
- [API Services](./api-services.md) - Service class overview
- [HTML preview](./html-preview/README.md) - links, [Back and Forward](./html-preview/README.md#back-and-forward), [Open in default browser](./html-preview/README.md#open-in-default-browser), keyboard entry into the page; the preview and open-in-browser toasts are listed in [Error codes](./error-codes.md)
