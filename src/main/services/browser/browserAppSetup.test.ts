// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { registerSchemesAsPrivileged, fromPath, mockLogger } = vi.hoisted(() => ({
  registerSchemesAsPrivileged: vi.fn(),
  fromPath: vi.fn(),
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))
vi.mock('electron', () => ({
  protocol: { registerSchemesAsPrivileged },
  session: { fromPath },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => false,
    getSelectedStorageBackend: () => 'basic_text',
    encryptStringAsync: vi.fn(),
    decryptStringAsync: vi.fn()
  },
  shell: { openExternal: vi.fn() },
  // S-17's page-clipboard marks read the clipboard's text (async in Electron 44).
  clipboard: { readText: vi.fn(async () => '') },
  // The live pick outline's band reads the ozone platform switch (pickAppSetup.bandOpener).
  app: { on: vi.fn(), getPath: vi.fn(() => '/tmp/erfana-session-data'), commandLine: { getSwitchValue: vi.fn(() => '') } },
  WebContentsView: vi.fn()
}))
vi.mock('../LoggingService', () => ({ logger: mockLogger }))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))
vi.mock('../../ipc/senderValidation', () => ({ RENDERER_FILE_URL: 'file:///app/out/renderer/index.html' }))
vi.mock('../../ipc/browser-tab-handlers', () => ({ registerBrowserTabHandlers: vi.fn() }))
vi.mock('../../ipc/browserTab/page-handlers', () => ({ registerBrowserTabPageHandlers: vi.fn() }))
vi.mock('../../ipc/browserTab/popup-handlers', () => ({ registerBrowserTabPopupHandlers: vi.fn() }))
vi.mock('../../ipc/browserTab/pick-handlers', () => ({ registerBrowserTabPickHandlers: vi.fn() }))
vi.mock('../../ipc/browserTab/label-handlers', () => ({ registerSelectLabelHandler: vi.fn() }))
vi.mock('../../ipc/browserTab/comment-handlers', () => ({ registerBrowserTabCommentHandler: vi.fn() }))

import {
  BROWSER_DISK_CACHE_BYTES,
  closeBrowserWindow,
  currentAppAddresses,
  disposeBrowserForQuit,
  flushBrowserProfiles,
  getBrowserRuntime,
  installBrowserAfterReady,
  installBrowserBeforeReady
} from './browserAppSetup'
import { browserSessionRegistry } from './browserSessionRegistry'
import { currentBrowserUserAgentOverride } from './site/browserUserAgent'
import { app } from 'electron'
import { ProjectSessionStore } from '../session/ProjectSession'

