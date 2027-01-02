// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { app, BrowserWindow, Menu, dialog, session, powerMonitor } from 'electron'
import { join } from 'path'
import { APP_ID, FORCE_CRASH_ARG, LOGS_DIR_RELATIVE, TEST_HOOKS_ARG } from '../shared/constants'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { spawnNewInstance } from './utils/spawnNewInstance'
import { moveToSafeWorkingDirectory } from './utils/safeWorkingDirectory'
import { registerFileHandlers, projectService } from './ipc/file-handlers'
import { registerFileWatcherHandlers } from './ipc/file-watcher-handlers'
import { wirePowerResume, wireWatchOwner } from './services/freshness/watchOwnerLifecycle'
import { wireProjectOwner } from './services/project/projectOwnerLifecycle'
import { registerDirectoryWatcherHandlers } from './ipc/directory-watcher-handlers'
import { registerSettingsHandlers } from './ipc/settings-handlers'
import { registerTerminalHandlers } from './ipc/terminal-handlers'
import { registerImportHandlers, registerDocumentImportHandlers } from './ipc/import-handlers'
import { registerGitHandlers } from './ipc/git-handlers'
import { registerGitWatcherHandlers } from './ipc/git-watcher-handlers'
import { registerPdfHandlers } from './ipc/pdf-handlers'
import { registerDocxHandlers } from './ipc/docx-handlers'
import { registerScreenshotHandlers } from './ipc/screenshot-handlers'
import { registerShellHandlers } from './ipc/shell-handlers'
import { registerSystemHandlers } from './ipc/system-handlers'
import { registerCameraHandlers } from './ipc/camera-handlers'
import { registerGlobalSettingsHandlers } from './ipc/global-settings-handlers'
import { registerLoggingHandlers } from './ipc/logging-handlers'
import { registerQuitHandlers, registerQuitListeningHandler } from './ipc/quit-handlers'
import { registerProjectLockHandlers } from './ipc/project-lock-handlers'
import { registerBeyondProjectHandlers } from './ipc/beyond-project-handlers'
import { registerTranscriptionHandlers } from './ipc/transcription-handlers'
import { registerClipboardHandlers } from './ipc/clipboard-handlers'
import { registerImageExportHandlers } from './ipc/image-export-handlers'
import { registerBrowserHandlers } from './ipc/browser-handlers'
import { registerMarkdownImageHandlers } from './ipc/markdown-image-handlers'
import { registerClaudeStatusHandlers } from './ipc/claude-status-handlers'
import { registerPreviewHandlers, type PreviewHandlerBundle } from './ipc/preview-handlers'
import { closeBrowserWindow, installBrowserAfterReady, installBrowserBeforeReady } from './services/browser/browserAppSetup'
import { importToolStatusService, killActiveLibreOfficeProbes } from './services/import'
import { installApplicationMenu, setPreviewReloadHandler, setPreviewZoomHandler, watchPackagedShortcuts } from './menu'
import { fileService } from './services/FileService'
import { redactedLogError } from './utils/redactUserInput'
import { fileWatcherService } from './services/FileWatcherService'
import { directoryWatcherService } from './services/DirectoryWatcherService'
import { terminalService } from './services/TerminalService'
import { settingsService } from './services/SettingsService'
import { globalSettingsService } from './services/GlobalSettingsService'
import { loggingService, logger } from './services/LoggingService'
import { logNodePtyBinding } from './utils/logNodePtyBinding'
import { announceEngineIdentity } from './services/engine/engineIdentity'
import { browserEngineArgs, webviewTagEnabled, webviewWindowPreferences } from './services/browser/webview/webviewMode'
import { runAppShutdown } from './appShutdown'
import { createQuitQuestion } from './quitQuestion'
import { createQuitGuard } from './utils/quitGuard'
import { relaunchIfRequested } from './utils/relaunchRequest'
import { MIN_WINDOW_SIZE } from './utils/mainWindowSize'
import { gitWatcherService } from './services/GitWatcherService'
import { gitPollingService } from './services/GitPollingService'
import { projectLockService } from './services/ProjectLockService'
import { installSafeConsole } from './utils/safeConsole'
import { openExternalSafeDetached } from './utils/openExternalSafe'
import { registerProcessCrashLogging } from './utils/processCrashLogging'
import { writeCrashFallbackLine } from './utils/crashFallbackLog'
import { installDefaultSessionPermissions } from './services/session/defaultSessionPermissions'
import { loadTestHooks } from './testHooks/loadTestHooks'
import { registerAppWebContents } from './ipc/appWebContents'
import { installMainWindowFrameWatch } from './services/session/mainWindowFrameWatch'
import { installMainWindowHardening, MAIN_WINDOW_SECURITY_PREFERENCES } from './services/session/mainWindowHardening'
import { installMenuLayer } from './services/menuLayer/menuLayerWindows'
import {
  registerAppCrashLogging,
  registerWindowErrorSignals,
  registerWindowResponsiveness
} from './utils/rendererCrashHandlers'
import { showWhenReady } from './utils/showWhenReady'

