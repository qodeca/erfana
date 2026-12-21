// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A page's full screen ends with the OS window's (engine plan A9, G-18; macOS). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({ mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { EXIT_WINDOW_FULLSCREEN_SCRIPT, exitPageFullscreenWithWindow, type FullscreenExitWindow } from './pageFullscreenExit'

function fakeWindow(run: () => Promise<unknown>, destroyed = false): { window: FullscreenExitWindow; leave: () => void; executeJavaScript: ReturnType<typeof vi.fn> } {
  let listener: (() => void) | null = null
  const executeJavaScript = vi.fn(run)
  const window: FullscreenExitWindow = {
    on: (_event, l) => {
      listener = l
    },
    webContents: { isDestroyed: () => destroyed, executeJavaScript }
  }
  return {
    window,
    executeJavaScript,
    leave: () => {
      if (listener === null) throw new Error('no leave-full-screen listener')
      listener()
    }
  }
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

describe('exitPageFullscreenWithWindow', () => {
  beforeEach(() => vi.clearAllMocks())

  it('does nothing until the window leaves OS full screen', () => {
    const { window, executeJavaScript } = fakeWindow(() => Promise.resolve(false))
    exitPageFullscreenWithWindow(window, () => true)
    expect(executeJavaScript).not.toHaveBeenCalled()
  })

  it('ends the full screen the window document still holds, and logs it', async () => {
    const { window, leave, executeJavaScript } = fakeWindow(() => Promise.resolve(true))
    exitPageFullscreenWithWindow(window, () => true)
    leave()
    await settle()
    expect(executeJavaScript).toHaveBeenCalledWith(EXIT_WINDOW_FULLSCREEN_SCRIPT)
    expect(mockLogger.info).toHaveBeenCalledWith('Ended page full screen left behind by the OS window')
  })

  it('logs nothing when the document had already left', async () => {
    const { window, leave, executeJavaScript } = fakeWindow(() => Promise.resolve(false))
    exitPageFullscreenWithWindow(window, () => true)
    leave()
    await settle()
    expect(executeJavaScript).toHaveBeenCalledTimes(1)
    expect(mockLogger.info).not.toHaveBeenCalled()
    expect(mockLogger.warn).not.toHaveBeenCalled()
  })

  it('runs every time the window leaves', async () => {
    const { window, leave, executeJavaScript } = fakeWindow(() => Promise.resolve(false))
    exitPageFullscreenWithWindow(window, () => true)
    leave()
    leave()
    await settle()
    expect(executeJavaScript).toHaveBeenCalledTimes(2)
  })

  it('skips a window that is not Erfana\'s main window', () => {
    const { window, leave, executeJavaScript } = fakeWindow(() => Promise.resolve(true))
    exitPageFullscreenWithWindow(window, () => false)
    leave()
    expect(executeJavaScript).not.toHaveBeenCalled()
  })

  it('skips a destroyed window', () => {
    const { window, leave, executeJavaScript } = fakeWindow(() => Promise.resolve(true), true)
    exitPageFullscreenWithWindow(window, () => true)
    leave()
    expect(executeJavaScript).not.toHaveBeenCalled()
  })

  it('logs a failed exit as a warning instead of throwing', async () => {
    const { window, leave } = fakeWindow(() => Promise.reject(new Error('Script failed to execute')))
    exitPageFullscreenWithWindow(window, () => true)
    leave()
    await settle()
    expect(mockLogger.warn).toHaveBeenCalledWith('Could not end page full screen after the OS window left it', { error: 'Script failed to execute' })
  })

  it('the script resolves false without a full-screen element and exits otherwise', async () => {
    const run = (doc: { fullscreenElement: unknown; exitFullscreen: () => Promise<void> }): Promise<unknown> =>
      new Function('document', `return ${EXIT_WINDOW_FULLSCREEN_SCRIPT}`)(doc) as Promise<unknown>
    const exitFullscreen = vi.fn(() => Promise.resolve())
    await expect(run({ fullscreenElement: null, exitFullscreen })).resolves.toBe(false)
    expect(exitFullscreen).not.toHaveBeenCalled()
    await expect(run({ fullscreenElement: {}, exitFullscreen })).resolves.toBe(true)
    expect(exitFullscreen).toHaveBeenCalledTimes(1)
  })
})
