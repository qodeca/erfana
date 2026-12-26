// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `BrowserTabInput.attachPick` (spec 025 commit 14): the pick pipeline
 * attached after construction gets pick mode, Up and Down and every capture
 * effect.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import type { PickRefineMove } from '../../../../shared/browser/browserKeys'
import { DEFAULT_DOUBLE_CLICK_MS } from '../../../../shared/browser/routingState'
import { BrowserTabInput, type TabInputPick } from './BrowserTabInput'
import { FakeInputContents, keyDown } from './__test-helpers__/fakeInputContents'

let contents: FakeInputContents
let events: { forwardedKey: Mock; pageFocus: Mock; pick: Mock }
/** The pick's methods as mocks; `selection`, `clickPoint`, `selected` and `walking` are values, set by the tests that need one. */
let pick: { [K in Exclude<keyof TabInputPick, 'selection' | 'clickPoint' | 'selected' | 'walking'>]: Mock<TabInputPick[K]> } & Pick<TabInputPick, 'selection' | 'clickPoint' | 'selected' | 'walking'>

function make(extra: { refine?: (move: PickRefineMove) => void; platform?: string } = {}): BrowserTabInput {
  return new BrowserTabInput({
    tabId: 'browser-tab-7',
    contents,
    platform: 'darwin',
    clock: { now: () => 10_000 },
    events,
    macAppKeys: { quit: vi.fn(), hide: vi.fn(), hideOthers: vi.fn(), minimize: vi.fn() },
    ...extra
  })
}

function loadAndFocus(): void {
  contents.emit('did-navigate', {}, 'https://a.test/')
  contents.focused = true
  contents.emit('focus')
}

beforeEach(() => {
  contents = new FakeInputContents()
  events = { forwardedKey: vi.fn(), pageFocus: vi.fn(), pick: vi.fn() }
  pick = { mode: vi.fn<TabInputPick['mode']>(), refine: vi.fn<TabInputPick['refine']>(), onEffect: vi.fn<TabInputPick['onEffect']>() }
})

