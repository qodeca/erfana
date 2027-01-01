# Architecture
*Live architecture overview.*

## Three-Process Model

1. **Main Process** (`src/main/`): Node.js environment
   - Window lifecycle, file system, native OS integration
   - IPC request handlers
   - The one record of the open project (`ProjectService.session`) and every path check against it – the renderer's word for where a path leads is never taken

2. **Preload Script** (`src/preload/`): Secure bridge
   - Exposes APIs via `contextBridge`
   - Type-safe IPC channels
   - NO direct Node.js access in renderer

3. **Renderer Process** (`src/renderer/`): React UI
   - Hybrid SplitviewReact + DockviewReact layout system
   - No Node.js integration (security)

## Hybrid Layout Architecture

Erfana uses a **hybrid architecture** matching VS Code's actual implementation pattern.

### Why Hybrid Architecture?

**Problem Solved**: DockviewReact is designed for tabbed docking panels (like editor tabs), NOT basic layout splits. Using it for a 3-column layout caused panels to have `flexGrow: 0`, breaking resize functionality.

**Solution**: Use the right tool for each job:
- **SplitviewReact**: Outer 3-column layout with working resize handles
- **DockviewReact**: Center area only, for editor file tabs

### Architecture Layers

```
SplitviewReact (outer horizontal 3-column split)
  ├─ Left: ProjectPanel (170-600px, resizable)
  │   └─ Wraps ProjectTree component
  ├─ Center: EditorAreaSplitPanel (400px min, flex-fills remaining)
  │   └─ Contains DockviewReact for tabbed editors
  └─ Right: TerminalPanel (170-1200px)
      └─ Added only when a project is open; cap relaxed while maximized
```

**DockviewReact** (center panel only):
- Tabbed docking for editor files
- Tab drag-and-drop reordering
- Multi-file editing with independent states
- Each opened file = new tab in DockviewReact

**Key Components**:
- `ProjectPanel` - Splitview panel wrapping ProjectTree
- `EditorAreaSplitPanel` - Splitview panel containing nested DockviewReact
- `TerminalPanel` - Splitview panel for the terminal, and the only right-side panel. `activityBarConfig.ts` defines exactly three entries: `project`, `search` (disabled, "coming soon") and `terminal` – there is no Git panel.

**Size constraints** (`AppDockLayout.tsx`): left sidebar 170–600px, center editor 400px minimum, terminal 170–`TERMINAL_MAX` (1200px). Maximizing the terminal swaps the cap for `TERMINAL_EXPANDED_MAX` (`Number.MAX_SAFE_INTEGER`) and hides the center panel.

**Panel Communication**: DockviewApi passed via params to `ProjectPanel` for opening files as tabs.

