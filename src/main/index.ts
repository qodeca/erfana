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
import { registerQuitHandlers } from './ipc/quit-handlers'
import { registerProjectLockHandlers } from './ipc/project-lock-handlers'
import { registerBeyondProjectHandlers } from './ipc/beyond-project-handlers'
import { registerTranscriptionHandlers } from './ipc/transcription-handlers'
import { whisperModelManager } from './services/WhisperModelManager'
import { registerClipboardHandlers } from './ipc/clipboard-handlers'
import { registerImageExportHandlers } from './ipc/image-export-handlers'
import { registerBrowserHandlers } from './ipc/browser-handlers'
import { registerMarkdownImageHandlers } from './ipc/markdown-image-handlers'
import { registerClaudeStatusHandlers } from './ipc/claude-status-handlers'
import { registerPreviewHandlers, type PreviewHandlerBundle } from './ipc/preview-handlers'
import { closeBrowserWindow, disposeBrowserForQuit, installBrowserAfterReady, installBrowserBeforeReady } from './services/browser/browserAppSetup'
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
import { createQuitGuard } from './utils/quitGuard'
import { cancelRelaunch, relaunchIfRequested } from './utils/relaunchRequest'
import { MIN_WINDOW_SIZE } from './utils/mainWindowSize'
import { disposeWithin } from './utils/disposeWithin'
import { armLastResortExit, LAUNCHER_WAIT_MS, runQuitSequence, waitBounded } from './utils/quitSequence'
import { QUIT_TRACE_FILE, startConptyHostReaper } from './services/conptyHostReaper'
import { gitWatcherService } from './services/GitWatcherService'
import { gitPollingService } from './services/GitPollingService'
import { projectLockService } from './services/ProjectLockService'
import { gitStatusService } from './services/GitStatusService'
import { installSafeConsole } from './utils/safeConsole'
import { openExternalSafeDetached } from './utils/openExternalSafe'
import { registerProcessCrashLogging } from './utils/processCrashLogging'
import { writeCrashFallbackLine } from './utils/crashFallbackLog'
import { isBenignShutdownTimerError } from './utils/isBenignShutdownTimerError'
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

// Quit confirmation state
let isQuitting = false
let mainWindowRef: BrowserWindow | null = null
/** True while the main window reports that it does not answer: it cannot show the quit question then. */
let mainWindowHung = false

/**
 * How long the close flow waits for the renderer's `quit:confirmResponse`
 * before deciding on its own (#60).
 *
 * The confirmation is a renderer round-trip, so a dead renderer never answers.
 * Without a bound the `isQuitting` latch stays set with the window still open:
 * the first close click appears to do nothing and only the second one — which
 * short-circuits on the latch — actually closes.
 *
 * The deadline only *forces* the close when the renderer is provably gone
 * ({@link isRendererGone}). Silence from a live renderer means the user is
 * reading the unsaved-changes dialog, and closing under them would destroy
 * their work; that case is logged and keeps waiting. Two seconds is long
 * enough for a healthy renderer to answer the handshake.
 */
const QUIT_CONFIRM_TIMEOUT_MS = 2_000

/**
 * Pending confirmation deadline, cleared as soon as the renderer answers.
 *
 * ONE timer for the process, because this app opens ONE main window
 * (`createWindow` is called once at startup and once from macOS `activate` when
 * none is open, and `mainWindowRef` is likewise a single slot). Were a second
 * window ever added, a second close would overwrite this handle and the first
 * window's deadline would be cancelled instead of its own — at which point this
 * belongs in per-window state, not a module variable.
 */
let quitConfirmTimer: ReturnType<typeof setTimeout> | null = null

/** Cancels the pending confirmation deadline, if any. */
function cancelQuitConfirmTimeout(): void {
  if (quitConfirmTimer === null) return
  clearTimeout(quitConfirmTimer)
  quitConfirmTimer = null
}

/**
 * Whether the window's renderer can no longer run JavaScript, and therefore
 * can never answer an IPC round trip.
 *
 * `isCrashed()` is the discriminator that keeps the close timeout safe: a live
 * renderer that stays silent is deliberating over the confirm dialog, a gone
 * one will never reply.
 *
 * @param win - The window whose renderer is being checked
 */
