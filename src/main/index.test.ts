// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_ID } from '../shared/constants'

/**
 * Main Process Window Creation Tests
 *
 * Tests for window creation, title configuration, and app initialization.
 * Focus on user-facing functionality like version display in title bar.
 */

/**
 * Every test here runs `vi.resetModules()` and re-imports `./index`, which
 * pulls the WHOLE main-process module graph in again — a real, known cost, not
 * a pending timer or an un-awaited promise. Under the full workspace run that
 * repeated re-import can exceed the 5 s default on a loaded machine and time
 * out a test that passes comfortably in isolation. The extra headroom only
 * applies when the import is genuinely slow; a hung test still fails.
 */
vi.setConfig({ testTimeout: 20_000 })

/**
 * The quit helper is mocked for the whole file: the real one would start PowerShell on
 * Windows, take the test runner for the app, end its console hosts and force-end it
 * after the grace period (#305). One test replaces it with its own mock.
 */
const reaperMock = (): Record<string, unknown> => ({
  QUIT_TRACE_FILE: 'quit-cleanup.log',
  startConptyHostReaper: vi.fn(() => ({ started: false, launcherDone: Promise.resolve() }))
})
vi.mock('./services/conptyHostReaper', () => reaperMock())

/** The View menu's Reload, as the entry point wires it. */
const mockSetPreviewReloadHandler = vi.fn()

/** The built-in browser wiring; its own suite is browserAppSetup.test.ts. */
const mockBrowserAppSetup = {
  installBrowserBeforeReady: vi.fn(),
  installBrowserAfterReady: vi.fn(),
  closeBrowserWindow: vi.fn(),
  disposeBrowserForQuit: vi.fn(async () => undefined)
}

/** Renderer token file — the source of truth for the window's paint colour. */
const DESIGN_TOKENS_PATH = join(__dirname, '../renderer/src/styles/design-tokens.css')

/**
 * Parse `--color-brand-black` out of the renderer's design tokens.
 *
 * The main window's `backgroundColor` must equal it, otherwise the pre-paint
 * frame flashes a different colour than the app it is standing in for (#60 D).
 * Reading the token instead of hardcoding the hex means a token change fails
 * here rather than shipping a visible seam.
 */