Reference: [Dockview Documentation](https://dockview.dev/)

## Directory Structure

The tree below covers `src/` and is annotated rather than exhaustive: `interfaces/` and `components/` are listed in full, `services/` and `ipc/` list every top-level module but summarise their subdirectories, and everything else (`utils/`, `hooks/`, `stores/`, …) shows representative entries only. Run `ls` for the authoritative listing.

Two tracked trees sit outside `src/` and are not shown below:

- **`docs/design-system/`** – the design system. Plain HTML and CSS cards (no JavaScript), opened in a browser, that decide the visual rules; `scripts/design-sync.mjs` (`npm run design`) bakes the app's real token values and counts into them, and `--check` guards them in the required `Lint` job. See [`docs/design-system/README.md`](design-system/README.md). Feature designs and screens built from the cards live in `docs/designs/<functionality>/`.
- **`scripts/`** – build and check tooling, mostly `.mjs`. The capture scenes in `scripts/capture/` are TypeScript; a few shell, PowerShell and Python files serve the Linux packages and the test machines. Shared helpers are in `scripts/lib/`.

```
src/
├── main/
│   ├── index.ts                 # Main process entry
│   ├── quitQuestion.ts, appShutdown.ts  # The question before a quit, then the ordered shutdown
│   ├── menuEditItems.ts, menuProjectItems.ts, menuTarget.ts  # Parts of the application menu
│   ├── testHooks/               # Hooks for the end-to-end tests
│   ├── services/                # Business logic (OOP)
│   │   ├── FileService.ts       # File operations + rename
│   │   ├── FileWatcherService.ts    # File content auto-refresh
│   │   ├── DirectoryWatcherService.ts  # Directory tree auto-refresh (public lifecycle; layers in watcher/)
│   │   ├── SettingsService.ts   # Persistent settings (electron-store)
│   │   ├── GlobalSettingsService.ts  # App-wide settings (~/.erfana/)
│   │   ├── LoggingService.ts    # File-based logging with rotation
│   │   ├── GitStatusService.ts  # Git status orchestrator (delegates to worker)
│   │   ├── GitStatusWorkerAdapter.ts  # worker_threads adapter (IGitStatusWorker)
│   │   ├── GitStatusCircuitBreaker.ts # Per-project + global crash tracking
│   │   ├── GitWatcherService.ts # Git state file watching (v0.6.3)
│   │   ├── GitPollingService.ts # Hybrid polling fallback (v0.6.3)
│   │   ├── ProjectLockService.ts # Multi-instance project locking (v0.6.5)
│   │   ├── ProjectService.ts    # Project open/switch/close, one at a time; owns the project session
│   │   ├── session/             # ProjectSession (root, real root, generation, owning window – v0.22.0),
│   │   │                        #   defaultSessionPermissions
│   │   ├── PdfService.ts        # PDF export
│   │   ├── DocxService.ts       # DOCX export
│   │   ├── TranscriptionService.ts  # OpenAI audio transcription with chunking
│   │   ├── LocalWhisperService.ts   # Local whisper.cpp transcription (macOS universal + Windows x64, Phase 4 #165)
│   │   ├── WhisperModelManager.ts   # Whisper binary + model downloads; 9-step install flow with trust chain
│   │   ├── whisper-assets.ts        # Pinned release spec + classifyPlatform (Phase 4)
│   │   ├── whisper-pubkeys.ts       # Dual minisign pubkeys: primary (CI) + rotation (offline) (Phase 4)
│   │   ├── AudioMetadataService.ts  # Audio metadata extraction (music-metadata)
│   │   ├── AudioExtractionService.ts # Video → audio extraction (ffmpeg)
│   │   ├── ApiKeyService.ts     # Encrypted API key storage (Electron safeStorage)
│   │   ├── TerminalService.ts   # PTY management with node-pty; owner-checked per window
│   │   ├── WindowsTerminalBootstrap.ts # Shell-specific ConPTY bootstrap strategies
│   │   ├── terminalOutputFlow.ts, terminalForeground.ts, terminalTreeKill.ts, conptyHostReaper.ts,
│   │   │   nodePtyWindowsShim.ts  # Output batching + flow control, foreground-process check, process-tree kill,
│   │   │                          #   Windows quit cleanup (#305)
│   │   ├── terminalForegroundRead.ts, terminalProcessTree.ts  # What runs in a terminal: send guard, restart check
│   │   ├── ProjectSettingsService.ts   # Per-project settings (.erfana/settings.json)
│   │   ├── ExternalFileService.ts      # Files dropped or picked from outside the project (copy, move, batch move)
│   │   ├── ExternalMoveConfirmer.ts, ExternalSourceGrants.ts  # Native "Move?" box before an original is removed;
│   │   │                                #   which files the Add files dialog picked
│   │   ├── outsideFiles.ts      # Files outside the project that the user opened from the terminal (ADR 0015)
│   │   ├── appSchemes.ts        # The one privileged-scheme registration, before the app is ready
│   │   ├── apiKeyErrors.ts, whisperSetupProgress.ts  # Keyring error; one progress for the two Whisper downloads
│   │   ├── pdfExportSession.ts  # Sealed in-memory session for the PDF export window
│   │   ├── ScreenshotService.ts # Screenshot dispatcher + pickCapturer/createScreenshotService factory
│   │   ├── CameraService.ts     # Webcam photo capture
│   │   ├── HtmlToDocxConverter.ts      # DOCX export: strips remote images + wraps, delegates to docx/ child
│   │   ├── LockHeartbeat.ts, LockStalenessPolicy.ts, MonotonicTimestampGenerator.ts  # ProjectLock internals
│   │   ├── RecentProjectsRepository.ts, RecentProjectsDeduplicator.ts, ProjectPathChecker.ts  # SettingsService internals
│   │   ├── screenshot/          # MacScreenshotCapturer, DesktopCapturerScreenshotCapturer, ScreenshotOverlayWindow,
│   │   │                        #   PortalScreenshotCapturer + portal/ (Linux Wayland, own D-Bus client)
│   │   ├── claudeStatus/        # ClaudeStatusService, ClaudeTranscriptWatcher/Parser/Locator,
│   │   │                        #   ClaudeWindowDetector, encodeCwd, modelId, friendlyModelName, thresholds,
│   │   │                        #   process/ (Mac/Win/Linux detectors + createProcessDetector)
│   │   ├── process/             # processSnapshot (PowerShell and `ps` process table, shared cache),
│   │   │                        #   nativeProcessList (Windows, through node-pty's addon: send guard, restart check),
│   │   │                        #   consoleProcessList + console-list.process (child; programs Git Bash started),
│   │   │                        #   procfs (Linux /proc: Claude status, LibreOffice stop)
│   │   ├── terminal/            # promptGuard, promptSend – the check before a prompt goes into a terminal, and the send
│   │   ├── engine/              # engineIdentity – stock Electron or Erfana's own build; log line and About box
│   │   ├── browser/             # Built-in browser (spec 025): BrowserTabService (tabs by window), BrowserProfileService
│   │   │                        #   (the project's profile and session), navigation and session policies, and one folder
│   │   │                        #   per feature: webview/ (attach guard), surface/ (what draws the page), site/,
│   │   │                        #   permissions/, popups/, downloads/, dialogs/, input/, page/, local/ (project files),
│   │   │                        #   cdp/, pick/, capture/, comments/, contextMenu/
│   │   ├── menuLayer/           # MenuLayerHost, FindLayer: menus, toasts and the find bar over a native page view
│   │   ├── windowViews/         # WindowViewStack – the one owner of the child views of an app window
│   │   ├── project/             # switchWatchers, projectOwnerLifecycle, refusalCode – helpers of ProjectService: the
│   │   │                        #   watchers in a switch, the close on a page reload, the code for a refused folder
│   │   ├── freshness/           # Main side of the freshness core: file stamps, probe, text read and write, tracked watches
│   │   ├── browserLaunch/       # BrowserLaunchService (7 ordered checks), browserLauncher (per-platform launch,
│   │   │                        #   shell.openPath fallback only when the browser lookup fails) – #124
│   │   ├── workers/             # worker_threads scripts (git-status.worker.ts)
│   │   ├── file/                # imageRead, readDocumentImage, findByName (bounded name search), restoreParentDirectory
│   │   ├── imageExport/         # ImageExportService, ImageRasterizeWindow, rasterizeSession, exportSinks,
│   │   │                        #   exportPaths, imageMetadata, declaredDimensions, pdfGeometry
│   │   ├── preview/             # HTML preview engine: PreviewViewService, PreviewViewRegistry,
│   │   │                        #   PreviewLiveView, PreviewSessionFactory, PreviewProtocolHandler, previewCsp,
│   │   │                        #   PreviewAllowlistStore, PreviewWatchCoordinator, PreviewFindController,
│   │   │                        #   previewPageNavigator, previewTabHistory, previewLinkDisposition,
│   │   │                        #   previewFrameGuard, previewResizeHold, previewHostFocus (#124),
│   │   │                        #   PreviewLinkScanWorkerAdapter + previewLinkScanWorker/Core/Protocol (link scan
│   │   │                        #   off the main thread, v0.23.0), previewLiveComments, …
│   │   │   └── comments/        # HTML Preview comments (v0.23.0): PreviewCommentService (per-view façade),
│   │   │                        #   the HTML-only parts since spec 024: commentInstrumentation + ElementTokenTable
│   │   │                        #   (served copy), commentPickHandler + commentContextGate (page signals),
│   │   │                        #   commentDraftCore/Builder/Opener, commentWordsCore (selected words, excerpts), …
│   │   ├── comments/            # Shared comment base (spec 024): CommentWriter + commentFileLock + commentFileAccess
│   │   │                        #   + commentPathConfine (the one write path, every file kind), commentFileKinds
│   │   │                        #   (kind registry), CommentParseWorkerAdapter + commentParseWorker + kindCommentJobs
│   │   │                        #   (parse off main), commentKeyStore, commentUnsavedSources, FileCommentService +
│   │   │                        #   fileCommentPanels + fileCommentWatches (renderer-hosted previews), markdown/
│   │   ├── docx/                # DOCX conversion isolation: docxImageStrip (parse5 SSRF strip),
│   │   │                        #   DocxConvertProcessAdapter (utilityProcess lifecycle), docx-convert.process (child)
│   │   ├── watcher/             # ThrottledWorker (offset-deque, #173), EventCoalescer, GitEventCoalescer,
│   │   │                        #   AtomicSaveDetector, RepoPresenceWatcher, WatcherMetrics, PlatformConfig,
│   │   │                        #   DirectoryWatcherCore ← DirectoryWatcherRecovery ← DirectoryWatcherEvents
│   │   │                        #   (the directory watcher's layers, finding [65]), directoryWatchBuilders,
│   │   │                        #   DirectoryWatchListeners, WatcherHealthLogger, watchErrorTypes, directoryWatchTypes,
│   │   │                        #   NativeRecursiveWatcher + directoryWatchBackend (native on macOS and Windows),
│   │   │                        #   KnownEntries, PauseEpisode, single-file watch helpers
│   │   └── import/              # ImportService, ConverterRegistry, DependencyDetector, ImportToolStatusService,
│   │                            #   conversionToolGuard (LibreOffice lookup, #250), extensions,
│   │                            #   converters/ (LiteParseConverter, Audio/VideoConverter, TextConverter – IConverter)
│   ├── interfaces/              # service interfaces (DIP seams)
│   │   ├── IFileService.ts, IFileWatcherService.ts, IDirectoryWatcherService.ts
│   │   ├── IGitStatusWorker.ts, IGitWatcherService.ts, IGitPollingService.ts
│   │   └── IProjectLockService.ts, IProjectSettingsService.ts, ISettingsService.ts
│   ├── ipc/                     # *-handlers.ts modules + registry.ts (registerHandle gate) + senderValidation.ts (frame/origin gate)
│   │   ├── file-handlers.ts, file-watcher-handlers.ts, directory-watcher-handlers.ts
│   │   ├── terminal-handlers.ts, shell-handlers.ts, quit-handlers.ts, system-handlers.ts
│   │   ├── settings-handlers.ts, global-settings-handlers.ts, logging-handlers.ts
│   │   ├── git-handlers.ts, git-watcher-handlers.ts, project-lock-handlers.ts, external-file-handlers.ts
│   │   ├── screenshot-handlers.ts, camera-handlers.ts, clipboard-handlers.ts, claude-status-handlers.ts
│   │   ├── import-handlers.ts, transcription-handlers.ts, docx-handlers.ts, pdf-handlers.ts
│   │   ├── image-export-handlers.ts, preview-handlers.ts, markdown-image-handlers.ts
│   │   ├── file-delete-handlers.ts, validate-path-handler.ts  # Delete to the trash; does a printed path name a file?
│   │   ├── beyond-project-handlers.ts  # Registers external-file-, outside-file- and terminal-link-handlers.ts
│   │   ├── openQuestion.ts, terminalSystemPath.ts  # The question before an outside file or a link opens; system paths
│   │   ├── appWebContents.ts, channelAllowList.ts  # Erfana's own windows, and the channels each kind may use
│   │   ├── menu-layer-handlers.ts  # menu-layer:* channels of the main window
│   │   ├── browser-tab-handlers.ts  # browser-tab:* – more in browserTab/ (comment-, label-, page-, pick-, popup-handlers,
│   │   │                        #   tabRequestGate)
│   │   ├── browser-handlers.ts  # browser:openFile – isTrustedSender before Zod (#124)
│   │   ├── confinement/         # registerConfinedHandle, resolveConfinedPath, ConfinementError – path checks (v0.22.0)
│   │   ├── comments/            # file-comment-handlers (file-comment:* – sender gate, strict schemas) and
│   │   │                        #   file-comments (composition root: FileCommentService + per-kind settings), spec 024
│   │   └── preview/             # Preview IPC split: lifecycle-, allowlist-, find-, navigation- (navigate, pageChanged,
│   │                            #   resizeHold), focus- (focusPage), copy-handlers, buildPreviewGraph, externalLinkConsent,
│   │                            #   isTrustedPreviewSender, emit, comment-handlers + commentEmit (HTML Preview comments)
│   └── utils/
│       ├── PauseController.ts   # Pause/resume with safety timeout
│       ├── RateLimitedLogger.ts # Cooldown-based log deduplication
│       ├── validateFilename.ts  # Phase 2 #161: assertValid + deriveSafe, Unicode bidi-strip
│       ├── atomicWrite.ts       # Crash-safe writes (temp file + rename) for documents, settings, locks
│       ├── pathCompare.ts, projectConfinement.ts, pathSecurity.ts, systemPathBlock.ts  # Path rules
│       ├── linuxKeyring.ts      # Does safeStorage really protect data here? (Linux without a keyring)
│       ├── hardenedGit.ts       # Neutral cwd, env allowlist, config overrides for every git spawn
│       └── {zipArchive,tarArchive,secureDownloader,verifyManifest}.ts  # Phase 4 trust chain (#165)
├── preload/
│   ├── index.ts              # contextBridge setup
│   ├── index.d.ts            # TypeScript definitions
│   ├── *Bridge.ts            # One module per window.api domain, typed as its shared contract
│   ├── ipcSubscribe.ts       # Event subscription helper (unsubscribe returns nothing)
│   ├── previewBridge.ts      # window.api.preview surface
│   ├── previewPage.ts        # Preload for the sealed preview page (link clicks, CSP refusals; exposes nothing)
│   ├── previewCommentsBridge.ts  # window.api.previewComments surface (HTML Preview comments)
│   ├── fileCommentsBridge.ts # window.api.fileComments surface (Markdown Preview comments, spec 024)
│   ├── previewPageComments/  # The comment overlay inside the sealed page and its frames: picker, pins,
│   │                         #   closed-shadow-root overlay, token strip (ADR 0005); imports the pure
│   │                         #   shared/comments/overlayCore/ and nothing else outside itself (ADR 0006)
│   ├── browserPopup.ts       # Preload for the host window of a browser popup (the page itself has no preload)
│   ├── menuLayer.ts          # Preload for the menu layer's views
│   ├── imageExport.ts        # Preload for the hidden image-rasterize window
│   └── screenshotOverlay.ts  # Preload for the area-select overlay window
├── shared/                   # Imported by main, preload and renderer
│   ├── ipc/                  # Payload schemas (*-schema.ts, Zod) and channel-name constants (*-channels.ts)
│   ├── errors.ts             # ErrorCode enum + ERROR_MESSAGES
│   ├── errorCodeMarker.ts    # Carries an ErrorCode across IPC on the end of a message (v0.22.0)
│   ├── redactQuotedPaths.ts, unsafeTool.ts, powershellQuote.ts, coalescingRunner.ts, whisper-model-pins.ts
│   ├── stablePathDigest.ts   # 16-hex path digest for long panel ids and log lines (#124)
│   ├── previewNavKeys.ts     # HTML preview Back/Forward key table (#124)
│   ├── preview-limits.ts     # #124 preview caps and timers
│   ├── dropReporter.ts       # Rate-capped reporter for dropped preview bounds updates (#124)
│   ├── freshness/            # The freshness core: the tracker that follows a shown file on disk (#478)
│   ├── browser/              # Built-in browser rules for main and the renderer: addresses, keys, zoom, device sizes
│   ├── menuLayer/            # Menu placement and icon names
│   ├── comments/             # Shared comment base (spec 024): the erfana:comment v1 format core (format, blocks,
│   │                         #   thread, identity, encoding, splice, reattach, anchorSel), CommentFileKind + htmlKind,
│   │                         #   overlayCore/ (pin layout, gesture, mode state – pure, also in the page preload)
│   ├── htmlComments/         # The HTML kind's parse5 parts: parse, htmlIndex, anchor, parseBounds, instrument, frameworkMarkers
│   ├── markdownComments/     # The Markdown kind: mdIndex, mdSlots, mdAnchor, mdRender (render check),
│   │                         #   markdownLimits (checked before any parse), markdownKind
│   ├── markdown/             # previewPipeline – one Markdown pipeline for the preview and main's render check
│   ├── commentModeKey.ts     # The comment-mode chord (Cmd+Option+M / Ctrl+Alt+M), kept as Select mode's second toggle key for one release; one rule for main and the renderer
│   ├── selectModeKey.ts      # The Select mode chord (Cmd+E / Ctrl+E), one rule for main and the renderer (the built-in browser matches the same press in browser/browserKeys.ts)
│   ├── selectMode/           # selectModeCopy.ts: the words of Select mode (label by place, tooltip) for the browser and both previews
│   └── constants.ts, linkProtocolPolicy.ts, previewFrameBadgeText.ts, shellKind.ts, config/
└── renderer/
    └── src/
        ├── assets/              # Vendored fonts (Cascadia Mono) and static assets
        ├── components/
        │   ├── ActivityBar/     # Vertical activity bars (left/right) + activityBarConfig.ts
        │   ├── Comments/        # Shared comment UI for both previews (spec 024): CommentWindow, CommentDrawer,
        │   │                    #   CommentToolbarTools, IdentityStep, commentCopy + commentCopyWords, and overlay/ –
        │   │                    #   the renderer overlay host (CommentOverlayLayer, useCommentOverlayHost,
        │   │                    #   PreviewCommentAdapter) that the Markdown Preview plugs into (Editor/markdownComments/)
        │   ├── ContextMenu/     # Right-click menus (tree, editor, preview, terminal)
        │   ├── Dialog/          # Unified dialog system (Context + Provider + Hook) – inventory in Dialog/CLAUDE.md
        │   ├── DockLayout/      # Hybrid SplitviewReact + DockviewReact
        │   ├── DocumentImport/  # DocumentImportDialog, OcrLanguageSelect
        │   ├── Editor/          # CodeEditor (Monaco), MarkdownPreview, toolbars (fileTab/)
        │   ├── FileConflictNotification/  # External-change conflict banner
        │   ├── HostName/        # Renders a preview origin with scheme/port de-emphasised (preview chrome)
        │   ├── Panels/          # Panel implementations (Project, Terminal, SourceCode, MarkdownPreview, ImageViewer, HtmlPreview, Browser) + WelcomePanel, WelcomeTab
        │   ├── ProjectTree/     # Project tree with context menu
        │   ├── RootErrorBoundary/  # Crash boundary of last resort + FallbackGuard, recovery screen, errorDetails
        │   ├── Screenshot/      # ScreenshotOverlay (area-select surface for the overlay window)
        │   ├── Search/          # SearchBar (app-level unified search)
        │   ├── Settings/        # Settings overlay
        │   ├── Tabs/            # EditorTab, SourceCodeTab, HtmlPreviewTab, ImageTab, BrowserTab
        │   ├── Toast/           # Toast notification system
        │   ├── Toolbar/         # Top application toolbar (app title bar)
        │   ├── ToolbarOverflow/ # A panel header row: buttons that do not fit move into a "More actions" menu
        │   ├── Tooltip/         # AppTooltip – the app's own tooltip
        │   ├── Transcription/   # TranscriptionDialog, LanguageSelect
        │   ├── UIBlocker/       # Full-surface interaction blocker for long operations
        │   └── shared/          # Cross-component primitives (CharacterCount)
        ├── constants/           # Shared renderer constants
        ├── context/             # React contexts (ProjectManagementContext, TerminalPortalContext)
        ├── hooks/               # React hooks
        ├── interfaces/          # Renderer-only TypeScript interfaces
        ├── prompts/             # Prompt template system
        │   ├── templates/       # Markdown templates with YAML frontmatter
        │   ├── parser.ts        # CSP-safe YAML parser
        │   ├── renderer.ts      # Template renderer (Handlebars-style)
        │   ├── schema.ts        # Zod validation
        │   ├── registry.ts      # Dynamic template loading
        │   ├── helpers.ts       # Template helper functions
        │   └── types.ts         # TypeScript interfaces
        ├── providers/           # React provider components
        ├── services/            # One gateway per window.api domain (fileGateway, terminalGateway, …), bridgePresence,
        │                        #   projectGeneration, textClipboard transport, editorSaveRegistry (#124),
        │                        #   preview/ (PreviewLinkRouter, previewTabMove, previewDragFreeze, OverlayGuardService),
        │                        #   comments/fileCommentGateway (the only reader of window.api.fileComments, spec 024)
        ├── imageExport/         # harness.ts – rasterize pixel pump loaded in the hidden image-export window
        ├── browserPopup/        # PopupStrip – the address strip of a browser popup window
        ├── menuLayer/           # The page that the menu layer's views load
        ├── testHooks/           # Hooks for the end-to-end tests
        ├── stores/              # Zustand stores: ActivityBar, BrowserChrome, BrowserPick, BrowserStill,
        │                        #   BrowserTab, CameraMirror, ClaudeStatus, Clipboard, DiagramViewer, DocumentImport, Git, GlobalSettings, LazyFolder, OverlayOccluder,
        │                        #   Preview, PreviewChromeGate, PreviewCollapsed, PreviewComment, PreviewCovered,
        │                        #   PreviewTab, PreviewViewport, Project, PromptDraft, Search, Settings, Terminal, Transcription
        ├── styles/              # Global stylesheets
        │   ├── fonts.css            # @font-face declarations (Cascadia Mono)
        │   ├── design-tokens.css    # Design tokens - governed by the cards in docs/design-system/
        │   ├── hostName.css         # HostName badge styles
        │   ├── utilities.css        # Cross-cutting CSS policies (text-selection, etc.)
        │   └── userSelect.audit.test.ts  # Raw-CSS policy audit (#211/#228)
        ├── test-utils/          # Vitest helpers for renderer-side tests
        ├── types/               # Shared TypeScript types (filters.ts)
        ├── utils/               # Shared utilities (fileUtils.ts, openFileInPanel.ts, panelUtils.ts, platform.ts)
        ├── App.css              # Root layout styles
        ├── App.tsx              # Root component
        ├── index.css            # Global stylesheet entry (imports fonts/tokens/utilities)
        └── main.tsx
```

## Key Design Decisions

- **Hybrid Layout System**: SplitviewReact (outer) + DockviewReact (center) matches VS Code pattern
- **OOP Services**: Business logic in service classes
  - FileService: File operations (read, write, create, rename, delete)
  - FileWatcherService: Auto-reload files on external changes (75 ms write-finish wait for an editor tab, no extra debounce)
  - DirectoryWatcherService: Auto-refresh file tree on create/delete/rename (75 ms collect + 200 ms throttle main side, 250 ms renderer debounce; ignored patterns; `.git/` content events suppressed in favor of `GitWatcherService`). A batch of only in-place edits goes out with `structural: false`: git badges refresh, the tree is not re-read – so a save no longer reloads the tree (v0.22.0). The public lifecycle sits on three layers in `services/watcher/` – `DirectoryWatcherCore` (state, path rules, backend choice) ← `DirectoryWatcherRecovery` (error classes, restarts) ← `DirectoryWatcherEvents` (event pipeline, pauses) – see [API services § DirectoryWatcherService](./api-services.md#directorywatcherservice)
  - SettingsService: Persistent storage with electron-store (dynamic ES Module import)
  - TerminalService: PTY lifecycle with node-pty; xterm.js draws it in the renderer
- **Auto-Refresh**: pause/resume race prevention around the app's own file operations
  - Directory watch backend: one native recursive watcher per project on macOS and Windows (`fs.watch`, so no file handle per file), chokidar on Linux; `ERFANA_DIRECTORY_WATCHER=chokidar` forces chokidar for diagnosis. Single-file and git watchers use chokidar everywhere. See [File watching § Watch backends](./file-watching/README.md#watch-backends-211)
  - Session token guards drop stale events during project switches
  - Configurable depth cap (settings-driven) to limit recursion in large projects
- **One freshness capability follows every open file (#478)**: every tab type that shows file content – the source code tab, the Markdown preview, the image viewer, the HTML preview, Markdown preview images and the comments drawer – follows its file through one shared core in `src/shared/freshness/` (plain TypeScript, no Electron or DOM import). A tracker per tab holds one state object, `{ watch, content }`, which every notice reads; an adapter supplies only the update rule. The core runs in the renderer for the source code, Markdown and image tabs and Markdown images, and in main for the HTML preview and comments, on `FileWatcherService` as the only watch layer (owners, buckets, project-switch suspension, health round, wake re-arm). Stamps, classified reads and the checked write live in `src/main/services/freshness/`; only the editor's save add-on pauses a watch or writes. All timings are one table, `TIMING_PROFILES`. See [File watching § Following a file](./file-watching/README.md#following-a-file-the-freshness-capability-478) and [ADR 0013](./adrs/0013-one-freshness-capability.md)
- **One project session in main (v0.22.0)**: `ProjectService` owns a `ProjectSession` – root, canonical root, case sensitivity, owning window and a `generation` counter – and is its only writer. Open, switch and close run one at a time on one queue; a failed open never touches the session. `FileService`, the directory watcher and the project settings follow it through `onChange`; `FileWatcherService` reads the bound session directly. The renderer reads it with `file:getSession`, gets the new generation with every `project:changed`, and sends it back on tree reads, writes and closes, so work meant for a project that is no longer open is refused. See [API services § ProjectService](./api-services.md#projectservice-and-the-project-session)
- **Path checks in main (v0.22.0)**: every `file:*` channel that takes a path, `markdown-image:read` and the `cwd` of `terminal:create` register through `registerConfinedHandle` (`src/main/ipc/confinement/`). It checks each project path against the session's canonical root by whole folder names, with links, junctions, drive aliases and letter case resolved, before the handler runs. See [IPC patterns § Path checks](./ipc-patterns.md#path-checks-in-the-main-process)
- **IPC object payloads and gateways**: new and reworked channels take one strict request object (`src/shared/ipc/*-schema.ts`); the whole `file:*` domain does since v0.22.0. Renderer code reaches `window.api` only through one gateway per domain in `src/renderer/src/services/` (lint-enforced). See [IPC patterns § Renderer gateways](./ipc-patterns.md#renderer-gateways)
- **Terminal contract (v0.22.0)**: `terminal:create` is strict `{ cwd?, cols, rows }` – main picks the shell and its environment. A terminal belongs to the window that created it; its events go only there, and another window's id answers like an unknown one. Output is batched (8 ms or 64 KiB) with flow control on macOS and Linux. In the renderer every way a terminal closes – unmount, project switch, restart – goes through one `teardownTerminal` in `useXtermSession`, which clears its timers and listeners before the next one starts, and a start that is overtaken ends the shell main created for it. See [Terminal](./terminal/README.md)
- **Large trees (v0.22.0)**: the tree walk leaves ignored folders (`dist`, `.venv`, …) and everything past 50,000 entries as `lazy` rows that are read on expand (`useLazyFolderChildren`, one shallow `file:readDirectory`), and the project tree draws only the rows on screen (`@tanstack/react-virtual`, flat rows from `visibleRows.ts`). See [Project panel](./project-panel.md#large-trees)
- **Deferred Markdown preview (v0.22.0)**: the preview shows the file on disk; for a slow document a burst of changes is debounced (`useIdleDebouncedValue` plus React `useDeferredValue` in `MarkdownPreview.tsx`), and link checks are remembered. Measurements: [deferred preview](./performance/2026-10-21-deferred-preview.md), [remembered link checks](./performance/deferred-markdown-preview.md)
- **Crash-safe writes**: documents, global settings and lock files are written to a temp file and renamed over the target (`src/main/utils/atomicWrite.ts`)
- **Secure IPC**: All main↔renderer communication via contextBridge
- **State Management**: Zustand for activity bar state (sidebar widths, active panels)
- **Component Registry**: Splitview and Dockview use string-based component lookup
- **One place to edit**: only the source code tab (`SourceCodePanel`) edits a file, with one Monaco editor per tab; previews are separate, read-only tabs that follow the file on disk. See [Editor](./editor/README.md#source-code-tab-and-markdown-preview)
- **Worker thread offloading**: Git status runs in a `worker_threads` Worker to keep the main thread responsive. Three-layer design: `IGitStatusWorker` (interface) → `GitStatusWorkerAdapter` (wraps worker_threads) → `git-status.worker.ts` (runs isomorphic-git or native git). Circuit breaker disables worker after repeated crashes. Native `git status --porcelain` is always preferred, whatever the repo size; the worker falls back to isomorphic-git only when no git binary is found, the binary fails to start, or native git fails transiently three times in a row. See [API Services – Features](./api-services-features.md) for details.
- **Process isolation for DOCX conversion**: `@turbodocx/html-to-docx` decodes images synchronously, so a malformed image could spin the CPU in a loop that an in-thread `Promise.race` timeout cannot interrupt. The conversion therefore runs in a killable Electron `utilityProcess` child: `HtmlToDocxConverter` (main-side strip + wrap) → `DocxConvertProcessAdapter` (forks the child, mirrors `GitStatusWorkerAdapter`'s lifecycle, `kill()`s on timeout, then SIGKILLs a child still running 3 s later, because Electron 46's `kill()` sends only SIGTERM) → `docx-convert.process.ts` (child entry). A separate process — not a worker thread — is used deliberately, to also cap memory against decompression bombs. See [API Services – Features](./api-services-features.md#docxservice).
- **Sandboxed HTML preview subsystem (#74)**: live HTML/CSS/JS previews render in a dedicated Electron `WebContentsView` overlaid on the preview panel – a separate web contents, **not** the renderer DOM – so a hostile page cannot reach Erfana's own renderer. Its assets are served over a registered privileged `erfana-preview://` scheme by `PreviewProtocolHandler`; the view runs on a sealed in-memory `session` (no persistent cookies, cache or storage) minted by `PreviewSessionFactory`/`PreviewStorageSeal`; and `PreviewRequestFilter` enforces the per-project host allowlist plus a Content-Security-Policy on every request, blocking un-approved remote hosts. `PreviewViewService` owns the native view lifecycle; IPC is sender-gated by `isTrustedPreviewSender`. Since #124 a page can show same-project pages in frames, and a tab can move to another page in place with its own Back/Forward history; opening a file in the default browser is a separate `browser:` IPC domain, not part of `preview:`. See [HTML preview](./html-preview/README.md) and [Security](./security.md).
- **Built-in browser on Erfana's own engine**: Erfana runs on its own Electron build ([engine notes](./engine/README.md)). A browser tab the user opens is a `<webview>` in the main window, let in only by main's attach guard (`src/main/services/browser/webview/`), so Erfana's menus, toasts and find bar are plain DOM over it. A tab a page opened itself, a popup window and the HTML preview are native views, over which the menu layer draws. See [Security § Browser tab on Surface Embed](./security.md#browser-tab-on-surface-embed-engine-plan-s1-s4-s5) and [ADR 0014](./adrs/0014-browser-tab-on-surface-embed-in-an-erfana-built-electron.md).
- **Factory injection over module-eval singletons**: `ScreenshotService` is built by `createScreenshotService(capturer?, platform?)`, which falls back to `pickCapturer(platform)` – `darwin` → `MacScreenshotCapturer` (native `/usr/sbin/screencapture`), `win32` → `DesktopCapturerScreenshotCapturer` (Electron `desktopCapturer` + renderer-driven area-select overlay), `linux` → `PortalScreenshotCapturer` under Wayland and `DesktopCapturerScreenshotCapturer` under X11, anything else → `UnsupportedCapturer`. Both arguments are optional, so production gets `process.platform` while tests inject a fake capturer and a fake platform without stubbing globals. This replaced a module-eval singleton that froze the platform choice at import time (#164). `pickCapturer` is exported separately so the routing table can be asserted directly. The capturers implement one `IScreenshotCapturer.capture(request)` method over a discriminated-union request rather than three per-mode methods, keeping the platform branch in exactly one place.
- **Mermaid Integration**: Client-side diagram rendering with Mermaid's built-in `default` theme and `securityLevel: 'strict'` (`src/renderer/src/utils/mermaidThemes.ts`)
- **Prompt Template System**: CSP-compliant markdown templates with Handlebars-style syntax for context menu prompt templates sent to the CLI agent in the terminal (see [Prompt Templates](./prompts/README.md))
- **Line Range Tracking**: Enhanced markdown preview with `data-line-start/end` attributes for accurate source mapping
- **Project Persistence**: The last opened project is remembered – `SettingsService` persists `lastProjectPath` (main-only; the unused `file:getLastProjectPath` channel was removed in v0.22.0) and the project appears in the Recent Projects list on the welcome screen – but **start-up never auto-opens it**. `src/renderer/src/hooks/useProjectManagement.ts` has no "load last project on mount" effect (a comment there says so, and `loading` starts false), and `useProjectManagement.noAutoLoad.test.ts` pins that. This is load bearing, not a preference: the crash screen's Restart button is only safe because a relaunch cannot reopen the project that caused the crash – see [UI Components § Restart-safety invariant](./ui-components.md#restart-safety-invariant) before changing it
- **Layered error containment**: `PanelErrorBoundary` (panel-scoped, degrades one panel or tab; HTML preview tabs are keyed by panel id with `resetKey={filePath}`, so moving a tab to another page does not remount it) → `RootErrorBoundary` plus a **distinct** `FallbackGuard` class (last-resort recovery screen, then an inline-styled `document.body` sibling) → `installGlobalErrorTrail()` (async / event-handler / unhandled-rejection trail) → main-process `rendererCrashHandlers` (process death, hangs, entry-module and preload failures). Every main-side layer is log-only by design: a crash caused by restored state would re-crash on reload, so no auto-reload, dialog or relaunch. The only dialog in the main process is the **start-up** one: if the global settings or the logging service fail to initialise, `index.ts` still registers its handlers and opens the window, writes a `crash.log` line, and shows one non-blocking message box once the window is shown (see [Logging](./logging.md#crashlog-start-up-and-crash-fallback)). Layer-by-layer coverage table in [UI Components § Error containment](./ui-components.md#error-containment)
- **Shared Utilities**: `types/` for shared TypeScript types (FilterMode), `utils/` for shared functions (sanitizeFilePath, isMarkdownFile, panelUtils)

## Activity Bar System

Dual vertical activity bars (VS Code-style):

**Left Activity Bar**: Project panel toggle — `Cmd/Ctrl+B`.
**Right Activity Bar**: Terminal toggle — `Cmd/Ctrl+J`.

**Components**:
- `ActivityBar.tsx` - Container component
- `ActivityBarItem.tsx` - Individual clickable item
- `ActivityBarBadge.tsx` - Badge system for notifications
- `activityBarConfig.ts` - Panel configuration

**State**: Managed by `useActivityBarStore` (Zustand), persists sidebar widths and active panels.

## Dialog System

**Unified Dialog Framework** (following Toast system pattern):

**Architecture**:
- **Context + Provider + Hook**: `DialogContext.tsx` provides `useDialog()` hook
- **Promise-based API**: `showConfirm()`, `showPrompt()`, `showAlert()` and `showUnsavedChanges()` return Promises
- **Auto-incrementing Z-index**: Supports stacked dialogs
- **Portal rendering**: All dialogs render to `#portal-root`
- **Shared styling**: `Dialog.css` with CSS variables for consistent theming

**Components**:
- `DialogContext.tsx` - Context, Provider, and useDialog hook
- `DialogManager.tsx` - Renders active dialogs from context
- `BaseDialog.tsx` - Shared dialog logic (keyboard, focus, backdrop)
- `ConfirmDialog.tsx` - Confirmation dialogs (confirm/cancel with danger mode)
- `PromptDialog.tsx` - Text input dialogs (validation, character count)
- `AlertDialog.tsx` - Simple alert dialogs (single OK button)
- `UnsavedChangesDialog.tsx` - Asks what to do with another tab's unsaved edits before a preview tab shows that page (#124)
- `dialogService.ts` - Non-React imperative API for global dialogs

**Usage**:
```typescript
const { showConfirm } = useDialog()
const confirmed = await showConfirm({ title: 'Delete', message: '...', danger: true })
if (confirmed) await deleteFile()
```

### File System Dialogs (SOLID Architecture)

**SOLID Principles Applied** to file/folder creation and rename operations:

**Base Component**: `FileSystemDialog.tsx`
- Consolidates common logic for file system operations
- Shared validation, keyboard shortcuts, focus management, UI consistency
- Configurable via props: `itemType` (file/folder), `operation` (create/rename), `parentPath`, `currentName`
- Single Responsibility Principle: One component, one clear purpose

**Validation Utilities**: `utils/fileValidation.ts`
- Cross-platform validation logic extracted to reusable module
- Handles 6 validation error codes:
  - `EMPTY` - Name cannot be empty
  - `TOO_LONG` - Exceeds 255 character limit
  - `INVALID_CHARS` - Contains forbidden characters (/\?*:|"<>)
  - `RESERVED` - Windows reserved names (CON, PRN, AUX, NUL, COM1-9, LPT1-9)
  - `UNCHANGED` - Rename operation with same name
  - `DUPLICATE` - Case-insensitive duplicate detection
- Edge cases: Dotfiles (`.CON` is valid, `CON` without dot is reserved)
- Function: `validateFileSystemName(name, existingNames = [], options = {})`, where `options` is `{ currentName?, minLength?, maxLength? }`

**Wrapper Components** (Thin wrappers following Open/Closed Principle):
- `NewFileDialog.tsx` - Configures FileSystemDialog for file creation
- `NewFolderDialog.tsx` - Configures FileSystemDialog for folder creation
- `RenameDialog.tsx` - Configures FileSystemDialog for rename (file ↔ folder)
- Each wrapper: under 75 lines, just props configuration and icon selection
- Easy to add new file system dialog types without modifying base component

**Features**:
- Auto-focus input on mount (select-all for rename operations)
- Character counter with visual feedback (0/255 characters)
- Inline validation errors below input field
- Error class styling (red border when validation fails)
- Keyboard shortcuts: Enter to submit, Esc to cancel
- Submit button disabled when input invalid/empty
- Context display showing parent path (e.g., "in /project/docs")

**Test Coverage** (see [Testing](./testing/README.md)) – run `npm run test:cov` for current numbers rather than trusting a hardcoded count:
- `src/renderer/src/utils/fileValidation.test.ts` - validation scenarios
- `src/renderer/src/components/Dialog/FileSystemDialog.test.tsx` - component behavior
- `src/renderer/src/components/Dialog/WrapperDialogs.test.tsx` - integration tests for the wrapper components

## Drag-Drop File Reorganization

VS Code-style drag-drop for reorganizing files and folders in the project tree:
`FileService.moveItem`/`copyItem` in main, a sanitizing IPC layer, and
`ProjectTree` + `useDragDropTree` in the renderer.

The full write-up lives in its own doc set rather than being duplicated here:

- [Drag-Drop overview](./drag-drop/README.md)
- [Architecture](./drag-drop/architecture.md) - the three layers, tree algorithms, IPC surface
- [Validation](./drag-drop/validation.md) - move/copy constraints and conflict handling
- [Visual feedback](./drag-drop/visual-feedback.md) - drop indicators and drag overlays
- [Clipboard](./drag-drop/clipboard.md) - cut/copy/paste equivalents
- [Integration](./drag-drop/integration.md) - watcher pausing, tree refresh, accessibility
- [Testing](./drag-drop/testing.md) - the shipped suites
- [Troubleshooting](./drag-drop/troubleshooting.md)

See also: [IPC](./ipc-patterns.md) - [UI](./ui-components.md) - [Security](./security.md) - [Testing](./testing/README.md)

## ProjectTree Modularization

The v0.3.7 refactoring split `ProjectTree.tsx` using Strategy + Command + Factory patterns for the context menu, custom hooks, and pure logic extracted into `.logic.ts` files.

**Architecture Components**:
- **Custom Hooks**: useProjectManagement (project lifecycle), useDirectoryWatcher (monitoring)
- **Context Menu**: command classes, node-type strategies, factory selection
- **Helper Functions**: switchHelpers (terminal activity tracking), withWatcherPause (race prevention), constants
- **Pure Logic**: functions extracted to `.logic.ts` files for fast, deterministic testing

**Pure Logic Pattern Examples** (v0.6.3):
- `fileTabPanel.logic.ts` - Document statistics and save rules
- `promptScrollScheduler.logic.ts` - Timestamp-based scroll scheduling with user intent detection
- `chatBubble.logic.ts` / `diagramViewer.logic.ts` / `mermaidDirections.ts` - Validation helpers, zoom/pan math, chart-type detection — all testable without React

**Shared utility patterns** (cross-platform / cross-process):
- `src/main/utils/validateFilename.ts` (#161, Phase 2) — two self-documenting entry points: `assertValidUserFilename` throws on invalid input (FileService callers); `deriveSafeFilename` is a total function that silently transforms (Pdf/DocxService callers). Single 9-step pipeline, platform-aware policy, security checks (Unicode bidi-override stripping). Renderer detects via shared `INVALID_FILENAME_MARKER` constant in `src/shared/errors.ts` since `AppError.code` does not survive Electron IPC.
- `tests/setup/flakeGuard.ts` — surfaces post-teardown unhandled rejections / uncaught exceptions across all 3 vitest projects with scope-labeled stack traces. Exposes counters on `globalThis.__flakeGuardCount__` for future CI assertions.

## ProjectManagementContext

**Singleton Pattern** for project management state (v0.4.0):

**Problem**: Both ProjectTree and WelcomePanel were creating separate `useProjectManagement` instances, each registering their own IPC listeners, causing duplicate "Project Opened" toasts.

**Solution**: Context ensures only ONE instance of the hook exists, meaning ONE IPC listener and ONE toast per event.

**Components** (`src/renderer/src/context/ProjectManagementContext.tsx`):
- `ProjectManagementProvider` - Wraps app, provides singleton instance
- `useProjectManagementContext()` - Full hook access (ProjectTree)
- `useOpenProjectByPath()` - ISP-compliant focused subset (WelcomePanel)
- `useProjectChangedEffect()` - Register for project change notifications
- `registerProjectChangedCallback()` - Manual callback registration

**SOLID Principles Applied**:
- **SRP**: Context has single responsibility (singleton management)
- **ISP**: `useOpenProjectByPath()` provides focused subset for components that only need project opening
- **DIP**: Components depend on context abstractions, not concrete hook implementations