describe('browserAppSetup', () => {
  beforeEach(() => vi.clearAllMocks())

  it('before ready: registers the schemes once, caps the disk cache at 512 MB, installs the gated baseline', () => {
    const appendSwitch = vi.fn()
    let created: ((e: unknown, wc: unknown) => void) | undefined
    const target = {
      userAgentFallback: 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 ERFANA/0.24.1 Chrome/146.0.0.0 Electron/44.9.3 Safari/537.36',
      commandLine: { appendSwitch } as never,
      on: ((event: string, listener: (e: unknown, wc: unknown) => void) => {
        if (event === 'web-contents-created') created = listener
      }) as never
    }
    installBrowserBeforeReady(target)
    // 025-FR-024, #499 P8: shared and service workers report the default user agent – the desktop identity, never Electron's.
    expect(target.userAgentFallback).toBe(currentBrowserUserAgentOverride().userAgent)
    expect(target.userAgentFallback).not.toMatch(/Electron\/|ERFANA\//)
    expect(registerSchemesAsPrivileged).toHaveBeenCalledTimes(1)
    expect(BROWSER_DISK_CACHE_BYTES).toBe(536870912)
    expect(appendSwitch).toHaveBeenCalledWith('disk-cache-size', '536870912')

    // 025-NFR-001: the baseline still applies to a view outside browser sessions
    const setWindowOpenHandler = vi.fn()
    created!({}, { id: 99_001, session: {}, isDestroyed: () => false, setWindowOpenHandler, on: vi.fn(), getURL: () => '' })
    expect(setWindowOpenHandler).toHaveBeenCalledTimes(1)

    // S8: an unknown webContents in a browser session gets the baseline and is closed
    const browserSession = {}
    browserSessionRegistry.registerSession(browserSession)
    const close = vi.fn()
    const intruder = {
      id: 99_002,
      session: browserSession,
      isDestroyed: () => false,
      once: vi.fn(),
      close,
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
      getURL: () => ''
    }
    created!({}, intruder)
    expect(intruder.setWindowOpenHandler).toHaveBeenCalledTimes(1)
    return Promise.resolve().then(() => expect(close).toHaveBeenCalledTimes(1))
  })

  it("after ready: the default session refuses erfana-local and the runtime follows the project session", async () => {
    const handle = vi.fn()
    const projectSession = new ProjectSessionStore()
    const onChange = vi.spyOn(projectSession, 'onChange')
    const registerTabHandlers = vi.fn()
    const runtime = installBrowserAfterReady({
      defaultSession: { protocol: { handle } } as never,
      projectSession,
      lockService: { checkLock: vi.fn(), acquireLock: vi.fn() },
      registerTabHandlers
    })
    expect(registerTabHandlers).toHaveBeenCalledWith({ service: runtime.tabs, openInSystemBrowser: expect.any(Function) })
    expect(handle).toHaveBeenCalledWith('erfana-local', expect.any(Function))
    const response = (handle.mock.calls[0][1] as (r: Request) => Response)(new Request('erfana-local://h/x'))
    expect(response.status).toBe(403)
    // Two followers: the project teardown and capture expiry (025-FR-039).
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(getBrowserRuntime()).toBe(runtime)
    // No browser session is created until a tab asks for one
    expect(fromPath).not.toHaveBeenCalled()
    // Profiles go below sessionData: the only folder the macOS network-service sandbox writes (ADR 0009 decision 1)
    expect(app.getPath).toHaveBeenCalledWith('sessionData')
    await expect(runtime.profiles.openForTab()).rejects.toMatchObject({ code: 'no-project' })
  })

  it('closes a closing window\'s tabs, and closes the old project\'s tabs when the project changes', async () => {
    const projectSession = new ProjectSessionStore()
    const runtime = installBrowserAfterReady({
      defaultSession: { protocol: { handle: vi.fn() } } as never,
      projectSession,
      lockService: { checkLock: vi.fn(), acquireLock: vi.fn() },
      registerTabHandlers: vi.fn()
    })
    const closeWindow = vi.spyOn(runtime.tabs, 'closeWindow')
    const endPicks = vi.spyOn(runtime.picks, 'endPicks')
    const abortWrites = vi.spyOn(runtime.picks, 'abortCaptureWrites')
    await closeBrowserWindow(7)
    expect(closeWindow).toHaveBeenCalledWith(7)
    // A closing window runs the same staged sequence as a project switch (ADR 0009 decision 14).
    expect(endPicks.mock.invocationCallOrder[0]).toBeLessThan(abortWrites.mock.invocationCallOrder[0]!)
    expect(abortWrites.mock.invocationCallOrder[0]).toBeLessThan(closeWindow.mock.invocationCallOrder[0]!)
    closeWindow.mockImplementation(() => {
      throw new Error('boom')
    })
    await expect(closeBrowserWindow(8)).resolves.toBeUndefined()
    expect(mockLogger.warn).toHaveBeenCalledWith('Browser teardown on window close failed', expect.objectContaining({ windowId: 8 }))

    const closeProject = vi.spyOn(runtime.tabs, 'closeProject')
    const closeLocal = vi.spyOn(runtime.localFiles, 'closeProject')
    closeWindow.mockClear()
    await runtime.teardown.run('/projects/a')
    expect(closeWindow).not.toHaveBeenCalled()
    expect(closeProject).toHaveBeenCalledWith('/projects/a')
    // The project's served local folders close in the same stage, after its tabs.
    expect(closeLocal).toHaveBeenCalledWith('/projects/a')
    expect(closeProject.mock.invocationCallOrder[0]).toBeLessThan(closeLocal.mock.invocationCallOrder[0]!)
  })

  it('names the renderer entry and the resources folder as app addresses, and no dev server outside development', () => {
    expect(currentAppAddresses()).toEqual({
      rendererEntry: 'file:///app/out/renderer/index.html',
      resourcesDir: process.resourcesPath,
      devServerOrigin: null
    })
  })

  it('flushes the cookies and storage of every profile opened in this run, and never rejects', async () => {
    const runtime = installBrowserAfterReady({
      defaultSession: { protocol: { handle: vi.fn() } } as never,
      projectSession: new ProjectSessionStore(),
      lockService: { checkLock: vi.fn(), acquireLock: vi.fn() },
      registerTabHandlers: vi.fn()
    })
    const flushStore = vi.fn(async () => Promise.reject(new Error('gone')))
    const flushStorageData = vi.fn()
    vi.spyOn(runtime.profiles, 'openSessions').mockResolvedValue([{ cookies: { flushStore }, flushStorageData }])
    await expect(flushBrowserProfiles()).resolves.toBeUndefined()
    expect(flushStore).toHaveBeenCalledTimes(1)
    expect(flushStorageData).toHaveBeenCalledTimes(1)
  })

  it('on quit flushes the profiles and closes every served local folder, and never rejects', async () => {
    const runtime = installBrowserAfterReady({
      defaultSession: { protocol: { handle: vi.fn() } } as never,
      projectSession: new ProjectSessionStore(),
      lockService: { checkLock: vi.fn(), acquireLock: vi.fn() },
      registerTabHandlers: vi.fn()
    })
    vi.spyOn(runtime.profiles, 'openSessions').mockRejectedValue(new Error('gone'))
    const closeAll = vi.spyOn(runtime.localFiles, 'closeAll').mockRejectedValue(new Error('stuck'))
    await expect(disposeBrowserForQuit()).resolves.toBeUndefined()
    expect(closeAll).toHaveBeenCalledTimes(1)
  })
})