describe('BrowserTabInput.attachPick', () => {
  it('macOS: the Control key, then a left press on the selected element, opens the Select menu; the page gets neither', () => {
    const openMenu = vi.fn<TabInputPick['onEffect']>()
    pick = { ...pick, onEffect: openMenu, selected: { enabled: true, bubbleAt: () => 'none', onElement: () => true, keyConfirm: () => null, dismiss: () => false } }
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    const ctrl = contents.key(keyDown('Control', ['control'], { code: 'ControlLeft' }))
    expect(contents.mouse('mouseDown', 'left', { x: 5, y: 5 }).prevented).toBe(true)
    expect(ctrl.prevented).toBe(true)
    expect(openMenu).toHaveBeenCalledWith(expect.objectContaining({ type: 'startCapture' }))
  })

  it('tells the attached pipeline when pick mode turns on and off', () => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    expect(pick.mode).toHaveBeenCalledWith(true)
    contents.press(keyDown('Escape'))
    expect(pick.mode).toHaveBeenLastCalledWith(false)
  })

  it('sends Up and Down in pick mode to the pipeline', () => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    contents.press(keyDown('ArrowUp'))
    contents.press(keyDown('ArrowDown'))
    expect(pick.refine.mock.calls).toEqual([['parent'], ['child']])
  })

  it('#530 sends Left and Right in pick mode to the pipeline as sibling moves', () => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    contents.press(keyDown('ArrowLeft'))
    contents.press(keyDown('ArrowRight'))
    expect(pick.refine.mock.calls).toEqual([['previous'], ['next']])
  })

  it('#530 Alt+Left stays Back in pick mode outside macOS: it ends Select mode and goes back, never a sibling move', () => {
    const input = make({ platform: 'win32' })
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['control']))
    contents.press(keyDown('ArrowLeft', ['alt']))
    expect(pick.refine).not.toHaveBeenCalled()
    expect(events.forwardedKey).toHaveBeenCalledWith('back')
    expect(pick.mode).toHaveBeenLastCalledWith(false)
  })

  it('#530 Tab and Shift+Tab in pick mode leave the page for the next and previous part of the window', () => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    expect(contents.press(keyDown('Tab')).down).toBe(true)
    contents.press(keyDown('Tab', ['shift']))
    expect(events.forwardedKey.mock.calls).toEqual([['focusNextZone'], ['focusPreviousZone']])
    expect(pick.refine).not.toHaveBeenCalled()
  })

  it('#530 a drag in pick mode replays the held press to the page and reads the selection; a click confirms at its release', async () => {
    const read = vi.fn(async () => undefined)
    const selection = { at: () => 'none' as const, arm: vi.fn(), takeArmed: vi.fn(() => null), clear: vi.fn(), read, pending: () => null, epoch: 0, guardClicks: vi.fn() }
    const input = make()
    input.attachPick({ ...pick, selection })
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    expect(contents.mouse('mouseDown', 'left', { x: 10, y: 10 }).prevented).toBe(true)
    expect(contents.mouse('mouseMove', undefined, { x: 30, y: 10 }).prevented).toBe(false)
    expect(contents.sendInputEvent).toHaveBeenCalledWith({ type: 'mouseDown', x: 10, y: 10, button: 'left', clickCount: 1 })
    expect(contents.mouse('mouseUp', 'left', { x: 30, y: 10 }).prevented).toBe(false)
    expect(read).toHaveBeenCalledTimes(1)
    expect(pick.onEffect).not.toHaveBeenCalledWith({ type: 'startCapture' })
    // A click: held, then confirmed at the release.
    contents.mouse('mouseDown', 'left', { x: 10, y: 10 })
    expect(pick.onEffect).not.toHaveBeenCalledWith({ type: 'startCapture' })
    contents.mouse('mouseUp', 'left', { x: 10, y: 10 })
    expect(pick.onEffect).toHaveBeenCalledWith({ type: 'startCapture' })
  })

  it('#530 Esc while a press is held ends it with Select mode: a move after it guards nothing and replays nothing', () => {
    const selection = { at: () => 'none' as const, arm: vi.fn(), takeArmed: vi.fn(() => null), clear: vi.fn(), read: vi.fn(async () => undefined), pending: () => null, epoch: 0, guardClicks: vi.fn() }
    const input = make()
    input.attachPick({ ...pick, selection })
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    expect(contents.mouse('mouseDown', 'left', { x: 10, y: 10 }).prevented).toBe(true)
    contents.press(keyDown('Escape'))
    expect(pick.mode).toHaveBeenLastCalledWith(false)
    contents.mouse('mouseMove', undefined, { x: 16, y: 10 })
    expect(selection.guardClicks).not.toHaveBeenCalled()
    expect(contents.sendInputEvent).not.toHaveBeenCalled()
  })

  it('prefers a refine dependency given at construction over the attached pipeline', () => {
    const refine = vi.fn()
    make({ refine }).attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    contents.press(keyDown('ArrowUp'))
    expect(refine).toHaveBeenCalledWith('parent')
    expect(pick.refine).not.toHaveBeenCalled()
  })

  it('hands every capture effect to the pipeline', () => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    contents.press(keyDown('Enter'))
    expect(pick.onEffect).toHaveBeenCalledWith({ type: 'startCapture' })
  })

  it.each([
    ['Shift+F10', keyDown('F10', ['shift'])],
    ['the Menu key', keyDown('ContextMenu')]
  ])('%s confirms like Enter (the menu key)', (_name, press) => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    contents.press(press)
    expect(pick.onEffect).toHaveBeenCalledWith({ type: 'startCapture' })
    expect(pick.refine).not.toHaveBeenCalled()
  })

  it.each([
    ['Enter', keyDown('Enter')],
    ['Shift+F10', keyDown('F10', ['shift'])],
    ['the Menu key', keyDown('ContextMenu')]
  ])('%s with nothing outlined hands seedThenConfirm to the pipeline (plan D29)', (_name, press) => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    contents.press(press)
    expect(pick.onEffect).toHaveBeenCalledWith({ type: 'seedThenConfirm' })
    expect(pick.onEffect).not.toHaveBeenCalledWith({ type: 'startCapture' })
  })

  it.each([
    ['Enter', keyDown('Enter')],
    ['Shift+F10', keyDown('F10', ['shift'])],
    ['the Menu key', keyDown('ContextMenu')]
  ])('%s within the double-press interval after a send starts nothing (025-FR-049)', (_name, press) => {
    const input = make()
    input.attachPick(pick)
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    input.dispatch({ type: 'sent', now: 10_000, doubleClickMs: DEFAULT_DOUBLE_CLICK_MS })
    pick.onEffect.mockClear()
    contents.press(press)
    expect(pick.onEffect).not.toHaveBeenCalled()
  })

  describe('a click selects, the bubble opens the menu (owner decisions 2026-12-16)', () => {
    function selecting(keyConfirm: 'select' | 'open' | null, dismissed = false) {
      const selected = { enabled: true, bubbleAt: () => 'none' as const, onElement: () => false, keyConfirm: vi.fn(() => keyConfirm), dismiss: vi.fn(() => dismissed) }
      const input = make()
      input.attachPick({ ...pick, selected })
      loadAndFocus()
      contents.press(keyDown('e', ['meta']))
      input.dispatch({ type: 'hover', element: true })
      pick.onEffect.mockClear()
      return { input, selected }
    }

    it('Enter on an element not yet selected only selects it', () => {
      const { selected } = selecting('select')
      contents.press(keyDown('Enter'))
      expect(selected.keyConfirm).toHaveBeenCalledWith(false)
      expect(pick.onEffect.mock.calls).toEqual([[{ type: 'select' }]])
    })

    it('Enter on the selected element, Shift+F10 and the Menu key open the menu for what is selected', () => {
      const { input, selected } = selecting('open')
      contents.press(keyDown('Enter'))
      expect(pick.onEffect.mock.calls).toEqual([[{ type: 'startCapture', forSelected: true }]])
      input.dispatch({ type: 'captureFailed' })
      contents.press(keyDown('F10', ['shift']))
      expect(selected.keyConfirm).toHaveBeenLastCalledWith(true)
      expect(pick.onEffect).toHaveBeenCalledTimes(2)
    })

    it('a confirm key pressed while arrows still move the selection waits for them, then asks what it does', async () => {
      const selected = { enabled: true, bubbleAt: () => 'none' as const, onElement: () => false, keyConfirm: vi.fn((): 'select' | 'open' | null => 'open'), dismiss: vi.fn(() => false) }
      let finish: () => void = () => undefined
      let moving: Promise<void> | null = new Promise<void>((resolve) => (finish = resolve))
      const input = make()
      input.attachPick({ ...pick, selected, walking: () => moving })
      loadAndFocus()
      contents.press(keyDown('e', ['meta']))
      input.dispatch({ type: 'hover', element: true })
      pick.onEffect.mockClear()
      contents.press(keyDown('Enter'))
      expect(selected.keyConfirm).not.toHaveBeenCalled()
      expect(pick.onEffect).not.toHaveBeenCalled()
      const done = moving
      moving = null
      finish()
      await done
      await Promise.resolve()
      expect(selected.keyConfirm).toHaveBeenCalledWith(false)
      expect(pick.onEffect.mock.calls).toEqual([[{ type: 'startCapture', forSelected: true }]])
    })

    it('where the tab draws no bubble a confirm key confirms at once, as before', () => {
      selecting(null)
      contents.press(keyDown('Enter'))
      expect(pick.onEffect.mock.calls).toEqual([[{ type: 'startCapture' }]])
    })

    it('Esc takes the selection away first and only then ends Select mode', () => {
      const { selected } = selecting('select', true)
      contents.press(keyDown('Escape'))
      expect(pick.mode).not.toHaveBeenCalledWith(false)
      selected.dismiss.mockReturnValue(false)
      contents.press(keyDown('Escape'))
      expect(pick.mode).toHaveBeenLastCalledWith(false)
    })
  })

  it('does nothing for pick before a pipeline is attached', () => {
    make()
    loadAndFocus()
    expect(() => contents.press(keyDown('e', ['meta']))).not.toThrow()
    expect(() => contents.press(keyDown('ArrowUp'))).not.toThrow()
  })
})