function isRendererGone(win: BrowserWindow): boolean {
  // Reading `win.webContents` off a destroyed window throws, so test the
  // window first.
  if (win.isDestroyed()) return true
  const { webContents } = win
  return webContents.isDestroyed() || webContents.isCrashed()
}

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

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.on('unresponsive', () => {
    mainWindowHung = true
  })
  mainWindow.on('responsive', () => {
    mainWindowHung = false
  })

  // Handle window close with confirmation
  mainWindow.on('close', (event) => {
    if (isQuitting) return
    // Nobody can answer a confirmation when the renderer is gone: destroyed
    // (E2E teardown) or crashed (#60). Let the close proceed instead of
    // latching the quit state and swallowing the click.
    if (isRendererGone(mainWindow)) return
    event.preventDefault()
    isQuitting = true
    mainWindow.webContents.send('quit:requested', { reason: 'close' })

    // Bound the wait on the renderer's answer (#60) — see QUIT_CONFIRM_TIMEOUT_MS.
    cancelQuitConfirmTimeout()
    quitConfirmTimer = setTimeout(() => {
      quitConfirmTimer = null
      // The renderer answered "cancel" in the meantime — nothing to force.
      if (!isQuitting) return

      // A throw here would be an uncaught exception inside a timer callback,
      // i.e. a main-process crash on the quit path.
      try {
        if (!isRendererGone(mainWindow)) {
          // The renderer is alive, so the silence is a decision in progress:
          // the confirm dialog is up and the user is reading it. Forcing the
          // close here would discard unsaved work, so leave a trail and keep
          // waiting — the answer still arrives through registerQuitHandlers.
          logger.warn('Quit confirmation still pending after timeout; renderer is alive', {
            timeoutMs: QUIT_CONFIRM_TIMEOUT_MS
          })
          return
        }

        logger.warn('No quit confirmation from renderer (renderer gone), closing anyway', {
          timeoutMs: QUIT_CONFIRM_TIMEOUT_MS
        })
        if (!mainWindow.isDestroyed()) mainWindow.destroy()
        app.quit()
      } catch (error) {
        logger.error(
          'Error closing window after quit-confirmation timeout',
          error instanceof Error ? error : undefined
        )
      }
    }, QUIT_CONFIRM_TIMEOUT_MS)
  })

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
  // disposer, which runs AFTER `mainWindowRef.destroy()`, every view was detached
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

  // Store reference for quit handling
  mainWindowRef = mainWindow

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

  // Register quit confirmation handler
  registerQuitHandlers((proceed) => {
    // The renderer answered — the close-timeout fallback is no longer needed.
    cancelQuitConfirmTimeout()
    try {
      if (proceed && mainWindowRef && !mainWindowRef.isDestroyed()) {
        mainWindowRef.destroy()
        app.quit()
      } else {
        isQuitting = false
        cancelRelaunch() // the user stays: a later quit must not start the app again
      }
    } catch (error) {
      logger.error('Error during quit', error instanceof Error ? error : undefined)
      isQuitting = false // Reset flag to allow retry
    }
  })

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

// Cleanup file watchers, directory watchers, terminals, git watchers, and project locks before app quits.
// Pattern B (F11): preventDefault + sequenced shutdown guarantees lock release before exit.
// quitGuard (utils/quitGuard.ts) prevents the second before-quit Electron emits and keeps
// window-all-closed from calling app.quit() while the shutdown runs.
const SHUTDOWN_TIMEOUT_MS = 2_000

/**
 * Bound on the priority lock release (#60).
 *
 * The release still runs first — the next launch must not wait out heartbeat
 * staleness — but a disposer that never settles (an unreachable network share,
 * a wedged fsync) used to keep `before-quit` awaiting forever, so `app.exit(0)`
 * was never reached and the app stayed alive with no window. Short, because it
 * is a local file unlink on the happy path.
 */
const LOCK_DISPOSE_TIMEOUT_MS = 1_000
const quitGuard = createQuitGuard()

/**
 * Shutdown-scoped uncaught-exception guard.
 *
 * During teardown a chokidar `awaitWriteFinish` throttle timer (FileWatcherService)
 * can call `setTimeout` just as Node's timer subsystem is being dismantled, throwing
 * a synchronous "reading 'expiry'" TypeError from `node:internal/timers`. We're
 * already exiting, so it's benign – but as an uncaught exception it crashes the main
 * process and leaves file handles locked (the e2e `EBUSY` teardown timeout on Windows).
 *
 * Registering ANY `uncaughtException` listener also suppresses Electron's native crash
 * dialog (Electron only shows it when it is the sole listener), so this handler is
 * installed only for the shutdown window – normal-operation crashes keep the dialog.
 */
function handleShutdownException(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  if (isBenignShutdownTimerError(err)) {
    logger.warn('Suppressed benign timer race during shutdown (chokidar awaitWriteFinish throttle)', {
      error: message
    })
    return
  }
  logger.error(
    'Uncaught exception during shutdown',
    err instanceof Error ? err : undefined,
    { error: message }
  )
}

/**
 * Sends a quit from the menu, the keyboard, the Dock or a restart through the window's close handler, so it asks
 * about unsaved text and a busy terminal like the close button does (DT-002). The confirmed answer destroys the
 * window before it quits, so that second `before-quit` finds no window and goes on.
 *
 * @returns true when the window was asked, or its question is still open; false when nobody can answer: no window,
 * a dead page, or a second quit while the window hangs
 */