// Install safe console logging to prevent EPIPE crashes
// Must be called before any other code that uses console.log
installSafeConsole()
registerProcessCrashLogging()

// Pre-ready, at module scope: the one privileged-scheme registration (erfana-preview,
// erfana-local), the disk-cache cap and the deny-by-default webContents baseline (spec 025)
installBrowserBeforeReady(app)

// Packaged: leave the launching folder (possibly a cloned repo) as cwd, so no
// bare-name spawn can resolve into it (#250). Dev keeps the repo as cwd.
moveToSafeWorkingDirectory({
  isPackaged: app.isPackaged,
  platform: process.platform,
  execPath: process.execPath,
  userDataPath: () => app.getPath('userData'),
  chdir: (dir) => process.chdir(dir),
  warn: (message, context) => logger.warn(message, context)
})

// Strip --new-window flag to prevent infinite spawn loops
// Must happen before any window creation
const newWindowArgIndex = process.argv.indexOf('--new-window')
if (newWindowArgIndex !== -1) {
  process.argv.splice(newWindowArgIndex, 1)
}

/** The question about unsaved text and a busy terminal, before the window closes or the app quits. */
const quitQuestion = createQuitQuestion(() => app.quit())

/** Claude status handler bundle (#216); disposed on app shutdown. */
let claudeStatusHandlers: { dispose: () => Promise<void> } | null = null

/** HTML preview handler bundle (#74); disposed on app shutdown. */
let previewHandlers: PreviewHandlerBundle | null = null

// WebGL Command Line Switches (originally added for Electron 33+)
// Fixes WebGL context creation issues and terminal flickering in production builds
// TODO: Test if still needed with Electron 39+ (Chromium 142)
app.commandLine.appendSwitch('enable-webgl')
app.commandLine.appendSwitch('enable-webgl2-compute-context')
app.commandLine.appendSwitch('ignore-gpu-blocklist')

/**
 * Builds the extra renderer arguments for this launch.
 *
 * The flag is read back by the preload script from `process.argv` and re-exposed
 * to the renderer over the context bridge — the same mechanism the screenshot
 * overlay uses for its token, so the renderer can never set it, only the process
 * launcher can.
 *
 * Gated on `!app.isPackaged` as well as the env var, so a shipped build ignores
 * `ERFANA_E2E_FORCE_CRASH` outright.
 */
function buildAdditionalArguments(): string[] {
  const args: string[] = []
  if (!app.isPackaged && process.env.ERFANA_E2E_FORCE_CRASH === '1') {
    args.push(FORCE_CRASH_ARG)
  }
  // The e2e test hooks follow the same rule: a packaged build ignores the variable
  if (!app.isPackaged && process.env.ERFANA_E2E_TEST_HOOKS === '1') {
    args.push(TEST_HOOKS_ARG)
  }
  return [...args, ...browserEngineArgs()]
}

