// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link createQuitQuestion}: a quit is never swallowed by a page that cannot answer (CR-1), and a second click on
 * the close button never closes the window under an open question (CR-2). How `index.ts` uses it: index.test.ts.
 */
import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQuitQuestion, QUIT_CONFIRM_TIMEOUT_MS } from './quitQuestion'
import { cancelRelaunch } from './utils/relaunchRequest'

vi.mock('./services/LoggingService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))
vi.mock('./utils/relaunchRequest', () => ({ cancelRelaunch: vi.fn() }))

/** A window as Electron makes it: `close()` goes ahead unless a `close` listener prevents it. */
class FakeWindow extends EventEmitter {
  closed = false
  readonly webContents = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    isDestroyed: () => this.closed,
    isCrashed: vi.fn(() => false)
  })
  readonly isDestroyed = (): boolean => this.closed
  minimized = false
  visible = true
  readonly isMinimized = (): boolean => this.minimized
  readonly isVisible = (): boolean => this.visible
  readonly restore = vi.fn()
  readonly show = vi.fn()
  readonly destroy = vi.fn(() => {
    this.closed = true
  })
  close(): void {
    const preventDefault = vi.fn()
    this.emit('close', { preventDefault })
    if (preventDefault.mock.calls.length === 0) this.closed = true
  }
}

function setUp({ listening = true } = {}) {
  const win = new FakeWindow()
  const quit = vi.fn()
  const question = createQuitQuestion(quit)
  question.attach(win as unknown as BrowserWindow)
  if (listening) question.setListening(true)
  return { win, quit, question, asked: () => win.webContents.send.mock.calls.length }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())

describe('a window that nobody sees', () => {
  it.each([
    ['minimised', { minimized: true }, 1, 0],
    ['hidden', { visible: false }, 0, 1],
    ['on the screen', {}, 0, 0]
  ])('a quit brings a window that is %s to view, also when it is asked again', (_name, state, restored, shown) => {
    const { win, question, asked } = setUp()
    Object.assign(win, state)
    question.askBeforeQuit()
    expect(asked()).toBe(1)
    expect(win.restore).toHaveBeenCalledTimes(restored)
    expect(win.show).toHaveBeenCalledTimes(shown)
    question.askBeforeQuit()
    expect(asked()).toBe(1)
    expect(win.restore).toHaveBeenCalledTimes(2 * restored)
    expect(win.show).toHaveBeenCalledTimes(2 * shown)
  })
})

describe('a page that does not listen', () => {
  it('closes and quits without a question before the page has started', () => {
    const { win, question, asked } = setUp({ listening: false })
    expect(question.askBeforeQuit()).toBe(false)
    win.close()
    expect(win.closed).toBe(true)
    expect(asked()).toBe(0)
  })

  it.each([
    ['the recovery screen took over', (_win: FakeWindow, stop: () => void) => stop()],
    ['a new document loaded', (win: FakeWindow) => win.webContents.emit('did-navigate')],
    ['the renderer process went', (win: FakeWindow) => win.webContents.emit('render-process-gone')]
  ])('closes and quits without a question after %s', (_name, end) => {
    const { win, question, asked } = setUp()
    end(win, () => question.setListening(false))
    expect(question.askBeforeQuit()).toBe(false)
    win.close()
    expect(win.closed).toBe(true)
    expect(asked()).toBe(0)
  })

  it.each([
    ['the recovery screen took over', (_win: FakeWindow, stop: () => void) => stop()],
    ['a new document loaded', (win: FakeWindow) => win.webContents.emit('did-navigate')]
  ])('ends an open question when %s: the quit and its restart are cancelled, and the next quit works', (_name, end) => {
    const { win, quit, question } = setUp()
    expect(question.askBeforeQuit()).toBe(true)
    end(win, () => question.setListening(false))
    expect(cancelRelaunch).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    expect(win.closed).toBe(false)
    expect(quit).not.toHaveBeenCalled()
    expect(question.askBeforeQuit()).toBe(false)
  })

  it('goes on with the quit, and keeps its restart, when the renderer process goes under an open question', () => {
    const { win, quit, question } = setUp()
    expect(question.askBeforeQuit()).toBe(true)
    win.webContents.emit('render-process-gone')
    expect(win.closed).toBe(true)
    expect(quit).toHaveBeenCalledOnce()
    expect(cancelRelaunch).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves a noted restart alone when no question is open', () => {
    setUp().question.setListening(false)
    expect(cancelRelaunch).not.toHaveBeenCalled()
  })

  it('is asked again once the new page listens', () => {
    const { win, question, asked } = setUp()
    win.webContents.emit('did-navigate')
    question.setListening(true)
    expect(question.askBeforeQuit()).toBe(true)
    expect(asked()).toBe(1)
    expect(win.closed).toBe(false)
  })

  it('asks after the double mount of React StrictMode (on, off, on)', () => {
    const { win, question, asked } = setUp()
    question.setListening(false)
    question.setListening(true)
    win.close()
    expect(asked()).toBe(1)
    expect(win.closed).toBe(false)
  })

  it('keeps asking after an in-page navigation', () => {
    const { win, asked } = setUp()
    win.webContents.emit('did-navigate-in-page')
    win.close()
    expect(asked()).toBe(1)
  })

  it('ignores the late answer of a page that stopped listening', () => {
    const { win, quit, question } = setUp()
    win.close()
    question.setListening(false)
    question.answer(true)
    expect(win.destroy).not.toHaveBeenCalled()
    expect(quit).not.toHaveBeenCalled()
  })
})

describe('a second click on the close button', () => {
  it('does not close the window while the question is open or the save before the quit runs', () => {
    const { win, question, asked } = setUp()
    win.close()
    win.close()
    vi.advanceTimersByTime(QUIT_CONFIRM_TIMEOUT_MS * 30) // silence is no proof: the user may be reading
    win.close()
    expect(win.closed).toBe(false)
    expect(asked()).toBe(1)
    question.answer(true)
    expect(win.closed).toBe(true)
  })

  it('closes a window that hangs', () => {
    const { win } = setUp()
    win.close()
    win.emit('unresponsive')
    win.close()
    expect(win.closed).toBe(true)
  })

  it('does not close a window that hung and answers again', () => {
    const { win } = setUp()
    win.close()
    win.emit('unresponsive')
    win.emit('responsive')
    win.close()
    expect(win.closed).toBe(false)
  })

  it('closes a window whose renderer is gone', () => {
    const { win } = setUp()
    win.close()
    win.webContents.isCrashed.mockReturnValue(true)
    win.close()
    expect(win.closed).toBe(true)
  })

  it('does not take the hang of a page that is gone for one of the new page', () => {
    const { win, question } = setUp()
    win.emit('unresponsive')
    win.webContents.emit('did-navigate')
    question.setListening(true)
    win.close()
    win.close()
    expect(win.closed).toBe(false)
  })
})

it('asks again after Cancel', () => {
  const { win, question, asked } = setUp()
  win.close()
  question.answer(false)
  expect(cancelRelaunch).toHaveBeenCalledOnce()
  win.close()
  expect(asked()).toBe(2)
  expect(win.closed).toBe(false)
})
