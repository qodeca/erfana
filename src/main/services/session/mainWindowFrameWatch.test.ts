// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { logger } from '../LoggingService'
import { frameOriginKind, installMainWindowFrameWatch, type FrameWatchContents, type WatchedFrame } from './mainWindowFrameWatch'

interface FakeFrame extends WatchedFrame {
  detached: boolean
  destroyed: boolean
}

function fakeFrame(origin: string): FakeFrame {
  const frame: FakeFrame = { origin, detached: false, destroyed: false, isDestroyed: () => frame.destroyed }
  return frame
}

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
