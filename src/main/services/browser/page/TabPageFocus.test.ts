// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Keyboard focus as a browser tab's page view goes in and out of its window,
 * and a waiting request dropped when focus goes elsewhere (delta review F-01,
 * SEC-001).
 *
 * @see TabPageFocus.ts
 */
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock, type TestClock } from '../../../../shared/clock'
import { PENDING_FOCUS_LIMIT_MS, TabPageFocus } from './TabPageFocus'

let shown: boolean
let pageFocused: boolean
let pageGone: boolean
let windowGone: boolean
let windowFocused: boolean
const onDrop = vi.fn()
let clock: TestClock
const contents = { focus: vi.fn(), isFocused: () => pageFocused, isDestroyed: () => pageGone }
const windowFocus = vi.fn()
const windowEvents = new EventEmitter()
const host = {
  isDestroyed: () => windowGone,
  isFocused: () => windowFocused,
  webContents: {
    focus: windowFocus,
    isDestroyed: () => windowGone,
    on: (event: string, listener: (...args: unknown[]) => void) => windowEvents.on(event, listener),
    removeListener: (event: string, listener: (...args: unknown[]) => void) => windowEvents.removeListener(event, listener)
  }
}
let focus: TabPageFocus

/** Erfana's window listeners a waiting request holds. */
const windowListeners = (): number =>
  windowEvents.listenerCount('before-input-event') + windowEvents.listenerCount('before-mouse-event') + windowEvents.listenerCount('blur')

beforeEach(() => {
  vi.clearAllMocks()
  windowEvents.removeAllListeners()
  shown = false
  pageFocused = false
  pageGone = false
  windowGone = false
  windowFocused = true
  clock = createManualClock()
  focus = new TabPageFocus({ contents, host, isShown: () => shown, clock, onDrop })
})

