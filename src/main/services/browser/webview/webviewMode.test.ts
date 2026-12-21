// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The main window's `<webview>` switch follows the installed attach guard (engine plan A3). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockApp, mockLogger, engine } = vi.hoisted(() => ({
  mockApp: { isPackaged: false, on: vi.fn() },
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  engine: { choice: { engine: 'view', reason: 'stock Electron' } as { engine: 'view' | 'webview'; reason: string } }
}))
vi.mock('electron', () => ({ app: mockApp }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))
vi.mock('../../engine/engineIdentity', () => ({ engineIdentity: () => ({ engine: 'own' }) }))
vi.mock('../../../ipc/appWebContents', () => ({ appWebContentsKind: () => 'main' }))
vi.mock('../browserSessionRegistry', () => ({ browserSessionRegistry: { expectWebview: vi.fn(() => () => undefined) } }))
vi.mock('../surface/engineSelector', () => ({ selectEngine: () => engine.choice }))

type Mode = typeof import('./webviewMode')
const load = async (): Promise<Mode> => import('./webviewMode')

describe('webviewMode', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('the view engine: no tag, no argument, no guard', async () => {
    engine.choice = { engine: 'view', reason: 'stock Electron' }
    const mode = await load()
    expect(mode.installWebviewHost()).toBeUndefined()
    expect(mode.webviewTagEnabled()).toBe(false)
    expect(mode.browserEngineArgs()).toEqual([])
    expect(mockApp.on).not.toHaveBeenCalled()
  })

  it('the webview engine without the installed guard fails closed and logs', async () => {
    engine.choice = { engine: 'webview', reason: 'ERFANA_BROWSER_ENGINE (unpackaged app)' }
    const mode = await load()
    expect(mode.webviewTagEnabled()).toBe(false)
    expect(mode.browserEngineArgs()).toEqual([])
    expect(mockLogger.error).toHaveBeenCalledWith('The <webview> attach guard is not installed; main windows open without <webview>')
  })

  it('the webview engine with the guard installed: the tag and the argument are on, the guard installs once', async () => {
    engine.choice = { engine: 'webview', reason: 'ERFANA_BROWSER_ENGINE (unpackaged app)' }
    const mode = await load()
    const tickets = mode.installWebviewHost()
    expect(tickets).toBeDefined()
    expect(mode.installWebviewHost()).toBe(tickets)
    expect(mockApp.on).toHaveBeenCalledTimes(2)
    expect(mockApp.on).toHaveBeenCalledWith('web-contents-created', expect.any(Function))
    // A page's full screen ends with its OS window's (pageFullscreenExit.ts)
    expect(mockApp.on).toHaveBeenCalledWith('browser-window-created', expect.any(Function))
    expect(mode.webviewTagEnabled()).toBe(true)
    expect(mode.browserEngineArgs()).toEqual(['--erfana-browser-engine=webview'])
  })
})