function readBrandBlackToken(): string {
  const css = readFileSync(DESIGN_TOKENS_PATH, 'utf8')
  const match = /--color-brand-black:\s*(#[0-9a-fA-F]{3,8})\s*;/.exec(css)
  if (!match) {
    throw new Error(`--color-brand-black not found in ${DESIGN_TOKENS_PATH}`)
  }
  return match[1].toLowerCase()
}

/** Lets the `app.whenReady()` promise chain in `index.ts` run to completion. */
async function flushStartup(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

describe('Main Process - Window Creation', () => {
  let mockBrowserWindow: any
  let mockApp: any
  let mockIs: any
  const mockWatchWindowShortcuts = vi.fn()
  const mockWatchPackagedShortcuts = vi.fn()
  let createdWindow: any
  let mockRegisterAppCrashLogging: any
  let mockRegisterWindowResponsiveness: any
  let mockRegisterWindowErrorSignals: any
  let mockRegisterQuitHandlers: any
  let mockRegisterQuitListeningHandler: any
  let mockShowMessageBox: any
  let mockWriteCrashFallbackLine: any
  let mockRegisterProcessCrashLogging: any

  /** The page's `quit:listening` message: main asks only a page that hears it (CR-1). */
  function pageListens(listening = true): void {
    mockRegisterQuitListeningHandler.mock.calls[0][0](listening)
  }

  /** Runs the main window's listeners of one event. */
  function fireWindow(event: string, ...args: unknown[]): void {
    for (const [name, listener] of createdWindow.on.mock.calls) if (name === event) listener(...args)
  }

  beforeEach(() => {
    // Reset modules to allow fresh imports
    vi.resetModules()
    delete process.env.ERFANA_E2E_FORCE_CRASH
    delete process.env.ERFANA_E2E_TEST_HOOKS

    mockShowMessageBox = vi.fn(() => Promise.resolve({ response: 0 }))
    mockWriteCrashFallbackLine = vi.fn(() => true)
    mockRegisterProcessCrashLogging = vi.fn()
    vi.doMock('./utils/crashFallbackLog', () => ({
      writeCrashFallbackLine: mockWriteCrashFallbackLine
    }))
    // Process-wide listeners would pile up across the repeated re-imports here;
    // the wiring is asserted below, the behaviour in processCrashLogging.test.ts.
    vi.doMock('./utils/processCrashLogging', () => ({
      registerProcessCrashLogging: mockRegisterProcessCrashLogging
    }))

    // Mock BrowserWindow
    createdWindow = {
      on: vi.fn(),
      once: vi.fn(),
      show: vi.fn(),
      loadURL: vi.fn(),
      loadFile: vi.fn(),
      // #60: the close-confirmation timeout closes the window itself when the
      // renderer never answers.
      destroy: vi.fn(),
      // As Electron does: close() runs the window's own 'close' handler (DT-002)
      close: vi.fn(() => fireWindow('close', { preventDefault: vi.fn() })),
      isDestroyed: vi.fn(() => false),
      isMinimized: vi.fn(() => false),
      isVisible: vi.fn(() => true),
      webContents: {
        id: 1,
        setWindowOpenHandler: vi.fn(),
        on: vi.fn(), // Required for destroyed event handler (issue #59)
        // registerAppWebContents drops the id on 'destroyed'.
        once: vi.fn(),
        send: vi.fn(),
        isDestroyed: vi.fn(() => false),
        // #60: a crashed renderer can never answer the quit confirmation.
        isCrashed: vi.fn(() => false)
      }
    }

    mockBrowserWindow = vi.fn(function () { return createdWindow })
    // #216: registerClaudeStatusHandlers wires window-destroy cleanup over the
    // currently-open windows, so the BrowserWindow factory needs getAllWindows.
    ;(mockBrowserWindow as unknown as { getAllWindows: () => unknown[] }).getAllWindows = vi.fn(
      () => []
    )

    // Mock app
    mockApp = {
      getVersion: vi.fn(() => '0.3.7'),
      getName: vi.fn(() => 'ERFANA'),
      setName: vi.fn(),
      // Engine plan A13: the engine line goes into the native About panel at startup.
      setAboutPanelOptions: vi.fn(),
      // #60: the E2E crash flag is gated on an unpackaged build; tests that
      // exercise the packaged path flip this before importing ./index.
      isPackaged: false,
      whenReady: vi.fn(() => Promise.resolve()),
      on: vi.fn(),
      // #216: claude-status handler attaches/detaches a browser-window-created
      // listener for future-window cleanup.
      removeListener: vi.fn(),
      commandLine: {
        appendSwitch: vi.fn()
      },
      quit: vi.fn(),
      relaunch: vi.fn(),
      // #60: bounded before-quit shutdown must always reach app.exit(0).
      exit: vi.fn(),
      // Issue #156: Windows-only `app.setJumpList` is called from
      // src/main/index.ts:293 inside a `process.platform === 'win32'`
      // branch. On a Windows host the test runs hit that branch and the
      // call throws TypeError without this stub, cascading 21 file /
      // 151 test failures across the main project. Stub as a no-op
      // since the call site does not check the return value.
      setJumpList: vi.fn()
    }

    // Mock @electron-toolkit/utils
    mockIs = {
      dev: false,
      prod: true
    }

    // Mock electron module
    vi.doMock('electron', () => ({
      app: mockApp,
      shell: { openExternal: vi.fn() },
      BrowserWindow: mockBrowserWindow,
      // #478: a wake re-arms the file watches
      powerMonitor: { on: vi.fn() },
      dialog: { showMessageBox: mockShowMessageBox },
      Menu: {
        buildFromTemplate: vi.fn(() => ({})),
        setApplicationMenu: vi.fn()
      },
      ipcMain: {
        on: vi.fn(),
        handle: vi.fn(),
        removeHandler: vi.fn(),
        // The preview handlers dispose their `on` listeners through
        // registry.unregisterOn on quit, which calls removeListener.
        removeListener: vi.fn()
      },
      // #216: claude-status handler imports `webContents` for the targeted send.
      webContents: {
        fromId: vi.fn(() => null)
      },
      // #74: preview scheme registration runs at module load.
      protocol: { registerSchemesAsPrivileged: vi.fn() },
      session: { defaultSession: {} }
    }))

    // Mock default-session permission policy (covered by its own suite)
    vi.doMock('./services/session/defaultSessionPermissions', () => ({
      installDefaultSessionPermissions: vi.fn()
    }))

    // Mock the built-in browser wiring (covered by browserAppSetup.test.ts)
    vi.doMock('./services/browser/browserAppSetup', () => mockBrowserAppSetup)

    // Mock menu module
    vi.doMock('./menu', () => ({
      installApplicationMenu: vi.fn(),
      setPreviewZoomHandler: vi.fn(),
      setPreviewReloadHandler: mockSetPreviewReloadHandler,
      watchPackagedShortcuts: mockWatchPackagedShortcuts
    }))

    // Mock @electron-toolkit/utils
    vi.doMock('@electron-toolkit/utils', () => ({
      electronApp: {
        setAppUserModelId: vi.fn()
      },
      optimizer: {
        watchWindowShortcuts: mockWatchWindowShortcuts
      },
      is: mockIs
    }))

    // Mock icon
    vi.doMock('../../resources/icon.png?asset', () => ({
      default: '/path/to/icon.png'
    }))

    // Mock service modules
    vi.doMock('./services/FileService', () => ({
      fileService: {
        getProjectPath: vi.fn(() => null)
      }
    }))
    vi.doMock('./services/FileWatcherService', () => ({
      fileWatcherService: {
        dispose: vi.fn(),
        cleanupForWebContentsId: vi.fn(() => Promise.resolve()), // issue #59
        handleAncestorRemovals: vi.fn(), // save after a folder rename
        checkWatchedFilesUnder: vi.fn(() => Promise.resolve()), // #252
        watchUnseenFiles: vi.fn() // #252
      }
    }))
    vi.doMock('./services/DirectoryWatcherService', () => ({
      directoryWatcherService: {
        dispose: vi.fn(),
        setProjectPath: vi.fn(), // issue #59: clear project state on destroy
        cleanupForWebContentsId: vi.fn(() => Promise.resolve()), // issue #59
        onPathsRemoved: vi.fn(() => () => {}), // save after a folder rename
        onRemovalsLost: vi.fn(() => () => {}) // #252
      }
    }))
    vi.doMock('./services/TerminalService', () => ({
      terminalService: {
        dispose: vi.fn(),
        cleanupForWebContentsId: vi.fn(), // issue #59
        allowDiagnostics: vi.fn(), // #305
        beginShutdown: vi.fn(),
        getLiveShells: vi.fn(() => []),
        treeKillSkipped: vi.fn(() => false)
      }
    }))
    vi.doMock('./services/SettingsService', () => ({
      settingsService: {
        cleanupStaleProjects: vi.fn(() => Promise.resolve())
      }
    }))

    // Mock IPC handler registration
    vi.doMock('./ipc/file-handlers', () => ({
      registerFileHandlers: vi.fn(),
      // The session owner: the preview teardown subscribes, a destroyed window closes it
      projectService: {
        session: { onChange: vi.fn(() => () => {}) },
        close: vi.fn(() => Promise.resolve())
      }
    }))
    vi.doMock('./ipc/file-watcher-handlers', () => ({
      registerFileWatcherHandlers: vi.fn()
    }))
    vi.doMock('./ipc/directory-watcher-handlers', () => ({
      registerDirectoryWatcherHandlers: vi.fn()
    }))
    vi.doMock('./ipc/settings-handlers', () => ({
      registerSettingsHandlers: vi.fn()
    }))
    vi.doMock('./ipc/terminal-handlers', () => ({
      registerTerminalHandlers: vi.fn()
    }))
    vi.doMock('./ipc/import-handlers', () => ({
      registerImportHandlers: vi.fn(),
      registerDocumentImportHandlers: vi.fn()
    }))
    vi.doMock('./services/import', () => ({
      killActiveLibreOfficeProbes: vi.fn(),
      importToolStatusService: {
        getStatus: vi.fn().mockResolvedValue({
          libreOffice: 'missing',
          extensions: ['pdf'],
          throttled: false
        })
      }
    }))
    vi.doMock('../shared/ipc/import-channels', () => ({
      IMPORT_CHANNELS: {
        DOCUMENT: 'import:document',
        DOCUMENT_PROGRESS: 'import:documentProgress',
        DOCUMENT_CANCEL: 'import:documentCancel',
        GET_DOCUMENT_EXTENSIONS: 'import:getDocumentExtensions',
        DEPENDENCIES_READY: 'import:dependenciesReady'
      }
    }))
    vi.doMock('../shared/ipc/import-schema', () => ({}))
    vi.doMock('./ipc/git-handlers', () => ({
      registerGitHandlers: vi.fn()
    }))
    vi.doMock('./ipc/pdf-handlers', () => ({
      registerPdfHandlers: vi.fn()
    }))
    vi.doMock('./ipc/docx-handlers', () => ({
      registerDocxHandlers: vi.fn()
    }))
    vi.doMock('./ipc/global-settings-handlers', () => ({
      registerGlobalSettingsHandlers: vi.fn()
    }))

    // Mock GlobalSettingsService
    vi.doMock('./services/GlobalSettingsService', () => ({
      globalSettingsService: {
        takeResetNotice: vi.fn(() => null),
        initialize: vi.fn(() => Promise.resolve()),
        getSettings: vi.fn(() => ({ logging: { level: 'info', console: true } })),
        getSetting: vi.fn((key: string) => {
          if (key === 'logging') return { level: 'info', console: true }
          return undefined
        }),
        // Returns an unsubscribe, like the real service: the preview teardown
        // calls it on quit.
        onSettingsChanged: vi.fn(() => () => {}),
        flush: vi.fn(() => Promise.resolve())
      }
    }))

    // Mock LoggingService
    vi.doMock('./services/LoggingService', () => ({
      loggingService: {
        initialize: vi.fn(() => Promise.resolve()),
        cleanupOldLogs: vi.fn(() => Promise.resolve()),
        // the quit step reads it for the quit-helper trace path (#305)
        getLogsDir: vi.fn(() => '/tmp/erfana-test-logs'),
        info: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn(),
        error: vi.fn()
      },
      logger: {
        info: vi.fn(),
        debug: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        // #60: the crash/hang trail logs through the same logger object.
        fatal: vi.fn()
      }
    }))

    // Mock renderer crash/hang handlers (#60) — wiring is asserted here, the
    // handler behaviour itself in rendererCrashHandlers.test.ts.
    mockRegisterAppCrashLogging = vi.fn()
    mockRegisterWindowResponsiveness = vi.fn()
    mockRegisterWindowErrorSignals = vi.fn()
    vi.doMock('./utils/rendererCrashHandlers', () => ({
      registerAppCrashLogging: mockRegisterAppCrashLogging,
      registerWindowResponsiveness: mockRegisterWindowResponsiveness,
      registerWindowErrorSignals: mockRegisterWindowErrorSignals
    }))

    // Mock logging handlers
    vi.doMock('./ipc/logging-handlers', () => ({
      registerLoggingHandlers: vi.fn()
    }))

    // Mock quit handlers — the registered callback is the renderer's answer to
    // `quit:requested`, driven directly by the close-timeout tests (#60).
    mockRegisterQuitHandlers = vi.fn()
    mockRegisterQuitListeningHandler = vi.fn()
    vi.doMock('./ipc/quit-handlers', () => ({
      registerQuitHandlers: mockRegisterQuitHandlers,
      registerQuitListeningHandler: mockRegisterQuitListeningHandler
    }))

    // Mock project lock handlers
    vi.doMock('./ipc/project-lock-handlers', () => ({
      registerProjectLockHandlers: vi.fn()
    }))

    // Mock ProjectLockService
    vi.doMock('./services/ProjectLockService', () => ({
      projectLockService: {
        acquireLock: vi.fn(() => Promise.resolve({ status: 'acquired' })),
        releaseLock: vi.fn(() => Promise.resolve()),
        checkLock: vi.fn(() => Promise.resolve({ status: 'unlocked' })),
        requestFocus: vi.fn(() => Promise.resolve(true)),
        cleanupStaleLocks: vi.fn(() => Promise.resolve(0)),
        dispose: vi.fn(() => Promise.resolve())
      }
    }))

    // Mock GitWatcherService
    vi.doMock('./services/GitWatcherService', () => ({
      gitWatcherService: {
        dispose: vi.fn(() => Promise.resolve()),
        getLastEventTimestamp: vi.fn(() => 0),
        isWatching: vi.fn(() => false),
        cleanupForWebContentsId: vi.fn(() => Promise.resolve())
      }
    }))

    // Mock GitPollingService
    vi.doMock('./services/GitPollingService', () => ({
      gitPollingService: {
        dispose: vi.fn(),
        setWatcherCoordination: vi.fn(),
        cleanupForWebContentsId: vi.fn()
      }
    }))

    // Mock git-watcher-handlers
    vi.doMock('./ipc/git-watcher-handlers', () => ({
      registerGitWatcherHandlers: vi.fn()
    }))

    // Mock LocalWhisperService
    vi.doMock('./services/LocalWhisperService', () => ({
      localWhisperService: {
        transcribe: vi.fn()
      }
    }))

    // Mock WhisperModelManager
    vi.doMock('./services/WhisperModelManager', () => ({
      whisperModelManager: {
        ensureBinary: vi.fn(),
        ensureModel: vi.fn(),
        listInstalledModels: vi.fn(() => Promise.resolve([])),
        getModelInfo: vi.fn(() => ({ size: 0, installed: false })),
        deleteModel: vi.fn(),
        dispose: vi.fn(() => Promise.resolve())
      }
    }))

    // Mock GitStatusService — disposed as part of the before-quit shutdown (#60).
    vi.doMock('./services/GitStatusService', () => ({
      gitStatusService: {
        dispose: vi.fn(() => Promise.resolve())
      }
    }))

    // Mock claude-status handlers (#216) — its disposer joins the same
    // before-quit race, and the real one owns a chokidar watcher.
    vi.doMock('./ipc/claude-status-handlers', () => ({
      registerClaudeStatusHandlers: vi.fn(() => ({
        dispose: vi.fn(() => Promise.resolve())
      }))
    }))

    // Mock safe console
    vi.doMock('./utils/safeConsole', () => ({
      installSafeConsole: vi.fn()
    }))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    vi.resetModules()
    delete process.env.ERFANA_E2E_FORCE_CRASH
    delete process.env.ERFANA_E2E_TEST_HOOKS
  })

  describe('Watcher wiring (save after a folder rename)', () => {
    it('hands the project watcher’s removals to the single-file watches', async () => {
      await import('./index')
      await flushStartup()
      const { directoryWatcherService } = await import('./services/DirectoryWatcherService')
      const { fileWatcherService } = await import('./services/FileWatcherService')

      const onPathsRemoved = directoryWatcherService.onPathsRemoved as unknown as Mock
      expect(onPathsRemoved).toHaveBeenCalledTimes(1)
      const listener = onPathsRemoved.mock.calls[0][0] as (paths: readonly string[]) => void
      listener(['/proj/docs'])
      expect(fileWatcherService.handleAncestorRemovals).toHaveBeenCalledWith(['/proj/docs'])
    })

    it('re-checks the open files where the project watcher cannot tell (#252)', async () => {
      await import('./index')
      await flushStartup()
      const { directoryWatcherService } = await import('./services/DirectoryWatcherService')
      const { fileWatcherService } = await import('./services/FileWatcherService')

      // Removals a paused watch lost without their paths: check the disk under that root
      const onRemovalsLost = directoryWatcherService.onRemovalsLost as unknown as Mock
      expect(onRemovalsLost).toHaveBeenCalledTimes(1)
      const lost = onRemovalsLost.mock.calls[0][0] as (
        root: string,
        isOwnRemoval: (filePath: string) => boolean
      ) => void
      const isOwnRemoval = (): boolean => false
      lost('/proj', isOwnRemoval)
      expect(fileWatcherService.checkWatchedFilesUnder).toHaveBeenCalledWith('/proj', isOwnRemoval)

      // Files the project watcher cannot see: the project watcher itself says which those are
      const watchUnseen = fileWatcherService.watchUnseenFiles as unknown as Mock
      expect(watchUnseen).toHaveBeenCalledTimes(1)
      expect(watchUnseen).toHaveBeenCalledWith(directoryWatcherService)
    })
  })

  describe('Start-up failures keep the app alive', () => {
    async function failInit(which: 'settings' | 'logging' | 'both'): Promise<void> {
      const { globalSettingsService } = await import('./services/GlobalSettingsService')
      const { loggingService } = await import('./services/LoggingService')
      if (which !== 'logging') {
        ;(globalSettingsService.initialize as Mock).mockRejectedValue(
          new Error('settings dir is read-only')
        )
      }
      if (which !== 'settings') {
        ;(loggingService.initialize as Mock).mockRejectedValue(
          new Error('logs dir is a symlink')
        )
      }
    }

    it('registers the process-wide crash logging at module load', async () => {
      await import('./index')
      expect(mockRegisterProcessCrashLogging).toHaveBeenCalledTimes(1)
    })

    it.each(['settings', 'logging', 'both'] as const)(
      'still registers handlers and creates the window when %s init throws',
      async (which) => {
        await failInit(which)
        const { registerFileHandlers } = await import('./ipc/file-handlers')
        const { registerLoggingHandlers } = await import('./ipc/logging-handlers')

        await import('./index')
        await flushStartup()

        expect(registerFileHandlers).toHaveBeenCalledTimes(1)
        expect(registerLoggingHandlers).toHaveBeenCalledTimes(1)
        expect(mockBrowserWindow).toHaveBeenCalledTimes(1)
      }
    )

    /** Fires the window's one-time 'show' listener, as Electron does after ready-to-show. */
    function fireShow(): void {
      const call = createdWindow.once.mock.calls.find((c: unknown[]) => c[0] === 'show')
      expect(call).toBeDefined()
      call![1]()
    }

    it('writes a fallback crash line for each failed step', async () => {
      await failInit('both')

      await import('./index')
      await flushStartup()

      expect(mockWriteCrashFallbackLine).toHaveBeenCalledWith(
        '[crash] startup-settings-init',
        expect.any(Error)
      )
      expect(mockWriteCrashFallbackLine).toHaveBeenCalledWith(
        '[crash] startup-logging-init',
        expect.any(Error)
      )
    })

    it('tells the user with a non-blocking message box, only once the window is shown', async () => {
      await failInit('both')

      await import('./index')
      await flushStartup()

      // start-up finished and the window exists, but nothing has been shown yet
      expect(mockBrowserWindow).toHaveBeenCalledTimes(1)
      expect(mockShowMessageBox).not.toHaveBeenCalled()

      fireShow()

      expect(mockShowMessageBox).toHaveBeenCalledTimes(1)
      const [parent, options] = mockShowMessageBox.mock.calls[0]
      expect(parent).toBe(createdWindow)
      expect(options.title).toBe('Erfana started with problems')
      expect(options.detail).toContain('settings')
      expect(options.detail).toContain('log files')
      expect(options.detail).toContain('crash.log')
    })

    it('does not claim details were saved when the fallback write failed', async () => {
      mockWriteCrashFallbackLine.mockReturnValue(false)
      await failInit('logging')

      await import('./index')
      await flushStartup()
      fireShow()

      const { detail } = mockShowMessageBox.mock.calls[0][1]
      expect(detail).not.toContain('crash.log')
      expect(detail).toContain('could not be saved')
    })

    it('survives a message box that fails to open', async () => {
      mockShowMessageBox.mockRejectedValue(new Error('no display'))
      await failInit('settings')

      await import('./index')
      await flushStartup()

      expect(() => fireShow()).not.toThrow()
      await flushStartup()
    })

    it('tells the user that a damaged settings file was reset (DT-049)', async () => {
      const { globalSettingsService } = await import('./services/GlobalSettingsService')
      ;(globalSettingsService.takeResetNotice as Mock).mockReturnValueOnce('Your settings file was damaged.')

      await import('./index')
      await flushStartup()
      fireShow()

      expect(mockShowMessageBox).toHaveBeenCalledTimes(1)
      expect(mockShowMessageBox.mock.calls[0][1].detail).toContain('Your settings file was damaged.')
      expect(mockWriteCrashFallbackLine).toHaveBeenCalledExactlyOnceWith('[crash] startup-settings-reset', expect.any(Error))
    })

    it('shows no dialog and writes no fallback line when start-up is healthy', async () => {
      await import('./index')
      await flushStartup()

      expect(createdWindow.once).not.toHaveBeenCalledWith('show', expect.any(Function))
      expect(mockShowMessageBox).not.toHaveBeenCalled()
      expect(mockWriteCrashFallbackLine).not.toHaveBeenCalled()
    })
  })

  describe('Window shortcuts', () => {
    // The toolkit helper blocks Cmd/Ctrl+R in a packaged build, so an HTML preview never heard it there.
    it.each([
      ['a packaged build uses its own keys, not the helper', false, 0, 1],
      ['a development build keeps the helper', true, 1, 0]
    ])('%s', async (_name, dev, helper, own) => {
      mockIs.dev = dev
      mockWatchWindowShortcuts.mockClear()
      mockWatchPackagedShortcuts.mockClear()
      await import('./index')
      await flushStartup()
      const created = mockApp.on.mock.calls.filter(([event]: [string]) => event === 'browser-window-created')
      for (const [, listener] of created) listener({}, createdWindow)
      expect(mockWatchWindowShortcuts).toHaveBeenCalledTimes(helper)
      expect(mockWatchPackagedShortcuts).toHaveBeenCalledTimes(own)
    })
  })

  describe('Window Title Configuration', () => {
    it('should set title to "ERFANA v{version}" in production mode', async () => {
      // Set production mode
      mockIs.dev = false
      mockIs.prod = true

      // Import after mocks are set up
      await import('./index')

      // Verify BrowserWindow was called
      expect(mockBrowserWindow).toHaveBeenCalled()

      // Get the config passed to BrowserWindow
      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      // Verify title includes version in production
      expect(windowConfig.title).toBe('ERFANA v0.3.7')
    })

    it('should include the version in development mode too', async () => {
      // Set development mode
      mockIs.dev = true
      mockIs.prod = false

      // Import after mocks are set up
      await import('./index')

      // Verify BrowserWindow was called
      expect(mockBrowserWindow).toHaveBeenCalled()

      // Get the config passed to BrowserWindow
      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      // Pre-load title is "ERFANA v{version}" in all modes; the renderer takes
      // over with the project-aware title once the page loads.
      expect(windowConfig.title).toBe('ERFANA v0.3.7')
    })

    it('should read version from app.getVersion()', async () => {
      // Set production mode
      mockIs.dev = false
      mockIs.prod = true

      // Set a different version
      mockApp.getVersion.mockReturnValue('1.2.3')

      // Import after mocks are set up
      await import('./index')

      // Verify app.getVersion was called
      expect(mockApp.getVersion).toHaveBeenCalled()

      // Get the config passed to BrowserWindow
      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      // Verify title uses the version from app.getVersion()
      expect(windowConfig.title).toBe('ERFANA v1.2.3')
    })

    it('should handle different version formats correctly', async () => {
      // Set production mode
      mockIs.dev = false

      const versions = ['0.1.0', '1.0.0', '2.5.13', '10.20.30']

      for (const version of versions) {
        vi.clearAllMocks()
        vi.resetModules()

        mockApp.getVersion.mockReturnValue(version)

        // Re-setup mocks
        vi.doMock('electron', () => ({
          app: mockApp,
          shell: { openExternal: vi.fn() },
          BrowserWindow: mockBrowserWindow,
          // #478: a wake re-arms the file watches
          powerMonitor: { on: vi.fn() },
          Menu: {
            buildFromTemplate: vi.fn(() => ({})),
            setApplicationMenu: vi.fn()
          },
          ipcMain: {
            on: vi.fn(),
            handle: vi.fn(),
            removeHandler: vi.fn(),
            // The preview handlers dispose their `on` listeners through
            // registry.unregisterOn on quit, which calls removeListener.
            removeListener: vi.fn()
          },
          webContents: {
            fromId: vi.fn(() => null)
          },
          protocol: { registerSchemesAsPrivileged: vi.fn() },
          session: { defaultSession: {} }
        }))

        vi.doMock('./menu', () => ({
          installApplicationMenu: vi.fn(),
          setPreviewZoomHandler: vi.fn(),
          setPreviewReloadHandler: vi.fn(),
          watchPackagedShortcuts: vi.fn()
        }))

        vi.doMock('@electron-toolkit/utils', () => ({
          electronApp: { setAppUserModelId: vi.fn() },
          optimizer: { watchWindowShortcuts: vi.fn() },
          is: mockIs
        }))

        await import('./index')

        const windowConfig = mockBrowserWindow.mock.calls[0][0]
        expect(windowConfig.title).toBe(`ERFANA v${version}`)
      }
    })
  })

  describe('Window Configuration', () => {
    it('should create window with correct dimensions', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.width).toBe(1400)
      expect(windowConfig.height).toBe(900)
    })

    it('should create window with autoHideMenuBar enabled', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.autoHideMenuBar).toBe(true)
    })

    it('should create window with show: false initially', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      // Window should be hidden initially, shown in ready-to-show handler
      expect(windowConfig.show).toBe(false)
    })

    it('should set up ready-to-show handler', async () => {
      mockIs.dev = false

      await import('./index')

      // Verify 'on' was called with 'ready-to-show'
      expect(createdWindow.on).toHaveBeenCalledWith('ready-to-show', expect.any(Function))
    })

    // Regression: without a graphics card a hidden window may never draw, so 'ready-to-show' never comes (#722).
    it('shows the window once its page has loaded, also when ready-to-show never comes', async () => {
      mockIs.dev = false

      await import('./index')
      expect(createdWindow.show).not.toHaveBeenCalled()

      const contents = createdWindow.webContents
      const listeners = [...contents.on.mock.calls, ...contents.once.mock.calls]
      for (const [event, listener] of listeners) if (event === 'did-finish-load') listener()

      expect(createdWindow.show).toHaveBeenCalledTimes(1)
    })

    it('should set a backgroundColor so the window does not flash before first paint', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect('backgroundColor' in windowConfig).toBe(true)
      expect(typeof windowConfig.backgroundColor).toBe('string')
    })

    it('should paint the pre-load frame in the renderer --color-brand-black token', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      // A drifted hex here is a visible seam on every cold start, so the
      // assertion is against the token file rather than a copied literal.
      expect(String(windowConfig.backgroundColor).toLowerCase()).toBe(readBrandBlackToken())
    })
  })

  describe('Renderer Crash Instrumentation (#60)', () => {
    it('should register app-level crash logging exactly once', async () => {
      mockIs.dev = false

      await import('./index')

      expect(mockRegisterAppCrashLogging).toHaveBeenCalledTimes(1)
    })

    it('should register responsiveness logging for the created window', async () => {
      mockIs.dev = false

      await import('./index')

      expect(mockRegisterWindowResponsiveness).toHaveBeenCalledTimes(1)
      expect(mockRegisterWindowResponsiveness).toHaveBeenCalledWith(createdWindow)
    })

    it('should register entry-module error signals for the created window', async () => {
      mockIs.dev = false

      await import('./index')

      expect(mockRegisterWindowErrorSignals).toHaveBeenCalledTimes(1)
      expect(mockRegisterWindowErrorSignals).toHaveBeenCalledWith(createdWindow)
    })
  })

  describe('IPC identity gate', () => {
    it('should register the main window webContents as an Erfana window', async () => {
      mockIs.dev = false

      await import('./index')

      // Same module copy index.ts loaded: no reset between the two imports.
      const { isAppWebContents } = await import('./ipc/appWebContents')
      expect(isAppWebContents(createdWindow.webContents)).toBe(true)
      expect(createdWindow.webContents.once).toHaveBeenCalledWith('destroyed', expect.any(Function))
    })
  })

  describe('Close Confirmation Timeout (#60)', () => {
    /**
     * Mirrors `QUIT_CONFIRM_TIMEOUT_MS` in `src/main/quitQuestion.ts`. Advancing by this much is what makes the deadline fire; the
     * `- 1` case below is what proves it had not fired yet.
     */
    const QUIT_CONFIRM_TIMEOUT_MS = 2_000

    /** Runs `createWindow` and hands back its registered `close` handler. */
    async function loadAndGetCloseHandler(): Promise<(event: any) => void> {
      mockIs.dev = false
      await import('./index')
      await flushStartup()

      const handler = createdWindow.on.mock.calls.find(
        ([event]: [string]) => event === 'close'
      )?.[1]
      expect(handler).toBeInstanceOf(Function)
      pageListens()
      return handler
    }

    it('should ask the renderer to confirm before closing', async () => {
      const closeHandler = await loadAndGetCloseHandler()
      const event = { preventDefault: vi.fn() }

      closeHandler(event)

      expect(event.preventDefault).toHaveBeenCalledTimes(1)
      expect(createdWindow.webContents.send).toHaveBeenCalledWith('quit:requested', {
        reason: 'close'
      })
      expect(createdWindow.destroy).not.toHaveBeenCalled()
    })

    it('should close the project session when the window contents are destroyed', async () => {
      // Issue #59: without it the same-project check answers 'noop' for a new
      // window. The session close also releases the project lock.
      await loadAndGetCloseHandler()
      // Every 'destroyed' listener runs, as Electron would (the file watches wire their own, #478)
      const destroyed = createdWindow.webContents.on.mock.calls
        .filter(([event]: [string]) => event === 'destroyed')
        .map(([, listener]: [string, () => void]) => listener)
      expect(destroyed.length).toBeGreaterThan(0)
      const { projectService } = await import('./ipc/file-handlers')
      const { fileWatcherService } = await import('./services/FileWatcherService')

      for (const listener of destroyed) listener()

      expect(fileWatcherService.cleanupForWebContentsId).toHaveBeenCalledWith(createdWindow.webContents.id)

      expect(projectService.close).toHaveBeenCalledWith({
        senderId: createdWindow.webContents.id,
        reason: 'window-destroyed'
      })
    })

    it('should close on the FIRST click when the renderer has already crashed', async () => {
      // The reported defect: after a crash the click latched the quit state,
      // sent into the void and left the window open — only the second click
      // closed it.
      const closeHandler = await loadAndGetCloseHandler()
      createdWindow.webContents.isCrashed.mockReturnValue(true)
      const event = { preventDefault: vi.fn() }

      closeHandler(event)

      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(createdWindow.webContents.send).not.toHaveBeenCalledWith(
        'quit:requested',
        expect.anything()
      )
    })

    it('should not read webContents off a destroyed window', async () => {
      // Electron throws "Object has been destroyed" on the `webContents`
      // getter of a destroyed window, which is why `isRendererGone` tests
      // `isDestroyed()` FIRST. Reversing those two lines turns a close on a
      // torn-down window into an uncaught main-process exception.
      const closeHandler = await loadAndGetCloseHandler()
      createdWindow.isDestroyed.mockReturnValue(true)
      Object.defineProperty(createdWindow, 'webContents', {
        configurable: true,
        get() {
          throw new Error('Object has been destroyed')
        }
      })
      const event = { preventDefault: vi.fn() }

      expect(() => closeHandler(event)).not.toThrow()
      // Gone renderer: the close proceeds instead of latching the quit state.
      expect(event.preventDefault).not.toHaveBeenCalled()
    })

    it('should close anyway when a crashed renderer never answers', async () => {
      // Crash between the click and the deadline: the confirmation can never
      // arrive, so the bounded wait completes the close.
      const closeHandler = await loadAndGetCloseHandler()
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      expect(createdWindow.destroy).not.toHaveBeenCalled()

      createdWindow.webContents.isCrashed.mockReturnValue(true)
      vi.advanceTimersByTime(QUIT_CONFIRM_TIMEOUT_MS)

      expect(createdWindow.destroy).toHaveBeenCalledTimes(1)
      expect(mockApp.quit).toHaveBeenCalled()
    })

    it('should not force the close before the timeout elapses', async () => {
      const closeHandler = await loadAndGetCloseHandler()
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      createdWindow.webContents.isCrashed.mockReturnValue(true)
      vi.advanceTimersByTime(QUIT_CONFIRM_TIMEOUT_MS - 1)

      expect(createdWindow.destroy).not.toHaveBeenCalled()
    })

    it('should never force the close while the renderer is alive', async () => {
      // The user is reading the unsaved-changes dialog. Forcing the close here
      // would discard their work — the timeout must not fire on a live renderer.
      const closeHandler = await loadAndGetCloseHandler()
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      vi.advanceTimersByTime(60_000)

      expect(createdWindow.destroy).not.toHaveBeenCalled()
      expect(mockApp.quit).not.toHaveBeenCalled()
    })

    it('should still honour a late confirmation from a live renderer', async () => {
      const closeHandler = await loadAndGetCloseHandler()
      const onQuitResponse = mockRegisterQuitHandlers.mock.calls[0][0]
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      vi.advanceTimersByTime(60_000)
      onQuitResponse(true) // user finally picked "Quit"

      expect(createdWindow.destroy).toHaveBeenCalledTimes(1)
    })

    it('should not destroy an already-destroyed window on timeout', async () => {
      const closeHandler = await loadAndGetCloseHandler()
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      createdWindow.webContents.isDestroyed.mockReturnValue(true)
      createdWindow.isDestroyed.mockReturnValue(true)
      vi.advanceTimersByTime(QUIT_CONFIRM_TIMEOUT_MS)

      expect(createdWindow.destroy).not.toHaveBeenCalled()
      expect(mockApp.quit).toHaveBeenCalled()
    })

    it('should cancel the timeout when the renderer cancels the quit', async () => {
      const closeHandler = await loadAndGetCloseHandler()
      const onQuitResponse = mockRegisterQuitHandlers.mock.calls[0][0]
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      onQuitResponse(false) // user picked "Cancel" in the confirm dialog
      createdWindow.webContents.isCrashed.mockReturnValue(true) // crash afterwards
      vi.advanceTimersByTime(10_000)

      expect(createdWindow.destroy).not.toHaveBeenCalled()
    })

    it('should not double-destroy when the renderer confirms the quit', async () => {
      const closeHandler = await loadAndGetCloseHandler()
      const onQuitResponse = mockRegisterQuitHandlers.mock.calls[0][0]
      vi.useFakeTimers()

      closeHandler({ preventDefault: vi.fn() })
      onQuitResponse(true) // user picked "Quit"
      vi.advanceTimersByTime(10_000)

      expect(createdWindow.destroy).toHaveBeenCalledTimes(1)
    })
  })

  describe('Quit from the menu, the keyboard or a restart (DT-002)', () => {
    let listenersBefore: NodeJS.UncaughtExceptionListener[]

    beforeEach(() => {
      listenersBefore = process.listeners('uncaughtException')
    })
    afterEach(() => {
      for (const listener of process.listeners('uncaughtException')) {
        if (!listenersBefore.includes(listener)) process.removeListener('uncaughtException', listener)
      }
    })

    /** Starts the app; `quit()` is what Electron does on `app.quit()`, `answer` the user's answer to the question. */
    async function start() {
      await import('./index')
      await flushStartup()
      const beforeQuit = mockApp.on.mock.calls.find(([event]: [string]) => event === 'before-quit')![1]
      const respond = mockRegisterQuitHandlers.mock.calls[0][0] as (proceed: boolean) => void
      pageListens()
      createdWindow.destroy.mockImplementation(() => createdWindow.isDestroyed.mockReturnValue(true))
      const quit = async (): Promise<Mock> => {
        const preventDefault = vi.fn()
        await beforeQuit({ preventDefault })
        return preventDefault
      }
      const questions = (): number =>
        createdWindow.webContents.send.mock.calls.filter(([channel]: [string]) => channel === 'quit:requested').length
      return { quit, respond, questions }
    }

    it('asks the window first and does not shut down', async () => {
      const { quit, questions } = await start()
      expect(await quit()).toHaveBeenCalledTimes(1)
      expect(questions()).toBe(1)
      expect(mockApp.exit).not.toHaveBeenCalled()
    })

    it('shuts down once the user lets it', async () => {
      const { quit, respond } = await start()
      await quit()
      respond(true)
      expect(createdWindow.destroy).toHaveBeenCalledTimes(1)
      expect(mockApp.quit).toHaveBeenCalledTimes(1)
      await quit()
      expect(mockApp.exit).toHaveBeenCalledWith(0)
    })

    it('stays open after Cancel, and the next quit asks again', async () => {
      const { quit, respond, questions } = await start()
      await quit()
      respond(false)
      expect(createdWindow.destroy).not.toHaveBeenCalled()
      await quit()
      expect(questions()).toBe(2)
      expect(mockApp.exit).not.toHaveBeenCalled()
    })

    it('a second quit while the question is open neither asks again nor forces the quit', async () => {
      const { quit, questions } = await start()
      await quit()
      expect(await quit()).toHaveBeenCalledTimes(1)
      expect(questions()).toBe(1)
      expect(mockApp.exit).not.toHaveBeenCalled()
    })

    it('a second quit gets out of a window that hangs', async () => {
      const { quit } = await start()
      await quit()
      fireWindow('unresponsive')
      await quit()
      expect(mockApp.exit).toHaveBeenCalledWith(0)
    })

    it('a window that answers again keeps its question', async () => {
      const { quit } = await start()
      await quit()
      fireWindow('unresponsive')
      fireWindow('responsive')
      await quit()
      expect(mockApp.exit).not.toHaveBeenCalled()
    })

    it.each([
      ['a dead page', () => createdWindow.webContents.isCrashed.mockReturnValue(true)],
      ['no window', () => createdWindow.isDestroyed.mockReturnValue(true)]
    ])('quits at once with %s, which cannot answer', async (_name, lose) => {
      const { quit, questions } = await start()
      lose()
      await quit()
      expect(questions()).toBe(0)
      expect(mockApp.exit).toHaveBeenCalledWith(0)
    })

    it('Restart works on the recovery screen, where nobody listens', async () => {
      const { quit, questions } = await start()
      const { requestRelaunch } = await import('./utils/relaunchRequest')
      pageListens(false)
      requestRelaunch()
      await quit()
      expect(questions()).toBe(0)
      expect(mockApp.relaunch).toHaveBeenCalledTimes(1)
      expect(mockApp.exit).toHaveBeenCalledWith(0)
    })

    it('a restart the user cancelled does not come with a later quit', async () => {
      const { quit, respond } = await start()
      const { requestRelaunch } = await import('./utils/relaunchRequest')
      requestRelaunch()
      await quit()
      respond(false)
      await quit()
      respond(true)
      await quit()
      expect(mockApp.exit).toHaveBeenCalledWith(0)
      expect(mockApp.relaunch).not.toHaveBeenCalled()
    })

    it('a restart the user let through is handed to Electron before the exit', async () => {
      const { quit, respond } = await start()
      const { requestRelaunch } = await import('./utils/relaunchRequest')
      requestRelaunch()
      await quit()
      expect(mockApp.relaunch).not.toHaveBeenCalled()
      respond(true)
      await quit()
      expect(mockApp.relaunch).toHaveBeenCalledTimes(1)
      expect(mockApp.relaunch.mock.invocationCallOrder[0]).toBeLessThan(mockApp.exit.mock.invocationCallOrder[0])
    })
  })

  describe('Bounded Shutdown (#60)', () => {
    /**
     * Imports `index.ts`, returns its `before-quit` handler plus a cleanup that
     * removes the shutdown-scoped `uncaughtException` listener it installs —
     * leaving it attached would swallow failures in later tests.
     */
    async function loadAndGetBeforeQuit(): Promise<{
      run: (event: any) => Promise<void>
      cleanup: () => void
    }> {
      mockIs.dev = false
      const before = process.listeners('uncaughtException')
      await import('./index')
      await flushStartup()

      const handler = mockApp.on.mock.calls.find(
        ([event]: [string]) => event === 'before-quit'
      )?.[1]
      expect(handler).toBeInstanceOf(Function)
      // The shutdown starts once the user has let the window go
      createdWindow.isDestroyed.mockReturnValue(true)

      return {
        run: handler,
        cleanup: () => {
          for (const listener of process.listeners('uncaughtException')) {
            if (!before.includes(listener)) {
              process.removeListener('uncaughtException', listener)
            }
          }
        }
      }
    }

    it('should reach app.exit(0) when every disposer settles', async () => {
      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        await run({ preventDefault: vi.fn() })
        expect(mockApp.exit).toHaveBeenCalledWith(0)
      } finally {
        cleanup()
      }
    })

    it('should kill any in-flight LibreOffice probe, since app.exit skips will-quit', async () => {
      const { killActiveLibreOfficeProbes } = (await import('./services/import')) as any
      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        await run({ preventDefault: vi.fn() })
        expect(killActiveLibreOfficeProbes).toHaveBeenCalledTimes(1)
      } finally {
        cleanup()
      }
    })

    it('should wait for a settings save in progress before app.exit(0) (#694)', async () => {
      const { globalSettingsService } = (await import('./services/GlobalSettingsService')) as any
      let saved: () => void = () => undefined
      globalSettingsService.flush.mockReturnValue(new Promise<void>((resolve) => { saved = resolve }))
      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        const quitting = run({ preventDefault: vi.fn() })
        await vi.waitFor(() => expect(globalSettingsService.flush).toHaveBeenCalledTimes(1))
        expect(mockApp.exit).not.toHaveBeenCalled()

        saved()
        await quitting
        expect(mockApp.exit).toHaveBeenCalledWith(0)
      } finally {
        cleanup()
      }
    })

    it('should release the project lock before the best-effort disposers', async () => {
      const { projectLockService } = (await import('./services/ProjectLockService')) as any
      const { terminalService } = (await import('./services/TerminalService')) as any
      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        await run({ preventDefault: vi.fn() })

        expect(projectLockService.dispose).toHaveBeenCalledTimes(1)
        expect(projectLockService.dispose.mock.invocationCallOrder[0]).toBeLessThan(
          terminalService.dispose.mock.invocationCallOrder[0]
        )
      } finally {
        cleanup()
      }
    })

    it('should reach app.exit(0) even when the lock disposal never settles', async () => {
      // A wedged unlink (unreachable network share) used to leave the app alive
      // with no window, because before-quit awaited the disposer forever.
      const { projectLockService } = (await import('./services/ProjectLockService')) as any
      projectLockService.dispose.mockReturnValue(new Promise(() => {}))

      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        vi.useFakeTimers()
        const shutdown = run({ preventDefault: vi.fn() })

        // Mirrors LOCK_DISPOSE_TIMEOUT_MS then SHUTDOWN_TIMEOUT_MS in
        // src/main/appShutdown.ts — both bounds are module private there.
        await vi.advanceTimersByTimeAsync(1_000) // LOCK_DISPOSE_TIMEOUT_MS
        await vi.advanceTimersByTimeAsync(2_000) // SHUTDOWN_TIMEOUT_MS
        await shutdown

        expect(mockApp.exit).toHaveBeenCalledWith(0)
      } finally {
        cleanup()
      }
    })

    it('waits at most 3 s for the quit-helper launcher, last, and logs the wait (#305)', async () => {
      vi.doMock('./services/conptyHostReaper', () => ({
        QUIT_TRACE_FILE: 'quit-cleanup.log',
        startConptyHostReaper: vi.fn(() => ({ started: true, launcherDone: new Promise<void>(() => {}) }))
      }))
      const { logger } = (await import('./services/LoggingService')) as any
      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        vi.useFakeTimers()
        const shutdown = run({ preventDefault: vi.fn() })
        await vi.advanceTimersByTimeAsync(2_999)
        expect(mockApp.exit).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        await shutdown

        expect(mockApp.exit).toHaveBeenCalledWith(0)
        const waitLog = logger.info.mock.calls.find(([m]: [string]) => m === 'App quit: quit helper launcher wait')
        expect(waitLog?.[1]).toEqual({ settled: false, waitedMs: 3_000 })
        // the wait comes after the disposers
        const order = logger.info.mock.calls.map(([m]: [string]) => m)
        expect(order.indexOf('App quit: disposers done, exiting')).toBeLessThan(
          order.indexOf('App quit: quit helper launcher wait')
        )
      } finally {
        cleanup()
        vi.doMock('./services/conptyHostReaper', () => reaperMock())
      }
    })

    it('should reach app.exit(0) when the lock disposal rejects', async () => {
      const { projectLockService } = (await import('./services/ProjectLockService')) as any
      projectLockService.dispose.mockRejectedValue(new Error('EBUSY'))

      const { run, cleanup } = await loadAndGetBeforeQuit()

      try {
        await run({ preventDefault: vi.fn() })
        expect(mockApp.exit).toHaveBeenCalledWith(0)
      } finally {
        cleanup()
      }
    })
  })

  describe('Main-window hardening (engine plan S2, G-12/G-14)', () => {
    it('writes the security preferences out and installs the app-wide hardening hook', async () => {
      await import('./index')
      await flushStartup()
      const windowConfig = mockBrowserWindow.mock.calls[0][0]
      expect(windowConfig.webPreferences).toMatchObject({
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false
      })
      const appEvents = (mockApp.on as Mock).mock.calls.map((c) => c[0])
      expect(appEvents).toContain('web-contents-created')
    })

    // The engine hands a <webview> page's full screen on to its window: without the preference the page's
    // request put the whole of Erfana in full screen (OD-4: it fills the page area only).
    it.each([true, false])('the window never grows with a <webview> page that goes full screen (webview host: %s)', async (webview) => {
      const mode = await import('./services/browser/webview/webviewMode')
      const tag = vi.spyOn(mode, 'webviewTagEnabled').mockReturnValue(webview)
      try {
        await import('./index')
        await flushStartup()
        const { webPreferences } = mockBrowserWindow.mock.calls[0][0]
        expect(webPreferences).toMatchObject({ webviewTag: webview, disableHtmlFullscreenWindowResize: webview })
      } finally {
        tag.mockRestore()
      }
    })
  })

  describe('E2E Crash Flag (#60)', () => {
    it('should pass the crash flag to the renderer when ERFANA_E2E_FORCE_CRASH=1', async () => {
      mockIs.dev = false
      process.env.ERFANA_E2E_FORCE_CRASH = '1'

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.webPreferences.additionalArguments).toContain('--erfana-force-crash')
    })

    it('should not pass the crash flag when the env var is unset', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.webPreferences.additionalArguments ?? []).not.toContain(
        '--erfana-force-crash'
      )
    })

    it('should ignore the env var in a packaged build', async () => {
      mockIs.dev = false
      mockApp.isPackaged = true
      process.env.ERFANA_E2E_FORCE_CRASH = '1'

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.webPreferences.additionalArguments ?? []).not.toContain(
        '--erfana-force-crash'
      )
    })
  })

  describe('E2E Test Hooks Flag', () => {
    it('passes the flag to the renderer when ERFANA_E2E_TEST_HOOKS=1', async () => {
      mockIs.dev = false
      process.env.ERFANA_E2E_TEST_HOOKS = '1'

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.webPreferences.additionalArguments).toContain('--erfana-test-hooks')
    })

    it('does not pass the flag when the env var is unset', async () => {
      mockIs.dev = false

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.webPreferences.additionalArguments ?? []).not.toContain(
        '--erfana-test-hooks'
      )
    })

    it('ignores the env var in a packaged build', async () => {
      mockIs.dev = false
      mockApp.isPackaged = true
      process.env.ERFANA_E2E_TEST_HOOKS = '1'

      await import('./index')

      const windowConfig = mockBrowserWindow.mock.calls[0][0]

      expect(windowConfig.webPreferences.additionalArguments ?? []).not.toContain(
        '--erfana-test-hooks'
      )
    })
  })

  describe('Tree-kill diagnostics switch (#305)', () => {
    it('allows the switch in a dev build', async () => {
      mockApp.isPackaged = false
      await import('./index')
      await new Promise((resolve) => setTimeout(resolve, 0))
      const { terminalService } = await import('./services/TerminalService')
      expect(terminalService.allowDiagnostics).toHaveBeenCalledWith(true)
    })

    it('never allows it in a packaged build', async () => {
      mockApp.isPackaged = true
      await import('./index')
      await new Promise((resolve) => setTimeout(resolve, 0))
      const { terminalService } = await import('./services/TerminalService')
      expect(terminalService.allowDiagnostics).toHaveBeenCalledWith(false)
      expect(terminalService.allowDiagnostics).not.toHaveBeenCalledWith(true)
    })
  })

  describe('Application Menu Configuration', () => {
    it('should set application menu on startup', async () => {
      mockIs.dev = false

      const { installApplicationMenu } = await import('./menu')
      const { projectService } = await import('./ipc/file-handlers')

      await import('./index')

      expect(installApplicationMenu).toHaveBeenCalledExactlyOnceWith(projectService.session)
    })

    it('puts the engine line into the About panel on startup (engine plan A13)', async () => {
      mockIs.dev = false
      await import('./index')
      await vi.waitFor(() => expect(mockApp.setAboutPanelOptions).toHaveBeenCalledTimes(1))
      expect(mockApp.setAboutPanelOptions).toHaveBeenCalledWith(expect.objectContaining({ credits: expect.stringMatching(/^Engine: stock Electron /) }))
    })
  })

  describe('Windows AppUserModelID', () => {
    it('sets the AppUserModelID to the installer appId', async () => {
      mockIs.dev = false

      await import('./index')

      const { electronApp } = await import('@electron-toolkit/utils')
      expect(electronApp.setAppUserModelId).toHaveBeenCalledWith(APP_ID)
    })
  })

  describe('Built-in browser wiring', () => {
    it('installs the browser setup before ready, once, and after ready with the project session and lock', async () => {
      mockBrowserAppSetup.installBrowserBeforeReady.mockClear()
      mockBrowserAppSetup.installBrowserAfterReady.mockClear()
      mockIs.dev = false

      await import('./index')

      expect(mockBrowserAppSetup.installBrowserBeforeReady).toHaveBeenCalledTimes(1)
      expect(mockBrowserAppSetup.installBrowserBeforeReady).toHaveBeenCalledWith(mockApp)
      await vi.waitFor(() => expect(mockBrowserAppSetup.installBrowserAfterReady).toHaveBeenCalledTimes(1))
      const deps = mockBrowserAppSetup.installBrowserAfterReady.mock.calls[0][0]
      expect(deps).toHaveProperty('defaultSession')
      expect(deps).toHaveProperty('projectSession')
      expect(deps).toHaveProperty('lockService')
    })
  })

  describe('View menu Reload', () => {
    type Reload = (windowId: number, ignoreCache: boolean) => boolean
    async function wiredReload(): Promise<Reload> {
      mockSetPreviewReloadHandler.mockClear()
      mockIs.dev = false
      await import('./index')
      await vi.waitFor(() => expect(mockSetPreviewReloadHandler).toHaveBeenCalledTimes(1))
      return mockSetPreviewReloadHandler.mock.calls[0][0] as Reload
    }

    it('answers false with no preview on screen, so the window reloads', async () => {
      const reload = await wiredReload()
      expect(reload(1, false)).toBe(false)
    })

    it('hands the window and the cache choice to the previews, and their answer back', async () => {
      const reloadShown = vi.fn<Reload>(() => true)
      const done = (): Promise<void> => Promise.resolve()
      vi.doMock('./ipc/preview-handlers', () => ({
        registerPreviewHandlers: () => ({ reloadShown, closeWindow: done, dispose: done })
      }))
      try {
        const reload = await wiredReload()
        expect(reload(7, true)).toBe(true)
        expect(reloadShown).toHaveBeenLastCalledWith(7, true)
        reloadShown.mockReturnValue(false)
        expect(reload(8, false)).toBe(false)
        expect(reloadShown).toHaveBeenLastCalledWith(8, false)
      } finally {
        vi.doUnmock('./ipc/preview-handlers')
      }
    })
  })

  describe('Files outside the project', () => {
    it('registers their channels once, with the session of the open project', async () => {
      const registerBeyondProjectHandlers = vi.fn()
      vi.doMock('./ipc/beyond-project-handlers', () => ({ registerBeyondProjectHandlers }))
      try {
        await import('./index')
        await vi.waitFor(() => expect(registerBeyondProjectHandlers).toHaveBeenCalledTimes(1))
        const { projectService } = await import('./ipc/file-handlers')
        expect(registerBeyondProjectHandlers.mock.calls[0][0]).toBe(projectService.session)
      } finally {
        vi.doUnmock('./ipc/beyond-project-handlers')
      }
    })
  })

  describe('WebGL Configuration', () => {
    it('should append WebGL command line switches', async () => {
      mockIs.dev = false

      await import('./index')

      // Verify WebGL switches were added
      expect(mockApp.commandLine.appendSwitch).toHaveBeenCalledWith('enable-webgl')
      expect(mockApp.commandLine.appendSwitch).toHaveBeenCalledWith('enable-webgl2-compute-context')
      expect(mockApp.commandLine.appendSwitch).toHaveBeenCalledWith('ignore-gpu-blocklist')
    })
  })
})
