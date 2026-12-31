# IPC Communication Patterns

## Standard Pattern

**1. Define in preload** (`src/preload/index.ts`):
```typescript
const api = {
  file: {
    readFile: (request: PathRequest) => ipcRenderer.invoke('file:readFile', request)
  }
}
contextBridge.exposeInMainWorld('api', api)
```

**2. Handle in main** (`src/main/ipc/file-handlers.ts`):
```typescript
import { registerHandle } from './registry'

registerHandle('file:readFile', async (_event, request: unknown) => {
  // ALWAYS validate input
  const { filePath } = PathRequestSchema.parse(request)
  return await fileService.readFile(filePath)
})
```

New channels take **one request object**, validated by a Zod schema in `src/shared/ipc/*-schema.ts`. Every `file:*` channel does this with a strict schema (`z.strictObject`): a key the schema does not list is refused, not ignored, and positional arguments are refused. The `file:*` channels with a path register through `registerConfinedHandle` (see [Path checks in the main process](#path-checks-in-the-main-process)), whose `schema` is `payloadArgs(SomeRequestSchema)` and whose `paths` name the request key that holds each path (`{ arg: 0, key: 'filePath', mode: 'project' }`). Older domains still take positional arguments – `directory-watch:*`, `git:*`, `git-watcher:*`, `git-polling:*`, `settings:*`, `import:validate` / `process` / `isSupported`, and the terminal-id channels (`terminal:kill`, `getInfo`, `getActivity`, `isAvailable`, which take a bare `terminalId`). Do not copy that shape into a new channel.
Never call `ipcMain.handle(...)` or `ipcMain.on(...)` yourself. `src/main/ipc/registry.ts` (`registerHandle` / `registerHandleOnce` / `registerOn` / `registerOnce`, paired with `unregisterHandle` / `unregisterOn`) is the **only** place a global handler is registered, and every listener it registers is gated on the app's own top-level renderer (`isTrustedAppSender`, `src/main/ipc/senderValidation.ts`) before the payload is seen – an untrusted `invoke` rejects, an untrusted `send` is dropped and logged by origin. Importing `ipcMain` anywhere else under `src/main/**` is an ESLint error (`no-restricted-imports` in `eslint.config.mjs`), so the gate cannot be skipped by forgetting it. Frame-scoped listeners (`webContents.ipc`, `webContents.mainFrame.ipc`) are deliberately outside the registry; they carry their own per-call token or frame check. Why an explicit entry point rather than a wrapped `ipcMain`: see the header of `registry.ts` and [Security § Sender-frame gating](./security.md#sender-frame-gating).

**3. Call from renderer**, through the bridge's gateway (see [Renderer gateways](#renderer-gateways)):
```typescript
const content = await fileGateway.readFile({ filePath: '/path/to/file.md' })
```

## Renderer gateways

Renderer code never reads `window.api`: every bridge has a gateway, and only the gateways read it. A bridge has three parts, and the renderer sees only the last:

1. a **contract** in `src/shared/ipc/*-schema.ts` – an interface such as `FileBridge`, one method per member, written once;
2. a **preload module** `src/preload/<name>Bridge.ts` typed as that contract, which `src/preload/index.ts` only references; event subscriptions go through `src/preload/ipcSubscribe.ts`, whose unsubscribe returns nothing (`removeListener` returns `ipcRenderer` itself, which must not reach the page);
3. a **gateway** in `src/renderer/src/services/`, typed as the same contract, that forwards every method and reads `window.api` on each call, so a test that replaces `window.api` is honoured.

| `window.api.*` | Contract | Preload module | Renderer gateway |
|----------------|----------|----------------|------------------|
| `file` | `FileBridge` (`file-schema.ts`) | `fileBridge.ts` | `fileGateway` |
| `terminal` | `TerminalBridge` (`terminal-schema.ts`) | `terminalBridge.ts` | `terminalGateway` |
| `fileWatch` | `FileWatchBridge` (`file-watch-schema.ts`) | `fileWatchBridge.ts` | `fileWatchGateway` |
| `directoryWatch` | `DirectoryWatchBridge` (`directory-watch-schema.ts`) | `directoryWatchBridge.ts` | `directoryWatchGateway` |
| `git` | `GitBridge` (`git-schema.ts`) | `gitBridge.ts` | `gitGateway` (`gitGateway.ts`) |
| `gitWatcher` | `GitWatcherBridge` (`git-watcher-schema.ts`) | `gitBridge.ts` | `gitWatcherGateway` (`gitGateway.ts`) |
| `gitPolling` | `GitPollingBridge` (`git-watcher-schema.ts`) | `gitBridge.ts` | `gitPollingGateway` (`gitGateway.ts`) |
| `settings` | `SettingsBridge` (`settings-schema.ts`) | `settingsBridge.ts` | `settingsGateway` (`settingsGateway.ts`) |
| `globalSettings` | `GlobalSettingsBridge` (`global-settings-schema.ts`) | `settingsBridge.ts` | `globalSettingsGateway` (`settingsGateway.ts`) |
| `logging` | `LoggingBridge` (`logging-schema.ts`) | `loggingBridge.ts` | `loggingGateway` – log through `utils/logger`, which also serves the overlay window |
| `quit` | `QuitBridge` (`quit-schema.ts`) | `quitBridge.ts` | `quitGateway` |
| `system` | `SystemBridge` (`system-schema.ts`) | `systemBridge.ts` | `systemGateway` |
| `appMenu` | `AppMenuBridge` (`app-menu-schema.ts`) | `appMenuBridge.ts` | `appMenuGateway` |
| `clipboard` | `ClipboardBridge` (`clipboard-schema.ts`) | `clipboardBridge.ts` | `clipboardGateway` – copy and paste through `services/textClipboard`, the transport-error chokepoint |
| `testHooks` | `Api['testHooks']` – a value the preload reads from its launch arguments, no IPC | inline in `index.ts` | `testHooksGateway` |
| `import` | `ImportBridge` (`import-schema.ts`) | `importBridge.ts` | `importGateway` |
| `transcription` | `TranscriptionBridge` (`transcription-schema.ts`) | `transcriptionBridge.ts` | `transcriptionGateway` (`transcriptionGateway.ts`) |
| `whisper` | `WhisperBridge` (`transcription-schema.ts`) | `transcriptionBridge.ts` | `whisperGateway` (`transcriptionGateway.ts`) |
| `camera` | `CameraBridge` (`camera-schema.ts`) | `cameraBridge.ts` | `cameraGateway` |
| `pdf` | `PdfBridge` (`pdf-schema.ts`) | `documentExportBridge.ts` | `pdfGateway` (`documentExportGateway.ts`) |
| `docx` | `DocxBridge` (`docx-schema.ts`) | `documentExportBridge.ts` | `docxGateway` (`documentExportGateway.ts`) |
| `imageExport` | `ImageExportBridge` (`image-export-schema.ts`) | `imageExportBridge.ts` (`imageExport.ts` is the hidden rasterize window's own preload) | `imageExportGateway` |
| `browser` | `BrowserBridge` (`browser-schema.ts`) | `browserBridge.ts` | `browserGateway` |
| `browserTab` | `BrowserTabBridge` (`browser-tab-bridge-types.ts`) | `browserTabBridge.ts` | `browserTabGateway` – page bounds go only through `services/browser/browserViewBounds`, whose visibility the overlay guard alone sets |
| `markdownImage` | `MarkdownImageBridge` (`markdown-image-schema.ts`) | `markdownImageBridge.ts` | `markdownImageGateway` |
| `preview` | `PreviewBridge` (`preview-bridge-types.ts`) | `previewBridge.ts` | `previewGateway` – `setVisibility` only from `services/preview/OverlayGuardService` (lint-enforced) |
| `previewComments` | `PreviewCommentsBridge` (`preview-comment-schema.ts`) | `previewCommentsBridge.ts` | `previewCommentsGateway` (`previewGateway.ts`), wrapped for the comment UI by `services/preview/commentGateway.ts` |
| `fileComments` | `FileCommentsBridge` (`file-comment-schema.ts`) | `fileCommentsBridge.ts` | `fileCommentGateway` (`services/comments/fileCommentGateway.ts`), the only reader, for the Markdown Preview's comments (spec 024) |
| `claudeStatus` | `ClaudeStatusBridge` (`claude-status-schema.ts`) | `claudeStatusBridge.ts` | `claudeStatusGateway` |
| `screenshot` | `ScreenshotBridge` (`screenshot-schema.ts`) | `screenshotBridge.ts` (the overlay-only verbs are in `screenshotOverlay.ts`) | `screenshotGateway` |
| `utils` | `Api['utils']` – answered by the preload itself (`webUtils.getPathForFile`, `process.platform`, `process.arch`), no IPC | inline in `index.ts` | `utilsGateway` – for the platform, prefer `isMacOS()` / `isWindows()` from `utils/platform` |
| `projectLock` | `ProjectLockBridge` (`project-lock-schema.ts`) | `projectLockBridge.ts` | none – no renderer caller |
| `menuLayer` | `MenuLayerBridge` (`menu-layer-schema.ts`) | `menuLayerBridge.ts` (`menuLayer.ts` is the layer views' own preload, `window.menuLayerApi`) | `menuLayerGateway` (`services/menuLayer/menuLayerGateway.ts`) |

**Not finished yet: two TerminalPanel hooks.** `useScreenshotCapture` still reads `window.api.screenshot` and the unused `useTerminalDragDrop` still reads `window.api.utils` directly. Until they move to `screenshotGateway` and `utilsGateway`, `Window['api']` keeps those two bridges and ESLint allows exactly those reads in exactly those two files (`RENDERER_TERMINAL_PANEL_FILES`). Remove both once they have moved. (`TerminalPanel.tsx` itself reads no bridge directly; its session hooks `useXtermSession` and `useTerminalFileDrop` already use `claudeStatusGateway` and `utilsGateway`.)

What holds it in place:

- **Types.** `Window['api']` (`src/preload/index.d.ts`) lists no bridge but the two above, so a direct read does not type-check. `src/preload/apiContract.types.ts` proves each `Api` member is exactly its contract and that no `any` is in `Api`; `src/renderer/src/services/windowApi.types.ts` proves each gateway is exactly its contract. Both are compiled by `npm run typecheck`.
- **Lint.** `no-restricted-syntax` in `eslint.config.mjs` rejects every `window.api` expression (`window?.api`, `globalThis.api` and `self.api` too), so reading, aliasing and destructuring it all fail, plus the ways round the type: computed access on `window` / `globalThis` / `self`, a cast (`as`, `!`, `satisfies`, `<T>`), and destructuring `api` off the global itself (`const { api } = window`, also through a cast, in an assignment and as a default value such as `({ api } = window) => …`). A bare `{ api }` destructure of anything else is everyday code (`const { api } = props`) and passes. Not caught, so review for them: an alias of `window` itself (`const w = window; w.api`), and reaching it through `globalThis.window` (`globalThis.window.api`, `const { api } = globalThis.window`). The gateways and `bridgePresence.ts` (`RENDERER_GATEWAY_FILES`) are exempt, and tests and their helper folders may install mocks on `window.api`. The rule's own cases are in `scripts/eslint-layer-rules.test.mjs`.
- **Tests.** The wire of each bridge (channel, arguments, events and their unsubscribe) is pinned in `src/preload/__tests__/api-contract.test.ts` and `*-bridges.test.ts`, written out as strings because the channel names must not change; `src/renderer/src/services/gateways.test.ts` checks that every gateway forwards every method.
- **A bridge that may be missing.** A caller that must also work where the bridge is not there asks `hasBridge(domain)` or `hasBridgeMethod(domain, method)` from `services/bridgePresence.ts` first and then calls the gateway: code that unit tests run without installing one, the crash screen (`RootErrorFallback` offers only the actions whose bridge method is there), and the logger, which also runs in the screenshot-overlay window where there is no `window.api`. That module answers yes or no only; it never hands out the bridge.

Adding a bridge or a method: change the contract first, then the preload module and the gateway (the type checks fail until all three agree), and add the wire to the bridge tests. For a new bridge, also assert its contract in `apiContract.types.ts` and `windowApi.types.ts`, add the gateway to `gateways.test.ts`, and list the gateway file in `RENDERER_GATEWAY_FILES` in `eslint.config.mjs`.

## Invoke round-trip for terminal writes (v0.3.3)

`terminal:write` is an `invoke`/`handle` channel, but the only promise in the chain is the IPC round-trip itself. The service write is **synchronous**: `TerminalService.write()` returns a boolean that says whether the PTY accepted the data, and the handler returns that boolean as `{ success }` without awaiting anything.

**1. Service layer – synchronous write** (`src/main/services/TerminalService.ts`, shortened):
```typescript
write(terminalId: string, data: string): boolean {
  const terminal = this.terminals.get(terminalId)
  if (!terminal) {
    logger.error(`❌ Terminal ${terminalId} not found`)
    return false
  }
  // cmd.exe is still in its bootstrap `pause`: hold the keys until it ends
  if (terminal.cmdPauseHold) {
    terminal.cmdPauseHold.push(data)
    return true
  }
  try {
    terminal.ptyProcess.write(data)   // node-pty buffers internally; no callback
    return true
  } catch (error) {
    const code = (error as { code?: unknown }).code
    if (code === 'EPIPE') {
      // PTY already closed – drop the entry and report it as an exit
      this.clearHandshakeTimers(terminal)
      this.terminals.delete(terminalId)
      terminal.output.dispose()
      this.emit('exit', { terminalId, exitCode: 0, webContentsId: terminal.webContentsId })
      return false
    }
    this.emit('error', { terminalId, error: message, webContentsId: terminal.webContentsId })
    return false
  }
}
```

**2. IPC handler parses, checks the owner, returns the boolean** (`src/main/ipc/terminal-handlers.ts`):
```typescript
registerHandle(TERMINAL_CHANNELS.write, (event, payload: unknown) => {
  const parsed = TerminalWriteRequestSchema.safeParse(payload)
  if (!parsed.success) return { success: false, error: 'Invalid request' }
  const { terminalId, data } = parsed.data
  if (!ownsTerminal(event.sender?.id, terminalId)) return { success: false, error: NOT_FOUND }
  try {
    const success = terminalService.write(terminalId, data)
    return { success }
  } catch (error) {
    return { success: false, error: errorMessage(error) }
  }
})
```

**3. Preload exposes the invoke** (`src/preload/terminalBridge.ts`, typed as `TerminalBridge`):
```typescript
write: (terminalId, data) => ipcRenderer.invoke(TERMINAL_CHANNELS.write, { terminalId, data })
```

**4. Renderer awaits the round-trip** through `terminalGateway` (for example `src/renderer/src/components/ProjectTree/switchHelpers.ts`, which `await`s the write before sending a follow-up signal):
```typescript
const result = await terminalGateway.write(terminalId, text)
if (!result.success) {
  // the PTY was gone or refused the write – result.error carries the reason
}
```

**What the promise does and does not guarantee**:
- Resolving means main has handed the bytes to node-pty (or refused to). It does **not** mean the shell has consumed them – node-pty buffers the write internally and no completion callback is used.
- `{ success: false, error: 'Invalid request' }` means the payload failed `TerminalWriteRequestSchema` (a malformed id, or `data` over `TERMINAL_WRITE_MAX_CHARS`, 1 Mi characters). `{ success: false, error: 'Terminal not found' }` means the calling window does not own that terminal – another window's id gets the same answer as an unknown one.
- `{ success: false }` without `error` means the service did not have the id, the PTY was already closed (EPIPE, reported as an exit), or node-pty threw (reported as a `terminal:error` event). `error` is set by the handler's own `catch` only for an unexpected throw.
- Sequencing (write text, then send Enter) is ordered by the `invoke` calls themselves, not by a write-complete signal.
- See [AutoExecute Reference](./prompts/autoexecute-reference.md) for the autoExecute flow that relies on this ordering

## Adding New IPC Channel

1. Add the method to the domain's bridge contract and preload module (see [Renderer gateways](#renderer-gateways)); a domain that has no gateway yet is still declared inline in `src/preload/index.ts`
2. Create handler in appropriate `src/main/ipc/*-handlers.ts`, registered through `registry.ts` (never `ipcMain` directly). A channel that takes a path registers through `registerConfinedHandle` instead, and lists every path argument in `paths`
3. Register handler in `src/main/index.ts`
4. Forward it in the domain's gateway and call the gateway from the renderer

## Security Rules

- **Always validate** inputs in main process
- **Never trust** renderer data
- **Use TypeScript** for type safety across IPC boundary
- **Return serializable** data only (no functions, class instances)

## Path checks in the main process

Since v0.22.0 the main process decides whether a path is inside the open project; the renderer's word for it is never taken. `src/main/ipc/confinement/registerConfinedHandle.ts` wraps `registerHandle` and runs, for every call and in this order: the registry's sender gate, an optional stricter `senderGate`, the argument schema, an optional `expectedGeneration` check, one `resolveConfinedPath` per listed path, then the handler. The handler gets each path back as `{ requested, real }`: it acts on `real` (the canonical path) and answers with paths built from `requested` (the spelling the renderer sent).

| Mode | What is checked | Used by |
|------|-----------------|---------|
| `project` | The nearest existing ancestor of the whole path is canonicalised and must be inside the project's real root; links are followed. Options: `mustExist`, `kind` (`file` / `directory`), `allowRoot`, and `outside: 'opened'`: also a file outside the project that the user opened from the terminal, under the name they opened or its real path, while that project session is open ([ADR 0015](./adrs/0015-files-outside-the-project-opened-from-the-terminal.md)). Set by `file:readFile`, `file:readImage` and `file-watch:subscribe`, `probe`, `readText`, `writeText` only | Reads, writes, `file:readDirectory`, `file:findByName`, `file:revealInFileManager`, `markdown-image:read`, the `cwd` of `terminal:create` |
| `project-entry` | The same walk on the parent folder; the last segment is kept as written, so a link inside the project can be renamed or deleted as a link | `file:deleteFile`, `file:deleteFolder`, `file:rename`, the source of `file:moveItem` and `file:copyItem` |
| `external` | Form checks only; `check: 'escape'` also refuses a path that looks inside the project but resolves out of it; `network: 'refuse'` refuses a Windows network path outside the project before the disk is asked | `file:getStats`, `file:exists`, external-file sources, `file:validatePath` and `file:useFromTerminal` (both with `network: 'refuse'`), `file:openProjectByPath` |

Refusals are `ConfinementError`s. Their codes and fixed messages are in `src/shared/ipc/confinement.ts` (`INVALID_PATH`, `NO_PROJECT`, `OUTSIDE_PROJECT`, `UNVERIFIABLE`, `PERMISSION_DENIED`, `ROOT_FORBIDDEN`, `NOT_FOUND`, `WRONG_KIND`, `PROJECT_CHANGED`, `NOT_SESSION_OWNER`); the renderer reads a code back from a rejected `invoke` with `confinementCodeFromMessage`. A `project` or `project-entry` path from a window that did not open the project is refused with `NOT_SESSION_OWNER`. A channel that answers with a value instead of rejecting (`file:revealInFileManager`, `file:validatePath`, `file:exists`, the external-file channels, `terminal:create`, `markdown-image:read`) maps the refusal in its `onRefusal`. Service-level detail: [API services § Path confinement](./api-services.md#path-confinement-for-the-file-ipc-handlers).

**Project generation.** The open project lives in one place, the `ProjectSession` that `ProjectService` owns (`src/main/services/session/ProjectSession.ts`): root, real root, case sensitivity, owning window and a `generation` that goes up by one on every open or close. Opens, switches and closes run one at a time; a failed open leaves the session as it was. The renderer learns the generation from `file:getSession` and from every `project:changed`, and sends it back on `file:readDirectory` (`generation`), `file:writeFile` (`generation`) and `file:closeProject` (`expectedGeneration`). A read or write for an older generation is refused with `PROJECT_CHANGED` before any file is touched; a close for an older generation does nothing.

## Current IPC Channels

Every channel registered in `src/main/ipc/*.ts` is listed, plus the main → renderer
events those handlers and their services broadcast. Regenerate the handler half with:

```bash
grep -rnE "register(Handle|HandleOnce|On|Once)\(" src/main/ipc --include='*.ts' | grep -v '\.test\.'
```

Note that several domains register through channel **constants**
(`src/shared/ipc/*-channels.ts`) rather than string literals, so a grep for
`registerHandle('` alone under-reports by roughly a third. A grep for
`ipcMain.handle(` finds only `registry.ts` itself.

### File operations (`file-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `file:openProject` | Open folder dialog, save to settings |
| `file:openProjectByPath` | Open a project by an explicit path (recent projects, CLI) |
| `file:closeProject` | Close the current project. Optional request `{ expectedGeneration? }`: the project session generation the renderer last saw; a close for an older generation does nothing |
| `file:getSession` | The open project as the main process holds it: `{ root, generation }`, or `null` when none is open |
| `file:getProjectPath` | Get current project path |
| `file:readDirectory` | Read directory tree. Request `{ dirPath, shallow?, generation? }`; a read whose `generation` is not the open project's is refused with `PROJECT_CHANGED`, and so is one the project changed under while it ran. Single-flight per resolved path (#208): at most one walk of a path runs; every request made during it shares one follow-up walk that starts after it settles, and a failed walk rejects only its own requests. See [File watching § Tree refresh is single-flight](./file-watching/technical-details.md#tree-refresh-is-single-flight-208). Ignored folders and folders past the 50,000-entry cap come back as `lazy` rows; `shallow: true` reads one level, which is how the tree expands one (finding [32]) |
| `file:findByName` | Files of one name in the project: `dirPath` must be the project root (confined like a tree read; the real root is walked, results use the requested spelling). Bounded – 20 results, 20,000 folders, 16 reads in flight, a hard 1.5 s deadline; at most 2 searches per process with reads in flight (a search keeps its slot until its last read settles, so hung reads stay bounded), one per session + root + spelling + name, 8 waiting for at most 1.5 s, the rest answer `truncated` – and never through a link; skips hidden, excluded and ignored folders; a project switch ends it. The terminal's file links call it on a click when the tree is incomplete (finding [32]) |
| `file:readFile` | Read file content. Request `{ filePath }`; must be a file inside the project, or one outside that the user opened from the terminal (`file:useFromTerminal`) |
| `file:readImage` | Read an image as a base64 data URL, or answer `unchanged` when the caller's version still matches (#70) |
| `file:writeFile` | Write file content. Request `{ filePath, content, createParentDirs?, generation? }`: `createParentDirs` (literal `true` only) recreates missing folders inside the project for a deleted tab's manual restore (the editor itself now writes through `file-watch:writeText`, #478); `generation` is the project session generation the file was opened under, and a write is refused with `PROJECT_CHANGED` (before anything is touched) when the open project is a different one |
| `file:getStats` | Get file metadata |
| `file:exists` | Existence check |
| `file:createFile` | Create new empty file. Request `{ dirPath, name }` |
| `file:createFolder` | Create new folder. Request `{ dirPath, name }` |
| `file:rename` | Rename file or folder. Request `{ oldPath, newName }` |
| `file:deleteFile` | Move a file to the Recycle Bin / Trash (`shell.trashItem`). Request `{ filePath, permanent? }` – only a literal `permanent: true` deletes it for good. Answers `DeleteEntryResult`: `{ ok: true, trashed }`; `{ ok: false, code: 'TRASH_UNAVAILABLE' }` when the item is free but the trash refused it (the renderer may then ask for `permanent: true`); `{ ok: false, code: 'IN_USE' }` when another program, a terminal's working folder or a missing permission holds it – never followed by a permanent-delete offer. An item that is already gone rejects with `ENOENT`. Nothing is removed in any of these. Electron's refusal carries no error code, so main tells them apart by probing the entry (`lstat`, then a same-folder rename and back – `services/file/entryProbe.ts`); `permanent: true` runs the same probe first and answers `IN_USE` rather than leave a folder half-deleted (#486). The trash, the probe and the permanent removal run with Erfana's own watch handles under the item released and re-armed after, so `IN_USE` means another program's hold ([File watching § Released around a project-tree delete](./file-watching/README.md#released-around-a-project-tree-delete-486)) |
| `file:deleteFolder` | The same for a folder and its contents. Request `{ filePath, permanent? }` |
| `file:moveItem` | Move file/folder – `fs.rename` with copy+delete fallback on EXDEV (drag-drop, cut/paste). Request `{ sourcePath, targetParentPath, newName?, replaceExisting? }`; `replaceExisting` sends the old item to the Trash (`services/file/replaceViaTrash.ts`), and nothing is replaced when the Trash refuses it |
| `file:copyItem` | Copy file/folder with automatic `(1)`, `(2)` name numbering. Request `{ sourcePath, targetParentPath, newName? }` |
| `file:checkConflict` | Case-insensitive name-conflict probe before a move/copy. Request `{ targetParentPath, itemName }` |
| `file:validatePath` | Whether a path printed in the terminal names a file (`validate-path-handler.ts`). Request `{ filePath }`. System folders (except inside the open project) and Windows network paths outside the project are refused |
| `file:useFromTerminal` | Open or reveal a file named in the terminal, inside the project or not (`outside-file-handlers.ts`). Strict `{ filePath, action: 'open' \| 'reveal' }`, sender-gated (`isTrustedSender`). Before the first `open` outside the project main asks in a native dialog, once per window process. Answers `{ status }`: `done` (for `open`: the file may now be read, saved and watched), `cancelled`, `missing`, `folder`, `denied`, `system`, `network` (a network place outside the project), `no-project` or `refused` |
| `file:revealInFileManager` | Reveal the item in Finder / Explorer. Request `{ filePath }`; answers `''` or an error sentence, never rejects |
| `project:openCommand` | Event: File > Open project or Change project was chosen (main → renderer, the window of the click only); no payload. The window runs its own open-project action |
| `project:changed` | Event: project opened, switched or closed (main → renderer). Broadcast to every window by `ProjectService`, its only sender; payload `{ oldPath, newPath, generation }`, where `generation` is the project session's counter (+1 per open or close) |

`file:getLastProjectPath` was removed in v0.22.0: nothing in the renderer called it. The last path is still stored main-side (`SettingsService.setLastProjectPath`), and start-up still never reopens it (see [Architecture § Project persistence](./architecture.md#key-design-decisions)). A refused project open rejects with the reason and its code marker, for example `… [PATH_SYSTEM_DIR]`, so the folder dialog, the recent list and a drop all show the same plain sentence.

### External files (`external-file-handlers.ts`)

Note the `file:` prefix – these are **not** `external-file:*`.

| Channel | Purpose |
|---------|---------|
| `file:selectExternalFiles` | Open a dialog for files outside the project |
| `file:validateExternal` | Validate an external file before copy/move. Request `{ sourcePath }` |
| `file:copyFromExternal` | Copy an external file into the project. Request `{ sourcePath, targetFolder, conflictResolution? }`; the target is checked against the open project, and there is no project-root field. A Replace, here and in the two move channels, sends the old file to the Trash |
| `file:moveFromExternal` | Move an external file into the project (one confirmation box). Same request shape as copy |
| `file:moveBatchFromExternal` | Move several external files after one decision. Request `{ items: [{ sourcePath, conflictResolution? }], targetFolder }`, 1 to 100 distinct files; answers `{ results }`, one per item in order, or `{ results: [], error, errorCode }` when the whole request is refused. The files are asked in a sequence of boxes, at most ten files each. Move moves the files only if every box answers Move; Cancel, or a box that cannot be shown (hidden window, the window's box limit used up), moves none, including those an earlier box said Move to, and shows no further box. Every file then answers `EXTERNAL_FILE_MOVE_CANCELLED` or `EXTERNAL_FILE_MOVE_NOT_GRANTED`; the renderer shows one toast for the second. The confirmer's queue of 100 per window still applies. Name conflicts are settled in the renderer before the request (its per-file Skip drops only that file), and a drop over 100 files is refused there with "Too many files" before the Move / Copy / Import choice is shown |

### File watching (`file-watcher-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `file-watch:subscribe` | Start following a file. Request `{ watchId, filePath, profile }`; answers `started`, `queued` or `refused` with a code (#478) |
| `file-watch:unsubscribe` | Stop one subscription. Request `{ watchId }` |
| `file-watch:pauseWatch` | Pause one subscription around an own save (ends by itself after `pauseMaxMs`) |
| `file-watch:resumeWatch` | Resume it; answers `{ success, missed }` |
| `file-watch:probe` | Is the file still the version named? Request `{ filePath, knownHash? }` |
| `file-watch:readText` | The classified text read. Request `{ filePath }` |
| `file-watch:writeText` | The checked text write. Request `{ filePath, content, expectedStamp?, generation?, createParentDirs? }` |
| `file-watch:stats` | Diagnostics: active watch counts |
| `file-watch:event` | Event for one subscription, to its window only: `changed`, `deleted`, `started`, `restarted`, `ended`. A `changed` with `forced: true` did not wait for the writes to settle (the write gate's 5 s cap, or the health round re-arming a file that was replaced unheard), so the tracker settles before it reads. A plain `changed` from the write gate carries `stamp`, the stat-only stamp the writes settled at: the tracker reads at once, but a read that does not find the file at that stamp (a new writer started before the event reached the tab) settles first. The re-arm after an atomic save sends a plain `changed`, read at once (a known limit – [file-watching guide](file-watching/README.md)) |
| `file-watch:check` | Event: check every tracker now (power resume) |

### Directory watching (`directory-watcher-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `directory-watch:start` | Start watching a directory tree |
| `directory-watch:stop` | Stop watching a directory |
| `directory-watch:stop-all` | Stop every directory watch |
| `directory-watch:pause` | Pause watching (during CRUD) |
| `directory-watch:resume` | Resume watching after CRUD |
| `directory-watch:get-stats` | Diagnostics: watched-path and queue counts |
| `directory-watch:changed` | Event: directory changed externally |
| `directory-watch:project-deleted` | Event: project folder deleted |
| `directory-watch:error` | Event: watcher error |
| `directory-watch:recovered` | Event: watcher recovered after a recoverable ENOENT. Sent by main (`DirectoryWatcherService`) but **not exposed by preload** – no renderer consumer |
| `directory-watch:restart-failed` | Event: watcher restart gave up. Sent by main (`DirectoryWatcherService`) but **not exposed by preload** – no renderer consumer |

### Git (`git-handlers.ts`, `git-watcher-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `git:getStatus` | One-shot status read; runs in the git-status worker thread |
| `git-watcher:start` | Start watching the repo for state changes |
| `git-watcher:stop` | Stop the repo watcher |
| `git-watcher:status` | Query watcher state |
| `git-polling:start` | Start the polling fallback |
| `git-polling:stop` | Stop polling |
| `git-polling:set-interval` | Change the polling interval |
| `git-polling:set-enabled` | Enable/disable polling |
| `git:state-changed` | Event: git state changed (main → renderer). No handler registers this – `GitWatcherService` pushes it via `broadcastToAllWindows`. Carries both file-content and repo-state events; see `git-watcher-schema.ts` |
| `git:poll-triggered` | Event: a polling cycle fired (main → renderer). Broadcast, not handler-registered |
| `git-status:health` | Declared in `git-watcher-channels.ts` (`GIT_WATCHER_CHANNELS.HEALTH`) but **not sent or listened to anywhere** – reserved name, not a live channel |

### Terminal (`terminal-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `terminal:isAvailable` | Whether node-pty loaded and a PTY can be spawned. Takes an optional bare `terminalId`; with one, also whether that terminal finished starting (`initialized`) – another window's id answers `initialized: false` |
| `terminal:create` | Spawn a PTY from strict `{ cwd?, cols, rows }` (`cwd` must be an existing folder inside the open project; none means the project folder, or home with no project open); returns `{ success: true, terminalId, shellKind }` or `{ success: false, error }`, the reason passed through verbatim from `TerminalService.createTerminal`. `cols` and `rows` are integers 1–2000 (`TERMINAL_MAX_DIM`); a window may hold at most 32 terminals (`TERMINAL_MAX_PER_WINDOW`), and a create past that answers "Too many terminals are open". A refused `cwd` answers `{ success: false, error }` with the path-check message |
| `terminal:write` | Write to the PTY. Request `{ terminalId, data }`, `data` at most 1 Mi characters (`TERMINAL_WRITE_MAX_CHARS`); returns `{ success, error? }` from a synchronous PTY write – the promise is only the invoke round-trip (see the invoke round-trip section above) |
| `terminal:sendPrompt` | Send a prompt to a terminal (#530). Strict `{ terminalId, text, submit }`, `text` 1 to 1 Mi characters; sender-gated (`isTrustedSender`) before the payload is parsed, then owner-checked (another window's id answers `noTerminal`). Main reads the foreground, refuses only a bare shell or no terminal, strips control characters, writes one bracketed paste and – with `submit` – reads the foreground again after the echo settles and presses Enter itself. Answers `{ outcome, process }`, `outcome` one of `sent`, `pastedEnterFailed`, `refusedShell`, `noTerminal`, `failed`. Sends to one terminal are queued, so a second paste never lands between a paste and its Enter. The renderer never writes a prompt's Enter |
| `terminal:resize` | `ipcMain.on` – resize the PTY (fire-and-forget). Payload `{ terminalId, cols, rows }`; an invalid one is dropped, with at most one warning per 5 s |
| `terminal:kill` | Kill a PTY (owner-checked, like `write`, `resize`, `getInfo`, `getActivity` and `clearComplete`: another window gets the answer for an unknown id) |
| `terminal:getInfo` | Metadata for one terminal |
| `terminal:list` | List the calling window's live terminals |
| `terminal:getActivity` | Whether a program other than the shell is running in the terminal: `{ success, busy, known }`. On Windows main reads the process list first, which takes up to 3 s. `known: false` means main could not tell, and `busy` is then false. Owner-checked |
| `terminal:clearComplete` | `ipcMain.on` – renderer acknowledges that a clear finished |
| `terminal:ackOutput` | `ipcMain.on` – flow control: strict `{ terminalId, chars }` (an integer count of UTF-16 code units, 1–16 Mi), how much output xterm has parsed; sent once per 32 KiB, and on receipt while the window is hidden. Owner-checked – an ack from another window is ignored. Main pauses the PTY above 512 KiB unacknowledged and resumes below 128 KiB, or after 5 s with no ack progress (POSIX only; Windows is batched, never paused). See `src/main/services/terminalOutputFlow.ts` and [performance/terminal-output-batching.md](performance/terminal-output-batching.md) |
| `terminal:data` | Event: PTY output (main → the owning window; `exit`, `error` and `clear` also go only to the window that created the terminal), batched per terminal – every 8 ms or at 64 KiB, in order, and always before that terminal's `terminal:exit` |
| `terminal:confirmHyperlink` | The native question before the first web link a program marked (OSC 8) opens, once per window process (`terminal-link-handlers.ts`). Strict `{ url }`, `http` or `https` only; sender-gated. Answers `{ status }`: `accepted`, `cancelled` or `refused` |
| `terminal:resolveFileLink` | The local path a marked `file://` link names; opens nothing. When the address ends like `:12`, it asks the disk whether a file has that full name. Strict `{ url }`; sender-gated. Answers `{ path, line?, column? }` or `{ refused: 'host' \| 'invalid' }` (`host`: another computer) |
| `terminal:exit` | Event: PTY exited, with exit code and signal |
| `terminal:error` | Event: PTY error |
| `terminal:clear` | Event: main asks the renderer to clear the xterm buffer |

### Settings (`settings-handlers.ts`, `global-settings-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `settings:getProjectFilterMode` | Get project filter mode (all/markdown) |
| `settings:setProjectFilterMode` | Set project filter mode (all/markdown) |
| `settings:getDirectoryWatchDepth` | Get directory watcher depth (number or undefined) |
| `settings:setDirectoryWatchDepth` | Set directory watcher depth (number or null) |
| `settings:getRecentProjects` | List recent projects for the welcome panel |
| `settings:addRecentProject` | Record a project as recently opened |
| `settings:removeRecentProject` | Drop a project from the recents list |
| `globalSettings:get` | Read the validated global settings object |
| `globalSettings:set` | Write global settings (Zod-validated main-side) |
| `globalSettings:reset` | Restore defaults |
| `globalSettings:changed` | Event: the validated global settings changed (main → renderer). Broadcast to every window by `global-settings-handlers.ts` from `GlobalSettingsService.onSettingsChanged`; not handler-registered |

### Logging (`logging-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `logging:log` | `ipcMain.on` – forward a renderer log entry; the only channel with two preload senders (see below) |
| `logging:getLevel` | Current log level |
| `logging:getLogsDir` | Absolute path of the log directory |
| `logging:openLogsFolder` | Reveal the log directory in the OS file manager |

### Import (`import-handlers.ts`)

Two surfaces coexist: the original file-import handlers and the document-import
flow added later, whose channel names come from `import-channels.ts`.

| Channel | Purpose |
|---------|---------|
| `import:selectFile` | Open a dialog for an importable file |
| `import:validate` | Validate a file before import |
| `import:process` | Run the import |
| `import:getSupportedExtensions` | Extensions the importer accepts |
| `import:isSupported` | Whether one extension is importable |
| `import:document` | Import a document with options (streamed progress) |
| `import:documentCancel` | Cancel an active document import |
| `import:getDocumentExtensions` | Query available document extensions |
| `import:documentProgress` | Event: import progress update (main → renderer) |
| `import:dependenciesReady` | Event: dependency detection complete (main → renderer); sent from `src/main/index.ts` |
| `import:toolStatus` | LibreOffice status – `found` / `missing` / `unsafe`, with `unsafe: { tool, reason }` (no path) – (`{ recheck: false }`), or "Check again" (`{ recheck: true }`, clears the per-session cache, rate-limited); strict schema in `import-schema.ts`, sender-gated, never rejects (#250) |

### Export (`pdf-handlers.ts`, `docx-handlers.ts`, `image-export-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `pdf:exportToPdf` | Render the document to PDF via Electron's `printToPDF` |
| `docx:exportToDocx` | Render the document to DOCX via `@turbodocx/html-to-docx` |
| `image-export:run` | Export the image a viewer tab is showing as PNG, as PDF, or to the clipboard (#73). Payload `{ filePath, target }`; the response carries a code and its mapped message, never image bytes. **Sender-gated by `isTrustedSender` before the payload is parsed** — unlike `pdf:` / `docx:` above, which have no such gate (recorded as technical debt) |

Three further `image-export:*` names exist in `src/shared/ipc/image-export-channels.ts` — `harness-ready`, `harness-render`, `harness-result`. They are **not** in the table above because they are never registered on the global `ipcMain`: `ImageRasterizeWindow` attaches them per run to the hidden rasterize window's `webContents.mainFrame.ipc`, the same frame-scoping the screenshot overlay uses for `screenshot:areaSelected`. A send from any other `webContents` cannot reach them, and each message additionally carries the run's UUID token and is checked against `senderFrame.url`.

### Transcription (`transcription-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `transcription:import` | Import audio file with transcription (streamed progress) |
| `transcription:cancel` | Cancel active transcription (AbortSignal) |
| `transcription:validate` | Validate audio file before transcription |
| `transcription:setApiKey` | Store API key via Electron safeStorage |
| `transcription:hasApiKey` | Check if API key exists for service |
| `transcription:clearApiKey` | Remove stored API key |
| `transcription:whisperEnsureBinary` | Ensure the local whisper.cpp binary is present, signature-verified and SHA-pinned |
| `transcription:whisperEnsureModel` | Ensure a whisper model is downloaded and verified |
| `transcription:whisperListModels` | List locally available whisper models |
| `transcription:whisperDeleteModel` | Delete a downloaded whisper model |
| `transcription:whisperCancelDownload` | Cancel the running binary or model download; the pending ensure call resolves with `cancelled: true` and the partial file is deleted. Only the abort is reported as cancelled: an error that lands after Cancel (an integrity failure, say) stays an error. Cancel is app-wide by design (one model store per app): it stops the download of every window, not only the sender's |
| `transcription:progress` | Event: progress update (main → renderer) |
| `transcription:whisperDownloadProgress` | Event: binary/model download progress (main → renderer) |

### Screenshot and camera (`screenshot-handlers.ts`, `camera-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `screenshot:capture` | Cross-platform capture, mode-discriminated request (`screen` / `window` (Windows, Linux X11) / `window-native` (macOS, Linux Wayland) / `area`); Zod-validated, `.strict()` (#164) |
| `screenshot:getDisplays` | Get available displays for multi-monitor |
| `screenshot:getCapabilities` | Per-capturer capability matrix (`supported`, `hasNativeWindowPicker`, `areaCaptureMode`) — renderer hook calls once on mount instead of branching on `process.platform` (#164) |
| `screenshot:getScreenPermission` | Advisory macOS Screen Recording status (`ScreenRecordingPermission`: `granted` / `denied` / `not-determined` / `restricted` / `unknown`). Read from `systemPreferences.getMediaAccessStatus('screen')`; returns `'unknown'` off macOS, on a handler error, or when the sender is untrusted. Used only to tailor the failure-path dialog copy – **never** to gate a capture |
| `screenshot:enumerateWindows` | List capturable windows for the in-app picker on Windows and Linux X11; returns `availability`-discriminated union (`'enumerable'` / `'native-picker'` (macOS, Linux Wayland) / `'unsupported'`) with bounded `thumbnailDataUrl` (#164) |
| `screenshot:areaSelected` | Overlay-only (frame-IPC): renderer posts the chosen rectangle. Listener attached per-call by `ScreenshotOverlayWindow` (`src/main/services/screenshot/ScreenshotOverlayWindow.ts`) via `overlay.webContents.mainFrame.ipc.on`; rejected on token / `senderFrame.url` mismatch. Not registered on the global `ipcMain` (#164) |
| `screenshot:areaCancelled` | Overlay-only (frame-IPC): renderer signals user cancel (Escape / blur / close). Same per-call frame-scoped attachment; not registered globally (#164) |
| `camera:save` | Persist a captured camera frame into the project |

### Clipboard (`clipboard-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `clipboard:readText` | Read plain text from OS clipboard → `Promise<string>` |
| `clipboard:writeText` | Write plain text to OS clipboard (Zod-validated, 5 MB cap) → `Promise<boolean>` |

### Claude Code status (`claude-status-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `claude-status:register` | Register a terminal panel for Claude Code status tracking; carries `terminalId` only, pid resolved main-side (#216) |
| `claude-status:unregister` | Stop tracking a panel (PTY exit / panel unmount) (#216) |
| `claude-status:nudge` | Request an immediate status refresh for a panel (#216) |
| `claude-status:changed` | Event: per-`terminalId` status snapshot update (main → renderer) (#216) |

### HTML preview (`preview/*-handlers.ts`, constants in `preview-channels.ts`) (#74)

Channel names come from the `PreviewChannels` / `PreviewEvents` constants in `src/shared/ipc/preview-channels.ts`. Every request is sender-validated main-side via `isTrustedPreviewSender` (`src/main/ipc/preview/isTrustedPreviewSender.ts`), on top of the registry gate every channel already has; a payload carries a `panelId` and the request's own arguments, nothing more – the previewed page's own trust is resolved main-side and never taken from the renderer. The control channels (`checkEligibility`, `open`, `close`, `reload`, `approveHost`, `find`, `stopFind`, `exportPdf`, `navigate`, `focusPage`, `setBounds`, `setVisibility`) are `invoke`/`handle` **except** `setBounds` and `setVisibility`, which are high-frequency fire-and-forget `send`/`on`. `navigate` and `focusPage` (#124) run the sender gate before the payload is read. Main re-validates every event against its schema before it sends (`validateAndSend` in `src/main/ipc/preview/emit.ts`); the preload bridge (`src/preload/previewBridge.ts`) is a plain pipe and validates nothing in either direction, so each renderer consumer owns its own defence. There is no `preview:setZoom`: zoom is driven from the View menu main-side (`menu.ts` → `PreviewViewService`), not over IPC.

| Channel | Purpose |
|---------|---------|
| `preview:checkEligibility` | Whether a path may open as a running preview |
| `preview:open` | Mint the `WebContentsView` and open a preview for a panel. Refuses (`PREVIEW_VIEW_LIMIT_REACHED`) only when the same panel id is already live in *another* window; over `PREVIEW.MAX_LIVE_VIEWS` it suspends the least recently active preview instead. A payload that fails `PreviewOpenRequestSchema` answers `PREVIEW_OPEN_INVALID_REQUEST` |
| `preview:close` | Close and destroy the preview for a panel (bounded destroy) |
| `preview:setBounds` | `ipcMain.on` – update the native view bounds (fire-and-forget; stale seqs dropped) |
| `preview:setVisibility` | `ipcMain.on` – update view visibility with a diagnostic reason (fire-and-forget) |
| `preview:reloadRequested` | Event: View > Reload or Force Reload was picked over this window's active preview tab (`{ panelId, ignoreCache }`), sent to that window only. The panel does what its reload key does: it ends Select mode, then calls `preview:reload`, or opens a page that could not open. With "Run HTML files" off no panel listens |
| `preview:reload` | Reload the previewed page. Answers `{ ok }`; `false` when the panel has no page, so only a new `preview:open` can show one |
| `preview:activeTab` | `ipcMain.on` – this preview tab became, or stopped being, the active tab of the window; **View > Reload** acts on it, and never on the window while a preview is active |
| `preview:approveHost` | Approve a remote **origin** — scheme, host and port — writing back to the project allowlist. The payload field is still named `host` for wire compatibility, but is validated with `PreviewOriginSchema`: it must already be canonical, so the string stored is the string both chokepoints compare |
| `preview:find` | Start / advance an in-page find |
| `preview:stopFind` | Stop the active in-page find |
| `preview:exportPdf` | Export the live previewed page to PDF |
| `preview:navigate` | Show another page in this tab, or step its history (#124). One invoke in two phases: `check` before anything happens, `commit` once the renderer has resolved the other tabs showing the target. The request (`PreviewNavigateRequestSchema`, strict) names a panel plus either `open` with a project `filePath` and an `anchor` (a fragment without its `#`, or `null`), or `back` / `forward` with main's own history `generation` – never a URL or a token. The service runs every other gate in the sender's window (the panel's view, real-root confinement, `.html` / `.htm`, eligibility, a navigation already pending). Answers `{ ok: true, target, generation }` or `{ ok: false, errorCode }`, re-validated before it goes back; a refusal carries the tab's new `history` only when main dropped a Back or Forward entry whose page is gone. A stale generation is refused with `PREVIEW_NAV_SKIPPED`; an untrusted sender, a bad payload or a failure reads `PREVIEW_NAV_UNAVAILABLE`, never a throw |
| `preview:focusPage` | Put keyboard focus in the previewed page (issue #124, QG-8 U1) – the keyboard's only way into a page the renderer's tab order cannot reach. Sender-gated before the payload is read; `PreviewPanelRequestSchema` (a bounded `panelId`, strict); the view is looked up in the sender's own window. Answers a plain `{ ok }`: `false` for no live view (closed, suspended), a view that is not drawn, another window's view, or anything it cannot serve – never a throw. Called only on the reader's Enter or Space on the panel's placeholder; Escape in the page is the way back |
| `preview:copySelection` | Copy the text selected in the previewed page to the system clipboard (#463) – the HTML preview right-click menu's **Copy selection**. Sender-gated before the payload is read; `PreviewPanelRequestSchema` (a bounded `panelId`, strict); the view is looked up in the sender's own window. Main runs the page's own Copy command (`webContents.copy()`), so the text goes from the page straight to the clipboard and **never** travels to the renderer. Answers a plain `{ ok }`: `false` for no live view (closed, suspended), a view being torn down, another window's view, or anything it cannot serve – never a throw. Unlike `preview:focusPage` it does not need the view drawn: the menu that asks hides the page behind its still frame |
| `preview:selectAll` | Select all of the previewed page – the same menu's **Select all**. Same gates, payload and answer as `preview:copySelection`; main runs the page's own command (`webContents.selectAll()`) |
| `preview:failuresChanged` | Event: the failure log for a panel changed (coalesced) |
| `preview:hostBlocked` | Event: a remote **origin** was blocked, with every kind it was refused for. Drives the permission band's blocked list. Deliberately validated LOOSER than the approve path — something that can never be granted must still be reportable, or a page fails for a reason nothing on screen explains. De-duplicated main-side (one message per origin per *change of kinds*, not per request), capped at `PREVIEW.MAX_BLOCKED_HOSTS_PER_VIEW` with a per-hostname sub-cap of `PREVIEW.MAX_BLOCKED_ORIGINS_PER_HOST` so one noisy host cannot spend the whole budget on ports; the `truncated` flag rides the last event that fits |
| `preview:allowlistChanged` | Event: the project's approved-**origin** set (field still named `hosts`). Seeded on open so a project can show what was granted in an earlier session, and fanned out after an approval to every live view of the project |
| `preview:visibilityApplied` | Event: a visibility change was APPLIED to the native view. The mirror of `boundsApplied`: `setVisibility` is fire-and-forget and the hide path awaits a `capturePage` first, so anything that reveals Erfana's controls *because* the page was hidden must wait for this |
| `preview:findResult` | Event: an in-page find produced a final result |
| `preview:stillFrameChanged` | Event: the still-frame captured on hide changed |
| `preview:loadStateChanged` | Event: the load state for a panel changed |
| `preview:backdropChanged` | Event: the colour painted behind the page changed – Erfana's chrome colour until the page first paints, then the page's own resolved background. The renderer writes it onto the placeholder so the DOM and the native view never disagree (sd-074 §1.8a) |
| `preview:boundsApplied` | Event: a `setBounds` that asked for confirmation was applied and the page has repainted at the new rect, echoing the request's `seq`. Anything that reveals Erfana's own chrome *because* the page moved (the permission band opening its list) waits for this rather than trusting the send |
| `preview:forwardedShortcut` | Event: an enumerated keyboard accelerator was forwarded from the sealed page – `f` / `s` / `w` / `Escape`, plus `back` / `forward` since #124 (matched on the physical key through `src/shared/previewNavKeys.ts`, so `accel` is `false` for both). For `f`, `w` and `Escape`, whose action moves focus out of the page, main gives the host window's contents native focus BEFORE sending (`previewHostFocus.ts`) |
| `preview:pageChanged` | Event (#124): a load main started has committed – the tab shows another page, or another place in the same one. `filePath` and `anchor` come from main's gated history entry, never from the URL that committed; also carries `sameDocument`, the tab's Back / Forward state (`canGoBack`, `canGoForward`, `backTarget`, `forwardTarget`, `generation`) and `failed` (the committing load answered 400 or above – a refused page still commits) |
| `preview:resizeHold` | Event (#124): a window-edge resize hid this panel's view (`held: true`) or ended (`held: false`). The renderer answers the end with a settled bounds push, and main shows the view again once that push is applied |

### HTML Preview comments (`preview/comment-handlers.ts`, constants in `preview-comment-channels.ts`)

Channel names come from `PreviewCommentChannels` / `PreviewCommentEvents` in `src/shared/ipc/preview-comment-channels.ts`; payloads are the strict schemas in `src/shared/ipc/preview-comment-schema.ts`, and the preload bridge is `window.api.previewComments` (`src/preload/previewCommentsBridge.ts`). Every request runs `isTrustedPreviewSender` before the payload is read, then the schema, then looks the panel's comment service up in the **sender's own window** – another window's panel is not found. A request names a panel and main-minted opaque keys (a draft token, `fileKey`, `threadKey`, `blockKey`), bound to the window, panel and view session that minted them; never a path to write, an offset or an author (main reads the reviewer from its own settings). Every answer is re-validated before it goes back, and no handler throws. The events carry comment text and project-space paths, so – unlike the other preview events – each goes **only to the window that owns the view**. Logs carry channels and schema issue codes, never a comment's text, an author or a file name. Design: [html-preview-comments.md §8](designs/comments/html-preview-comments.md).

| Channel | Purpose |
|---------|---------|
| `preview:commentSetMode` | Turn comment mode on or off for a tab, with its "show comment icons" toggle (`{ panelId, on, showIcons }`). Answers `{ ok: true, on, showIcons }` – `on` is `false` when comments are off or the panel has no live view. Turning the mode on over a page served without element tokens reloads the view once, keeping the reader's place |
| `preview:commentList` | Every comment of the page on screen and of its same-project frames (at most 64 files and 64 MB in all, read one at a time and parsed in the comment parse worker), re-read from disk (`{ panelId }`). Answers `{ ok: true, files, unavailable?, unread? }` – `unread` counts the files either limit left out (design §19 Rev 4): per file a `fileKey`, its project-relative and project-space paths, whether it is a frame's file (`frame`), whether it is writable (and why not: `readOnlyReason` is `encoding`, `conflict-markers`, `too-large`, `too-many-blocks`, `unterminated-block`, `link` or `missing`), its threads (`threadKey`, `rawHash`, status, line, anchor, messages, and an optional `quote`: the stored element text, at most 200 characters on one line), and its damaged and newer blocks (`blockKey`). Since spec 024 a thread may carry `change` (`state: 'changed'` – the target's text is not what the comment stored – or `'words'` – the selected words are gone – with the stored `was` and the current `now`, C-06), and a damaged block whose `@data` is valid carries `rebuild` (the differing lines as the file and the data have them, OD-05). No live view reads `{ ok: true, files: [], unavailable: 'disabled' }`; `unavailable` is one of `disabled`, `too-large`, `encoding`, `page-too-large`, `prepare-failed`, `overlay-removed`, `document-replaced` |
| `preview:commentCommand` | "Show on page": `{ panelId, command: 'reveal', threadKey }` scrolls the thread's pin into view in the frame that shows it. `COMMENT_KEY_INVALID` for a key this view did not mint; `COMMENT_TARGET_MOVED` when the thread has no pin on screen. Keep-alive (spec 024 C-14.2): `{ panelId, command: 'keep-draft', draftToken }` restarts an open new-comment window's draft TTL, never past a day from its pick (`DRAFT_MAX_AGE_MS`); `COMMENT_KEY_INVALID` for a draft this view did not mint, `COMMENT_DRAFT_EXPIRED` past the cap. The `new-on-thread` command (C-22) was removed in #530: no window sent it any more, and the handler now refuses it with `COMMENT_KEY_INVALID`. Select mode label (#530 QG F14, M7): `{ panelId, command: 'label', labelShortenings }` – the label's forms, longest first (at most 6, each 1–200 characters, no control or format characters), for a place only the window knows (focus in another panel), an empty list for a dialog (no label), or `null` for the page's own words; main forgets them when the mode changes. For an empty list in Select mode main answers once the page has painted without its tab and a fresh still is kept, so a dialog's still never shows it |
| `preview:commentSave` | The one write path: `add` (a draft token and text, plus `sel?` – the selected words with their context, kept only when main finds them exactly once in its own parse of the target, spec 024 024-FR-004), `reply` (with `resolve: true` for "Reply and resolve", C-13), `editMessage`, `deleteMessage`, `setStatus`, `deleteThread` (a `fileKey`, a `threadKey` and the block's `rawHash`), `deleteBlock` and `rebuildBlock` (a `fileKey`, a `blockKey` and its `rawHash`; `rebuildBlock` re-renders a hand-damaged block's readable lines from its valid `@data`, with an optional `status`, OD-05). The thread operations are shared with `file-comment:save` (`commentThreadOpSchemas` in `comment-common-schema.ts`). Main re-reads, re-locates, writes atomically and verifies (`CommentWriter`); a draft is single use and lives 10 minutes. Answers `{ ok: true, threadKey, wordsDropped? }` (`threadKey` `null` once the block is gone; `wordsDropped` when the words were not kept and the comment is on the whole element) or `{ ok: false, code, reason? }` with a `COMMENT_*` code and a reason from the closed `CommentRefusalReasonSchema` list (C-19); `COMMENT_SAVE_PENDING` means the write outlived its time box and is still running – however it ends, main sends `preview:commentSaveSettled` (and, when it landed, `preview:commentsChanged` even with unchanged counts). The save does not reload the view itself: the file watcher does, once, and the reader's scroll and hash are put back after it |
| `preview:commentBulk` | "Resolve all changed comments" and "Delete all resolved comments" (spec 024 024-FR-028): `{ panelId, change: 'resolve' \| 'deleteResolved', files: [{ fileKey, threads: [{ threadKey, rawHash }] }] }`, strict, at most 64 files and 500 threads each, none named twice. No path, no author and no status: `change` is one of the two, and main refuses a thread that is not open (resolve) or not resolved (delete). Sender-gated before the payload is read. One atomic write per file through the one `CommentWriter` (confinement, lock, unsaved edits, author from settings, read-only and conflict, `verify`), via the `bulkWrite` job. A file is all or nothing: one thread whose block changed since the review refuses that file as `COMMENT_BLOCK_CHANGED`, byte-identical. A refused file does not stop the next. Answers `{ ok: true, files: [{ fileKey, ok: true, done } \| { fileKey, ok: false, code, reason? }] }`, or a refusal. Only the drawer's confirm button calls it, after the person's review; no menu, key or file content reaches it, and agents cannot change a comment's status |
| `preview:commentBulkSettled` | Event, to the owning window only: a file `preview:commentBulk` answered `COMMENT_SAVE_PENDING` for ended (security review L-2) – `{ panelId, fileKey, ok, changedDuringSave?, code?, reason? }`. A landed write that then changed on disk is `ok` with `changedDuringSave` |
| `preview:commentSetUnsavedSources` | The files this window holds unsaved editor changes for (`{ paths }`, absolute, project space, at most 500). A path outside the open project, not fully qualified or with a Win32 device prefix (`\\?\`, `\\.\`) is dropped before main resolves anything. A save into one of them is refused with `COMMENT_UNSAVED_SOURCE`; the list is per window and forgotten when the window closes |
| `preview:commentDraftOpened` | Event: a pick in the page opened the comment menu or window (`kind: 'menu' \| 'open'`, with a draft – `draftToken`, `draftKey` and `target` – or none when the element cannot take a comment) or a pin's threads (`kind: 'icon'`, with `threadKeys` and `blockKeys`, plus an optional draft so the window can offer "New comment" on the same element). `draftKey` is an opaque 128-bit digest of the file and the element's place in it, minted main-side: the window keeps typed text under it for the session. A pick made on a text selection adds `selection: true` (the selection menu) and `words` – the target's text **from main's own parse of the file** (at most 10,000 characters, `COMMENT_WORDS_TEXT_MAX_CHARS`) with the selected range in it – or `wordsMissing` when the words are not in the file as written (spec 024 024-FR-004, C-07). A `menu` from a `menu` pick may add `label` – the element's kind and name as the page's preload words it (`Button “Dark mode”`, 1–80 characters, no control, format or lone surrogate characters, `CommentElementLabelSchema`), page text passed through for the Select menu's accessible name and the prompt dialog's context box, never logged (#530). Carries the point in host-window CSS pixels and the file's paths; no refusal code and no unsaved-source flag (the window's own guard follows the editor tab) |
| `preview:commentsChanged` | Event: the tab's comment counts (`open`, `resolved`, `attention`) or its availability (`unavailable`) changed |
| `preview:commentAnchorStatus` | Event: the threads whose element is in the file but not rendered right now ("Not visible now"), as `threadKey`s |
| `preview:commentModeChanged` | Event: main turned comment mode on or off – `reason: 'escape'` (Esc in the page) or `'shortcut'` (Ctrl+Alt+M, Cmd+Option+M on macOS) |
| `preview:commentSaveSettled` | Event: a save answered `COMMENT_SAVE_PENDING` settled after all – `{ panelId, op, ok, code? }`, named by the request's own key (`draftToken` for `add`, `blockKey` for `deleteBlock`, else `threadKey`). `ok: false` carries the refusal's code (`COMMENT_WRITE_FAILED` when the write threw), never `COMMENT_SAVE_PENDING`. Sent only for a save that outlasted its answer, also after the view went (a suspended tab still holds the editor's autosave until it hears) |

### File comments (`comments/file-comment-handlers.ts`, constants in `file-comment-channels.ts`) (spec 024)

Comments in a preview the renderer draws itself (the Markdown preview first), served by `FileCommentService` (`src/main/services/comments/`) against the generic `CommentFileKind` registry. Channel names come from `FileCommentChannels` / `FileCommentEvents` in `src/shared/ipc/file-comment-channels.ts`; payloads are the strict schemas in `src/shared/ipc/file-comment-schema.ts`, sharing the thread operations, the file view and the save answer with the HTML family through `src/shared/ipc/comment-common-schema.ts`. The preload bridge is `window.api.fileComments` (`src/preload/fileCommentsBridge.ts`, main-window preload only), and in the renderer only `services/comments/fileCommentGateway.ts` may touch it (ESLint rule; the gateway never throws – a failed call reads `{ ok: false, code: UNKNOWN_ERROR }`).

- **Order in every handler**: `isTrustedSender` before the payload is read, then the strict schema, then the sender's own window, then – for a request that names a file – `resolveConfinedPath` in project mode (the file must exist). Every answer is re-validated before it goes back; no handler throws. Every refusal is `{ ok: false, code, reason? }`, `reason` from the closed `CommentRefusalReasonSchema` list (C-19).
- **Open in the sender's window**: main keeps no record of editor tabs, so `file-comment:list` is what registers one – it binds `(window, panelId)` to the confined real path and the file's kind and mints that panel's keys. `openDraft` and every save are refused (`COMMENT_KEY_INVALID`, `not-open`) unless that record exists in the **sender's** window and, for a named path, resolves to the same real file. A record is replaced when the panel lists another file and freed when the panel closes (`file-comment:release`), the window closes or the project changes (at most 64 per window, least recently used out first).
- **Fixed kinds**: the family serves only the kinds in `fileCommentKinds` (`commentFileKinds.ts`; Markdown today) – never the HTML Preview's kind, never the `.txt` conformance kind – and the requested and the real name must map to the same kind (`kind-mismatch`).
- **Settings per kind** (`KIND_SETTINGS` in `comments/file-comments.ts`, read at call time): with a kind's comments off in Settings (`markdownPreview.comments.enabled`) `openDraft` and every save answer `COMMENT_PATH_REFUSED` with `reason: 'comments-off'`, and so does `list` – it parses nothing, watches nothing and drops that panel's earlier record and watch, as the HTML family's sealed box when its comments are off (owner decision, 2026-10-30); a kind without a row is off. A Markdown write job carries `breaks` from `editor.preserveLineBreaks`, so the render check renders as the preview does.
- **Unsaved edits**: a save into a file any window holds unsaved editor changes for is refused with `COMMENT_UNSAVED_SOURCE`, checked again under the write lock just before the rename; a file that changes during the save answers `COMMENT_WRITE_FAILED` with `reason: 'changed-during-save'`.
- **Logs** carry channels, schema issue codes, counts and path digests – never comment text, selected words, a name, an e-mail or a path.

| Channel | Purpose |
|---------|---------|
| `file-comment:list` | The comments of one file (`{ panelId, filePath }`), read from disk and parsed in the comment parse worker by the file's kind. Answers `{ ok: true, file, placements }` – `file` is the same file view as `preview:commentList`'s, `placements` puts each thread on the page as `{ threadKey, line, tag, sel? }`, `sel` being the words a selection comment is about, for the underline – and starts watching the file for this panel (at most 64 watched files; past that the list still answers, unwatched) |
| `file-comment:openDraft` | A single-use draft token for a new comment on the listed file (`{ panelId, filePath, target? }`), bound to the sender's window, the panel and the file (C17) and living 10 minutes. The token carries no target – the pick travels with the save – so an open new-comment window keeps its draft alive by minting a fresh one every 4 minutes (sent without `target`), never past a day from the pick (`hostWindow.ts`, C-14.2). `target`, when sent (the pick the window opens on, under the save's own caps), is checked against main's own parse of the file in the comment parse worker: a pick inside a generated START/END region (024-FR-023) answers `refused: 'generated-region'` next to the token, so the window opens with the refusal and Save blocked (W-08) and the renderer never parses the file (architecture note § 8 C19). Answers `{ ok: true, draftToken, refused? }` |
| `file-comment:save` | The one write path: `add` (`{ panelId, filePath, draftToken, target, sel?, text, view }` – `target` is the picked element's lines, tag, ordinal and optional quote, id, path and `baseHash`; `sel` the selected words with their context), and the thread operations shared with `preview:commentSave` (keys and `rawHash` only, no path). Main re-reads, plans with the file's kind, writes atomically through the shared `CommentWriter` and verifies. Answers `{ ok: true, threadKey, wordsDropped? }` or a refusal; `COMMENT_RENDER_CHANGED` when every place the kind offers would change how the file looks; `COMMENT_SAVE_PENDING` when the write outlived its 15 s time box and is still running – however it ends, main sends `file-comment:saveSettled` |
| `file-comment:bulk` | The HTML family's `preview:commentBulk`, same strict request and answer, on the panel's own file: keys are per panel, so another window's or panel's key is `COMMENT_KEY_INVALID` and writes nothing. Refused with comments off for the kind |
| `file-comment:bulkSettled` | The same event for `file-comment:bulk` |
| `file-comment:gitName` | No payload (a payload is refused): the name git knows for the open project, as a suggestion for the identity step of either preview (P-F33). Sender-gated; main runs `git config --get user.name` in the hardened spawn (`hardenedGit.ts`) and holds the value to the identity form's rules. Answers `{ ok: true, name? }`, stores nothing, and never logs the name |
| `file-comment:release` | The panel closed (`{ panelId }` – no path, no window): main forgets that panel of the **sender's** window – its record, keys and drafts – and ends its share of the file watch, so closed tabs do not hold the 64-watch budget until the window closes. A list for the panel still confining its path when the release arrives records nothing. Sent from `useMarkdownComments`' unmount cleanup. Answers `{ ok: true, released }` (`false` when main held no record) |
| `file-comment:changed` | Event: a listed file changed on disk – `{ panelId, filePath, stamp }`, `stamp` rising per send. Goes only to the window whose panel listed the file; the renderer lists again. Not sent to the panel whose own comment write caused the change – the file is hashed again and matched to the write's hash, once (`fileCommentEchoes.ts`); every other panel on the file is still told, and a different hash or a failed read always sends |
| `file-comment:saveSettled` | Event: a save answered `COMMENT_SAVE_PENDING` ended (state table W-10) – `{ panelId, op, draftToken \| threadKey \| blockKey, ok, code?, reason? }`, the HTML family's `preview:commentSaveSettled` plus main's finer `reason`. Goes only to the window that sent the save |

### Markdown preview images (`markdown-image-handlers.ts`, constants in `markdown-image-channels.ts`) (#71)

| Channel | Purpose |
|---------|---------|
| `markdown-image:read` | Read an image a Markdown document references. Request `{ filePath, knownVersion? }` (strict). Sender-gated with `isTrustedSender` before the payload is read, then confined to the open project: a path not lexically inside the root is refused before the file system is asked (`lexicalPrecheck`; on Windows a local drive-letter path whose 8.3 short-name segments spell the project folder is first expanded with `realpath` on a drive the project lives on – never a UNC or device path), then `project` mode with links resolved, must be an existing file. PNG / JPEG / GIF / WebP / SVG only – the requested and the canonical path must both carry one of those extensions. The file is opened once (non-blocking, last segment not followed, on POSIX), must be a regular file by `fstat` of that handle, and at most `MARKDOWN_IMAGE_MAX_BYTES` (16 MB) + 1 bytes are read. Answers `ok` (`data:` URL + version), `unchanged`, or `refused` with a reason (`outside-project`, `not-found`, `unsupported-type`, `too-large`, `unreadable`); never rejects for a refusal and never names a path. Refusals log at debug (`refusalLogLevel`) |

### Open in default browser (`browser-handlers.ts`, constants in `browser-channels.ts`) (#124)

| Channel | Purpose |
|---------|---------|
| `browser:openFile` | Open one `.html` / `.htm` project file in the default browser. Its own domain on purpose: not `shell:openExternal` (whose allow-list must stay web-only) and not `preview:` (the project tree uses it too, even with HTML execution off). `isTrustedSender` runs before the payload is read; the request is `{ filePath }` (strict, at most `MAX_BROWSER_OPEN_PATH_LENGTH` = 4096) – a file path, never an address. `BrowserLaunchService` then runs the project and real-path checks (see [security.md § HTML preview](security.md#html-preview)) and launches the real path it checked. Answers `{ success: true, usedFallback }` (`true` when no default browser was found and the file went to the system's `.html` app) or `{ success: false, errorCode, error }` with one of the six `OPEN_IN_BROWSER_*` codes and its `ERROR_MESSAGES` text; no raw error crosses IPC |

### Built-in browser (`browser-tab-handlers.ts`, `browserTab/*-handlers.ts`, constants in `browser-tab-channels.ts`) (spec 025)

Prefix `browser-tab:` (the older `browser:` domain above is "Open in default browser" and unrelated). Every request goes through `registry.ts` (identity, top-level frame, renderer URL and the window kind's channel allow-list), is checked again with `isTrustedSender`, parses its payload with a strict zod schema, and resolves the window from the sender, never from the payload. A tab belongs to the window that created it: a request naming another window's tab is refused, and events go only to the owning window. Page views have no preload and reach none of these channels. `invoke` unless marked *send*; a refusal is an `{ error }` or `ok: false` answer, never a throw. Payload shapes: `browser-tab-schema.ts` and the split-out `browser-tab-chrome-schema.ts`, `browser-tab-page-schema.ts`, `browser-tab-pick-schema.ts`, `browser-tab-popup-schema.ts` and `browser-tab-site-schema.ts`.

| Channel | Purpose |
|---------|---------|
| `browser-tab:create` | Create the main-side tab for a browser panel (`{ panelId, ticket? }`; `ticket` names the panel's attached `<webview>` guest, engine plan A3); answers `{ tabId }` or `{ error }` (`browser-tab-handlers.ts`) |
| `browser-tab:claimFocus` | `{}` (engine plan A4, `<webview>` tabs only): focus moved from a page to one of Erfana's own controls; the sender's window's `<webview>` pages get no keys until a real click in one (also one the engine gives to the window's page element, #721), Erfana focusing one, or a Tab into one (`input/keyGuard.ts`). Sender-gated, main-kind window only; nothing on a window without `<webview>` pages (`browser-tab-handlers.ts`) |
| `browser-tab:prepareWebview` | Step 1 of a `<webview>` tab (engine plan A3): opens the profile and answers `{ ticket }` for the page host element's `src`, or `{ error }` (`browser-tab-handlers.ts`) |
| `browser-tab:close` | Close a tab; `byUser: false` when the editor tab is already gone, so no leave-page prompt (S-31) |
| `browser-tab:navigate` | Load `{ input, source }` from the address bar, history or a user-clicked link; main re-runs the address classifier and answers `{ ok }` or `{ refused }` with the 025-FR-005 rule (`scheme`, `network-path`, `app-entry`, `local-file`) |
| `browser-tab:openLocalFile` | **Open in browser tab** for a project file (025-FR-010), served from its folder's loopback server (ADR 0012) |
| `browser-tab:history` | Back, Forward, Reload or Stop |
| `browser-tab:bounds` | *send* – the page area's rectangle and visibility; main drops a `seq` at or below the last applied and answers an `ack` push with `boundsApplied` |
| `browser-tab:focusPage` | Move keyboard focus into the page |
| `browser-tab:focusOrigin` | Where focus came from as it enters the page, for the first-click rule (ADR 0011 decision 16) |
| `browser-tab:toolbarFocus` | *send* – whether the tab's toolbar holds focus, for `appWindowBrowserKeys` |
| `browser-tab:elementFocus` | *send* – `{ tabId, focused }` (`<webview>` engine only): whether the tab's page element has the window's focus. Main takes page focus from it (`BrowserTabInput.reportElementFocus`), because the guest's own `webContents` reports focus even while a toolbar button has it; ignored for a native view. Sender-gated, own tab only |
| `browser-tab:find` | Find in page (`text`, direction, next) (`browserTab/page-handlers.ts`) |
| `browser-tab:stopFind` | End find in page |
| `browser-tab:zoom` | Zoom in, out or reset; stored per site in the signed `zoom.json` |
| `browser-tab:widthPreset` | Phone, tablet or full width (025-FR-012) |
| `browser-tab:devTools` | Open DevTools for the tab, optionally inspecting a point |
| `browser-tab:openExternal` | **Open in system browser** for the current address or a context-menu link; `http` and `https` only, re-checked on the `openExternalSafe` path (025-FR-057) |
| `browser-tab:pickMode` | Turn pick mode on or off (025-FR-025) (`browserTab/pick-handlers.ts`) |
| `browser-tab:closePick` | End the pick for a reason; `sent` ends pick mode, unfreezes the page and releases the capture (025-FR-032) |
| `browser-tab:pickSurface` | The held capture moved from the Select menu to the prompt dialog (one way, #509) |
| `browser-tab:still` | The page as a still image (raw BGRA, capped) for an Erfana surface over the page area (ADR 0011) |
| `browser-tab:writeCapture` | Write the capture's context file and screenshot after the target-terminal guard (025-FR-033, 025-FR-061), which refuses only a bare shell or no terminal (#530); strict `{ tabId, captureId, terminalId }` – the old `sendAnyway` field is refused |
| `browser-tab:discardCaptureFiles` | Delete a capture's files that were written but not sent |
| `browser-tab:addComment` | **Add comment** on the held capture's element of a project HTML page (#530 slice 13, `browserTab/comment-handlers.ts`, `browser-tab-comment-schema.ts`): strict `{ tabId, captureId, text, sel? }` – never a path. Sender-gated and owner-checked; the capture must be the tab's held one. Main takes the file from the capture's record (decided at the confirm: a `file:` address with no host, via the loopback server table, real path inside the project, top document only), refuses when the tab's committed address changed or it navigated since the menu opened, confines the file again, and writes through `CommentWriter`. Answers `CommentSaveResultSchema`. The capture summary's `comment` (absent, `unavailable`, or `enabled` with the context box's file, line and draft key) drives the menu item |
| `browser-tab:targetStatus` | What runs in front in a terminal: `agent`, `shell`, `wrapper` or `unknown`, read main-side, for display only. The request is strict `{ terminalId }`; a send never asks for it (main reads the foreground again inside `terminal:sendPrompt`) |
| `browser-tab:answerStrip` | Answer a strip row (permission, sign-in box, page dialog, several downloads, …) with optional fields (`browser-tab-handlers.ts`). `suppressDialogs` stops a page's later message boxes |
| `browser-tab:showDownload` | **Show in folder** for a finished download, by the notice's `downloadId`; valid only from the window the notice went to – the path never crosses IPC (025-FR-020) |
| `browser-tab:contextAction` | Run an item of the page's right-click menu by `menuId` (025-FR-057) (`browserTab/popup-handlers.ts`) |
| `browser-tab:certificate` | **Proceed anyway** or **Back to safety** on the certificate page, by `decisionId`; main enforces the 500 ms input guard too (025-FR-021) |
| `browser-tab:clearData` | **Clear browsing data** for the sender's project, by category; answers the kinds that failed or timed out (025-FR-023) (`browserTab/page-handlers.ts`) |
| `browser-tab:forget` | **Forget this project's browser data**: delete `.erfana/browser/` and the project's Chromium data under `<sessionData>/browser-profiles/<name>/` (all but `project.json`); `pending` on Windows until the next start |
| `browser-tab:suggest` | Address-bar suggestions from the project's history for a prefix (025-FR-063) |
| `browser-tab:pageClipboard` | No payload: whether a browser page wrote the text now on the clipboard, for the terminal's paste guard; the text never crosses IPC (025-FR-009, S-17) |
| `browser-tab:selectLabel` | *send* – Select mode's violet label words over the tab's page (`{ tabId, text }`, `text` 1–300 characters or `null` for none), drawn by main in a mouse-transparent child window top centre over the page area where the menu layer can place one (#530 slice 12, `browserTab/label-handlers.ts`, `SelectLabelRequestSchema`) |

Requests from a popup window's own strip renderer (window kind `browserPopup`, which may use only these three; the popup is identified by its sender, `browserTab/popup-handlers.ts`):

| Channel | Purpose |
|---------|---------|
| `browser-tab:popupStrip` | The popup's committed address and origin for its read-only strip |
| `browser-tab:popupAnswer` | Answer a row in the popup's strip |
| `browser-tab:popupClose` | Close the popup |

Events (main → renderer), to the owning window only:

| Channel | Purpose |
|---------|---------|
| `browser-tab:state` | What the toolbar and editor tab show: address, title, icon (only on change), loading, history, certificate and load-error pages |
| `browser-tab:focus` | Whether the page holds keyboard focus |
| `browser-tab:forwardedKey` | A key main handled from page focus, handed over as a named action (ADR 0011 decision 14) |
| `browser-tab:pick` | Pick-mode changes, the highlighted element and a confirmed capture with its still image |
| `browser-tab:strip` | Add, update or remove a strip row; text composed by main from fixed strings and formatted origins |
| `browser-tab:tabAdded` | A tab the page opened, created main-side under the `page` source (§ 3.4) |
| `browser-tab:contextMenu` | Open the page's right-click menu with its items and link origin |
| `browser-tab:notice` | A notice: `downloadDone` (toast with **Show in folder**) and `downloadFailed` (error toast), `localAddressSeen` (the empty tab's local addresses), `pageChanged`, `error`; download notices still come after their tab closed, with `tabId: null` |
| `browser-tab:boundsApplied` | Main's answer to a `bounds` push sent with `ack`: the `seq` and whether the page is shown (native-view guard) |
| `browser-tab:focusElement` | `{ tabId }` (`<webview>` engine only): main moved focus into the page itself (Select mode starting, a page click main took), so the page element must take the window's focus; applied by `pageHostLayer.focus`, nothing for a hidden page |
| `browser-tab:fit` | `{ tabId, page }` (engine plan A5, `<webview>` engine only): where the tab's page element goes inside its clip in CSS px – the device preset fitted and centred, or the width-only fit – or `null` to fill the clip. Sent by `WebviewSurface` only when it changes; applied by `pageHostLayer.fit` |
| `browser-tab:findResult` | Active match and total for find in page |
| `browser-tab:tabClosed` | A tab main held is gone (user, page, Forget or teardown) |
| `browser-tab:newTabCommand` | The app menu's **New browser tab**, to the focused main window only |
| `browser-tab:popupChanged` | To a popup's own host renderer: its committed address changed, so the strip re-reads it |

### Menu layer (`menu-layer-handlers.ts`, constants in `menu-layer-channels.ts`) (#530 slice 12, design D14)

Since the switch to Erfana's own engine (2026-12-24) a tab the user opens is a `<webview>` inside the window, so its menus, toasts and find bar are ordinary DOM on every OS and the layer is not used there. The layer serves the pages that are still native views: a tab a page opened, a popup window's page and the HTML preview.

Erfana's menus, dropdowns and toasts drawn over a live native page view: each main window holds three transparent layer views (`menu`, `toast` and, interim while the page is a native view, `find`) above its page views, attached hidden from window creation (`src/main/services/menuLayer/`). Every request goes through `registry.ts`, is checked again with `isTrustedSender`, is taken only from a `main`-kind window, and parses its payload with a strict zod schema (`menu-layer-schema.ts`); a refusal is dropped, never thrown. A model carries data only – labels, flags, registry icon names – never markup or an action: the actions stay in the window, and the layer reports an item's index. Off on Windows (and anywhere with `ERFANA_MENU_LAYER=0`): `status` answers all `false` and every surface takes the DOM path over the page's still picture.

| Channel | Purpose |
|---------|---------|
| `menu-layer:open` | *send* – open a menu in the layer: `{ surfaceId, menu, anchor, viewport }`. Two-phase: main sends the model to the hidden view, the view reports its size for the model's `revision`, main places it with the shared `placeMenu` and shows and focuses it; no size in 400 ms is a `dismissed` `failed` |
| `menu-layer:update` | *send* – the open menu's items rebuilt, as the next `revision`; a stale revision's report or choice is dropped |
| `menu-layer:close` | *send* – close the menu `surfaceId` (the window closed it) |
| `menu-layer:toasts` | *send* – the toast stack's model and its bottom-left corner in the window, or `{ model: null }` to hide it |
| `menu-layer:find` | *send* – **native page views only** (#530 UAT U11/U14): the find bar's model to draw over the page, `{ model, placement, viewport }` with the bar's top-right corner, or `{ model: null }` to hide it (`FindRequestSchema`). Drawn by `FindLayer` (`services/menuLayer/FindLayer.ts`) in a third layer view as a pointer-only copy: the field and the keys stay in the main window's own bar, and a press that focuses the view hands focus straight back. Two-phase like `open`; the view's 500 ms pointer guard (`POINTER_GUARD_MS`, `layerView.ts`) is armed on show. No size in time, or a view that is not ready, is a `find` `failed` event, and the window draws its own bar in a band above the page |
| `menu-layer:status` | Which surfaces can draw now: `{ menu, toast, label }` |

Events (main → the owning window), on `menu-layer:event`: `status`, `shown`, `chosen` (after main has focused the main window, so the item's action runs with the window holding the keys), `dismissed` (`escape`, `tab`, `outside`, `blur`, `replaced`, `failed`), `toastAction`, `toastClosed`, `find` (`shown` or `failed`) and `findAction` (a press on the copy: `field`, `case`, `word`, `previous`, `next` or `close`).

### Project lock (`project-lock-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `project-lock:acquire` | Acquire lock for project path |
| `project-lock:release` | Release lock for project path |
| `project-lock:check` | Check lock status for project path |
| `project-lock:requestFocus` | Request focus from lock holder |
| `project-lock:cleanup` | Cleanup stale locks |
| `project-lock:focused` | Event (main → renderer): another Erfana instance asked, via `project-lock:requestFocus`, for the window holding this project to come to the front; sent after main has focused it, with `{ projectPath, requesterPid }`. Broadcast by `ProjectLockService`, not handler-registered |

### App and OS integration (`system-handlers.ts`, `shell-handlers.ts`, `quit-handlers.ts`)

| Channel | Purpose |
|---------|---------|
| `system:openScreenRecordingSettings` | Payload-free. Opens the macOS Screen Recording privacy pane via `shell.openExternal` on a fixed constant URL; no-ops off `darwin`. Sender-gated by `isTrustedSender` |
| `system:relaunchApp` | Payload-free. Notes the restart and calls `app.quit()`; `app.relaunch()` runs in `before-quit` when the shutdown starts, and a cancelled quit forgets it (`utils/relaunchRequest.ts`) – needed because macOS applies a fresh Screen Recording grant only to a newly-launched process. **Not** platform-gated; `app.quit()` (not `app.exit()`) so `before-quit` releases the project lock, watchers and PTYs. Sender-gated by `isTrustedSender` |
| `shell:openExternal` | Open an external URL in the default browser |
| `quit:requested` | Event: main asks the renderer to confirm a quit (`{ reason: 'close' }`), sent from `src/main/quitQuestion.ts`, only to a page that said it listens |
| `quit:confirmResponse` | `ipcMain.on` – renderer answers the quit prompt with `{ proceed }`. An answer when no question is open is ignored |
| `quit:listening` | `ipcMain.on` – `useQuitHandler` says with `{ listening }` when it starts and stops to hear `quit:requested`. Main also takes a new document or a dead renderer as `false`. While nobody listens (the recovery screen, start-up), a close and a quit go on without a question; when listening ends under an open question, that quit and its restart are cancelled. An invalid payload changes nothing |
| `app-menu:editCommand` | Event: **Edit > Undo**, **Redo** or **Select All** was picked in the menu, not by its key (`{ command: 'undo' \| 'redo' \| 'selectAll', runEngineCommand }`), sent from `src/main/menuEditItems.ts` to the focused main window only. The window runs it in the source editor that has the focus. `runEngineCommand` is `true` when main could not run the engine's own command (Windows and Linux with a browser tab open), so the window runs that too |

## Clipboard Channels – async invoke + sender validation (#203)

The central text-clipboard service (#203) deliberately uses **async `ipcMain.handle`/`ipcRenderer.invoke`** rather than a synchronous `sendSync` bridge: `sendSync` blocks the renderer, and Monaco's paste override can simply `await` the async read. Channels backed by Electron's **main-process `clipboard` module** — the renderer is sandboxed, so neither `navigator.clipboard` nor the `clipboard` module is reachable in preload, and every read/write must cross IPC.

Both handlers (`src/main/ipc/clipboard-handlers.ts`) apply the standard security rules plus a **sender-frame check**: each request must originate from the app's own top-level frame (the electron-vite dev origin, or the bundled `file://` index). Sub-frames and other origins get the safe value (`''`/`false`) and a logged warning. `writeText` is additionally Zod-validated (`ClipboardWriteTextSchema = z.string().max(CLIPBOARD_MAX_TEXT_LENGTH)`, 5 MB) — oversize or non-string payloads return `false`. Renderer consumers go through the `textClipboard` singleton, never `window.api.clipboard` directly.

## `logging:log` – one channel, two preloads (#60)

No new channel was added for the screenshot-overlay window's log trail. `logging:log` is simply now the **only** channel with two distinct preload scripts as senders:

| Sender | Preload | Exposed as |
|--------|---------|------------|
| Editor window | `src/preload/index.ts` | `window.api.logging.log(entry)` |
| Area-select overlay window | `src/preload/screenshotOverlay.ts` | `window.overlayApi.log(entry)` |

The contrast with the overlay's *other* channels is deliberate. `screenshot:areaSelected` / `screenshot:areaCancelled` are frame-scoped (attached per capture to that overlay's `webContents.mainFrame.ipc`, never global `ipcMain`) and carry the round's freshly minted UUID token, because they are **commands** — a forged payload steals or cancels a capture. The log forward is **not** tokenised: its payload is a log record, not a command, it is one-way and fire-and-forget, and the worst a forged entry achieves is a junk line in a file that already accepts renderer-authored text. Main re-validates both senders identically with `LogEntrySchema` (`src/main/ipc/logging-handlers.ts`) before anything reaches `LoggingService`; an invalid entry is dropped.

Renderer-side, `resolveLogSink()` (`src/renderer/src/utils/logger.ts`) resolves `api` → `overlayApi` → `console.error` on every call and never caches, so a window that logs before its bridge attaches is not silenced for the rest of its life. See [Logging § Architecture](./logging.md#architecture).

## Event-Based IPC Pattern

Use event-based IPC for watchers and terminal events (e.g., `terminal:data`, `directory-watch:changed`).

See: [Architecture](./architecture.md) | [Security](./security.md) | [File Watching](./file-watching/README.md)

## Shared Schemas (Type Safety)

To keep IPC payloads consistent across processes, shared zod schemas live at `src/shared/ipc/schema.ts`.

- `ProjectChangedSchema` — payload for `project:changed` events
  - Shape: `{ oldPath: string | null; newPath: string | null; generation: number }`, where `generation` is the project session's counter after the change
  - Used in main when broadcasting, and in preload typings for `onProjectChanged`
- `ProjectSessionInfoSchema` – the `file:getSession` answer, `{ root: string; generation: number }` (or `null` when no project is open)
- Error-code marker – `src/shared/errorCodeMarker.ts`. A thrown error reaches the renderer as a plain `Error` with only its message, so main appends the `ErrorCode` (`… [PATH_SYSTEM_DIR]`, `withErrorCodeMarker`) and the renderer reads it back with `errorCodeInMessage` (`src/shared/errors.ts`). Used by the project-open handlers today; see [Error codes](./error-codes.md#how-codes-cross-ipc)
- Terminal event schemas — `TerminalDataSchema`, `TerminalExitSchema`, `TerminalErrorSchema`; the `TerminalBridge` contract (`terminal-schema.ts`) and channel constants (`terminal-channels.ts`)
- File bridge — the `FileBridge` contract and `FileNode` / `FileStats` (`src/shared/ipc/file-schema.ts`), channel constants in `src/shared/ipc/file-channels.ts` (`FILE_CHANNELS`, `FILE_EVENTS`). The preload implements both bridges in `src/preload/fileBridge.ts` and `terminalBridge.ts`; the renderer reaches them through `services/fileGateway.ts` and `terminalGateway.ts`
- Transcription schemas — `TranscriptionImportRequestSchema`, `TranscriptionProgress`, `TranscriptionImportResult`, `TranscriptionSettingsSchema` (see `src/shared/ipc/transcription-schema.ts`)
- Document import schemas — `DocumentImportRequestSchema`, `DocumentImportOptionsSchema`, `DocumentImportProgress`, `DocumentImportResult`, `DependencyReadyEvent` (see `src/shared/ipc/import-schema.ts`); channel constants in `src/shared/ipc/import-channels.ts`
- Markdown image schemas — `MarkdownImageReadRequestSchema`, the `ok` / `unchanged` / `refused` response, `MARKDOWN_IMAGE_EXTENSIONS`, `MAX_MARKDOWN_IMAGES_PER_DOCUMENT`, `MARKDOWN_IMAGE_MAX_BYTES`, `MARKDOWN_IMAGE_BYTE_BUDGET` and the `MarkdownImageBridge` contract (see `src/shared/ipc/markdown-image-schema.ts`); channel constant in `src/shared/ipc/markdown-image-channels.ts`; preload in `src/preload/markdownImageBridge.ts` (#71)
- Image read schemas — the contract behind `file:readImage` (#70): `ImageReadRequestSchema` plus the `unchanged`/`ok`-discriminated `ImageReadResponse`, which lets the renderer skip a re-encode when its cached `version` still matches (see `src/shared/ipc/file-image-schema.ts`)
- Image export schemas — `ImageExportRequestSchema` (`.strict()`, with the supported-extension allow-list expressed in the schema itself, so "unsupported format" needs no error code of its own) and the `success`-discriminated `ImageExportResponse`, whose failure branch **requires** both `errorCode` and `error`; plus the main-only harness render/result union (see `src/shared/ipc/image-export-schema.ts`); channel constants in `src/shared/ipc/image-export-channels.ts` (#73). The supported extensions and their MIME map are shared across the process boundary by `src/shared/ipc/image-formats.ts`, which both `main/services/file/imageRead.ts` and `renderer/src/utils/imageUtils.ts` import rather than re-declaring
- File schemas — `FileNodeSchema` (project-tree node, recursive) and `FileStatsSchema` (`file:getStats` result), with the inferred `FileNode` / `FileStats` types that preload, `FileService`, `IProjectTreeApi` and the context-menu types re-export (see `src/shared/ipc/file-schema.ts`); and the strict request objects of the `file:*` channels (`ReadDirectoryRequestSchema`, `PathRequestSchema`, `WriteFileRequestSchema`, …, with `payloadArgs()` wrapping one in the tuple `registerConfinedHandle` takes). The external-file requests and the batch move shape are in `src/shared/ipc/external-file-schema.ts`. The refusal codes a path check throws, and the reader that recovers a code from a rejected `invoke`, are in `src/shared/ipc/confinement.ts`; the renderer gateway turns them into a `FileGatewayError` with a `code`
- Clipboard schemas — `ClipboardWriteTextSchema`, `CLIPBOARD_MAX_TEXT_LENGTH`, and the `ClipboardBridge` contract shared by the preload bridge and renderer service (see `src/shared/ipc/clipboard-schema.ts`); channel constants in `src/shared/ipc/clipboard-channels.ts`
- Claude Code status schemas — the per-`terminalId` `ClaudeStatusSnapshot` contract consumed by `useClaudeStatusStore` and the register/nudge payloads (see `src/shared/ipc/claude-status-schema.ts`); channel constants in `src/shared/ipc/claude-status-channels.ts` (#216)
- HTML preview schemas — the open/close/find/export and host-approval payloads plus the push-event shapes (see `src/shared/ipc/preview-schema.ts`), the versioned per-project allowlist contract (`src/shared/ipc/preview-settings-schema.ts`), and the `htmlPreview.enabled` global switch (`src/shared/ipc/global-settings-schema.ts`); channel constants in `src/shared/ipc/preview-channels.ts` (#74). Since #124 the same-tab navigation and resize-hold shapes live in `src/shared/ipc/preview-navigation-schema.ts` and the bridge contract in `src/shared/ipc/preview-bridge-types.ts`, because `preview-schema.ts` is at its size cap
- Open in default browser schemas — the strict `{ filePath }` request and the `success`-discriminated response, whose failure branch carries one of the six `OPEN_IN_BROWSER_*` codes (see `src/shared/ipc/browser-schema.ts`); channel constant in `src/shared/ipc/browser-channels.ts` (#124)
- Built-in browser schemas — every `browser-tab:` request, answer and event (spec 025): `browser-tab-schema.ts`, with parts split out by size into `browser-tab-chrome-schema.ts` (tab closed, new-tab command, **Open in system browser** answer, popup change), `browser-tab-page-schema.ts` (load-error page, **Clear browsing data**, **Forget**, page clipboard), `browser-tab-pick-schema.ts` (pick answers, capture surface, still image), `browser-tab-popup-schema.ts` (popup strip) and `browser-tab-site-schema.ts` (certificate page, sign-in box); bridge contract in `browser-tab-bridge-types.ts` and `browser-popup-bridge-types.ts`; channel constants in `src/shared/ipc/browser-tab-channels.ts`
- System schemas – OS-integration actions with no payload, so there is nothing for Zod to validate and sender-frame gating is the sole guard. `system:openScreenRecordingSettings` opens the macOS Screen Recording privacy pane and is the **only** one of the two that is platform-gated (it no-ops off `darwin`). `system:relaunchApp` restarts the app on every platform; the macOS Screen Recording grant is merely the reason the flow exists, since macOS applies a fresh grant only to a newly-launched process. Channel constants in `src/shared/ipc/system-channels.ts`; both handlers are sender-gated main-side in `src/main/ipc/system-handlers.ts` via `isTrustedSender` (see [security.md § Sender-frame gating](./security.md#sender-frame-gating))

Recommended:
- Validate payloads in tests using these schemas (see contract tests under `src/preload/__tests__/`)
- Import types from the shared module rather than re-declaring shapes

## Multi-Window Notifications

For app-wide events (e.g., `project:changed`), broadcast to all BrowserWindow instances:

- Iterate `BrowserWindow.getAllWindows()`
- Send to each non-destroyed window's `webContents`
- Avoid assuming a single-window app

This ensures secondary windows remain in sync when project context changes.

## Race Guards (Version Tokens)

For long-running async operations during project switching (watcher shutdown, tree reload, terminal init), use a monotonic "switch token":

- Increment the token at the start of a switch
- Attach the token to async tasks
- Before applying results, compare against the latest token; ignore stale work

This pattern avoids stale updates from previous switches.

Applied in services:
- Project session: `ProjectSession.generation` (`src/main/services/session/ProjectSession.ts`) is the one app-wide counter. The renderer carries it on tree reads, writes and closes, and main refuses stale ones (see [Project generation](#path-checks-in-the-main-process))
- File watcher: src/main/services/FileWatcherService.ts (each subscription records the session generation; a stale one is refused before its answer, and a project switch ends older ones – #478)
- Directory watcher: src/main/services/DirectoryWatcherService.ts and its layers in src/main/services/watcher/ (`DirectoryWatcherEvents.ts`, `DirectoryWatcherCore.ts`; `switchVersion` guards queue/process/notify)

### Preview channels not in this index (sd-074b)

These preview channels are deliberately absent from the tables above:

- **`preview-page:linkActivated`** — page → main, registered with `webContents.ipc` on the preview's own WebContents (`previewViewLifecycle.ts`), never on the global `ipcMain`. Only that WebContents can reach it, so it needs no sender predicate; the handler additionally rejects sub-frame senders. WebContents-scoped rather than frame-scoped on purpose: a `WebFrameMain` is replaced when a navigated page replaces it, which would silently drop a `mainFrame.ipc` listener. Same shape of "invisible to the rest of the app" as the `image-export:harness-*` channels, though those are frame-scoped.
- **`preview-page:linkNote`** – page → main, on that same `webContents.ipc` with the same sub-frame gate (`previewViewLifecycle.ts`). The preload reports a click one task after it, so the page's later listeners can cancel it first; this channel carries the click's `seen` note, sent during the click, and a `cancelled` note sent in place of the report. Main (`previewNavigationHold.ts`) uses them only to hold the browser's `will-navigate` for that click until the report has claimed it, capped at 1 s.
- **`preview-page:cspViolation`** – page → main, another channel on that same `webContents.ipc` (`previewCspViolationBridge.ts`, mirroring the link bridge). The preview's send-only preload forwards the page's own `securitypolicyviolation` reports, which is the only way a host the CSP refused in the renderer – before the network filter could see it – can reach the permission band. It widens nothing: both gates stay as they are, only the report is added.
- **`preview-page:commentHello`, `preview-page:commentPick`, `preview-page:commentAnchors`** – page → main, HTML Preview comments' three signals, on that same `webContents.ipc` (`commentServiceEvents.ts`) – from every frame of the view, so each is checked against its sender frame (present, not detached, the frame's own committed file) before its strict schema, and rate-limited per frame (`commentPickHandler.ts`). A hello asks for the frame's state (and the frame list again); a pick (`kind`: `menu`, `open`, `icon`, plus the control picks `parent` – Alt+↑ out of a frame – and `exit` – Esc, and since spec 024 `context`: a right-click outside comment mode that the page did not cancel, OD-01, kept only with the mode off and only when main's own read of the cursor is over the view within 4 DIP of the reported point) asks main to open a menu, a window or a pin's threads, or to leave a level or the mode; a `menu`, `open` or `context` pick on a text selection carries `sel` (the words with their context, cut to 200 code points, plus `long` or `crossed` when cut), and a stacked pin's `icon` pick names the merged pins' keys in `stack` (at most 20) – page text that main checks against its own parse, never trusts; a `menu` pick may carry `label`, the element's kind and name (page text, bounded and printable, passed through to `preview:commentDraftOpened` and never spoken – #530), and a `step` pick says where the keyboard picker moved – `say` plus, for `showing`, the element's token and `added` for a script-built element under it, never a label (main passes on its own description as `commentModeChanged` reason `picker`, 12 a second per view, dropped with the mode off); and an anchors report says which pins' elements are rendered (`visible`, `hidden`, each at most 500 keys) or that the overlay gave up (`overlay: 'unavailable'` with `reason` `document-replaced` or `overlay-removed`). Limits: picks 5 a second per view, hellos 5 and anchor reports 8 a second per frame, and 64 hellos and 128 anchor reports a second per view. None of them writes. **`preview-page:commentState`** is the reverse direction, main → one frame through `WebFrameMain.send`: the preload's only receive channel (mode, pin keys, tokens, counts – never a path, a comment's text or an author).
- **`menu-layer:layer-ready`, `menu-layer:layer-report`** – a menu-layer page → main, frame-scoped on that layer view's own `webContents.ipc` (`menuLayer/layerView.ts`), never on the global `ipcMain`, and accepted only from the view's top-level frame at the URL it booted on. A layer page is not in the app's window list (`appWebContents`) and has no `window.api`: its only bridge is `window.menuLayerApi` (`src/preload/menuLayer.ts`). The report is strict `LayerReportSchema` – a size for a revision, an item's index, Escape or Tab, a toast's action or close. **`menu-layer:layer-model`** is the reverse direction, main → the view: the one model it draws (`LayerModelMessageSchema`, parsed again in the page).
- **`preview:openFileRequested`** — main → renderer, and the only preview event that is **window-scoped** rather than broadcast. Every other preview event carries a `panelId` and is harmless to send everywhere; this one causes a tab to open, so broadcasting it would make every window open a tab for one window's link click. Since #124 its payload carries an optional `disposition` – `same-tab`, `new-tab` or `by-mode` (the tab's link-mode toggle decides); absent means `new-tab`, which is every link before #124.