function askBeforeQuit(): boolean {
  if (mainWindowRef === null || isRendererGone(mainWindowRef)) return false
  if (isQuitting) return !mainWindowHung
  mainWindowRef.close()
  return true
}

app.on('before-quit', (event): Promise<void> | undefined => {
  if (!quitGuard.isShuttingDown() && askBeforeQuit()) {
    event.preventDefault()
    return
  }
  // Always prevented: Electron emits a second before-quit when the quit-confirm handler
  // destroys the window (window-all-closed -> app.quit()). Letting that one through
  // quits 1 ms after the shutdown started, before any disposer finishes (#305). The
  // only way out is app.exit(0), which runQuitSequence always reaches.
  if (!quitGuard.handleBeforeQuit(event)) return
  relaunchIfRequested()
  // app.exit(0) below skips `will-quit`, so a running LibreOffice probe is killed here.
  killActiveLibreOfficeProbes()

  // Install the guard synchronously, before the first await, so an already-queued
  // chokidar read callback can't crash the process before the handler is registered.
  process.on('uncaughtException', handleShutdownException)

  // Last resort: a step that never settles must not leave the app un-quittable (the
  // guard blocks every later quit). Not unref'd.
  armLastResortExit(() => app.exit(0))
  let launcherDone: Promise<void> = Promise.resolve()

  return runQuitSequence(
    [
      () => {
        // Windows (#305): a hidden helper (started by a short launcher, so it outlives us)
        // that force-ends us if teardown hangs and then
        // ends every console host, terminal shell and process they started that is still
        // running. Started FIRST so a main thread that blocks in a disposer is still
        // force-ended, and outside the dispose race so it always runs. The quit moment it
        // records is the start of the shutdown; no terminal is created after it. What it
        // saw and ended is written to QUIT_TRACE_FILE in the log folder.
        terminalService.beginShutdown()
        const quitHelper = startConptyHostReaper({
          shells: terminalService.getLiveShells(),
          tracePath: join(loggingService.getLogsDir(), QUIT_TRACE_FILE),
          treeKillSkipped: terminalService.treeKillSkipped()
        })
        launcherDone = quitHelper.launcherDone
        logger.info('App quitting, cleaning up services', {
          quitHelperStarted: quitHelper.started,
          quitTrace: QUIT_TRACE_FILE
        })
      },
      // Priority: lock release runs first and alone, so the next launch can open
      // the project without waiting for heartbeat staleness — but bounded, so a
      // disposer that never settles cannot strand the process short of app.exit(0).
      () =>
        disposeWithin(
          'projectLockService.dispose()',
          () => projectLockService.dispose(),
          LOCK_DISPOSE_TIMEOUT_MS
        ),
      // Best-effort: the remaining disposers run together, bounded by the same helper the
      // lock release uses — so the timer is cleared on both branches and a timeout leaves a
      // log line instead of passing silently. `Promise.allSettled` swallows individual
      // failures so one bad disposer can't cancel the others.
      () =>
        disposeWithin(
          'best-effort disposers',
          async () => {
            await Promise.allSettled([
              globalSettingsService.flush(), // a setting changed just before the quit reaches disk (#694)
              fileWatcherService.dispose(),
              directoryWatcherService.dispose(),
              terminalService.dispose(),
              claudeStatusHandlers ? claudeStatusHandlers.dispose() : Promise.resolve(),
              previewHandlers ? previewHandlers.dispose() : Promise.resolve(),
              gitWatcherService.dispose(),
              gitStatusService.dispose(),
              disposeBrowserForQuit(), // spec 025: cookies reach disk, local-file servers close
              whisperModelManager.dispose() // aborts an in-flight download; its temp file goes now
            ])
          },
          SHUTDOWN_TIMEOUT_MS
        ),
      // Sync disposer — always runs after the race
      () => {
        gitPollingService.dispose()
        // electron-log writes synchronously, so this line is on disk before the process exits
        logger.info('App quit: disposers done, exiting')
      },
      // Last: the quit helper's launcher is inside libuv's kill-on-close job until it has
      // started the helper, so wait for it (bounded; it is usually long done by now). Only
      // the launcher is waited for, never the helper (#305)
      async () => {
        const { settled, waitedMs } = await waitBounded(launcherDone, LAUNCHER_WAIT_MS)
        logger.info('App quit: quit helper launcher wait', { settled, waitedMs })
      }
    ],
    () => app.exit(0),
    (error) =>
      logger.error('App quit: a shutdown step threw', error instanceof Error ? error : undefined, {
        error: error instanceof Error ? error.message : String(error)
      })
  )
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
