# Terminal Panel

Integrated terminal emulator with xterm.js and node-pty for native shell access within Erfana.

## Overview

**Status**: ✅ FULLY IMPLEMENTED

The Terminal Panel provides a full-featured terminal emulator using:
- **xterm.js v6.0.0** - Modern terminal emulator for web
- **node-pty v1.1.0** (`^1.0.0` in `package.json`, 1.1.0 in the lock file) - Native pseudo-terminal (PTY) backend
- **WebGL rendering** - Hardware-accelerated rendering for performance

## Quick Access

- **Activity Bar**: Terminal icon in right sidebar (bottom)
- **Keyboard**: `Cmd/Ctrl+J` - Toggle terminal panel
- **Maximize**: ⛶ button in panel header / `Cmd/Ctrl+Shift+M` - Expand the terminal over the editor
- **Scroll to Bottom**: ⬇️ button in panel header - Jump to latest output
- **Scroll Lock**: 🔒 button in panel header - Lock scroll to always stay at bottom
- **Restart**: 🔄 button in panel header - Kill and restart terminal session (asks first while the terminal is busy – see [Restart confirmation](#restart-confirmation))

## Features

### Maximize Over Editor

A toggle maximizes the terminal to cover the editor/tabs area, leaving only the project panel and terminal visible (hide the project panel with `Cmd/Ctrl+B` for a full-screen terminal). Built for heavy terminal work on small screens.

**Behavior**:
- Trigger with `Cmd/Ctrl+Shift+M` or the maximize/restore button in the panel header
- From a closed terminal, the shortcut opens it and maximizes in one action
- Opening any file (project tree, terminal file links, dialogs, markdown links) auto-restores the editor
- Maximizing moves focus to the terminal; restoring returns focus to the editor
- Independent of the project panel — both your scenarios (project + terminal, terminal-only) fall out of `Cmd/Ctrl+B`
- Not persisted: every launch and project switch starts collapsed

**Implementation**:
- Store: `useActivityBarStore.terminalExpanded` (ephemeral; `toggleTerminalExpanded`, `setTerminalExpanded`)
- Layout: `AppDockLayout` hides the `center-editor` splitview panel and relaxes the terminal's max-size cap on a transition; pure decision helpers in `terminalExpand.ts` (unit-tested)
- Auto-collapse: editor dockview `onDidActivePanelChange` hook

**Files**:
- `src/renderer/src/components/DockLayout/AppDockLayout.tsx`
- `src/renderer/src/components/DockLayout/terminalExpand.ts`
- `src/renderer/src/stores/useActivityBarStore.ts`

### Claude Code context status bar

A thin status bar pinned to the bottom of a terminal panel — its height matches the Project sidebar footer (`var(--header-height)`) — visible **only** while Claude Code (`claude` CLI) is actively running in that panel; hidden otherwise. It shows the friendly model name (e.g. "Opus 5"), a 200k-vs-1M context-window badge, the context-used percentage (pinned to the right edge), and a green/orange/red `role="meter"` progress bar that fills the available width between the badge and the percentage; a native-title hover tooltip reveals exact token counts (e.g. "84k / 200k", with a trailing `(inferred)` when the 1M badge rests on the capability registry alone). Display-only, always on.

**Behavior**:
- Data is read **non-invasively** (read-only) from Claude Code's own transcript JSONL under `~/.claude/projects/<encoded-cwd>/*.jsonl` — Erfana never writes the user's Claude Code config
- The transcript folder is watched with **one non-recursive `fs.watch` per folder**, shared by every panel that needs it (`claudeStatus/ClaudeTranscriptWatcher.ts`, v0.22.0). Before, chokidar watched each transcript on its own, so on macOS a long-lived project with hundreds of sessions held hundreds of file handles. A folder that does not exist yet (Claude creates it after the terminal opened), or whose watch died, is tried again on the next refresh and after a back-off of 5 s doubling to 60 s; a watch that comes back reports one change. Events under `subagents/` and non-`.jsonl` names are ignored
- Per-panel detection inspects the panel's own PTY child-process tree for a `claude` process (macOS `ps`/`lsof`; Windows a single static `powershell.exe` `Get-CimInstance Win32_Process` snapshot, BFS over the tree; Linux `/proc`, with no program started) and uses that process's cwd to locate the transcript (Windows v1 falls back to the panel's spawn cwd rather than Claude's live cwd)
- Window size resolves through one shared model-id parser + exact-id capability registry (`claudeStatus/modelId.ts`, [#41](https://github.com/qodeca/erfana/issues/41); table verified 2026-11-03 against platform.claude.com + code.claude.com, [#383](https://github.com/qodeca/erfana/issues/383)): **1M** for `claude-opus-5-5` / `5` / `4-8` / `4-7`, `claude-sonnet-5-5` / `5`, `claude-haiku-5-5`, `claude-fable-5-1` / `5` and Mythos; **200k** for `claude-opus-4-6` and older Opus, `claude-sonnet-4-6` and older Sonnet, and Haiku 4.5. The two 4.6 rows are **plan-conditional defaults, not ceilings** — Opus 4.6 runs at 1M where the plan includes extended context (auto-granted on Max/Team/Enterprise) and Sonnet 4.6 runs at 1M with usage credits, which no plan includes by default, Max included. 200k is the metered default in both cases, and an entitled session self-corrects via R2 once observed usage crosses 200k
- Extrapolation for an unrecognised id is **per major generation, not family-wide** (design §7.2.1). `newestByMajor` is consulted first and, when the id's major is known, it *decides*: the id inherits **that major's** newest known window within `MAX_MINOR_LOOKAHEAD` (4) minor releases, and the family-wide value is never reached. So `claude-sonnet-4-7` reports **200k**, inheriting Sonnet 4.6, even though the family's newest known entry `claude-sonnet-5` is 1M. An id **newer than the family's newest listed model** (a higher major, or a higher minor in the newest major) inherits that model's window however far ahead it is, with no lookahead bound ([#383](https://github.com/qodeca/erfana/issues/383), `claudeStatus/familyHeuristic.ts`); the `MAX_MINOR_LOOKAHEAD` bound applies only to older majors, and every guessed window is marked `(inferred)`, 200k included. Unknown families and bare aliases (`opus`) get no opinion and default to 200k
- The window is **not** purely a property of the model id — plan and provider decide it too (Bedrock / Google Cloud / Foundry cap Opus at 200k). Sizing is therefore a **strict first-match chain, not a set of independent overrides** (`detectWindowDetail`, design §8): **R2** observed usage > 200k → **R0** explicit `/model …[1m]` → **R0'** explicit `/model <id>` with no marker (forces 200k, but only for a model the registry does not size at 1M – a 1M-only model such as Opus 5 has no 200k window to pick, so it falls to R1, #383) → **R1m** a `[1m]` marker on the id itself → **R1** the capability registry → **R3** a `settings.json` `[1m]` model → **R4** default 200k. R2 leads because a 200k window physically cannot hold 250k tokens. R1 precedes R3 deliberately: only a registry **1M** short-circuits, so a registry 200k falls through and a settings marker can still upgrade it
- The **environment rule is gone**. An earlier `R_ENV` forced 200k from a spawn-env signal; it was withdrawn because three of its four signals were unreachable by construction (`TerminalService.cleanEnvironment` strips `CLAUDE_CODE_*` from the merged spawn env), the survivor (`ANTHROPIC_BASE_URL`) is a routing fact rather than a capacity fact, and the rule outranked explicit user configuration. A narrowed, settings-based replacement is tracked as [#48](https://github.com/qodeca/erfana/issues/48)
- **Cloud-platform model ids** (v0.22.0, [#49](https://github.com/qodeca/erfana/issues/49)): before parsing, `normaliseProviderId` (`claudeStatus/modelId.ts`) reduces a Bedrock id (`us.anthropic.claude-opus-4-8`, with the `us`, `eu`, `apac`, `jp`, `au`, `global` or `us-gov` prefix), a Bedrock ARN (`arn:aws…:bedrock:…:inference-profile/…` or `…:foundation-model/…`) or a Google Cloud pinned snapshot (`claude-haiku-4-5@20251001`) to the bare Claude name, so it gets the same window size and friendly name, and a `/model` choice that uses one is honoured. A Bedrock ARN no longer shows the AWS account number in the model label
- Only the R1 answer and the default for an id the parser cannot read are **provisional**. An unrecognised id – including plain names outside the grammar such as `claude-3-7-sonnet-20250219`, or a bare alias such as `opus` – gets 200k marked `(inferred)` (v0.22.0, #49), and is logged once per id. The R1 answer: the tooltip marks it `(inferred)`, the meter's `aria-valuetext` appends the same marker after the token counts, it is recomputed on every refresh, and the sticky-window bit never latches it — only a corroborated 1M (R2 observed usage, R0 `/model …[1m]`, R1m a `[1m]` on the id, R3 `settings.json` `[1m]`) latches
- Colour bands track usage against the active window: a true green safe band (`--color-context-safe` #3fb950, distinct from the Qodeca-lime brand colour) below 30%, orange at 30–60%, red at ≥60% (on a 1M window that's 300k / 600k tokens; on 200k it's 60k / 120k)
- On any detection/parse failure the bar hides gracefully — no error, no stale data
- macOS, Windows and Linux are supported (Windows support was cut for 0.16.0, which was never tagged; it first reached users in v0.16.3 — pre-migration issue #217); on any other platform the process detector is a no-op and the bar never appears

See the full design in [`docs/designs/context-meter/216-claude-status-bar.md`](../designs/context-meter/216-claude-status-bar.md); model-id parsing and window sizing are superseded by [`docs/designs/context-meter/41-model-capability-registry.md`](../designs/context-meter/41-model-capability-registry.md). IPC: `claude-status:register` / `:unregister` / `:nudge` (invoke) and `claude-status:changed` (main → renderer push).

### Auto-Open on Project Load (v0.6.3)

Terminal panel automatically opens when a project loads, providing immediate shell access.

**Behavior**:
- Opens automatically when a project is opened – via the Project panel's open/change folder button or the Welcome tab's Recent Projects list. The File menu's **Open project** / **Change project** does the same (`src/main/menuProjectItems.ts`)
- Tracks user intent: if user closes terminal, it stays closed until next project load
- Ephemeral state (`terminalUserClosed`) resets on project change

**Implementation**:
- Hook: `useAutoOpenTerminal` integrates with `useProjectChangedEffect`
- Store: `useActivityBarStore.terminalUserClosed` tracks manual closes
- Reset: `resetTerminalUserClosed()` called on project change

**Files**:
- `src/renderer/src/hooks/useAutoOpenTerminal.ts`
- `src/renderer/src/stores/useActivityBarStore.ts`

### Clipboard Support (v0.4.7)

Full copy/paste operations with keyboard shortcuts and context menu.

**Keyboard Shortcuts**:
- **Smart Ctrl/Cmd+C**: Copies text when selected, sends SIGINT when no selection
- **Cmd+V** (macOS): Paste, handled natively by xterm.js
- **Ctrl+V** (Windows) and **Shift+Insert** (Windows, Linux): Paste, handled by the app (#463) – xterm would send `^V` to the shell and fire no paste event. On Linux Ctrl+V still sends `^V`, as in other Linux terminals
- **Ctrl+Shift+C / Ctrl+Shift+V**: Explicit copy/paste (all platforms)
- A handled chord acts once, on `keydown`, and calls `preventDefault()` so the browser does not paste a second time; its `keypress` / `keyup` are swallowed (`useTerminalClipboard.ts`). Chords with Alt (AltGr on Windows) always go to the shell

**Context Menu**:
- Right-click (or Shift+F10 / the Menu key, #90) opens context menu with Copy and Paste options
- Copy is disabled when no text is selected and the menu is not on a link
- Platform-specific shortcut display: the paste key that really works there – ⌘V on macOS, Ctrl+V on Windows, Ctrl+Shift+V on Linux (`terminalPasteShortcut`)

**Behavior**:
- Selection preserved after copy (VS Code behavior)
- No success toast on copy; a transport failure surfaces one debounced, persistent error toast via the shared `textClipboard` service (#203)
- Pure logic extraction pattern: `terminalClipboard.logic.ts` for testability

**Central clipboard service (#203)**: terminal copy/paste now reads and writes through the shared renderer `textClipboard` service (`src/renderer/src/services/textClipboard.ts` → main-process `clipboard` module over IPC), the single transport-error chokepoint for all text surfaces. The SIGINT-vs-copy decision table in `terminalClipboard.logic.ts` (#28/#122) is **unchanged** — only the underlying read/write transport moved. See [API Services § Clipboard service](../api-services.md#clipboard-service-203).

**Files**:
- `src/renderer/src/utils/terminalClipboard.logic.ts`
- `src/renderer/src/hooks/useTerminalClipboard.ts`
- `src/renderer/src/components/ContextMenu/TerminalContextMenu.tsx`
- `src/renderer/src/services/textClipboard.ts` (shared transport)

### Smart File Path Links (v0.5.0)

Clickable file path links in terminal output with intelligent path resolution.

**Base Features**:
- Detects absolute, relative, and project-relative paths
- Supports `@`-prefixed paths from CLI tools (e.g., `@src/main/index.ts`) – the `@` is stripped and the underlying path is opened; `@scope/package` references (e.g., `@types/node`) are preserved and not treated as file paths
- Supports line:column notation (`:42:10`, `(15,3)`) and `:line-line` range notation (e.g., `:22-24`) – a source code tab opens at the first line of the range
- Path validation with LRU cache (1000 entries, 30s TTL); one row asks at most 100 questions
- Click to open the file in the tab its type needs (`openFileInPanel`, #70): a Markdown path opens the Markdown preview at its top, an HTML page that can run opens the HTML preview, and an image path opens the image viewer – the line and column have no effect there. Every other text path opens in a source code tab at the given line/column. A source code tab that is already open comes to the front and stays where it is, so the terminal keeps the focus
- Multi-line link ranges – links span correctly across xterm-wrapped and CLI-wrapped lines

**Smart Resolution**:
- Falls back to filename search when exact path not found
- FilePickerDialog for disambiguation when multiple files match
- Keyboard navigation (Arrow Up/Down, Enter to select, Escape to cancel)

**Paths with Spaces Support** (VS Code-style fallback matchers):
- Detects paths with spaces on their own line
- Python error format: `File "/path/with spaces/file.py", line 42`
- Windows paths: `C:\Program Files\My App\app.exe`
- Bullet point lists: `- /path/to my/project/file.ts`
- Based on VS Code Issue #97941 and PR #43733

**Multi-line Path Detection** (two-phase joining):
- **Phase 1 – xterm wrapping**: Joins lines marked `isWrapped` by xterm.js when content exceeds `terminal.cols`
- **Phase 2 – CLI-wrap joining**: Detects CLI tool output split across buffer lines with explicit `\n` + indentation (e.g., `Write(path/fi` + `       le.md)`)
- Three CLI patterns: tool output (`Write(`, `Read(`, etc.), `Saved to`/`Wrote to`, `@`-prefixed paths
- Phase 2 replaces Phase 1 data when a CLI group is found (mutually exclusive – CLI-formatted lines are short)
- Position mapping via `joinedPosToBuffer()` converts joined text positions back to buffer coordinates
- **Table cells**: a path broken inside a cell is joined with the same cell of the next rows, when both rows have the same borders in the same columns and the file exists; the part in each row is a link to the whole path

**Architecture** (Pure Logic Extraction):
- `filePathLinks.logic.ts`: Path detection, fallback matchers for paths with spaces
- `cliWrapJoin.logic.ts`: CLI-wrap group detection (`findCliWrapGroup`, `joinedPosToBuffer`)
- `filenameIndex.ts`: Map-based O(1) filename lookup
- `pathScoring.ts`: Candidate ranking algorithm
- `smartPathResolver.logic.ts`: Resolution orchestration
- `useFilenameIndex.ts`: Lazy index management hook
- `FilePickerDialog.tsx`: Disambiguation UI component
- `tableCellJoin.logic.ts`: Paths broken inside a table cell
- `useTerminalFileLinks.ts`: Hook that registers the links with xterm
- `terminalRowLinks.ts`: Builds the links of one row from all detection phases
- `terminalRowText.ts`: Reads the text of a row
- `terminalPathDisk.ts`: Checks on the disk, with a cache
- `terminalLinkTarget.ts`: What a path leads to, and what a click does

**Files**:
- `src/renderer/src/utils/cliWrapJoin.logic.ts` – Pure logic (no React/xterm deps)
- `src/renderer/src/utils/cliWrapJoin.logic.test.ts` – 56 tests
- `src/renderer/src/utils/filePathLinks.logic.ts` – Path detection and fallback matchers
- `src/renderer/src/utils/smartPathResolver.logic.ts` – Resolution orchestration
- `src/renderer/src/utils/pathScoring.ts` – Candidate ranking
- `src/renderer/src/hooks/useTerminalFileLinks.ts` – Integration hook

### Drag-Drop File Path Insertion (v0.6.5)

Drag files or folders from project tree or Finder to insert shell-escaped paths into the terminal.

**Supported Sources**:
- **Internal drag** (project tree): Uses @dnd-kit with bounding rect detection
- **External drag** (Finder/file manager): Uses native document-level event listeners with capture phase

**Behavior**:
- Single file/folder: Inserts quoted path at cursor position
- Multiple items: Paths joined with newlines
- Folders: Inserts folder path (not contents)
- Visual feedback: Drop target indicator appears on terminal panel

**Path Escaping** (per terminal shell, `escapePathForShell(path, shellKind)`):
- The quoting follows the shell of the terminal the paths go to (`shellKind` from the `terminal:create` response): `posix` (macOS, Linux, Git Bash) wraps in single quotes with `'\''` for an inner `'`; `cmd` wraps in double quotes; `powershell` wraps in single quotes and doubles every single-quote character, including the typographic `‘ ’ ‚ ‛` (`quotePowerShellLiteral` in `src/shared/powershellQuote.ts`). Before v0.22.0 drops, tree drags and camera photos always used POSIX quoting
- With no active terminal yet, `platformDefaultShellKind()` picks `powershell` on Windows and `posix` elsewhere
- Null byte sanitization

**Example**:
```bash
# Single file drag
'/Users/demo/Projects/erfana/src/main/index.ts'

# Multiple files drag
'/Users/demo/file1.md'
'/Users/demo/file2.md'
```

**Architecture**:
- `useTerminalDragDrop.ts`: Hook combining @dnd-kit sensor and native event handling
- `shellPathEscape.ts`: Path escaping and formatting logic (`formatPathsForTerminal`)
- CSS class `.terminal-drop-active`: Visual drop indicator styling

**Files**:
- `src/renderer/src/components/Panels/TerminalPanel/hooks/useTerminalDragDrop.ts`
- `src/renderer/src/utils/shellPathEscape.ts`

**Related issues**:
- #85 - Terminal drag-drop file path insertion

### Screenshot Capture (v0.6.5 macOS, cross-platform via #164)

Capture screenshots directly from the terminal toolbar with file paths automatically pasted into the terminal. macOS uses the native `/usr/sbin/screencapture` binary; Windows uses Electron's `desktopCapturer` API + an in-app area-select overlay window. Linux uses the desktop's own screenshot portal under Wayland, and the Windows path under X11.

**Toolbar Buttons** (macOS, Windows and Linux; Linux X11 behaves as Windows does):
- **Capture Screen** (Camera icon): captures the chosen display immediately (or shows a picker when there is more than one display)
- **Capture Window** (AppWindow icon): macOS and Linux Wayland open the system's own picker; Windows opens an in-app thumbnail-grid `WindowPickerDialog`
- **Capture Area** (BoxSelect icon): macOS opens the OS crosshair, Linux Wayland the desktop's screenshot screen; Windows opens a transparent always-on-top `ScreenshotOverlayWindow` for drag-to-select

**Behavior**:
- Screenshots saved to OS temp directory as PNG (`erfana-screenshot-{timestamp}.png`), on Linux inside `erfana-<uid>` there, a folder only this user can open (`src/main/utils/privateTempDir.ts`)
- File path automatically pasted to the active terminal with shell-safe escaping
- Success/error toasts provide user feedback
- 30 s timeout for the macOS native selection, 60 s for the cross-platform overlay and the Linux screenshot portal (`SCREENSHOT.OVERLAY_TIMEOUT_MS`)
- Loading spinner during capture; window picker shows a "Looking for capturable windows…" state while sources resolve

**macOS Screen Recording permission (grant-and-relaunch flow)**:

When a macOS capture returns `SCREENSHOT_PERMISSION_DENIED`, the renderer shows `ScreenPermissionDialog` instead of a dead-end error toast. On every other platform the same error code still falls back to a toast.

- **Never gated by a pre-check.** The capture is always attempted first; the dialog appears only after the OS itself denies it. A stale permission read must never block a user who has actually been granted access – `status` from `screenshot:getScreenPermission` only tailors the wording.
- **Silent-denial reclassification (the case users actually hit).** On modern macOS a *denied* `/usr/sbin/screencapture` exits 0 and simply writes no file – indistinguishable from a user pressing Escape. `MacScreenshotCapturer` therefore re-classifies "process succeeded but produced no file" from `SCREENSHOT_CANCELLED` to `SCREENSHOT_PERMISSION_DENIED` when `systemPreferences.getMediaAccessStatus('screen')` reads `'denied'`. That reclassification is what opens this dialog – without it the denial would surface as a silent no-op.
- **Three buttons**, all backed by `system:*` IPC or the dialog itself: *Open Screen Recording settings* (`system:openScreenRecordingSettings`) opens the Screen Recording privacy pane, *Relaunch Erfana* (`system:relaunchApp`) restarts Erfana, and *Close* dismisses the dialog – macOS applies a fresh Screen Recording grant only to a newly-launched process, so a relaunch is genuinely required, not a convenience.
- Dismissable by Close, Escape, or backdrop click.

> A repeated "asks every time" prompt despite a granted permission is usually a stale TCC record on the machine, not an app bug. Reset it with `tccutil reset ScreenCapture com.erfana.app` and reboot.

**Architecture (strategy pattern, #164)**:
- `IScreenshotCapturer` interface in `src/main/services/screenshot/types.ts`
- `MacScreenshotCapturer` wraps the existing `screencapture` flow
- `PortalScreenshotCapturer` asks `xdg-desktop-portal` over D-Bus (`screenshot/portal/`), because Wayland lets no program read the screen by itself. The desktop saves the picture in the user's Pictures folder; Erfana copies it to its temp file and removes that one
- `DesktopCapturerScreenshotCapturer` uses `desktopCapturer.getSources()` + `nativeImage.toPNG()` for full-resolution captures, and `nativeImage.crop()` for area mode
- `AreaSelectOverlay.selectArea()` (in `ScreenshotOverlayWindow.ts`) spawns **one frameless transparent always-on-top `BrowserWindow` per attached display** (`screen.getAllDisplays()` → `createOverlayForDisplay`), each with its own 5 s `did-finish-load` watchdog so a slow first load on one display cannot block the round. Whichever overlay the user drags on first resolves the selection; the rest are destroyed synchronously. It then awaits the renderer's `screenshot:areaSelected` / `screenshot:areaCancelled` IPC and tears the round down. A per-instance `isActive` guard rejects overlapping calls, and a per-round 60 s timeout (`SCREENSHOT.OVERLAY_TIMEOUT_MS`) covers every overlay at once. Listeners are attached to each overlay's own `webContents.mainFrame.ipc` (not global `ipcMain`) and every payload must carry the round's per-capture UUID token, so cross-window messages are rejected.
- `ScreenshotService` is a thin dispatcher that takes its `IScreenshotCapturer` **by constructor injection**. Platform routing lives in the `pickCapturer(platform)` / `createScreenshotService(capturer?, platform?)` factory pair – that factory is the DI seam tests use to inject a stub instead of mocking `process.platform`
- `IScreenshotService.getScreenRecordingPermission()` returns the advisory macOS `ScreenRecordingPermission` (`granted` / `denied` / `not-determined` / `restricted` / `unknown`) read from `systemPreferences.getMediaAccessStatus('screen')`; it reports `'unknown'` off macOS and is never used to gate a capture
- Renderer state lives in `useScreenshotCapture` (was macOS-only; the boolean flag was renamed `isMacOS` → `isScreenshotSupported` to reflect the cross-platform reality)
- The overlay re-uses the main renderer bundle via a hash route (`#overlay/screenshot?displayId=…`); `main.tsx` mounts `ScreenshotOverlay` instead of `App` when the hash is present

**Files**:
- `src/main/services/ScreenshotService.ts` (dispatcher)
- `src/main/services/screenshot/MacScreenshotCapturer.ts`
- `src/main/services/screenshot/DesktopCapturerScreenshotCapturer.ts`
- `src/main/services/screenshot/PortalScreenshotCapturer.ts` + `portal/` (Linux Wayland)
- `src/main/services/screenshot/ScreenshotOverlayWindow.ts`
- `src/main/services/screenshot/sharedHelpers.ts`
- `src/main/services/screenshot/types.ts`
- `src/main/ipc/screenshot-handlers.ts` (now also `screenshot:enumerateWindows` and `screenshot:getScreenPermission`; every channel gated by `validateMainRendererSender`)
- `src/shared/ipc/screenshot-schema.ts` (adds `WindowSource`, `AreaSelection`, `windowId`, `ScreenRecordingPermissionSchema` / `ScreenRecordingPermission`)
- `src/shared/ipc/screenshot-channels.ts` (channel constants incl. `screenshot:getScreenPermission`, plus the overlay hash-route helpers)
- `src/renderer/src/components/Screenshot/ScreenshotOverlay.tsx` + `.css`
- `src/renderer/src/components/Dialog/WindowPickerDialog.tsx` + `.css`
- `src/renderer/src/components/Dialog/ScreenPermissionDialog.tsx` (macOS grant-and-relaunch flow)
- `src/shared/ipc/system-channels.ts` + `src/main/ipc/system-handlers.ts` (open-settings / relaunch, sender-gated)
- `src/renderer/src/components/Panels/TerminalPanel.tsx` (renamed gate, removed duplicated effect)
- `src/renderer/src/main.tsx` (hash-routed overlay mount)

**Related issues**:
- #86 - original macOS screenshot capture
- #164 - Windows Phase 3 screenshot parity

### Camera Photo Capture (v0.7.0)

Capture photos from connected cameras directly from the terminal toolbar.

**Toolbar Button**:
- **Camera** (Camera icon): Opens camera dialog with live preview

**Dialog Features**:
- Live camera preview with device selector (when multiple cameras available)
- "Mirror preview" checkbox below the preview – preview-only, remembered per camera, disabled until the preview is live
- Hot-plug support: detects camera connect/disconnect, debounced 300 ms. The listener is registered once for the life of the terminal panel rather than per dialog-open — it lives in `useCameraCapture`, and `TerminalPanel` renders `<CameraDialog>` unconditionally (visibility is driven by its `isOpen` prop), so the hook is never torn down and re-created by opening the dialog. As a result a camera plugged in while the dialog is closed is already known by the time it opens
- Fallback labels ("Camera 1", "Camera 2") when device labels unavailable
- Keyboard: Escape closes; Enter captures only while the Capture button itself has focus (Enter on Cancel cancels, as expected)
- Shutter animation on capture

**Behavior**:
- Photos saved to OS temp directory as JPEG, named from the **local** date/time: `erfana-camera-YYYY-MM-DD-HHMMSS.jpg` (e.g. `erfana-camera-2026-08-07-143052.jpg`), in the same folder as the screenshots
- File path automatically pasted to active terminal with proper quoting
- Success/error toasts provide user feedback
- 20MB size limit for photo data
- **Preview is un-mirrored by default; the saved file is never mirrored.** Every camera opens with a true preview, so what you see is what lands in the JPEG – which is what the document-scanning / OCR use case needs, since text in frame stays readable. A **Mirror preview (saved photo is never mirrored)** checkbox under the preview flips the preview horizontally for selfie-style framing; the choice is stored per camera (by `deviceId`) and survives restarts, and the saved JPEG stays un-mirrored either way. The checkbox is disabled while no preview is running. There is deliberately **no** automatic front/selfie-camera detection – macOS does not expose which way a camera faces
- **Preview shows the whole frame.** The preview is a 16:9 box that fits the entire captured frame inside it; it is no longer cropped to a 4:3 window, so the framing on screen matches the saved photo. Black letterbox bars appear when the camera's own aspect ratio differs – an accepted trade for showing everything that will be captured

**Use Cases**:
- Quick attachment of photos in chat/command workflows
- Document scanning and OCR workflows
- Visual context for bug reports

**Architecture**:
- `CameraService.ts`: Main process service for JPEG file saving
- `camera-handlers.ts`: IPC handlers for renderer communication
- `camera-schema.ts`: Zod schemas for IPC types
- `useCameraCapture.ts`: React hook for camera access and capture. The `devicechange` effect is deliberately registered **once**, with an empty dependency array, reading `refreshDevices` / `selectedDeviceId` / the stream through refs. Do not "fix" this by adding those to the dependency array to satisfy `react-hooks/exhaustive-deps`: the cleanup cancels the pending 300 ms debounce, so a re-render inside that window would silently drop a queued enumeration and never re-arm it, leaving a hot-plugged camera invisible. Covered by the regression test "should still enumerate when a re-render lands inside the debounce window"
- `useCameraMirrorPreference.ts` + `useCameraMirrorStore.ts`: per-camera mirror-preview preference, persisted to `localStorage` under `erfana-camera-mirror-state`; preview-only, never consulted by the capture path
- `CameraDialog.tsx`: Modal dialog with preview and controls

**Files**:
- `src/main/services/CameraService.ts`
- `src/main/ipc/camera-handlers.ts`
- `src/shared/ipc/camera-schema.ts`
- `src/renderer/src/hooks/useCameraCapture.ts`
- `src/renderer/src/hooks/useCameraMirrorPreference.ts`
- `src/renderer/src/stores/useCameraMirrorStore.ts`
- `src/renderer/src/components/Dialog/CameraDialog.tsx`
- `src/renderer/src/components/Panels/TerminalPanel.tsx` (toolbar button)

**Related issues**:
- #93 - Camera photo capture from terminal toolbar
- #42 - Un-mirrored preview by default, per-camera mirror toggle, full-frame preview

### Restart confirmation

Restart ends everything running in the terminal, so `getRestartRisk()` (`TerminalPanel/restartGuard.ts`, lens review [25]) asks first when any one of three signals says the terminal is busy:

| Signal | Source | Message |
|---|---|---|
| Claude Code is running | the Claude status store holds a snapshot for this terminal | "Claude Code is running in this terminal. …" |
| Used moments ago | the user (or the app, through `sendToTerminal`) gave it input and it was active within `TERMINAL.RECENT_ACTIVITY_WINDOW` – the same window the quit prompt uses | "This terminal was in use moments ago. …" |
| A program is running | `terminal:getActivity` reports a program other than the shell (node-pty `IPty.process` on macOS and Linux, [the process list](#the-running-program-on-windows) on Windows) | "A program is running in this terminal. …" |

The prompt is a danger `ConfirmDialog` ("Restart terminal?", Restart / Cancel) that opens with focus on Cancel. On Windows the third signal waits up to 3 s for the process list (`TerminalService.getActivityNow`, #382), and both restart buttons (terminal header, diagram view) show a waiting state meanwhile. A background program counts too, because a restart ends it. A failed lookup counts as "not busy", so a broken call never blocks a restart. A terminal with none of the three signals restarts straight away.

### The running program on Windows

Windows has no foreground process group, and node-pty reports the shell's own name for the life of the terminal. So the send guard and the restart check (`src/main/services/terminalForegroundRead.ts`) look for programs that the terminal's shell started, also through nested shells (`terminalProcessTree.ts`):

- **Process list.** Pid, parent pid, image name and start time of every process, from `listProcesses`, which Erfana's patch adds to the node-pty addon (`process/nativeProcessList.ts`, #698). PowerShell is used only when the addon lacks that function or its read fails. The Claude Code status detector stays on PowerShell, because it needs command lines. A child that is older than its parent, or whose start time this user may not read, is not counted: normally its parent has ended and Windows gave the pid to a new process (`cutReusedParents`).
- **Console process list, for Git Bash.** Git Bash starts a program from a short-lived copy of itself, so the program's Windows parent has already ended and the process list alone does not link it to the shell (#723). When such a shell runs in the terminal and the process list shows no program in it, Erfana also asks the console which processes share it: node-pty's `conpty_console_list` in a short-lived `utilityProcess` child (`process/consoleProcessList.ts`, `process/console-list.process.ts`), ended after 2 s at the latest. An agent can show several programs there, its own tools; the program last found alone then stays the one in front while it runs. Why it is built this way: [ADR 0016](../adrs/0016-windows-running-program-from-node-ptys-addon.md).

Both reads together take at most 3 s. When one fails:

| Failed read | Sending a prompt | Restart terminal |
|---|---|---|
| Process list | Sent: the foreground is unknown | Does not ask about a program |
| Console process list | Refused when the process list shows only the shell | Asks only when the process list shows a program |

Erfana cannot tell a program in front from a background job on Windows. What that means for a prompt is an owner-accepted risk: [Security § Prompts to the terminal](../security.md#prompts-to-the-terminal-530).

### Scroll Lock Toggle (v0.6.0)

Proactive scroll protection via a toggle button that locks terminal to always stay at bottom.

**Behavior**:
- Toggle button in terminal toolbar (also available in ChatBubble header)
- When ON: Blocks all scroll-up attempts (mouse wheel, PageUp/Home/ArrowUp, scrollbar drag)
- When OFF: Normal scroll behavior restored
- Default: OFF (user enables when needed)
- Ephemeral: State resets on app restart (not saved to settings)

**Icons**:
- 🔓 `LockKeyholeOpen` - Unlocked (scroll lock disabled)
- 🔒 `LockKeyhole` - Locked (scroll lock enabled, with accent color highlight)

**Implementation**:
Three complementary mechanisms ensure scroll lock works reliably:
1. **Wheel event handler**: Intercepts `WheelEvent`, blocks `deltaY < 0` (scroll up)
2. **Keyboard handler wrapper**: Blocks PageUp/Home/ArrowUp keys when locked
3. **Polling watcher**: 100ms interval detects scrollbar drag, snaps back to bottom

**Architecture** (Pure Logic Extraction):
- `useScrollLock.ts`: Hook encapsulating all three blocking mechanisms
- `useTerminalStore.scrollLocked`: Global boolean state (single terminal architecture)
- `TerminalPortalContext.TerminalControls`: `isScrollLocked()`, `toggleScrollLock()`; ChatBubble itself reads and sets `useTerminalStore.scrollLocked` directly

**Coordination**:
- When lock engages, calls `resetAll()` from `useScrollAnomalyRecovery` to clear recovery queue
- Prevents conflict between proactive lock and reactive recovery mechanisms

**Files**:
- `src/renderer/src/hooks/useScrollLock.ts` (235 lines)
- `src/renderer/src/hooks/useScrollLock.test.ts` (25 tests)

**Related issues**:
- #60 - Add scroll-lock button to terminal toolbar
- #12, #22, #52 - Previous reactive scroll recovery (now complemented by proactive lock)

### Forced Scroll-to-Bottom After Prompt Execution (v0.5.4)

Automatic scroll to bottom 1 second after executing prompt templates, respecting user scroll intent.

**Behavior**:
- Terminal scrolls to bottom 1 second after prompt execution completes
- Skips scroll if user manually scrolled during the 1-second delay window
- Works with all prompt templates: Explain, Modify, Ask, diagram chat, Mermaid directions, import organization

**Architecture** (Pure Logic Extraction):
- `promptScrollScheduler.logic.ts`: Timestamp-based scheduling with user scroll detection
- `didUserScrollRecently()`: Checks if user scrolled within delay window
- `scheduleScrollIfNeeded()`: Coordinates scroll with terminal readiness and user intent
- Integrates with `useScrollAnomalyRecovery` via `lastUserScrollTsRef`

**Edge Cases Handled**:
- Terminal not ready → Graceful skip
- Controls unavailable → Graceful skip
- User scrolls during delay → Scroll cancelled
- Rapid execution → Independent scheduling

**Files**:
- `src/renderer/src/utils/promptScrollScheduler.logic.ts` (144 lines)
- `src/renderer/src/utils/promptScrollScheduler.logic.test.ts` (873 lines, 39 tests)

**Integration Points** (7 call sites in 6 files):
- PreviewContextMenu (Explain, Modify, Ask)
- EditorContextMenu (the same prompts from the Monaco editor)
- ChatBubble (diagram chat + direction changes)
- MermaidToolbar (direction buttons)
- MermaidDiagram (bug report)
- useImport (organize-import)

See [Scroll Fixes](./scroll-fixes.md) for related scroll preservation features.

### Core Capabilities

- **Native Shell**: Spawns real PTY process (zsh on macOS, bash on Linux, Git Bash / PowerShell 7 / Windows PowerShell 5.1 / cmd.exe on Windows – resolved by `TerminalService.resolveWindowsShell()` in precedence order, honoring `$SHELL` first)
- **Auto-Resize**: Terminal automatically resizes when panel is dragged
- **WebGL Rendering**: Hardware acceleration with canvas fallback
- **Bold Font Support**: Renders bold text with proper font weight
- **Full Environment**: Login shell on macOS/Linux loads user's shell configuration and Homebrew paths
- **Context Integration**: preview and editor context menus send a selection to the terminal through prompt templates (Explain / Modify / Ask / Visualize / Prompt)

### Terminal Configuration

- **Font**: **Cascadia Mono**, 12px, bold support — bundled with the app (`src/renderer/src/assets/fonts/`, declared in `src/renderer/src/styles/fonts.css`, SIL OFL 1.1) so the terminal renders identically on every platform. SF Mono / Monaco / Consolas remain as fallbacks. Apple's SF Mono cannot be redistributed, so Cascadia Mono is the closest freely-licensable match. The font is awaited via the CSS Font Loading API (`ensureTerminalFontLoaded`) **before** `xterm.open()` — xterm measures glyph metrics on a canvas at open time, so a not-yet-loaded web font would cache fallback metrics and misalign the grid.
- **Theme**: High contrast – black background (`#000000`), white foreground (`#ffffff`), cyan cursor (`#4fc1ff`)
- **Scrollbar**: xterm v6 uses VS Code's `DomScrollableElement` widget; the native `.xterm-viewport` scrollbar is hidden and the `.xterm-scrollable-element > .scrollbar > .slider` thumb is styled with `var(--color-gray-700)` (hover `--color-gray-600`, active `--color-gray-500`) in `TerminalPanel.css`
- **Container**: `padding: 0` on container, `padding: var(--space-4)` on `.xterm`

### Shell Configuration

**Prompt Format**: `%n %~ $` (username directory $)

**Example**: `marcinmobel ~/Projects/erfana $`

**Environment Variables**:
- `PS1='%n %~ $ '` - Traditional zsh prompt
- `PROMPT='%n %~ $ '` - Zsh synonym for PS1 (not set for cmd.exe, which reads `PROMPT` too and would show the codes literally)
- `SHELL_SESSIONS_DISABLE='1'` - Disables macOS "Restored session" messages
- `TERM='xterm-256color'` - 256-color support
- `COLORTERM='truecolor'` - True color support

**Shell Arguments** (Platform-Specific):
- **macOS/Linux**: `-c '<bootstrap>'`, whose last step is `exec -l "$SHELL" -i` (login interactive shell) - sources RC files (.zprofile, .bash_profile) to load environment, Homebrew paths, and user configuration
- **Windows (PowerShell)**: `-NoLogo -NoProfile -NoExit` - One process: the bootstrap script sets the cwd, then dot-sources the user's profiles itself, and `-NoExit` keeps the same shell interactive (see [Bootstrap Pattern](./bootstrap-pattern.md))
- **Windows (cmd.exe)**: `/D /S /K "…"`, passed as one ready-made command line rather than an argument array (v0.22.0 – the quoted array form left Command Prompt terminals blank). The shell starts in the validated project folder; see [Bootstrap Pattern § cmd.exe](./bootstrap-pattern.md#cmdexe)

### Terminal Initialization

**Clean Start Behavior**: Terminal uses a non-interactive bootstrap pattern to eliminate initialization artifacts and provide a clean user experience.

If a shell's start-up never reports in (the marker never arrives), the terminal shows whatever the shell printed after 10 seconds instead of staying blank. A prompt the shell draws in the same chunk as the marker is kept and shown (#302).

See [Bootstrap Pattern](./bootstrap-pattern.md) for detailed initialization documentation.

## Architecture

### Service Layer

**File**: `src/main/services/TerminalService.ts` (about 1,400 lines as of v0.22.0; output batching lives in `terminalOutputFlow.ts`, foreground-process matching in `terminalForeground.ts`, the Windows tree kill in `terminalTreeKill.ts`)

```typescript
class TerminalService extends EventEmitter {
  private terminals: Map<string, TerminalInstance>

  // Lifecycle
  createTerminal(config?: TerminalConfig, webContentsId?: number): Promise<{ terminalId: string; shellKind: ShellKind } | { error: string }>  // never null; the IPC handler passes `error` through verbatim
  killTerminal(terminalId: string): boolean
  dispose(): Promise<void>

  // Operations
  write(terminalId: string, data: string): boolean  // synchronous; true if the PTY write was initiated
  resize(terminalId: string, cols: number, rows: number): boolean

  // Info
  getTerminalInfo(terminalId: string): {...} | null
  listTerminals(): Array<{id: string; title: string}>
  getActivity(terminalId: string): { busy: boolean; known: boolean } | null  // known: false on Windows
  getActivityNow(terminalId: string): Promise<{ busy: boolean; known: boolean } | null>  // terminal:getActivity; on Windows reads the process list, up to 3 s
  getOwner(terminalId: string): number | undefined  // owning webContents id

  // Flow control and start-up handshake
  ackOutput(terminalId: string, chars: number): void
  markInitializationComplete(terminalId: string): void
}

export const terminalService = new TerminalService()
```

**Pattern**: OOP service with singleton instance (follows FileService pattern)

**History note**: v0.3.3 made `write()` Promise-based with a completion callback to support autoExecute for prompt templates. That change was later reverted – `write()` is a plain synchronous boolean today, and autoExecute reliability comes from the renderer waiting for the terminal's output to go quiet after the paste before sending Enter (`useTerminalStore.sendToTerminal`, `terminalInputSettle.ts`, #449). The renderer-facing `window.api.terminal.write()` still returns a Promise because it is an `ipcRenderer.invoke` round-trip. See [AutoExecute Reference](../prompts/autoexecute-reference.md).

### IPC Handlers

**File**: `src/main/ipc/terminal-handlers.ts`

**Exposed via contextBridge**:
```typescript
window.api.terminal = {
  isAvailable: (terminalId?) => Promise<{success, available, initialized?}>
  create: ({ cwd?, cols, rows }) => Promise<{success, terminalId?, shellKind?, error?}>  // shellKind: 'posix' | 'cmd' | 'powershell' (#164)
  write: (terminalId, data) => Promise<{success, error?}>  // invoke round-trip; main-side write() is synchronous
  resize: (terminalId, cols, rows) => void
  kill: (terminalId) => Promise<{success, error?}>
  getInfo: (terminalId) => Promise<{success, info?: {id, cwd, title}, error?}>
  list: () => Promise<{success, terminals?: Array<{id, title}>, error?}>
  getActivity: (terminalId) => Promise<{success, busy?, known?, error?}>  // restart guard

  // Events
  onData: (callback) => unsubscribe
  onExit: (callback) => unsubscribe
  onError: (callback) => unsubscribe

  // Bootstrap clear handshake (see bootstrap-pattern.md)
  onClear: (callback) => unsubscribe
  markClearComplete: (terminalId) => void

  // Flow control: report output xterm has parsed (UTF-16 code units)
  ackOutput: (terminalId, chars) => void
}
```

**Request contract** (`src/main/ipc/terminal-handlers.ts`, `src/shared/ipc/terminal-schema.ts`):
- Every request is parsed against its schema first; oversized or malformed requests are refused with an error.
- `terminal:create` takes `{ cwd?, cols, rows }` only. The renderer cannot choose the shell or its environment. `cwd` goes through the confinement wrapper (`registerConfinedHandle`): it must be an existing folder inside the open project. With no `cwd`, the terminal opens in the project root, or in the home folder when no project is open.
- A window may own at most `TERMINAL_MAX_PER_WINDOW` (32) terminals; past that `create` answers "Too many terminals are open (the limit is 32). Close one and try again."
- A terminal belongs to the window that created it. `write`, `resize`, `kill`, `getInfo`, `getActivity` and `clearComplete` from another window answer like an unknown id, `list` shows a window only its own terminals, and data, exit, error and clear events go to the owning window only.
- `TerminalService` builds the spawn environment from the merged environment and then removes development variables and the Claude Code session markers (`CLAUDECODE`, `CLAUDE_CODE_*`), so a `claude` started in the terminal is a clean top-level session. Terminal output is never written to the log – only its length.

Output reaches `onData` in batches (every 8 ms or at 64 KiB per terminal, in order, always before that terminal's exit). The panel acknowledges parsed output with `ackOutput` once per 32 KiB, and on macOS and Linux main pauses the PTY while more than 512 KiB is unacknowledged; a hidden window acknowledges on receipt, so background work is never held back, and Windows terminals are batched only. Design and measurements: [docs/performance/terminal-output-batching.md](../performance/terminal-output-batching.md).

### UI Component (Modular Architecture, v0.6.5)

**Main Component**: `src/renderer/src/components/Panels/TerminalPanel.tsx`

**Extracted Hooks** (`src/renderer/src/components/Panels/TerminalPanel/hooks/`):
- `useXtermSession.ts` - One terminal session: creates xterm, attaches it to a PTY (clear handshake, `terminal:create`, input) and owns `teardownTerminal()`, the single teardown every exit path (unmount, project switch, restart) uses. Every timer id and unsubscribe function is held in a ref so the teardown reaches all of them
- `useTerminalFileDrop.ts` - External file drops onto the panel (document-level capture listeners, attached and detached by the session)
- `useTerminalDragDrop.ts` - Deprecated, not used by the panel; use `useTerminalFileDrop`
- `useScreenshotCapture.ts` - Cross-platform screenshot capture workflow (full-screen, window and area modes; #164)
- `useTerminalResize.ts` - Fits the terminal to the panel with a `ResizeObserver` and resizes the shell; the panel calls it with the text size from `useTerminalFontSize`
- `useTerminalFontSize.ts` - Keeps the live terminal at the text size from Settings (`terminalPanel.fontSize`)
- `useRestartRequest.ts` - The restart that a user asks for: it asks first when a program runs (see [Restart confirmation](#restart-confirmation))
- `useTerminalPortal.ts` - DOM portal management for xterm; exported but not used by the panel (the panel uses `useTerminalPortalOptional` from `context/TerminalPortalContext.tsx`)

**Extracted Components** (`src/renderer/src/components/Panels/TerminalPanel/components/`):
- The header buttons (screenshot, scroll, restart) are written inline in `TerminalPanel.tsx` on the shared `ToolbarOverflow`, each with an `aria-label` and the app tooltip (#530); the old unrendered `TerminalToolbar.tsx` was removed
- `TerminalStatusContent.tsx` - Status state display (unavailable, loading, error)
- `ClaudeStatusBar.tsx` - The Claude Code context bar of the panel

**Supporting Files**:
- `types.ts` - TerminalState, ScreenshotCaptureMode types
- `terminalPanel.logic.ts` - Pure functions and constants
- `restartGuard.ts` - Decides whether Restart must ask first (see [Restart confirmation](#restart-confirmation))
- `outputAck.ts` - Renderer half of flow control: adds up parsed output and sends `terminal:ackOutput` once per 32 KiB; acks on receipt while the window is hidden
- `terminalMenuKey.ts` - Shift+F10 and the Menu key open the terminal's context menu at the cursor (#90). A program in the terminal no longer receives Shift+F10
- `nameNotFoundToast.ts` - The toast for a clicked file name the project search did not find; says "Search not finished" instead of "File not found" when the search was cut short (#320)

See [Terminal Architecture Review](https://github.com/qodeca/erfana/blob/1d814e05d98b3005e5c13c0624b09653708136f7/docs/architecture-reviews/reviews/terminal-panel-architecture-review.md) for detailed refactoring documentation.

**Key Features**:
- Visibility check before xterm initialization (prevents rendering issues)
- WebGL addon loaded AFTER `xterm.open()` (order matters)
- ResizeObserver for panel drag handling
- useRef pattern to avoid useEffect cleanup issues
- Clean screen and scrollback on mount (`\x1b[2J\x1b[3J\x1b[H`, `CLEAR_SEQUENCE` in `useXtermSession.ts`)

**Critical Implementation Detail**: Terminal cleanup uses `useRef` for `terminalId` instead of including it in `useEffect` dependencies. Including `terminalId` in deps causes cleanup to run on ID change, disposing xterm before it can render. The cleanup effect depends only on `isAvailable` (and the session's stable `start` / `teardownTerminal`).

**Teardown order** (`teardownTerminal`, fixed): clear the session's id refs; clear the Claude-nudge timer; stop a start that is waiting for visibility; remove the start-up clear listener, the test-hook registration and the file-drop listeners; clear the active terminal and Claude tracking; release the instance (`releaseInstance`: its fit and WebGL-recovery timers, context-menu and input listeners and parser hooks, then dispose xterm and null its refs); then kill the PTY. A start that fails after its instance reached the refs goes through the same `releaseInstance`. Every step runs even when an earlier one throws, and `releaseInstance` empties its refs before disposing and guards each dispose, so xterm is always disposed and the PTY always killed. A step that throws is logged (`Terminal teardown step failed`) and the teardown still resolves: its callers – effect cleanups, project switch, restart – do not catch, so a throw would reach the root error boundary or skip the next start. Restart and project switch await the kill before starting the next session.

**Screen-reader mode**: removed 2026-11-05 – screen-reader support dropped (#440). xterm runs with its default (`screenReaderMode` off); there is no setting. See [settings.md § Removed settings](../settings.md#removed-settings).

**Start-up guard** (lens review [18]): every teardown bumps a generation counter, and a start checks it after each await (font load, WebGL import, `terminal:create`). A start that finds it changed gives up – disposing its xterm if it was never stored, and killing a PTY main created for it in the meantime – so its id is never set and its output never reaches the terminal that replaced it. Only one start runs per generation: a second `start()` joins the one in flight, and a `start()` while a session is live does nothing.

**Failed start**: a start that fails for the current generation (font load, `open()`, or `terminal:create` answering with an error) disposes its own xterm instance and, if it was already stored, releases what it attached and clears `xtermRef` / `fitAddonRef`. Otherwise the stale instance would block every later start, and "Recheck" could never create a terminal again.

The terminal container is rendered only while the panel is available and shows no error, so a start asked for while the error box is up (a project switch after a failed create) finds no container and returns. Such a start records that it was missed, and `TerminalPanel` calls `startIfMissed()` when the container comes back, which retries only that start. A teardown clears the record, so an error cleared by closing the project, or by a switch still waiting for the old PTY's kill, never starts a shell from there.

### State Management

**File**: `src/renderer/src/stores/useTerminalStore.ts`

```typescript
interface TerminalStore {
  activeTerminalId: string | null
  setActiveTerminalId: (id: string | null) => void
  sendToTerminal: (text: string, autoExecute?: boolean) => Promise<boolean>  // v0.3.3: autoExecute support
  sendToTerminalId: (terminalId: string, text: string, options?: { submit?: boolean }) => Promise<SendPromptResponse>  // #530: terminal:sendPrompt
}
```

**Purpose**: Cross-component communication (menus and dialogs → Terminal Panel)

**v0.3.3 Enhancement**: `sendToTerminal()` supports an `autoExecute` parameter to send the Enter key after the text – since #449 once the terminal has taken the paste (its output goes quiet), not on a fixed 200 ms timer. **Since #530** a prompt (`autoExecute` true, or `sendToTerminalId`) is not written by the renderer at all: it goes to main's `terminal:sendPrompt` (`src/main/services/terminal/promptSend.ts`), which refuses a bare shell or no terminal, pastes once, waits for the paste to settle, reads the foreground again and only then writes Enter. The renderer never writes a prompt's Enter; `sendToTerminal(text, false)` stays a plain renderer write. The store itself does no readiness polling; the readiness helper is `waitForTerminalReady()` in `src/renderer/src/utils/panelUtils.ts` (event-based via `waitForReady` when available, otherwise polling with a 5 s timeout and 50 ms interval). See [AutoExecute Reference](../prompts/autoexecute-reference.md).

### Bracketed Paste Mode (v0.7.2+, #108)

Multi-line terminal prompt writes are wrapped in **bracketed paste mode** escape sequences (line endings become `\r`) to prevent shell interpretation of pasted text; single-line text is written as is:

```
\x1b[200~ ... text ... \x1b[201~
```

Without bracketed paste, multi-line text or text containing special characters (e.g., `!`, `$`, newlines) could be interpreted by the shell as commands. The bracketed paste wrapper tells the shell to treat the entire block as literal paste content.

**Implementation**: a prompt is wrapped in main by `PromptSender` (`src/shared/terminal/bracketedPaste.ts`, which also strips control characters, so the text cannot end the paste itself); `useTerminalStore.sendToTerminal(text, false)` wraps a plain multi-line write the same way.

## Addons

| Addon | Purpose | Notes |
|-------|---------|-------|
| **FitAddon** | Auto-fits terminal dimensions to container | Called on resize, mount, show/hide |
| **WebLinksAddon** | Makes URLs clickable | Loaded automatically on creation |
| **WebglAddon** | Hardware-accelerated rendering | MUST load AFTER `xterm.open()` or rendering fails; falls back to canvas on WebGL context loss |

## Integration Points

### Activity Bar Toggle
**File**: `src/renderer/src/components/DockLayout/AppDockLayout.tsx`

- Terminal icon in right activity bar (bottom position)
- Toggles terminal splitview panel visibility

### Context Menu Integration
**File**: `src/renderer/src/components/ContextMenu/PreviewContextMenu.tsx`

There is **no** "Send selection to terminal" item. Selected text reaches the terminal only
through a prompt template: right-clicking a selection in the Monaco editor, or picking an
element in Select mode in a preview or the built-in browser, offers **Explain**, **Ask**,
**Change**, **Prompt** and (Markdown) **Visualize**. Each prompt renders its template with the
selection and goes through `terminal:sendPrompt`, where main pastes it (bracketed paste) and
presses Enter (`autoExecute`) – unless the terminal shows a bare shell, which is refused with
nothing written (#530). See [Prompt Templates](../prompts/README.md).

### Keyboard Shortcuts
**Global**: `Cmd/Ctrl+J` - Toggle terminal panel (works anywhere in app)

## Related Documentation

- [Bootstrap Pattern](./bootstrap-pattern.md) - Clean initialization without artifacts
- [Scroll Fixes](./scroll-fixes.md) - v0.3.1 scroll preservation and scroll to bottom button
- [Flickering Prevention](./flickering-prevention.md) - v0.3.2 rendering stability fixes
- [Troubleshooting](./troubleshooting.md) - Known issues and solutions
- [UI Components](../ui-components.md) - Terminal panel UI integration
- [Architecture](../architecture.md) - TerminalService in service layer
- [IPC Patterns](../ipc-patterns.md) - Terminal IPC communication patterns
