// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The page view's mouse router (spec 025, 025-FR-047 to 025-FR-049; ADR 0011
 * decision 16): which presses reach the page, the release of a dropped press,
 * pick blocking and the pointer's presence for the click guard. The reducer's
 * own decisions are covered by `routingState.test.ts`; the first-click rule
 * end to end is in `BrowserTabInput.test.ts`.
 */
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { logger } from '../../LoggingService'
import { DEFAULT_DOUBLE_CLICK_MS, INITIAL_ROUTING_STATE, reduceRouting, type RoutingEffect, type RoutingEvent, type RoutingState } from '../../../../shared/browser/routingState'
import { BrowserMouseRouter, type RoutedPoint, type RouterSelection } from './browserMouseRouter'
import { CTRL_PRESS_MAX_MS } from './macCtrlPress'
import { fakeEvent, keyDown, keyUp } from './__test-helpers__/fakeInputContents'

const BROWSE: RoutingState = { ...INITIAL_ROUTING_STATE, focus: 'page', pageLoaded: true }

let state: RoutingState
let effects: RoutingEffect[]
let dispatch: Mock<(event: RoutingEvent) => readonly RoutingEffect[]>
let focusPage: Mock<() => void>
let replayPress: Mock<(at: RoutedPoint) => void>
let selection: RouterSelection & { hit: 'none' | 'on' | 'off'; calls: string[]; reading: Promise<void> | null; epoch: number }
let router: BrowserMouseRouter
const PICK: RoutingState = { ...BROWSE, pick: true }
const CLICK = { type: 'pageClick', now: 1234, doubleClickMs: 400 }
/** The Control key's press, as the engine reports it on `before-input-event`. */
const CTRL = keyDown('Control', ['control'], { code: 'ControlLeft' })

function send(type: string, button?: 'left' | 'middle' | 'right', at?: RoutedPoint, modifiers?: string[]): boolean {
  const event = fakeEvent()
  router.handle(event, { type, ...(button === undefined ? {} : { button }), ...(at ?? {}), ...(modifiers === undefined ? {} : { modifiers }) })
  return event.prevented
}

beforeEach(() => {
  state = BROWSE
  effects = []
  dispatch = vi.fn((_event: RoutingEvent) => effects)
  focusPage = vi.fn()
  replayPress = vi.fn((at: RoutedPoint) => {
    // Electron sends the replayed press back through `before-mouse-event`: the router lets it reach the page.
    expect(send('mouseDown', 'left', at)).toBe(false)
  })
  selection = {
    hit: 'none',
    calls: [],
    reading: null,
    at: () => selection.hit,
    arm: () => void selection.calls.push('arm'),
    takeArmed: () => (selection.calls.push('takeArmed'), null),
    clear: () => void selection.calls.push('clear'),
    read: async () => void selection.calls.push('read'),
    pending: () => selection.reading,
    epoch: 0,
    guardClicks: () => void selection.calls.push('guardClicks')
  }
  router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, replayPress, selection: () => selection })
})

