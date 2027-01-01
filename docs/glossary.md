# Glossary

Project-specific terminology used in Erfana documentation and code.

## Architecture

| Term | Definition |
|------|------------|
| **Main process** | Electron's Node.js process that manages windows, file system, and native APIs |
| **Renderer process** | Electron's browser process that runs the React UI |
| **Preload** | Bridge script that exposes safe APIs from main to renderer via contextBridge |
| **IPC** | Inter-Process Communication between main and renderer processes |
| **Hybrid layout** | SplitviewReact for outer panels + DockviewReact for editor tabs |

## Components

| Term | Definition |
|------|------------|
| **Activity bar** | Two vertical icon bars: the left one (Project panel, Settings gear) and the right one (Terminal) |
| **Sidebar** | Left panel containing the Project Tree; Settings is a full-window overlay (`SettingsOverlay`), not a sidebar panel |
| **Project Tree** | File explorer showing project directory structure |
| **Terminal Panel** | xterm.js terminal in the right-hand panel (`activityBarConfig.ts`, `side: 'right'`) |
| **Editor Tabs** | DockviewReact tabs for any open file: source code tab, Markdown preview, image viewer or HTML preview |
| **Source code tab** | The one tab that edits a file (`SourceCodePanel`, panel kind `editor`). Text files without a preview open in it; Markdown, HTML and SVG open in it through **Open as source** |
| **Markdown preview** | The tab a Markdown file opens in (`MarkdownPreviewPanel`, panel kind `markdown`). It shows the page and never edits the text |

## Features