function createWindow(): BrowserWindow {
  // Pre-load title shown in the OS title bar / taskbar until the renderer takes over via document.title
  // (see ProjectManagementContext). Version is always shown for easy build identification.
  const windowTitle = `ERFANA v${app.getVersion()}`
  const webviewTag = webviewTagEnabled()
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    ...MIN_WINDOW_SIZE,
    show: false,
    autoHideMenuBar: true,
    title: windowTitle,
    roundedCorners: false,
    // Paint the app's own background before the renderer's first frame so the
    // window never flashes white on open (#60 D). Mirrors the renderer's
    // --color-brand-black; not a fix for the blank-window symptom itself.
    backgroundColor: '#161312',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      ...MAIN_WINDOW_SECURITY_PREFERENCES, // written out (engine plan S2, G-14); <webview> only on Erfana's own engine (A2/S3, G-15)
      ...webviewWindowPreferences(webviewTag),
      webgl: true,
      additionalArguments: buildAdditionalArguments()
    }
  })

  registerAppWebContents(mainWindow.webContents, 'main') // IPC gates trust it by identity and kind (025-NFR-001)
  installMainWindowFrameWatch(mainWindow.webContents, { webviewTag }) // log every sub-frame of the main window (#614)
  installMenuLayer(mainWindow) // menus and toasts over a live page, attached hidden now (#530 D14)
  registerWindowResponsiveness(mainWindow) // log renderer hangs for this window (log-only – see rendererCrashHandlers)

  // Log entry-module failures: renderer console errors and preload errors are
  // the only trace of a boot failure that happens before any renderer-side
  // handler exists (log-only — see rendererCrashHandlers).
  registerWindowErrorSignals(mainWindow)

  showWhenReady(mainWindow) // not at 'ready-to-show' alone: it may never come (#722)

  quitQuestion.attach(mainWindow)

  mainWindow.webContents.setWindowOpenHandler((details) => {
    openExternalSafeDetached(details.url)
    return { action: 'deny' }
  })

  // Lock the main renderer to its initial URL. Any navigation attempt
  // (planted href, deep-link, the area-select hash route, etc.) is denied
  // so the main editor cannot be coerced into mounting the area-select
  // overlay UI (#164 lens-review F[7]).
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const currentUrl = mainWindow.webContents.getURL()
    if (url !== currentUrl) {
      logger.warn('Blocked main-window will-navigate', { from: currentUrl, to: url })
      event.preventDefault()
    }
  })

  // Cleanup services when webContents is destroyed (window close - issue #59). A reload keeps the
  // webContents: the did-navigate hooks below end its file watches and its open project (#485)
  const webContentsId = mainWindow.webContents.id

  // Previews and browser tabs belong to a WINDOW, so they are reaped when the window
  // goes — as watchers, terminals and git are below. Left to the `before-quit`
  // disposer, which runs AFTER the window was destroyed, every view was detached
  // from a dead window, and a second window's views would have leaked.
  const previewWindowId = mainWindow.id
  mainWindow.on('closed', () => {
    void closeBrowserWindow(previewWindowId) // spec 025: a tab belongs to its window
    void previewHandlers?.closeWindow(previewWindowId).catch((error) => {
      logger.warn('Preview teardown on window close failed', {
        windowId: previewWindowId,
        error: error instanceof Error ? error.message : String(error)
      })
    })
  })
  // A window-edge drag hides this window's previews until they settle (#124).
  mainWindow.on('will-resize', () => previewHandlers?.setResizeHold(previewWindowId, true))
  mainWindow.on('resized', () => previewHandlers?.setResizeHold(previewWindowId, false))

  // File watches end with the page that holds them: on a navigation or reload, and on destroy (#478 G2)
  wireWatchOwner(mainWindow.webContents, fileWatcherService)
  // So does the open project, or reopening it after a reload is a no-op with an empty tree (#485)
  wireProjectOwner(mainWindow.webContents, projectService)
  mainWindow.webContents.on('destroyed', () => {
    logger.info('WebContents destroyed, cleaning up services', { webContentsId })

    // Issue #59: close the project (session, its services, the lock). Otherwise the same-project
    // check makes reopening it in a new window a 'noop', leaving an empty file tree.
    projectService
      .close({ senderId: webContentsId, reason: 'window-destroyed' })
      .catch((err) => {
        logger.error('Error closing project', redactedLogError(err))
      })

    directoryWatcherService.cleanupForWebContentsId(webContentsId).catch((err) => {
      logger.error('Error cleaning up directory watchers', err instanceof Error ? err : undefined)
    })

    // Cleanup terminals owned by this webContents (synchronous)
    try {
      terminalService.cleanupForWebContentsId(webContentsId)
    } catch (err) {
      logger.error('Error cleaning up terminals', err instanceof Error ? err : undefined)
    }

    // Cleanup git watcher (async fire-and-forget pattern - issue #106)
    gitWatcherService.cleanupForWebContentsId(webContentsId).catch((err) => {
      logger.error('Error cleaning up git watcher', err instanceof Error ? err : undefined)
    })

    // Cleanup git polling (synchronous - issue #106)
    try {
      gitPollingService.cleanupForWebContentsId(webContentsId)
    } catch (err) {
      logger.error('Error cleaning up git polling', err instanceof Error ? err : undefined)
    }

    logger.info('Service cleanup initiated for webContents', { webContentsId })
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

/**
 * Tell the user, once, that start-up had to fall back.
 *
 * Non-blocking by design: the box is a sheet on the main window (macOS) or a
 * window-modal dialog, opened only after the window is first shown, and nothing
 * awaits it – start-up, the renderer and an automated launch (e2e) all carry on
 * without anyone clicking it. It only appears when an init step failed, which a
 * healthy launch never does. The "saved to crash.log" sentence is only added
 * when the fallback line was actually written.
 */
function showStartupProblems(win: BrowserWindow, problems: string[], detailsSaved: boolean): void {
  const detailsLine = detailsSaved
    ? `Details were saved to crash.log in the ${LOGS_DIR_RELATIVE} folder in your home folder.`
    : 'Details could not be saved to a file.'
  win.once('show', () => {
    if (win.isDestroyed()) return
    dialog
      .showMessageBox(win, {
        type: 'warning',
        title: 'Erfana started with problems',
        message: 'Erfana started with problems',
        detail: `${problems.join('\n\n')}\n\nErfana will keep running. ${detailsLine}`,
        buttons: ['OK']
      })
      .catch((error: unknown) => {
        logger.warn('Could not show the start-up problems message', {
          error: error instanceof Error ? error.message : String(error)
        })
      })
  })
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  await loadTestHooks() // e2e builds only, before any timer on mainClock (spec 025 § 12)
  app.setName('ERFANA') // shows in the macOS menu bar

  // Windows: record which conpty.node node-pty loaded (patched build vs prebuild, #305)
  logNodePtyBinding()

  // ERFANA_DIAG_SKIP_TREE_KILL is honoured in dev builds and e2e only; a packaged build
  // ignores it, so an environment variable cannot change quit cleanup there (#305)
  terminalService.allowDiagnostics(!app.isPackaged)

  // Deny every page permission except the camera preview (Electron grants all by default)
  installDefaultSessionPermissions(session.defaultSession)
  installMainWindowHardening(app) // only the main window attaches a <webview>; it has one frame (engine plan S2, G-12)

  // Application menu with Edit roles: native clipboard, so Cmd+C/V work in textarea and input elements
  installApplicationMenu(projectService.session)

  // Set app user model id for windows. Must equal the installer's appId so the running window
  // groups with its pinned shortcut (and any future toast notifications resolve the app name/icon).
  electronApp.setAppUserModelId(APP_ID)

  // Development: F12 toggles DevTools (@electron-toolkit/utils). Packaged: Cmd/Ctrl+R never reloads the window
  app.on('browser-window-created', (_, window) => {
    if (is.dev) optimizer.watchWindowShortcuts(window)
    else watchPackagedShortcuts(window.webContents)
  })

  // A failure here must not leave a windowless process: each step falls back
  // (in-memory default settings, console logging), the failure is written to
  // the crash fallback file, and start-up carries on to the window. The user
  // is told once, by a non-blocking message box once the window is shown.
  const startupProblems: string[] = []
  let startupDetailsSaved = false

  // Initialize global settings service (creates ~/.erfana/settings.json if needed).
  // On failure the service keeps the in-memory defaults it was built with.
  try {
    await globalSettingsService.initialize()
  } catch (error) {
    startupDetailsSaved = writeCrashFallbackLine('[crash] startup-settings-init', error) || startupDetailsSaved
    startupProblems.push(
      'Your saved settings could not be loaded, so default settings are in use. Your settings file is not changed until you change a setting, and a copy of it is kept first.'
    )
  }
  const resetNotice = globalSettingsService.takeResetNotice()
  if (resetNotice !== null) {
    startupDetailsSaved =
      writeCrashFallbackLine('[crash] startup-settings-reset', new Error('Global settings file was damaged; defaults written')) ||
      startupDetailsSaved
    startupProblems.push(resetNotice)
  }

  // Initialize logging service (after global settings so level is loaded).
  // On failure the service has already switched itself to console logging.
  try {
    await loggingService.initialize()
  } catch (error) {
    startupDetailsSaved = writeCrashFallbackLine('[crash] startup-logging-init', error) || startupDetailsSaved
    startupProblems.push('The log files could not be set up, so activity is not being recorded to disk.')
  }
  announceEngineIdentity(app) // the ENGINE: line in the log (plan S3) and the About box (A13), once logs are set up

  // Record renderer / child-process deaths (#60 E). Registered once, app-wide,
  // so it also covers the overlay windows, the PDF/DOCX render window and the
  // DOCX utilityProcess. Log-only: no reload, no dialog, no relaunch.
  registerAppCrashLogging()

  // Wire up git polling service coordination with watcher service (DIP pattern)
  gitPollingService.setWatcherCoordination(
    () => gitWatcherService.getLastEventTimestamp(),
    () => gitWatcherService.isWatching()
  )

  // An open file whose parent folder is renamed, moved or deleted outside the
  // app is seen only by the project watcher (a single-file watch hears nothing),
  // so its removals are handed to the single-file watches
  directoryWatcherService.onPathsRemoved((removedPaths) =>
    fileWatcherService.handleAncestorRemovals(removedPaths)
  )
  // ...and where it cannot tell (a pause lost the paths, or the file's folder is
  // filtered out), the single-file watches check the disk (#252)
  directoryWatcherService.onRemovalsLost((root, isOwnRemoval) => {
    fileWatcherService
      .checkWatchedFilesUnder(root, isOwnRemoval)
      .catch((error: unknown) => logger.error('Re-checking open files failed', redactedLogError(error)))
  })
  fileWatcherService.watchUnseenFiles(directoryWatcherService)
  // A watcher can die silently in sleep: re-arm every watch on wake (#478 G8)
  wirePowerResume(powerMonitor, fileWatcherService)

  // Register IPC handlers. Every global channel is gated on the app's own
  // top-level renderer by construction: the handlers register through
  // `src/main/ipc/registry.ts`, and an ESLint rule stops `ipcMain` being
  // imported anywhere else (sd-074b §7). There is no install step to forget and
  // no ordering to get wrong.
  registerFileHandlers()
  registerFileWatcherHandlers(projectService.session)
  registerDirectoryWatcherHandlers()
  registerSettingsHandlers()
  registerTerminalHandlers(projectService.session)
  registerImportHandlers()
  registerDocumentImportHandlers()
  registerGitHandlers()
  registerGitWatcherHandlers()
  registerPdfHandlers()
  registerDocxHandlers()
  registerScreenshotHandlers()
  registerShellHandlers()
  registerSystemHandlers()
  registerCameraHandlers()
  registerGlobalSettingsHandlers()
  registerLoggingHandlers()
  registerProjectLockHandlers()
  registerBeyondProjectHandlers(projectService.session)
  registerTranscriptionHandlers()
  registerClipboardHandlers()
  registerImageExportHandlers()
  // Open in default browser (#124): sender-gated, confined to the open project.
  registerBrowserHandlers()
  // Images referenced from Markdown (#71): sender-gated, confined to the open project.
  registerMarkdownImageHandlers(projectService.session)
  // Per-terminal Claude Code context status bar (#216). Uses the same
  // terminalService singleton so it can look up the main-owned PTY pid + cwd.
  claudeStatusHandlers = registerClaudeStatusHandlers(terminalService)
  // Running HTML preview (#74). Project path + settings come from main-owned
  // singletons; the graph (WebContentsView sessions, allowlist, watchers) is
  // built inside the composition root.
  previewHandlers = registerPreviewHandlers({
    getProjectPath: () => fileService.getProjectPath(),
    // Main-side teardown on project switch (until this seam had a producer,
    // only the renderer's own `preview:close` tore views down – sd-074b §4.9),
    // and the project the `file-comment:*` family confines to (spec 024).
    session: projectService.session,
    globalSettings: globalSettingsService
  })

  // Route View-menu zoom to a focused previewed page: with one focused, Cmd/Ctrl-+
  // would otherwise zoom the window and the page at once. Late-bound, because the
  // menu is installed before this graph exists.
  setPreviewZoomHandler((step) => previewHandlers?.zoomFocused(step) ?? Promise.resolve(false))
  // Reload, likewise: the active preview tab, not Erfana with its project and tabs.
  setPreviewReloadHandler((windowId, ignoreCache) => previewHandlers?.reloadShown(windowId, ignoreCache) ?? false)
  // Built-in browser (spec 025): profiles, project-switch teardown, erfana-local refused here
  installBrowserAfterReady({ defaultSession: session.defaultSession, projectSession: projectService.session, lockService: projectLockService, terminalOutput: terminalService, commentAccess: previewHandlers.commentAccess })

  // RELIABILITY FIX (todo012): Clean up stale projects on startup
  // This runs asynchronously but doesn't block window creation
  settingsService.cleanupStaleProjects().catch((error) => {
    logger.error('Failed to cleanup stale projects on startup', error instanceof Error ? error : undefined)
  })

  // Cleanup old logs (fire-and-forget, 7-day retention)
  loggingService.cleanupOldLogs().catch((error) => {
    logger.error('Failed to cleanup old logs', error instanceof Error ? error : undefined)
  })

  // Fire-and-forget stale lock cleanup - doesn't block startup
  projectLockService.cleanupStaleLocks().catch((error) => {
    logger.error('Failed to cleanup stale locks', error instanceof Error ? error : undefined)
  })

  // Create main window
  const startupWindow = createWindow()

  if (startupProblems.length > 0) {
    showStartupProblems(startupWindow, startupProblems, startupDetailsSaved)
  }

  // Fire-and-forget: detect system dependencies for LiteParse document import
  // Runs async after window creation so it doesn't block startup. The service
  // maps the found tools' extensions into the converter registry, caches the
  // result for `import:toolStatus`, and broadcasts `import:dependenciesReady`
  // to every window (#250).
  importToolStatusService.getStatus().catch((error) => {
    logger.error('Failed to detect document import dependencies', error instanceof Error ? error : undefined)
  })

  // The page's side of the quit question
  registerQuitHandlers(quitQuestion.answer)
  registerQuitListeningHandler(quitQuestion.setListening)

  // macOS dock menu with "New Window" option
  if (process.platform === 'darwin') {
    const dockMenu = Menu.buildFromTemplate([
      {
        label: 'New Window',
        click: (): void => {
          spawnNewInstance()
        }
      }
    ])
    app.dock?.setMenu(dockMenu)
  }

  // Windows taskbar jump list with "New Window" task
  if (process.platform === 'win32') {
    app.setJumpList([
      {
        type: 'tasks',
        items: [
          {
            type: 'task',
            title: 'New Window',
            description: 'Open a new Erfana window',
            program: process.execPath,
            args: '--new-window',
            iconPath: process.execPath,
            iconIndex: 0
          }
        ]
      }
    ])
  }

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    // Not during the shutdown: a window would reopen the project and retake its lock (#305)
    if (quitGuard.isShuttingDown()) return
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed
// Note: On macOS, apps typically stay active but we want consistent quit behavior
// since confirmation already happened via close handler
app.on('window-all-closed', () => {
  // Destroying the window inside the quit sequence lands here; a second app.quit()
  // would make Electron emit another before-quit while the shutdown is running (#305)
  quitGuard.handleWindowAllClosed(() => app.quit())
})

// A LibreOffice detection probe still running at quit must not outlive the app.
app.on('will-quit', killActiveLibreOfficeProbes)

// Pattern B (F11): preventDefault + sequenced shutdown (appShutdown.ts) guarantees lock release before exit.
// quitGuard (utils/quitGuard.ts) prevents the second before-quit Electron emits and keeps
// window-all-closed from calling app.quit() while the shutdown runs.
const quitGuard = createQuitGuard()

app.on('before-quit', (event): Promise<void> | undefined => {
  if (!quitGuard.isShuttingDown() && quitQuestion.askBeforeQuit()) {
    event.preventDefault()
    return
  }
  // Always prevented: Electron emits a second before-quit when the quit-confirm handler
  // destroys the window (window-all-closed -> app.quit()). Letting that one through
  // quits 1 ms after the shutdown started, before any disposer finishes (#305). The
  // only way out is app.exit(0), which runQuitSequence always reaches.
  if (!quitGuard.handleBeforeQuit(event)) return
  relaunchIfRequested()
  return runAppShutdown({ claudeStatus: claudeStatusHandlers, previews: previewHandlers })
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
