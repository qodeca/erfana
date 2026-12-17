// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createManualClock, type TestClock } from '../../../shared/clock'
import {
  attachLoadFocusGuard,
  LOAD_ARMED_LIMIT_MS,
  LOAD_FOCUS_GRACE_MS,
  loadIsTakingFocus,
  type FocusHolder,
  type LoadFocusGuard,
  type LoadFocusPage
} from './previewLoadFocusGuard'

/** A previewed page: Chromium's events on it, and whether it holds the keyboard. */
class FakePage extends EventEmitter {
  focused = false
  isFocused(): boolean {
    return this.focused
  }
  /** A main-frame load of a new document. */
  startLoad(options: { sameDocument?: boolean; mainFrame?: boolean } = {}): void {
    // Electron's details object, as `webContents` emits it.
    this.emit('did-start-navigation', { url: 'erfana-preview://t/', isSameDocument: options.sameDocument ?? false, isMainFrame: options.mainFrame ?? true })
  }
  /** Chromium hands the page focus as the document commits. */
  takeFocus(): void {
    this.focused = true
    this.emit('focus')
  }
}

/** A contents that can hold the keyboard; `focus()` makes it the focused one. */
class FakeHolder extends EventEmitter implements FocusHolder {
  destroyed = false
  readonly focus: Mock<() => void> = vi.fn<() => void>(() => this.takeKeyboard())
  /** Holds the keyboard now; the page no longer does. */
  takeKeyboard(): void {
    keyboardTo(this)
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
}

let page: FakePage
let window: FakeHolder
let focusedNow: FocusHolder | null
let windowFocused: boolean
let hidden: Set<FocusHolder>
let otherWindow: Set<FocusHolder>
let clock: TestClock
let guard: LoadFocusGuard

/** `holder` holds the keyboard now; the page no longer does. */
function keyboardTo(holder: FocusHolder): void {
  focusedNow = holder
  page.focused = false
}

/** The load's focus lands on the page: the holder blurs, and the page's focus event follows. */
function loadTakesFocus(from: FakeHolder = window): void {
  focusedNow = page as unknown as FocusHolder
  from.emit('blur')
  page.takeFocus()
}

beforeEach(() => {
  page = new FakePage()
  window = new FakeHolder()
  focusedNow = window
  windowFocused = true
  hidden = new Set()
  otherWindow = new Set()
  clock = createManualClock()
  guard = attachLoadFocusGuard({
    page: page as unknown as LoadFocusPage,
    focusedContents: () => focusedNow,
    windowFocused: () => windowFocused,
    mayReceive: (holder) => !hidden.has(holder) && !otherWindow.has(holder),
    clock
  })
})

describe('previewLoadFocusGuard (#530)', () => {
  it('gives the keyboard back to where the reader had it when a reload takes it – every time during that load', () => {
    page.startLoad()
    expect(loadIsTakingFocus(page)).toBe(true)
    loadTakesFocus()
    expect(window.focus).not.toHaveBeenCalled()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledOnce()
    // Chromium can hand it over again before the load ends.
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledTimes(2)
    page.emit('did-stop-loading')
    expect(loadIsTakingFocus(page)).toBe(false)
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledTimes(2)
  })

  it('still gives back focus the load took just before it stopped', () => {
    page.startLoad()
    loadTakesFocus()
    page.emit('did-stop-loading')
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledOnce()
  })

  it('leaves a page the reader is in alone: it held the keyboard when the load started', () => {
    page.focused = true
    page.startLoad()
    expect(loadIsTakingFocus(page)).toBe(false)
    page.takeFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('takes nothing when no contents held the keyboard (another app is in front)', () => {
    focusedNow = null
    page.startLoad()
    page.takeFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('never raises the window: with another app active meanwhile, focus stays with the page', () => {
    page.startLoad()
    windowFocused = false
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('ignores a frame load and an in-page step: no new document of the page commits', () => {
    page.startLoad({ mainFrame: false })
    page.startLoad({ sameDocument: true })
    expect(loadIsTakingFocus(page)).toBe(false)
    page.takeFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it.each([
    ['before-mouse-event', 'mouseDown'],
    ['input-event', 'touchStart'],
    ['input-event', 'gestureTap']
  ])('a pointer or touch press into the page reported after its focus is the reader\'s (%s %s): the focus stays', (event, type) => {
    page.startLoad()
    page.emit(event, {}, { type: 'mouseMove' })
    expect(loadIsTakingFocus(page)).toBe(true)
    // Chromium reports the click's focus first, then the click.
    loadTakesFocus()
    page.emit(event, {}, { type })
    expect(loadIsTakingFocus(page)).toBe(false)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('a key reaching the page while the load holds the keyboard does not keep it there: it was typed for the holder', () => {
    page.startLoad()
    loadTakesFocus()
    for (const type of ['rawKeyDown', 'keyDown', 'char', 'keyUp']) page.emit('input-event', {}, { type })
    expect(loadIsTakingFocus(page)).toBe(true)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledOnce()
  })

  it('a main-frame load that fails ends the armed load; a frame\'s failure does not', () => {
    page.startLoad()
    page.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'erfana-preview://t/f', false)
    expect(loadIsTakingFocus(page)).toBe(true)
    page.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'erfana-preview://t/', true)
    expect(loadIsTakingFocus(page)).toBe(false)
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it(`a load whose stop never comes is disarmed after ${LOAD_ARMED_LIMIT_MS} ms`, () => {
    page.startLoad()
    clock.advance(LOAD_ARMED_LIMIT_MS - 1)
    expect(loadIsTakingFocus(page)).toBe(true)
    clock.advance(1)
    expect(loadIsTakingFocus(page)).toBe(false)
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('a holder blur that names no contents (another app took the keyboard) changes no holder, and nothing is handed back while the window is not active', () => {
    page.startLoad()
    focusedNow = null
    windowFocused = false
    window.emit('blur')
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
    // Back in the window during the same load: the holder is still the window's own contents.
    windowFocused = true
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledOnce()
  })

  it('never hands the keyboard to contents of another window', () => {
    const other = new FakeHolder()
    otherWindow.add(other)
    page.startLoad()
    focusedNow = other
    window.emit('blur')
    loadTakesFocus(other)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(other.focus).not.toHaveBeenCalled()
  })

  it('a second reload inside the grace keeps the pending hand-back: the holder still gets the keyboard back', () => {
    page.startLoad()
    loadTakesFocus()
    // The page holds the keyboard only because the first load took it.
    page.startLoad()
    expect(loadIsTakingFocus(page)).toBe(true)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).toHaveBeenCalledOnce()
  })

  it('Erfana putting focus in the page itself keeps it there', () => {
    page.startLoad()
    guard.allowFocus()
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('follows the reader: the keyboard moved to another contents during the load gets it back, not the old holder', () => {
    const layer = new FakeHolder()
    page.startLoad()
    focusedNow = layer
    window.emit('blur')
    loadTakesFocus(layer)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(layer.focus).toHaveBeenCalledOnce()
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('never sends the keyboard to a hidden menu-layer view', () => {
    const layer = new FakeHolder()
    page.startLoad()
    focusedNow = layer
    window.emit('blur')
    hidden.add(layer)
    loadTakesFocus(layer)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(layer.focus).not.toHaveBeenCalled()
  })

  it('does nothing when a surface that lost the keyboard to the page already took it back (the menu layer)', () => {
    page.startLoad()
    loadTakesFocus()
    page.focused = false
    focusedNow = window
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('does not focus a contents that is gone', () => {
    page.startLoad()
    window.destroyed = true
    loadTakesFocus()
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
  })

  it('stops listening when disposed', () => {
    page.startLoad()
    loadTakesFocus()
    guard.dispose()
    expect(loadIsTakingFocus(page)).toBe(false)
    clock.advance(LOAD_FOCUS_GRACE_MS)
    expect(window.focus).not.toHaveBeenCalled()
    for (const event of ['did-start-navigation', 'focus', 'did-stop-loading', 'did-fail-load', 'before-mouse-event', 'input-event']) {
      expect(page.listenerCount(event)).toBe(0)
    }
    expect(window.listenerCount('blur')).toBe(0)
  })
})
