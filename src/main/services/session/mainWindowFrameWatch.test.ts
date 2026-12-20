// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'

vi.mock('../LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { logger } from '../LoggingService'
import {
  REMOVE_SUBFRAME_SCRIPT,
  frameOriginKind,
  installMainWindowFrameWatch,
  type FrameWatchContents,
  type WatchedFrame
} from './mainWindowFrameWatch'

interface FakeFrame extends WatchedFrame {
  detached: boolean
  destroyed: boolean
  executeJavaScript: Mock<(code: string) => Promise<unknown>>
}

function fakeFrame(origin: string, result: Promise<unknown> = new Promise(() => {})): FakeFrame {
  const frame: FakeFrame = {
    origin,
    detached: false,
    destroyed: false,
    isDestroyed: () => frame.destroyed,
    executeJavaScript: vi.fn((_code: string) => result)
  }
  return frame
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

type Listener = (event: unknown, details: { frame: WatchedFrame | null | undefined }) => void

function setup(webviewTag: boolean): { main: FakeFrame; emit: (frame: WatchedFrame | null | undefined) => void } {
  const main = fakeFrame('file://')
  let listener: Listener | undefined
  const contents: FrameWatchContents = {
    mainFrame: main,
    on: (event, l) => {
      expect(event).toBe('frame-created')
      listener = l
    }
  }
  installMainWindowFrameWatch(contents, { webviewTag })
  return { main, emit: (frame) => listener!({}, { frame }) }
}

describe('frameOriginKind', () => {
  it.each([
    ['file://', 'file://', 'app'],
    ['null', 'file://', 'opaque'],
    ['', 'file://', 'opaque'],
    ['https://example.com', 'file://', 'other'],
    ['http://localhost:5173', 'http://localhost:5173', 'app']
  ] as const)('%s against %s is %s', (origin, app, kind) => {
    expect(frameOriginKind(origin, app)).toBe(kind)
  })
})

describe('installMainWindowFrameWatch (#614)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('ignores the main frame, a missing frame and a frame already gone', () => {
    const { main, emit } = setup(false)
    emit(main)
    emit(null)
    emit(undefined)
    const destroyed = fakeFrame('file://')
    destroyed.destroyed = true
    emit(destroyed)
    const detached = fakeFrame('file://')
    detached.detached = true
    emit(detached)
    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.info).not.toHaveBeenCalled()
    for (const frame of [main, destroyed, detached]) expect(frame.executeJavaScript).not.toHaveBeenCalled()
  })

  it.each([false, true])('removes every sub-frame with the one fixed script (webview tag %s)', (webviewTag) => {
    const { emit } = setup(webviewTag)
    const frames = [fakeFrame('file://'), fakeFrame('null'), fakeFrame('https://example.com')]
    for (const frame of frames) emit(frame)
    for (const frame of frames) expect(frame.executeJavaScript.mock.calls).toEqual([[REMOVE_SUBFRAME_SCRIPT]])
  })

  it('logs a frame it could not reach, a refused run and a throwing call, and never throws itself', async () => {
    const { emit } = setup(false)
    emit(fakeFrame('null', Promise.resolve('no-element')))
    emit(fakeFrame('file://', Promise.reject(new Error('Render frame was disposed'))))
    const throwing = fakeFrame('file://')
    throwing.executeJavaScript.mockImplementation(() => {
      throw new Error('Object has been destroyed')
    })
    expect(() => emit(throwing)).not.toThrow()
    // A webview's inner frame is kept and not logged as a failure; a removed frame's promise never settles.
    emit(fakeFrame('file://', Promise.resolve('webview')))
    emit(fakeFrame('file://', Promise.resolve('removed')))
    await flush()
    const removalLogs = vi.mocked(logger.warn).mock.calls.filter(([m]) => String(m).includes('removal') || String(m).includes('could not be removed'))
    expect(removalLogs).toEqual([
      ['Main-window sub-frame removal did not run'],
      ['Main-window sub-frame could not be removed: no frame element'],
      ['Main-window sub-frame removal did not run']
    ])
  })

  it('without the webview tag, warns about every sub-frame by origin class only', () => {
    const { emit } = setup(false)
    emit(fakeFrame('file://'))
    emit(fakeFrame('null'))
    emit(fakeFrame('https://example.com'))
    expect(vi.mocked(logger.warn).mock.calls).toEqual([
      ['Unexpected sub-frame created in the main window', { originKind: 'app' }],
      ['Unexpected sub-frame created in the main window', { originKind: 'opaque' }],
      ['Unexpected sub-frame created in the main window', { originKind: 'other' }]
    ])
    // No URL or origin text reaches the log.
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toMatch(/file:|example\.com/)
  })

  it('with the webview tag on, logs at info: a guest arrives as a sub-frame too', () => {
    const { emit } = setup(true)
    emit(fakeFrame('file://'))
    expect(logger.info).toHaveBeenCalledWith('Sub-frame created in the main window (webview host)', { originKind: 'app' })
    expect(logger.warn).not.toHaveBeenCalled()
  })
})