describe('BrowserTabInput – the routers wired to the pick (#530)', () => {
  /** A selection whose read is still running until `land()`. */
  function waitingSelection(): { selection: NonNullable<TabInputPick['selection']>; land: () => void } {
    let land: () => void = () => undefined
    const reading = new Promise<void>((resolve) => (land = resolve))
    let pending: Promise<void> | null = reading
    void reading.then(() => (pending = null))
    const selection = { at: () => 'none' as const, arm: vi.fn(), takeArmed: vi.fn(() => null), clear: vi.fn(), read: vi.fn(async () => undefined), pending: () => pending, epoch: 0, guardClicks: vi.fn() }
    return { selection, land }
  }

  function selecting(extra: Partial<TabInputPick>): BrowserTabInput {
    const input = make()
    input.attachPick({ ...pick, ...extra })
    loadAndFocus()
    contents.press(keyDown('e', ['meta']))
    input.dispatch({ type: 'hover', element: true })
    return input
  }

  const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

  it('a click that waited for the selection read arms the pick\'s click point before the confirm', async () => {
    const { selection, land } = waitingSelection()
    const clickPoint = { arm: vi.fn(), takeClick: vi.fn(() => null), pressIsRight: vi.fn() }
    selecting({ selection, clickPoint })
    contents.mouse('mouseDown', 'left', { x: 10, y: 10 })
    contents.mouse('mouseUp', 'left', { x: 10, y: 10 })
    expect(pick.onEffect).not.toHaveBeenCalledWith({ type: 'startCapture' })
    land()
    await flush()
    expect(clickPoint.arm).toHaveBeenCalledWith(expect.objectContaining({ x: 10, y: 10 }))
    expect(pick.onEffect).toHaveBeenCalledWith({ type: 'startCapture' })
  })

  it('a pick without a click point still confirms a click that waited for the read', async () => {
    const { selection, land } = waitingSelection()
    selecting({ selection })
    contents.mouse('mouseDown', 'left', { x: 10, y: 10 })
    contents.mouse('mouseUp', 'left', { x: 10, y: 10 })
    land()
    await flush()
    expect(pick.onEffect).toHaveBeenCalledWith({ type: 'startCapture' })
  })

  it('replays no press to a page destroyed during the drag', () => {
    selecting({})
    contents.mouse('mouseDown', 'left', { x: 10, y: 10 })
    contents.destroyed = true
    contents.mouse('mouseMove', undefined, { x: 30, y: 10 })
    expect(contents.sendInputEvent).not.toHaveBeenCalled()
  })

  it('pickMenuOpen: true only while the Select menu is open (a key in the menu layer is this tab\'s)', () => {
    const input = selecting({})
    expect(input.pickMenuOpen()).toBe(false)
    contents.press(keyDown('Enter'))
    input.dispatch({ type: 'captureReady' })
    expect(input.pickMenuOpen()).toBe(true)
  })

  it('routes the blur of a page destroyed while it had focus: there is no main document to compare', () => {
    const input = make()
    loadAndFocus()
    expect(input.state().focus).toBe('page')
    contents.destroyed = true
    contents.emit('blur')
    expect(input.state().focus).toBe('out')
  })
})
