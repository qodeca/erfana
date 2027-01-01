---
paths:
  - "src/main/**"
  - "src/preload/**"
  - "src/shared/ipc/**"
---

# IPC and security

Channels: [docs/ipc-patterns.md](../../docs/ipc-patterns.md#current-ipc-channels). Payloads:
`src/shared/ipc/*-schema.ts`. Background and accepted risks: [docs/security.md](../../docs/security.md).

## Every channel

- Register it through `src/main/ipc/registry.ts`, never with `ipcMain` directly.
- Validate the payload with a schema in `src/shared/ipc/`. A sensitive channel (it writes files, reads keys
  or private data, or acts on the system) also checks its sender first (`src/main/ipc/senderValidation.ts`).
- Main resolves paths, process ids, shells and environments. It does not take them on trust from the renderer.
- Check a path with `src/main/ipc/confinement`, never by comparing text.
- A log line never holds a user's value, such as a file name. Use `redactUserInput(message, code)`
  (`src/main/utils/redactUserInput.ts`). The toast may show the full value.

## Rules the schemas do not show

- **Terminal creation.** `TerminalService.createTerminal` returns `{ terminalId, shellKind }` or
  `{ error }`, never `null`, and the handler passes `error` on unchanged. The request is strictly
  `{ cwd?, cols, rows }`; `cwd` goes through confinement. A terminal and its events belong to one window.
- **Prompt send** (`terminal:sendPrompt`) is the only way to write a prompt into a terminal. Main checks
  the sender and the owner, reads the foreground program before the paste and again before Enter, and
  refuses only a bare shell or a missing terminal (`services/terminal/promptGuard.ts`). The renderer never
  sends a prompt's Enter. Sending to a wrapper or unknown program is a risk the owner accepted.
- **Menu layer** (`menu-layer:*`) draws menus, toasts and the find bar above a native page. Requests come
  only from a `main`-kind window. A model is data only: labels, flags and icon names. Actions stay in the
  window. Its channels live on the layer's own `webContents.ipc`. Page views join a window only through
  `WindowViewStack`. It is off on Windows and with `ERFANA_MENU_LAYER=0`; a still picture is the fallback
  ([ADR 0011](../../docs/adrs/0011-erfana-surfaces-over-the-page-and-main-process-key-routing.md)).
- **Clipboard** uses Electron's main-process `clipboard`, never `navigator.clipboard`, so the sandbox stays
  on. In the renderer, call `textClipboard`, not the bridge: it owns the retry and the error toast.
- **Files outside the project** (`file:useFromTerminal`): main asks once per window process, then allows
  exactly the opened file for that project session. A channel opts in with `outside: 'opened'`
  (`services/outsideFiles.ts`, [ADR 0015](../../docs/adrs/0015-files-outside-the-project-opened-from-the-terminal.md)).
- **Claude Code status**: the renderer registers a `terminalId` only. Main finds the process id.
- **Image export** (`image-export:run`): the renderer sends `{ filePath, target }` and never gets image
  bytes back. Main reads the file again, draws it in a hidden hardened window and writes the result. The
  `image-export:harness-*` channels belong to that window's frame only.
- **Message boxes of a page** (`alert`, `confirm`) show in a row above the page, or on a popup's own
  window, never as an app-modal box (`services/browser/dialogs/pageDialogQueue.ts`). The HTML preview shows
  none: its sandbox must not get `allow-modals`.
- **System actions** (`system:*`) carry no payload and check the sender. `system:relaunchApp` quits
  gracefully. `screenshot:getScreenPermission` is advice and never blocks a capture.

## Known gaps

`pdf:*` and `docx:*` rely only on the process-wide gate in `registry.ts`
([docs/technical-debt.md](../../docs/technical-debt.md), entry 32). Do not copy that pattern.