describe('BrowserMouseRouter', () => {
  it('delivers a press and its release while browsing, telling the reducer the time and interval', () => {
    expect(send('mouseDown', 'left')).toBe(false)
    expect(send('mouseUp', 'left')).toBe(false)
    expect(dispatch).toHaveBeenCalledWith({ type: 'pageClick', now: 1234, doubleClickMs: 400 })
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('025-AC-061 drops a press the click guard drops, and its release, and gives the page focus', () => {
    effects = [{ type: 'dropClick' }]
    expect(send('mouseDown', 'left')).toBe(true)
    expect(send('mouseUp', 'left')).toBe(true)
    expect(focusPage).toHaveBeenCalledTimes(1)
    // The next release belongs to no dropped press.
    expect(send('mouseUp', 'left')).toBe(false)
  })

  it.each([
    ['an open menu', { ...BROWSE, pick: true, surface: 'menu' as const }],
    ['an open dialog', { ...BROWSE, pick: true, surface: 'dialog' as const }]
  ])('blocks presses, releases and the context menu in %s; only the left press reaches the reducer', (_name, blocked) => {
    state = blocked
    expect(send('mouseDown', 'left')).toBe(true)
    expect(send('mouseUp', 'left')).toBe(true)
    expect(send('mouseDown', 'right')).toBe(true)
    expect(send('contextMenu')).toBe(true)
    expect(send('mouseUp', 'right')).toBe(true)
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(focusPage).toHaveBeenCalledTimes(1)
  })

  it('a right press in Select mode does nothing at all: it never reaches the page and confirms nothing (owner decisions 2026-12-16)', () => {
    state = PICK
    expect(send('mouseDown', 'right')).toBe(true)
    expect(send('contextMenu')).toBe(true)
    expect(send('mouseUp', 'right')).toBe(true)
    expect(dispatch).not.toHaveBeenCalled()
    expect(focusPage).not.toHaveBeenCalled()
    expect(replayPress).not.toHaveBeenCalled()
  })

  describe('a right press on what is selected opens its menu (owner decision 2026-12-25)', () => {
    const OPEN = { type: 'openMenu', now: 1234, doubleClickMs: 400 }
    const over = { enabled: true, bubble: 'none' as 'none' | 'element' | 'words', element: false }
    beforeEach(() => {
      Object.assign(over, { enabled: true, bubble: 'none', element: false })
      state = PICK
      effects = [{ type: 'startCapture', forSelected: true }]
      const selected = { get enabled() { return over.enabled }, bubbleAt: () => over.bubble, onElement: () => over.element }
      router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, replayPress, selection: () => selection, selected: () => selected })
    })

    it('on the selected element: at the press, once, and the page sees none of it', () => {
      over.element = true
      expect(send('mouseDown', 'right')).toBe(true)
      expect(dispatch.mock.calls).toEqual([[OPEN]])
      expect(focusPage).toHaveBeenCalledTimes(1)
      expect(send('contextMenu')).toBe(true)
      expect(send('mouseUp', 'right')).toBe(true)
      expect(dispatch).toHaveBeenCalledTimes(1)
      expect(selection.calls).toEqual([])
    })

    it('on its bubble too', () => {
      over.bubble = 'element'
      send('mouseDown', 'right')
      expect(dispatch.mock.calls).toEqual([[OPEN]])
    })

    it.each([['the selected words', 'none' as const, 'on' as const], ['their bubble', 'words' as const, 'off' as const]])('on %s: the menu is for the words', (_name, bubble, hit) => {
      over.bubble = bubble
      selection.hit = hit
      send('mouseDown', 'right')
      expect(dispatch.mock.calls).toEqual([[OPEN]])
      expect(selection.calls).toEqual(['arm'])
    })

    it('words armed for a menu that did not open are let go', () => {
      over.bubble = 'words'
      effects = [{ type: 'note', note: 'pageMoved' }]
      send('mouseDown', 'right')
      expect(selection.calls).toEqual(['arm', 'takeArmed'])
    })

    it('from outside the tab: the page gets the focus first, then the menu opens', () => {
      state = { ...PICK, focus: 'out' }
      over.element = true
      send('mouseDown', 'right')
      expect(dispatch.mock.calls).toEqual([[CLICK], [OPEN]])
    })

    it.each([
      ['another element', () => undefined],
      ['a tab that cannot draw the bubble', () => Object.assign(over, { enabled: false, element: true })],
      ['an open menu', () => (Object.assign(over, { element: true }), (state = { ...PICK, surface: 'menu' }))]
    ])('does nothing on %s', (_name, arrange) => {
      arrange()
      expect(send('mouseDown', 'right')).toBe(true)
      expect(send('mouseUp', 'right')).toBe(true)
      expect(dispatch).not.toHaveBeenCalled()
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('a right press before anything can be selected (no Select marks yet) does nothing', () => {
      router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, replayPress })
      over.element = true
      expect(send('mouseDown', 'right')).toBe(true)
      expect(dispatch).not.toHaveBeenCalled()
      expect(focusPage).not.toHaveBeenCalled()
    })

    it('a Ctrl+click on the selected element opens its menu also without a click point to turn', () => {
      const selected = { enabled: true, bubbleAt: () => over.bubble, onElement: () => over.element }
      router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, mac: true, focusPage, replayPress, selected: () => selected })
      over.element = true
      expect(send('mouseDown', 'left', undefined, ['control', 'leftbuttondown'])).toBe(true)
      expect(dispatch.mock.calls).toEqual([[OPEN]])
    })

    describe.each([
      ['Erfana\'s own engine: the Control key goes down, then a left press without `modifiers`', (): boolean[] => {
        router.key(CTRL)
        return [send('mouseDown', 'left'), send('mouseUp', 'left')]
      }],
      ['an engine that sends `modifiers` with the press', (): boolean[] => [send('mouseDown', 'left', undefined, ['control', 'leftbuttondown']), send('mouseUp', 'left', undefined, ['control'])]]
    ])('a Ctrl+click, %s', (_engine, ctrlClick) => {
      const pressIsRight = vi.fn()
      const on = (mac: boolean): void => {
        const selected = { enabled: true, bubbleAt: () => over.bubble, onElement: () => over.element }
        const clickPoint = { arm: vi.fn(), takeClick: vi.fn(() => null), pressIsRight }
        router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, mac, focusPage, replayPress, selection: () => selection, selected: () => selected, clickPoint: () => clickPoint })
      }
      beforeEach(() => pressIsRight.mockClear())

      it('on the selected element opens its menu on macOS, at the press, and the release does nothing more', () => {
        on(true)
        over.element = true
        expect(ctrlClick()).toEqual([true, true])
        expect(dispatch.mock.calls).toEqual([[OPEN]])
        expect(pressIsRight).toHaveBeenCalledTimes(1)
      })

      it.each([
        ['on macOS off the selected element', true, false],
        ['on another system', false, true]
      ])('stays a left click %s: it selects at the release', (_name, mac, element) => {
        on(mac)
        over.element = element
        expect(ctrlClick()).toEqual([true, true])
        expect(dispatch.mock.calls).toEqual([[{ ...CLICK, select: true }]])
        expect(pressIsRight).not.toHaveBeenCalled()
      })

      it('a left click without Ctrl on the selected element stays a left click on macOS', () => {
        on(true)
        over.element = true
        send('mouseDown', 'left')
        send('mouseUp', 'left')
        expect(dispatch.mock.calls).toEqual([[{ ...CLICK, select: true }]])
      })
    })

    describe('macOS, a press without `modifiers`: a plain click on the selected element opens nothing', () => {
      let now: number
      const plainClick = (): void => {
        send('mouseDown', 'left')
        send('mouseUp', 'left')
      }
      const SELECTS = [[{ type: 'pageClick', now: expect.any(Number), doubleClickMs: 400, select: true }]]
      beforeEach(() => {
        now = 1234
        over.element = true
        const selected = { enabled: true, bubbleAt: () => over.bubble, onElement: () => over.element }
        router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => now, doubleClickMs: 400, mac: true, focusPage, replayPress, selection: () => selection, selected: () => selected })
      })

      it.each<[string, () => void]>([
        ['Ctrl held and released before it', () => (router.key(CTRL), router.key(keyUp(CTRL)))],
        ['Ctrl held, and focus lost before its release', () => (router.key(CTRL), router.reset())],
        ['Ctrl+C typed before it, no release reported (Select mode keeps both keys from the page)', () => (router.key(CTRL), router.key(keyDown('c', ['control'])))],
        ['Ctrl held and released long before it, the release not reported', () => (router.key(CTRL), (now += CTRL_PRESS_MAX_MS + 1))]
      ])('%s', (_name, before) => {
        before()
        plainClick()
        expect(dispatch.mock.calls).toEqual(SELECTS)
      })

      it.each(['left', 'middle', 'right'] as const)('one Control press counts for one press of the mouse: after a %s press elsewhere it is spent', (button) => {
        router.key(CTRL)
        over.element = false
        send('mouseDown', button)
        send('mouseUp', button)
        over.element = true
        dispatch.mockClear()
        plainClick()
        expect(dispatch.mock.calls).toEqual(SELECTS)
      })

      it('up to the limit the press is still a Ctrl+click: time to aim', () => {
        router.key(CTRL)
        now += CTRL_PRESS_MAX_MS
        send('mouseDown', 'left')
        expect(dispatch.mock.calls).toEqual([[{ ...OPEN, now }]])
      })

      it('`modifiers` without Ctrl, when the engine sends them, decide against the key', () => {
        router.key(CTRL)
        send('mouseDown', 'left', undefined, ['leftbuttondown'])
        send('mouseUp', 'left', undefined, [])
        expect(dispatch.mock.calls).toEqual(SELECTS)
      })
    })

    it('a middle press on the selected element does nothing', () => {
      over.element = true
      expect(send('mouseDown', 'middle')).toBe(true)
      expect(dispatch).not.toHaveBeenCalled()
    })
  })

  it('#530 a left press in Select mode is held from the page and confirms at its release, not at the press', () => {
    state = PICK
    expect(send('mouseDown', 'left', { x: 10, y: 10 })).toBe(true)
    expect(dispatch).not.toHaveBeenCalled()
    // The page gets keyboard focus at the press, as a delivered press would have given it.
    expect(focusPage).toHaveBeenCalledTimes(1)
    // A wobble under the drag distance is still a click.
    send('mouseMove', undefined, { x: 12, y: 12 })
    expect(send('mouseUp', 'left', { x: 12, y: 12 })).toBe(true)
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    expect(replayPress).not.toHaveBeenCalled()
  })

  it('Ctrl+left press on macOS confirms: the engine reports a left press, which the reducer confirms at its release', () => {
    state = PICK
    const event = fakeEvent()
    router.handle(event, { type: 'mouseDown', button: 'left' as const, modifiers: ['control'] } as never)
    expect(event.prevented).toBe(true)
    expect(send('contextMenu')).toBe(true)
    expect(send('mouseUp', 'left')).toBe(true)
    expect(dispatch.mock.calls).toEqual([[CLICK]])
  })

  it('#530 a drag past 4 px replays the press to the page once; the moves and the release reach it; nothing confirms', () => {
    state = PICK
    expect(send('mouseDown', 'left', { x: 10, y: 10 })).toBe(true)
    expect(send('mouseMove', undefined, { x: 15, y: 10 })).toBe(false)
    expect(replayPress.mock.calls).toEqual([[{ x: 10, y: 10 }]])
    expect(send('mouseMove', undefined, { x: 40, y: 12 })).toBe(false)
    expect(replayPress).toHaveBeenCalledTimes(1)
    expect(send('mouseUp', 'left', { x: 40, y: 12 })).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    // The click guard went out as the drag started; main reads what the drag selected.
    expect(selection.calls).toEqual(['guardClicks', 'read'])
    // The next press is held again.
    expect(send('mouseDown', 'left', { x: 1, y: 1 })).toBe(true)
  })

  it('#530 the page is guarded against the click a drag\'s release would fire before the press reaches it – a small drag on a page button never presses it', () => {
    state = PICK
    const atReplay: string[][] = []
    replayPress.mockImplementationOnce(() => void atReplay.push([...selection.calls]))
    send('mouseDown', 'left', { x: 10, y: 10 })
    send('mouseMove', undefined, { x: 13, y: 10 })
    expect(selection.calls, 'not yet a drag: no guard, no replay').toEqual([])
    send('mouseMove', undefined, { x: 16, y: 10 })
    expect(atReplay).toEqual([['guardClicks']])
  })

  it('#530 a press held in Select mode that moves after the mode ended is dropped: no click guard, no replayed press', () => {
    state = PICK
    expect(send('mouseDown', 'left', { x: 10, y: 10 })).toBe(true)
    // Esc or a navigation ended Select mode while the button was down.
    state = BROWSE
    expect(send('mouseMove', undefined, { x: 16, y: 10 })).toBe(false)
    expect(selection.calls).toEqual([])
    expect(replayPress).not.toHaveBeenCalled()
    // Its release belongs to no press now, and the page gets it like any other.
    expect(send('mouseUp', 'left', { x: 16, y: 10 })).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('#530 a click on the selection arms it and confirms; the confirm is for the selection', () => {
    state = PICK
    selection.hit = 'on'
    effects = [{ type: 'startCapture' }]
    send('mouseDown', 'left', { x: 5, y: 5 })
    expect(send('mouseUp', 'left', { x: 5, y: 5 })).toBe(true)
    expect(selection.calls).toEqual(['arm'])
    expect(dispatch.mock.calls).toEqual([[CLICK]])
  })

  it('#530 an armed selection whose confirm did not start is dropped, so a later key confirm is not for it', () => {
    state = PICK
    selection.hit = 'on'
    effects = []
    send('mouseDown', 'left', { x: 5, y: 5 })
    send('mouseUp', 'left', { x: 5, y: 5 })
    expect(selection.calls).toEqual(['arm', 'takeArmed'])
  })

  it.each([
    ['Enter opened a menu', { surface: 'menu' as const }],
    ['a capture started', { capturing: true }]
  ])('#530 a held press is no click when, by its release, %s: the menu stays and the selection is not cleared', (_what, change) => {
    state = PICK
    selection.hit = 'off'
    expect(send('mouseDown', 'left', { x: 5, y: 5 })).toBe(true)
    state = { ...state, ...change }
    expect(send('mouseUp', 'left', { x: 5, y: 5 })).toBe(true)
    expect(dispatch).not.toHaveBeenCalled()
    expect(selection.calls).toEqual([])
  })

  it('#530 a held press released inside a click guard armed while it was held is told to the reducer, which notes the page moved (025-FR-048)', () => {
    state = PICK
    selection.hit = 'off'
    expect(send('mouseDown', 'left', { x: 5, y: 5 })).toBe(true)
    // A row above the page appeared during the hold: the guard runs past the release.
    state = { ...state, clickGuardUntil: 5000 }
    expect(send('mouseUp', 'left', { x: 5, y: 5 })).toBe(true)
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    // Not decided against the selection: nothing cleared, nothing armed.
    expect(selection.calls).toEqual([])
  })

  it('#530 with the real reducer the guarded release gives the pageMoved note and starts no capture', () => {
    dispatch.mockImplementation((event) => {
      const next = reduceRouting(state, event)
      state = next.state
      return next.effects
    })
    state = PICK
    send('mouseDown', 'left', { x: 5, y: 5 })
    state = { ...state, clickGuardUntil: 5000 }
    send('mouseUp', 'left', { x: 5, y: 5 })
    expect(dispatch.mock.results[0]?.value).toEqual([{ type: 'note', note: 'pageMoved' }])
    expect(state.capturing).toBe(false)
  })

  it('#530 without a way to replay the press, a drag still lets its moves and release through and reads the selection', () => {
    router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, selection: () => selection })
    state = PICK
    expect(send('mouseDown', 'left', { x: 10, y: 10 })).toBe(true)
    expect(send('mouseMove', undefined, { x: 40, y: 12 })).toBe(false)
    expect(replayPress).not.toHaveBeenCalled()
    expect(send('mouseUp', 'left', { x: 40, y: 12 })).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    expect(selection.calls).toEqual(['read'])
  })

  it('#530 a click off the selection clears it and opens nothing', () => {
    state = PICK
    selection.hit = 'off'
    send('mouseDown', 'left', { x: 5, y: 5 })
    expect(send('mouseUp', 'left', { x: 5, y: 5 })).toBe(true)
    expect(selection.calls).toEqual(['clear'])
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('#530 a press that would not confirm is not held: the first click from outside still only focuses', () => {
    state = { ...PICK, firstClickOnlyFocuses: true }
    expect(send('mouseDown', 'left')).toBe(true)
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    expect(send('mouseUp', 'left')).toBe(true)
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it('a middle press is dropped in Select mode, with its release, and confirms nothing', () => {
    state = PICK
    expect(send('mouseDown', 'middle')).toBe(true)
    expect(send('mouseUp', 'middle')).toBe(true)
    expect(dispatch).not.toHaveBeenCalled()
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('a right press inside the click guard is dropped with its release like any other in Select mode, with no note', () => {
    state = { ...BROWSE, pick: true }
    effects = [{ type: 'note', note: 'pageMoved' }]
    expect(send('mouseDown', 'right')).toBe(true)
    expect(send('mouseUp', 'right')).toBe(true)
    expect(dispatch).not.toHaveBeenCalled()
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('a right press while browsing reaches the page and confirms nothing', () => {
    expect(send('mouseDown', 'right')).toBe(false)
    expect(send('mouseUp', 'right')).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('leaves other buttons and the context menu to the page while browsing', () => {
    expect(send('mouseDown', 'middle')).toBe(false)
    expect(send('mouseUp', 'middle')).toBe(false)
    expect(send('contextMenu')).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('treats a press with no button as the primary one', () => {
    effects = [{ type: 'dropClick' }]
    expect(send('mouseDown')).toBe(true)
    expect(send('mouseUp')).toBe(true)
  })

  it('tracks whether the pointer is over the page', () => {
    expect(router.isPointerOverPage()).toBe(false)
    send('mouseEnter')
    expect(router.isPointerOverPage()).toBe(true)
    send('mouseLeave')
    expect(router.isPointerOverPage()).toBe(false)
    send('mouseMove')
    expect(router.isPointerOverPage()).toBe(true)
    send('mouseLeave')
    send('mouseDown', 'left')
    expect(router.isPointerOverPage()).toBe(true)
    expect(send('mouseWheel')).toBe(false)
  })

  it('forgets dropped and held presses on reset', () => {
    state = PICK
    send('mouseDown', 'left')
    router.reset()
    state = BROWSE
    expect(send('mouseUp', 'left')).toBe(false)
  })

  it('uses a double-click interval no shorter than the common system defaults', () => {
    expect(DEFAULT_DOUBLE_CLICK_MS).toBeGreaterThanOrEqual(500)
  })
})

describe('BrowserMouseRouter – a menu in the menu layer (#530 slice 12 step 4)', () => {
  it('drops a press (and its release) that closed a layer menu, without telling the reducer', () => {
    const layerMenuPress = vi.fn(() => true)
    router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, layerMenuPress })
    expect(send('mouseDown', 'left')).toBe(true)
    expect(send('mouseUp', 'left')).toBe(true)
    expect(layerMenuPress).toHaveBeenCalledTimes(1)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('025-FR-049: the second press of the double-click that opened the menu is dropped and leaves the layer menu open', () => {
    // The confirming click set the double-click window; the menu opened in the layer before the second press came.
    state = { ...PICK, surface: 'menu', ignoreClicksUntil: 1234 + 1 }
    const layerMenuPress = vi.fn(() => true)
    router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, layerMenuPress })
    expect(send('mouseDown', 'left')).toBe(true)
    expect(send('mouseUp', 'left')).toBe(true)
    expect(layerMenuPress).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
    // Once the window has passed, a press on the page closes the layer menu as before.
    state = { ...state, ignoreClicksUntil: 1234 }
    expect(send('mouseDown', 'left')).toBe(true)
    expect(layerMenuPress).toHaveBeenCalledTimes(1)
  })

  it('lets a press through as before when no layer menu is open', () => {
    router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => 1234, doubleClickMs: 400, focusPage, layerMenuPress: () => false })
    expect(send('mouseDown', 'left')).toBe(false)
    expect(dispatch).toHaveBeenCalledWith(CLICK)
  })
})

describe('BrowserMouseRouter – a click while the selection read runs (#530)', () => {
  const AT = { x: 5, y: 5, globalX: 105, globalY: 205 }
  let now: number
  let land: () => void
  let points: { arm: Mock<(at: RoutedPoint) => void>; takeClick: Mock<() => null>; pressIsRight: Mock<() => void> }

  /** Let the read's continuation and the decision run. */
  const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

  function click(at: RoutedPoint & { globalX?: number; globalY?: number } = AT): boolean {
    send('mouseDown', 'left', at)
    return send('mouseUp', 'left', at)
  }

  beforeEach(() => {
    state = PICK
    now = 1234
    effects = [{ type: 'startCapture' }]
    selection.reading = new Promise<void>((resolve) => (land = resolve))
    points = { arm: vi.fn(), takeClick: vi.fn(() => null), pressIsRight: vi.fn() }
    router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => now, doubleClickMs: 400, focusPage, replayPress, selection: () => selection, clickPoint: () => points })
    vi.mocked(logger.warn).mockClear()
  })

  it('is decided once the read lands, against what it read, at its release time, with its click point armed for the pick', async () => {
    expect(click()).toBe(true)
    // Not decided yet: the read before the drag's would say 'none' and open the element's menu.
    expect(dispatch).not.toHaveBeenCalled()
    expect(selection.calls).toEqual([])
    selection.hit = 'on'
    now = 1900
    land()
    await flush()
    expect(selection.calls).toEqual(['arm'])
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    // The pick's own record of the click point lasted one event: the router arms it, with the screen point too.
    expect(points.arm.mock.calls).toEqual([[AT]])
    expect(points.takeClick).not.toHaveBeenCalled()
  })

  it('takes the armed selection and click point back when no capture started', async () => {
    effects = []
    selection.hit = 'on'
    click()
    land()
    await flush()
    expect(selection.calls).toEqual(['arm', 'takeArmed'])
    expect(points.takeClick).toHaveBeenCalledTimes(1)
  })

  it('a click decided at its release arms no click point: the pick recorded it itself', () => {
    selection.reading = null
    click()
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    expect(points.arm).not.toHaveBeenCalled()
  })

  it('is dropped when the router is reset while it waits (focus left the page)', async () => {
    click()
    router.reset()
    land()
    await flush()
    expect(dispatch).not.toHaveBeenCalled()
    expect(points.arm).not.toHaveBeenCalled()
  })

  it('a click guard armed while it waited: the reducer hears it at the click\'s time and notes the page moved', async () => {
    selection.hit = 'on'
    click()
    state = { ...state, clickGuardUntil: 5000 }
    land()
    await flush()
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    expect(selection.calls).toEqual([])
    expect(points.arm).not.toHaveBeenCalled()
  })

  it('is dropped when the selection is forgotten while it waits (Select mode off, a navigation)', async () => {
    click()
    selection.epoch++
    land()
    await flush()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it.each([
    ['a menu opened', { surface: 'menu' as const }],
    ['focus left the tab', { focus: 'out' as const }],
    ['Select mode ended', { pick: false }]
  ])('is dropped when %s while it waits: a late click must not close it or take focus back', async (_what, change) => {
    click()
    state = { ...state, ...change }
    land()
    await flush()
    expect(dispatch).not.toHaveBeenCalled()
    expect(selection.calls).toEqual([])
  })

  it('two clicks on one read: the first confirms, the second finds a capture under way and is dropped', async () => {
    dispatch.mockImplementation(() => {
      state = { ...state, capturing: true }
      return effects
    })
    click()
    click({ x: 40, y: 40 })
    land()
    await flush()
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(points.arm.mock.calls).toEqual([[AT]])
  })

  it('waits for a newer read that started while it waited', async () => {
    click()
    let landNewer: () => void = () => undefined
    selection.reading = new Promise<void>((resolve) => (landNewer = resolve))
    land()
    await flush()
    expect(dispatch).not.toHaveBeenCalled()
    landNewer()
    await flush()
    expect(dispatch.mock.calls).toEqual([[CLICK]])
  })

  it('confirms with no click point to arm when the pick gives none', async () => {
    router = new BrowserMouseRouter({ state: () => state, dispatch, now: () => now, doubleClickMs: 400, focusPage, replayPress, selection: () => selection })
    click()
    land()
    await flush()
    expect(dispatch.mock.calls).toEqual([[CLICK]])
    expect(points.arm).not.toHaveBeenCalled()
  })

  it('logs a thrown value that is not an Error, as text', async () => {
    dispatch.mockImplementation(() => {
      throw 'reducer broke'
    })
    click()
    land()
    await flush()
    expect(logger.warn).toHaveBeenCalledWith('Browser pick: a click after a selection read could not be decided', { error: 'reducer broke' })
  })

  it('logs a decision that throws instead of leaving a rejection unhandled', async () => {
    dispatch.mockImplementation(() => {
      throw new Error('reducer broke')
    })
    click()
    land()
    await flush()
    expect(logger.warn).toHaveBeenCalledWith('Browser pick: a click after a selection read could not be decided', { error: 'reducer broke' })
  })
})