| Term | Definition |
|------|------------|
| **Bootstrap pattern** | Clean terminal initialization without visible artifacts |
| **Design tokens** | CSS custom properties defining colors, spacing, typography |
| **Prompt templates** | Context-menu templates that send a selection to the CLI agent running in the terminal (Erfana has no built-in AI) |
| **AutoExecute** | Automatically run prompt in terminal after generation |
| **Git status indicators** | VS Code-style badges (M/U/D/A/R/!) on files |
| **LiteParse** | @llamaindex/liteparse – parser library for 50+ document formats with spatial text extraction |
| **OCR** | Optical character recognition – text extraction from images/scanned documents with Tesseract, inside LiteParse |
| **Tesseract** | OCR engine built into LiteParse's native binary; it runs on this computer. The `tesseract.js` package is a devDependency that only the documentation-capture scripts (`scripts/capture/`) use |
| **tessdata** | Trained Tesseract language data. Only English ships, in `resources/tessdata/`; another language is downloaded on first use |
| **Preview tab** | A dockview tab showing an HTML preview. It opens with a `preview-` panel id and keeps that id when it moves to another page, so never read a path back out of it |
| **Import tools** | Settings section (#250) that lists which import formats work on this computer and whether LibreOffice was found, with an install hint per platform |
| **Native watcher** | The `native-recursive` directory-watch backend (`NativeRecursiveWatcher`, Node's `fs.watch`) used on macOS and Windows; Linux uses chokidar |
| **Same-tab navigation** | Per-tab **Open links in this tab** mode of the HTML preview (#124): a plain link to another project page replaces the page in the same tab, which then has its own Back and Forward history. Off by default and kept in memory only |

## Services

| Term | Definition |
|------|------------|
| **FileService** | Handles file read/write operations |
| **TerminalService** | Manages PTY instances for terminal emulation |
| **DirectoryWatcherService** | Monitors file system changes for auto-refresh; picks the native watcher on macOS and Windows and chokidar on Linux |
| **FileWatcherService** | Watches individual files for external changes |
| **GitStatusService** | Tracks git status via a worker thread (`git-status.worker.ts`); native git when a binary is found, isomorphic-git as the fallback |
| **SettingsService** | Application-level state persisted with electron-store – `lastProjectPath`, `recentProjects`, `projectFilterMode`, `directoryWatchDepth`. Not per-project settings |
| **ProjectSettingsService** | Per-project settings loaded and Zod-validated from `<project>/.erfana/settings.json` |
| **GlobalSettingsService** | Application-wide settings in `~/.erfana/` |
| **ProjectLockService** | File-based locking for multi-instance support |
| **TranscriptionService** | Audio-to-text transcription via OpenAI API (GPT-4o-transcribe, Whisper-1 fallback) |
| **LocalWhisperService** | Offline transcription via whisper.cpp child process. Phase 4: macOS universal + Windows x64. Argv hardening (`validateAudioPath`), pre-flight CPU probe (`checkCpuSupport`), TOCTOU close via pre-spawn `verifyInstalledBinary()`, forensic INFO log per spawn |
| **WhisperModelManager** | Downloads/manages whisper.cpp binary and GGML models under `{userData}/whisper/`. Phase 4: 9-step install flow (manifest sig → SHA pin → downgrade block → verify), `verifyInstalledBinary()` returns `VerifiedBinary` `{spec, mainSha, revisionIndex}` |
| **whisper-assets** | `src/main/services/whisper-assets.ts` — pinned `whisper-build-*` release tag, per-platform SHAs, `classifyPlatform()`, `LAST_SEEN_REVISION_FILENAME` |
| **whisper-pubkeys** | `src/main/services/whisper-pubkeys.ts` — two embedded minisign pubkeys (primary + offline rotation); dual-pubkey trust chain per [ADR 0003](./adrs/0003-dual-pubkey-trust-primary-rotation.md) |
| **verifyManifest / secureDownloader / zipArchive / tarArchive** | Phase 4 main-process utilities under `src/main/utils/`. Trust-chain building blocks — see [`windows/whisper-trust-chain.md`](./windows/whisper-trust-chain.md) |
| **VerifiedBinary** | Return type of `verifyInstalledBinary()`: `{spec, mainSha, revisionIndex}`. Consumed by `LocalWhisperService.runWhisper()` for the forensic spawn log |
| **lastSeenRevision** | Monotonic sentinel in `{userData}/whisper/.last-seen-revision`. Phase 4 downgrade-block defense; see [`windows/whisper-trust-chain.md`](./windows/whisper-trust-chain.md) Layer 4 |
| **TOCTOU close** | Time-Of-Check To Time-Of-Use race mitigation. Per-spawn binary + sidecar re-hash in `LocalWhisperService.runWhisper()` ([ADR 0004](./adrs/0004-per-spawn-toctou-rehash.md)) |
| **AudioMetadataService** | Extracts duration, format, bitrate from audio files using music-metadata |
| **AudioExtractionService** | Extracts audio tracks from video files using ffmpeg for transcription pipeline input |
| **ApiKeyService** | Encrypts/decrypts API keys using Electron safeStorage |
| **ImportService** | Orchestrates document import – routes files to converters, manages progress and cancellation |
| **LiteParseConverter** | Document converter backed by @llamaindex/liteparse for 50+ formats (PDF, Office, images) with local OCR |
| **BrowserLaunchService** | `src/main/services/browserLaunch/` – opens a project `.html` / `.htm` file in the default browser after seven ordered checks; never rejects, answers with an `OPEN_IN_BROWSER_*` code (#124) |
| **editorSaveRegistry** | `src/renderer/src/services/editorSaveRegistry.ts` – saves an editor tab by panel id, so a preview tab move can save another tab's edits; editors register through `useEditorSaveRegistration`. An unregistered id answers `false` (#124) |
| **stablePathDigest** | `src/shared/stablePathDigest.ts` – 16-hex FNV-1a digest of a path, shared by main and renderer, for over-long panel ids and log lines. Not cryptographic (#124) |
| **DependencyDetector** | Async detection of LibreOffice (found / missing / unsafe location) with session caching. On macOS and Linux a found copy must answer `--version` within 5 s; on Windows it is found by its install location and never started (#329). **Settings > Import tools** shows the result and its "Check again" clears the cache without a restart (#250) |

## State Management

| Term | Definition |
|------|------------|
| **Zustand** | Lightweight React state management library |
| **Store** | Zustand state container (e.g., `useProjectStore`) |
| **Persist middleware** | Zustand middleware for localStorage persistence |

## Testing

| Term | Definition |
|------|------------|
| **Vitest** | Test runner for unit and integration tests |
| **Playwright** | E2E testing framework for Electron |
| **jsdom** | Browser environment simulation for React tests |
| **testid** | `data-testid` attribute for E2E element selection |

## Documentation

| Term | Definition |
|------|------------|
| **Spec** | Feature specification (requirements, acceptance criteria) |
| **ADR** | Architecture Decision Record |
| **Tier** | Spec complexity level (T1=trivial, T4=complex) |

## File Conventions

| Term | Definition |
|------|------------|
| **`.logic.ts`** | Pure functions extracted from hooks for testability |
| **`.test.ts`** | Unit test file |
| **`.e2e.ts`** | End-to-end test file |
| **`-handlers.ts`** | IPC handler file |

## Abbreviations

| Abbrev | Meaning |
|--------|---------|
| **PTY** | Pseudo-terminal (terminal emulator backend) |
| **CSP** | Content Security Policy |
| **EPIPE** | Error when writing to closed pipe |
| **ESRCH** | Error when process not found |
| **ENOENT** | Error when file not found |
| **UAT** | User Acceptance Testing |

## Windows parity (Phase 2)

| Term | Definition |
|------|------------|
| **flakeGuard** | Shared vitest setup helper (`tests/setup/flakeGuard.ts`) loaded by all three projects – surfaces post-teardown unhandled rejections / uncaught exceptions with scope label + stack trace so flaky tests point at the true source |
| **validateFilename** | Two-contract filename validation module (`src/main/utils/validateFilename.ts`) – `assertValidUserFilename` throws on invalid input (user-facing), `deriveSafeFilename` is total (never throws, returns safe fallback) |
| **deriveSafeFilename** | Pure function from `validateFilename.ts` that sanitises strings for use as filenames without throwing – used by `DocxService` and `PdfService` for generated export filenames |
| **INVALID_FILENAME_MARKER** | Shared sentinel string exported from `src/shared/errors.ts` – embedded in every `AppError` message thrown by `assertValidUserFilename`; renderer tests match on this marker instead of the human-readable message text so UX copy changes do not break IPC contract tests |
| **WindowsBootstrapBuilder** | Strategy interface in `src/main/services/WindowsTerminalBootstrap.ts` that abstracts the shell-specific bootstrap handshake on Windows. Current implementations (precedence order): `PowerShellBootstrapBuilder` → `GitBashBootstrapBuilder` → `CmdExeBootstrapBuilder`. Each has a `canHandle(shell)` predicate and `build({shell, cwd, marker})` that emits the `shellArgs` for node-pty plus a Windows-specific ConPTY buffer clear (CSI 2J/3J/H via `printf`, `[Console]::Write`, or `cls`). WSL adds a new builder instead of branching in `TerminalService` |
| **markerDetector** | Local function inside `TerminalService.createTerminal` that parses PTY output for the bootstrap handshake marker and flips the terminal to "ready" once detected – the reason bootstrap output stays invisible to the user |
| **PauseController** | Utility in `src/main/utils/PauseController.ts` providing pause/resume with a safety-timeout auto-resume so a paused file-watcher cannot stall indefinitely if the consumer forgets to resume |

---

See: [Architecture](./architecture.md) | [Getting Started](./getting-started.md) | [Windows enablement](./windows/README.md)