describe('TabPageFocus', () => {
  describe('says which call moved focus into the page (focusSourceLog)', () => {
    const onFocus = vi.fn()
    beforeEach(() => {
      focus = new TabPageFocus({ contents, host, isShown: () => shown, clock, onDrop, onFocus })
    })

    it('names a request for a shown page, before the focus call', () => {
      shown = true
      focus.request()
      expect(onFocus).toHaveBeenCalledWith('request')
      expect(onFocus.mock.invocationCallOrder[0]).toBeLessThan(contents.focus.mock.invocationCallOrder[0])
    })

    it('names a waiting request fulfilled as the page is shown, and nothing when none waits', () => {
      focus.shownChanged(true)
      expect(onFocus).not.toHaveBeenCalled()
      focus.request()
      expect(onFocus).not.toHaveBeenCalled()
      shown = true
      focus.shownChanged(true)
      expect(onFocus).toHaveBeenCalledWith('shown')
      expect(contents.focus).toHaveBeenCalledTimes(1)
    })
  })

  describe('reports a request that comes to nothing (focusDropLog)', () => {
    it('reports a gone page and does not focus it', () => {
      pageGone = true
      focus.request()
      expect(contents.focus).not.toHaveBeenCalled()
      expect(onDrop).toHaveBeenCalledWith('info', 'destroyed')
    })

    it('warns when focus() ran on a shown page that still does not hold focus, naming whether the window does', () => {
      shown = true
      windowFocused = false
      focus.request()
      expect(onDrop).toHaveBeenCalledWith('warn', 'not-taken', { windowFocused: false })
    })

    it('reports nothing when the page takes focus', () => {
      shown = true
      contents.focus.mockImplementationOnce(() => {
        pageFocused = true
      })
      focus.request()
      expect(onDrop).not.toHaveBeenCalled()
    })

    it('reports a waiting request at its time limit as detached, but not one the user moved away from', () => {
      focus.request()
      focus.cancel()
      clock.advance(PENDING_FOCUS_LIMIT_MS)
      expect(onDrop).not.toHaveBeenCalled()
      focus.request()
      clock.advance(PENDING_FOCUS_LIMIT_MS)
      expect(onDrop).toHaveBeenCalledWith('info', 'detached')
    })
  })

  it('focuses a shown page at once, and nothing waits', () => {
    shown = true
    focus.request()
    expect(contents.focus).toHaveBeenCalledTimes(1)
    expect(focus.waiting).toBe(false)
    expect(windowListeners()).toBe(0)
  })

  it('fulfils a request made while the page was out of its window when it is shown again, once', () => {
    focus.request()
    expect(contents.focus).not.toHaveBeenCalled()
    focus.shownChanged(true)
    expect(contents.focus).toHaveBeenCalledTimes(1)
    focus.shownChanged(false)
    focus.shownChanged(true)
    expect(contents.focus).toHaveBeenCalledTimes(1)
    expect(windowListeners()).toBe(0)
  })

  it('drops a waiting request that a hide reaches before the show (an editor-tab switch)', () => {
    focus.request()
    focus.shownChanged(false)
    focus.shownChanged(true)
    expect(contents.focus).not.toHaveBeenCalled()
  })

  it('drops a waiting request that is cancelled before the page shows', () => {
    focus.request()
    focus.cancel()
    focus.shownChanged(true)
    expect(contents.focus).not.toHaveBeenCalled()
    expect(windowListeners()).toBe(0)
  })

  it('a focus given while shown ends an older waiting request', () => {
    focus.request()
    shown = true
    focus.request()
    expect(windowListeners()).toBe(0)
    shown = false
    focus.shownChanged(true)
    expect(contents.focus).toHaveBeenCalledTimes(1)
  })

  it('a second request while one waits keeps one set of listeners', () => {
    focus.request()
    focus.request()
    expect(windowListeners()).toBe(3)
  })

  describe('focus going elsewhere with no toolbar report (F-01, SEC-001)', () => {
    it('a key press in Erfana\'s window – the terminal – drops it: shown later, the page takes no focus', () => {
      focus.request()
      windowEvents.emit('before-input-event', {}, { type: 'keyDown', key: 'a' })
      focus.shownChanged(true)
      expect(contents.focus).not.toHaveBeenCalled()
      expect(windowListeners()).toBe(0)
    })

    it('a mouse press in Erfana\'s window – an editor, another tab\'s header – drops it', () => {
      focus.request()
      windowEvents.emit('before-mouse-event', {}, { type: 'mouseDown', button: 'left', x: 5, y: 5 })
      focus.shownChanged(true)
      expect(contents.focus).not.toHaveBeenCalled()
    })

    it('Erfana\'s window losing focus – to another page view or another app – drops it', () => {
      focus.request()
      windowEvents.emit('blur')
      focus.shownChanged(true)
      expect(contents.focus).not.toHaveBeenCalled()
    })

    it('a key release, an auto-repeat or a mouse move does not drop it', () => {
      focus.request()
      windowEvents.emit('before-input-event', {}, { type: 'keyUp', key: 'Escape' })
      windowEvents.emit('before-input-event', {}, { type: 'keyDown', key: 'Escape', isAutoRepeat: true })
      windowEvents.emit('before-mouse-event', {}, { type: 'mouseMove', x: 1, y: 1 })
      windowEvents.emit('before-mouse-event', {}, { type: 'mouseUp', x: 1, y: 1 })
      focus.shownChanged(true)
      expect(contents.focus).toHaveBeenCalledTimes(1)
    })

    it('the time limit drops it: just inside it the page still takes focus, at it the request is gone', () => {
      focus.request()
      clock.advance(PENDING_FOCUS_LIMIT_MS - 1)
      expect(focus.waiting).toBe(true)
      clock.advance(1)
      expect(focus.waiting).toBe(false)
      expect(windowListeners()).toBe(0)
      focus.shownChanged(true)
      expect(contents.focus).not.toHaveBeenCalled()
      focus.request()
      clock.advance(PENDING_FOCUS_LIMIT_MS - 1)
      focus.shownChanged(true)
      expect(contents.focus).toHaveBeenCalledTimes(1)
    })

    it('a fulfilled or dropped request stops its time limit', () => {
      focus.request()
      focus.shownChanged(true)
      focus.shownChanged(false)
      clock.advance(PENDING_FOCUS_LIMIT_MS)
      focus.request()
      clock.advance(PENDING_FOCUS_LIMIT_MS - 1)
      expect(focus.waiting).toBe(true)
    })

    it('waits without window listeners when the window is gone, still bounded by the time limit', () => {
      windowGone = true
      focus.request()
      expect(windowListeners()).toBe(0)
      clock.advance(PENDING_FOCUS_LIMIT_MS)
      expect(focus.waiting).toBe(false)
    })
  })

  it('neither waits nor focuses for a page that is gone', () => {
    pageGone = true
    focus.request()
    expect(focus.waiting).toBe(false)
    pageGone = false
    focus.shownChanged(true)
    pageGone = true
    shown = true
    focus.request()
    focus.shownChanged(true)
    expect(contents.focus).not.toHaveBeenCalled()
  })

  it('a page taken out of its window while focused gives the keyboard to the window; an unfocused one or a gone window does not', () => {
    focus.shownChanged(false)
    expect(windowFocus).not.toHaveBeenCalled()
    pageFocused = true
    focus.shownChanged(false)
    expect(windowFocus).toHaveBeenCalledTimes(1)
    windowGone = true
    focus.shownChanged(false)
    expect(windowFocus).toHaveBeenCalledTimes(1)
  })
})
