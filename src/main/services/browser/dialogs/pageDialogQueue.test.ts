// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The queue behind every page message box (025-FR-058). A page's script stands
 * still until its request is answered, so the rule tested most is: one answer
 * each, whatever happens to the page, the user or the surface.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({ mockLogger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { createManualClock } from '../../../../shared/clock'
import { BROWSER_TEXT_MAX_CHARS } from '../../../../shared/ipc/browser-tab-base-schema'
import { FakeDialogContents, PAGE_URL } from './__test-helpers__/fakeDialogContents'
import { PageDialogQueue, type DialogContents } from './pageDialogQueue'

function setup(withNative = true) {
  const contents = new FakeDialogContents(withNative)
  const clock = createManualClock(10_000)
  const show = vi.fn()
  const hide = vi.fn()
  const queue = new PageDialogQueue({ contents: contents as unknown as DialogContents, clock, presenter: { show, hide } })
  return { contents, clock, show, hide, queue }
}

beforeEach(() => vi.clearAllMocks())

describe('PageDialogQueue', () => {
  it('takes the native listener’s place: the request is shown, the native box never opens', () => {
    const { contents, show, queue } = setup()
    const callback = contents.ask('confirm', 'Delete it?')
    expect(contents.native).not.toHaveBeenCalled()
    expect(show).toHaveBeenCalledExactlyOnceWith({ type: 'confirm', text: 'Delete it?', frameUrl: PAGE_URL, offerStop: false, takesFocus: false })
    expect(callback).not.toHaveBeenCalled()
    queue.answer(true)
    expect(callback).toHaveBeenCalledExactlyOnceWith(true, '')
    queue.answer(true)
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('shows one request at a time, in the order they came, each with its own answer', () => {
    const { contents, show, queue } = setup()
    const first = contents.ask('confirm', 'one')
    const second = contents.ask('alert', 'two', { url: 'https://frame.test/' })
    expect(show).toHaveBeenCalledTimes(1)
    queue.answer(false)
    expect(first).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(second).not.toHaveBeenCalled()
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'alert', text: 'two', frameUrl: 'https://frame.test/' }))
    queue.answer(true)
    expect(second).toHaveBeenCalledExactlyOnceWith(true, '')
    expect(queue.isWaiting).toBe(false)
  })

  it.each(['-cancel-dialogs', 'render-process-gone'])('%s answers every waiting request once and takes the row away', (event) => {
    const { contents, hide, queue } = setup()
    const callbacks = [contents.ask('confirm', 'one'), contents.ask('confirm', 'two')]
    contents.emit(event)
    for (const callback of callbacks) expect(callback).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(hide).toHaveBeenCalled()
    expect(queue.isWaiting).toBe(false)
  })

  it('a page that is gone cannot take its answer, and does not keep the others waiting', () => {
    const { contents, queue } = setup()
    contents.ask('alert', 'one').mockImplementation(() => {
      throw new Error('Object has been destroyed')
    })
    const second = contents.ask('alert', 'two')
    expect(() => queue.dismiss()).not.toThrow()
    expect(second).toHaveBeenCalledExactlyOnceWith(false, '')
  })

  it('answers prompt() as cancelled without showing it: a row without a text field would lie', () => {
    const { contents, show } = setup()
    expect(contents.ask('prompt', 'Your name?')).toHaveBeenCalledExactlyOnceWith(false, '')
    expect(show).not.toHaveBeenCalled()
  })

  it.each([
    ['0 characters', '', ''],
    ['the longest text', 'x'.repeat(BROWSER_TEXT_MAX_CHARS), 'x'.repeat(BROWSER_TEXT_MAX_CHARS)],
    ['one more than that', 'x'.repeat(BROWSER_TEXT_MAX_CHARS + 1), 'x'.repeat(BROWSER_TEXT_MAX_CHARS)]
  ])('shows a message of %s within the length the window accepts', (_name, text, shown) => {
    const { contents, show } = setup()
    contents.ask('alert', text)
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ text: shown }))
  })

  it('shows the request of a frame that is already gone', () => {
    const { contents, show } = setup()
    contents.ask('alert', 'late', {
      get url(): string {
        throw new Error('Render frame was disposed')
      }
    })
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ text: 'late', frameUrl: '' }))
  })

  describe('stopping a page that repeats itself (OD-8)', () => {
    /** Ask and answer `count` times. */
    function repeat(t: ReturnType<typeof setup>, count: number): void {
      for (let i = 0; i < count; i++) {
        t.contents.ask('alert', `again ${i}`)
        t.queue.answer(true)
      }
    }
    const offered = (show: ReturnType<typeof vi.fn>): boolean[] => show.mock.calls.map(([request]) => (request as { offerStop: boolean }).offerStop)

    it('offers the stop from the third request of a load, not before', () => {
      const t = setup()
      repeat(t, 4)
      expect(offered(t.show)).toEqual([false, false, true, true])
    })

    it('answers every later request at once with its default, also those already waiting', () => {
      const t = setup()
      repeat(t, 2)
      const third = t.contents.ask('confirm', 'three')
      const waiting = t.contents.ask('confirm', 'four')
      t.queue.answer(true, true)
      expect(third).toHaveBeenCalledExactlyOnceWith(true, '')
      expect(waiting).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(t.contents.ask('confirm', 'five')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(t.show).toHaveBeenCalledTimes(3)
    })

    it('ignores a stop that was not offered', () => {
      const t = setup()
      t.contents.ask('alert', 'one')
      t.queue.answer(true, true)
      t.contents.ask('alert', 'two')
      expect(t.show).toHaveBeenCalledTimes(2)
    })

    it('a page that reloads itself, even with another query, keeps the count and the stop', () => {
      const t = setup()
      t.contents.emit('did-navigate', {}, PAGE_URL)
      repeat(t, 2)
      t.contents.emit('did-navigate', {}, `${PAGE_URL}?2`)
      t.contents.ask('alert', 'three')
      expect(offered(t.show)).toEqual([false, false, true])
      t.queue.answer(true, true)
      t.contents.emit('did-navigate', {}, `${PAGE_URL}?3`)
      expect(t.contents.ask('alert', 'four')).toHaveBeenCalledTimes(1)
    })

    it('two pages of one site that send the user to each other keep the count and the stop', () => {
      const t = setup()
      const go = (path: string): boolean => t.contents.emit('did-navigate', {}, `https://app.test/${path}`)
      for (const path of ['a', 'b', 'a']) {
        go(path)
        repeat(t, 1)
      }
      expect(offered(t.show)).toEqual([false, false, true])
      go('b')
      t.contents.ask('alert', 'four')
      t.queue.answer(true, true)
      go('a')
      expect(t.contents.ask('alert', 'five')).toHaveBeenCalledExactlyOnceWith(false, '')
      // A detour over another site gives nothing back.
      t.contents.emit('did-navigate', {}, 'https://other.test/')
      go('b')
      expect(t.contents.ask('alert', 'six')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(t.show).toHaveBeenCalledTimes(4)
    })

    it.each([
      ['a page of another site', (t: ReturnType<typeof setup>) => t.contents.emit('did-navigate', {}, 'https://other.test/')],
      [
        'an anchor the user goes to',
        (t: ReturnType<typeof setup>) => {
          t.queue.startLeaving()
          t.contents.emit('did-navigate-in-page', {}, `${PAGE_URL}#part`, true)
        }
      ],
      [
        'the same page the user reloads',
        (t: ReturnType<typeof setup>) => {
          t.queue.startLeaving()
          t.contents.emit('did-navigate', {}, PAGE_URL)
        }
      ]
    ])('%s starts again: it may ask', (_name, load) => {
      const t = setup()
      t.contents.emit('did-navigate', {}, PAGE_URL)
      repeat(t, 2)
      t.contents.ask('alert', 'three')
      t.queue.answer(true, true)
      load(t)
      t.contents.ask('alert', 'new')
      expect(t.show).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'new', offerStop: false }))
    })
  })

  describe('a load or close the user starts', () => {
    it.each([
      ['the page’s own history step while the load is under way', true, true],
      ['a frame’s step', false, false]
    ])('%s does not let the page hold the load up', (_name, isMainFrame, loading) => {
      const { contents, show, queue } = setup()
      queue.startLeaving()
      contents.loading = loading
      contents.emit('did-navigate-in-page', {}, `${PAGE_URL}?step`, isMainFrame)
      expect(contents.ask('alert', 'wait')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(show).not.toHaveBeenCalled()
    })

    it('answers what waits and refuses what the page asks next, so an alert loop cannot hold it up', () => {
      const { contents, show, queue } = setup()
      const waiting = contents.ask('confirm', 'stay?')
      queue.startLeaving()
      expect(waiting).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(contents.ask('confirm', 'stay?')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(show).toHaveBeenCalledTimes(1)
    })

    it.each(['did-navigate', 'did-navigate-in-page', 'did-stop-loading', 'will-prevent-unload'])('%s lets the page speak again', (event) => {
      const { contents, show, queue } = setup()
      queue.startLeaving()
      contents.emit(event, {}, PAGE_URL, true)
      contents.ask('alert', 'hello')
      expect(show).toHaveBeenCalledTimes(1)
    })

    it('keeps refusing after Leave, when the unload goes on', () => {
      const { contents, show, queue } = setup()
      queue.startLeaving()
      contents.emit('will-prevent-unload', { defaultPrevented: true })
      expect(contents.ask('alert', 'wait')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(show).not.toHaveBeenCalled()
    })

    it('a load that never starts does not take back a later one', () => {
      const { contents, show, queue } = setup()
      const takeBack = queue.startLeaving()
      queue.startLeaving()
      takeBack()
      expect(contents.ask('alert', 'wait')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(show).not.toHaveBeenCalled()
    })

    it('gives up a load that has not begun after three seconds: the page speaks again', () => {
      const { contents, clock, show, queue } = setup()
      queue.startLeaving()
      clock.advance(2_999)
      expect(contents.ask('confirm', 'too early')).toHaveBeenCalledExactlyOnceWith(false, '')
      clock.advance(1)
      contents.ask('confirm', 'Delete it?')
      expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ text: 'Delete it?' }))
    })

    it.each<[string, 'load' | 'close', boolean]>([
      ['a slow load that is under way', 'load', true],
      ['a close', 'close', false]
    ])('does not give up %s, however long it takes', (_name, why, loading) => {
      const { contents, clock, show, queue } = setup()
      queue.startLeaving(why)
      contents.loading = loading
      clock.advance(60_000)
      expect(contents.ask('alert', 'wait')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(show).not.toHaveBeenCalled()
    })

    it('a load that never starts is taken back', () => {
      const { contents, show, queue } = setup()
      queue.startLeaving()()
      contents.ask('alert', 'hello')
      expect(show).toHaveBeenCalledTimes(1)
    })
  })

  it('takes the keyboard only from a user who is in the page, and keeps it for a request right after', () => {
    const { contents, clock, show, queue } = setup()
    contents.focused = true
    contents.ask('alert', 'one')
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ takesFocus: true }))
    // The row has the keyboard now; it is on its way back to the page when the next request comes.
    contents.focused = false
    queue.answer(true)
    contents.ask('alert', 'two')
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ takesFocus: true }))
    queue.answer(true)
    clock.advance(1_000)
    contents.ask('alert', 'three')
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ takesFocus: false }))
  })

  describe('detach', () => {
    it('answers what waits, and what a page that lives a moment longer still asks', () => {
      const { contents, show, queue } = setup()
      const waiting = contents.ask('confirm', 'one')
      queue.detach()
      queue.detach()
      expect(waiting).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(contents.ask('confirm', 'two')).toHaveBeenCalledExactlyOnceWith(false, '')
      expect(show).toHaveBeenCalledTimes(1)
      expect(contents.listenerCount('did-navigate')).toBe(0)
      expect(contents.listenerCount('-cancel-dialogs')).toBe(0)
    })

    it('leaves a destroyed page alone', () => {
      const { contents, queue } = setup()
      contents.destroyed = true
      expect(() => queue.detach()).not.toThrow()
      expect(contents.listenerCount('-run-dialog')).toBe(1)
    })
  })

  describe('an engine that changed', () => {
    it('without a native listener touches nothing and says so', () => {
      const { contents, queue } = setup(false)
      expect(contents.eventNames()).toEqual([])
      expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('stay native'))
      queue.detach()
      expect(contents.eventNames()).toEqual([])
    })

    it.each([
      ['another kind', [{ dialogType: 'choice', messageText: 'x' }, vi.fn()]],
      ['a message that is no text', [{ dialogType: 'alert', messageText: { text: 'x' } }, vi.fn()]],
      ['no callback in second place', [{ dialogType: 'alert', messageText: 'x' }, 'x', vi.fn()]],
      ['no request object', [null, vi.fn()]]
    ])('hands a request with %s to the engine’s own listener, as it came', (_name, args) => {
      const { contents, show } = setup()
      contents.emit('-run-dialog', ...args)
      expect(contents.native).toHaveBeenCalledExactlyOnceWith(...args)
      expect(show).not.toHaveBeenCalled()
    })
  })
})
