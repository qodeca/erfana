// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import {
  CLICK_GUARD_MS,
  INITIAL_ROUTING_STATE,
  PAGE_CHANGED_NOTICE,
  STATUS_NOTES,
  pressConfirms,
  reduceRouting,
  routingMode,
  type RoutingEvent,
  type RoutingResult,
  type RoutingState
} from './routingState'

const DBL = 500
const run = (s: RoutingState, ...events: RoutingEvent[]): RoutingResult =>
  events.reduce<RoutingResult>((r, e) => reduceRouting(r.state, e), { state: s, effects: [] })
const browsing = run(INITIAL_ROUTING_STATE, { type: 'pageLoaded', loaded: true }, { type: 'focusPage', from: 'tab' }).state
const picking = run(browsing, { type: 'pickButton' }, { type: 'hover', element: true }).state
const withMenu = run(picking, { type: 'enter', now: 1000 }, { type: 'captureReady' }).state
const frozenMenu = run(picking, { type: 'pickShortcut', now: 1000 }, { type: 'captureReady' }, { type: 'frozen' }).state
const withDialog = run(frozenMenu, { type: 'dialogOpen' }).state

describe('routing modes (025-FR-014)', () => {
  it('025-AC-014 derives exactly one of the five states while focus is in the tab, else out', () => {
    expect(routingMode(INITIAL_ROUTING_STATE)).toBe('out')
    expect(routingMode(browsing)).toBe('browse')
    expect(routingMode(picking)).toBe('pick')
    expect(routingMode(withMenu)).toBe('menu')
    expect(routingMode(withDialog)).toBe('dialog')
    expect(routingMode(run(picking, { type: 'focusToolbar' }).state)).toBe('toolbar')
    expect(routingMode(run(browsing, { type: 'focusToolbar' }).state)).toBe('toolbar')
  })

  it('025-AC-014 closes the menu without sending when focus leaves, but keeps the dialog', () => {
    const left = run(frozenMenu, { type: 'focusOut' })
    expect(left.state).toMatchObject({ surface: 'none', frozen: false, pick: true, outReason: 'menuClosedOnLeave' })
    expect(left.effects).toEqual([{ type: 'discardCapture' }, { type: 'unfreeze' }])
    const kept = run(withDialog, { type: 'focusOut' })
    expect(kept.state).toMatchObject({ surface: 'dialog', frozen: true, outReason: 'dialogKept' })
    expect(kept.effects).toEqual([])
    expect(routingMode(run(kept.state, { type: 'pageClick', now: 9000, doubleClickMs: DBL }).state)).toBe('dialog')
  })
})

describe('pick mode on and off (025-FR-025)', () => {
  it('starts pick mode with page focus, and refuses on an empty tab or Erfana page', () => {
    const r = run(browsing, { type: 'pickShortcut', now: 0 })
    expect(r.state).toMatchObject({ pick: true, focus: 'page' })
    expect(r.effects).toEqual([{ type: 'pickMode', on: true }, { type: 'focus', target: 'page' }])
    const empty = run({ ...INITIAL_ROUTING_STATE, focus: 'page' }, { type: 'pickButton' })
    expect(empty.state.pick).toBe(false)
    expect(empty.effects).toEqual([{ type: 'note', note: 'loadAPage' }])
    expect(STATUS_NOTES.loadAPage).toEqual({ text: 'Load a page to use Select mode', ms: 4000 })
  })

  it('ends pick mode on Esc with page focus or the button, and when the page goes to an Erfana page', () => {
    expect(run(picking, { type: 'pickEsc' }).effects).toEqual([{ type: 'pickMode', on: false }])
    expect(run(picking, { type: 'pickButton' }).state.pick).toBe(false)
    expect(run(picking, { type: 'pageLoaded', loaded: false }).state).toMatchObject({ pick: false, pageLoaded: false })
  })
})

describe('key routing states (025-FR-047 to 025-FR-052)', () => {
  it('025-AC-061 drops page clicks within 500 ms of a row shift over the page (499 vs 500)', () => {
    const shifted = run(browsing, { type: 'rowShift', now: 1000, pointerOverPage: true }).state
    expect(run(shifted, { type: 'pageClick', now: 1000 + CLICK_GUARD_MS - 1, doubleClickMs: DBL }).effects).toEqual([
      { type: 'dropClick' }
    ])
    expect(run(shifted, { type: 'pageClick', now: 1000 + CLICK_GUARD_MS, doubleClickMs: DBL }).effects).toEqual([])
    expect(run(browsing, { type: 'rowShift', now: 1000, pointerOverPage: false }).state.clickGuardUntil).toBe(0)
  })

  it('025-AC-062 confirms by click and Enter; the guard drops both with the note (S-29)', () => {
    expect(run(picking, { type: 'pageClick', now: 5000, doubleClickMs: DBL }).effects).toEqual([
      { type: 'startCapture' }
    ])
    expect(run(picking, { type: 'enter', now: 5000 }).effects).toEqual([{ type: 'startCapture' }])
    const shifted = run(picking, { type: 'rowShift', now: 5000, pointerOverPage: true }).state
    for (const e of [
      { type: 'pageClick', now: 5499, doubleClickMs: DBL },
      { type: 'enter', now: 5499 },
      { type: 'pickShortcut', now: 5499 }
    ] as const) {
      const r = run(shifted, e)
      expect(r.effects).toEqual([{ type: 'note', note: 'pageMoved' }])
      expect(r.state.capturing).toBe(false)
    }
    expect(run(shifted, { type: 'enter', now: 5500 }).effects).toEqual([{ type: 'startCapture' }])
    // #530: every note shows 4 s in the violet label.
    expect(STATUS_NOTES.pageMoved).toEqual({ text: 'The page moved – click again', ms: 4000 })
  })

  it('025-AC-062 first click after focus returns from outside only focuses the page', () => {
    const out = run(picking, { type: 'focusOut' }).state
    const back = run(out, { type: 'pageClick', now: 1, doubleClickMs: DBL })
    expect(back.effects).toEqual([])
    expect(routingMode(back.state)).toBe('pick')
    expect(run(back.state, { type: 'pageClick', now: 2, doubleClickMs: DBL }).effects).toEqual([
      { type: 'startCapture' }
    ])
    const byKeyboard = run(out, { type: 'focusPage', from: 'outside' }).state
    expect(run(byKeyboard, { type: 'pageClick', now: 3, doubleClickMs: DBL }).effects).toEqual([])
    const fromToolbar = run(picking, { type: 'focusToolbar' }, { type: 'pageClick', now: 4, doubleClickMs: DBL })
    expect(fromToolbar.effects).toEqual([{ type: 'startCapture' }])
  })

  it('Enter with nothing highlighted emits seedThenConfirm (plan D29); so does the second Ctrl/Cmd+E', () => {
    const none = run(browsing, { type: 'pickButton' }).state
    for (const e of [{ type: 'enter', now: 1 }, { type: 'pickShortcut', now: 1 }] as const) {
      const r = run(none, e)
      expect(r.effects).toEqual([{ type: 'seedThenConfirm' }])
      // Nothing is captured until main has outlined the start target and confirms it.
      expect(r.state.capturing).toBe(false)
    }
    // The seed outlines (hover) and confirms (enter): one capture.
    const seeded = run(none, { type: 'hover', element: true }, { type: 'enter', now: 2 })
    expect(seeded.effects).toEqual([{ type: 'startCapture' }])
    expect(seeded.state.capturing).toBe(true)
    // The guard still applies before any seed.
    const shifted = run(none, { type: 'rowShift', now: 10, pointerOverPage: true }, { type: 'enter', now: 11 })
    expect(shifted.effects).toEqual([{ type: 'note', note: 'pageMoved' }])
    expect(STATUS_NOTES.moveTheMouse.text).toBe('Nothing to select here yet – move the mouse over the page')
  })

  it('Shift+F10/Menu confirm like Enter: BrowserTabInput turns them into the same enter event', () => {
    // The keys themselves are mapped in browserKeys.ts (pick action 'menu'); the reducer sees one event.
    expect(run(picking, { type: 'enter', now: 5000 })).toEqual(run(picking, { type: 'pickShortcut', now: 5000 }))
  })

  it('025-AC-062 one capture per confirm: presses while capturing are dropped', () => {
    const capturing = run(picking, { type: 'enter', now: 1 }).state
    expect(capturing.capturing).toBe(true)
    expect(run(capturing, { type: 'enter', now: 2 }).effects).toEqual([])
    expect(run(capturing, { type: 'pageClick', now: 2, doubleClickMs: DBL }).effects).toEqual([])
    expect(run(capturing, { type: 'captureFailed' }).state).toMatchObject({ capturing: false, pick: true, surface: 'none' })
  })

  it('025-AC-063 a click on the page closes the menu without sending and keeps pick mode', () => {
    const r = run(frozenMenu, { type: 'pageClick', now: 9000, doubleClickMs: DBL })
    expect(r.state).toMatchObject({ surface: 'none', pick: true, frozen: false, focus: 'page' })
    expect(r.effects).toEqual([{ type: 'discardCapture' }, { type: 'unfreeze' }])
  })

  it('025-AC-063 ignores the second click of the double-click that confirmed the pick', () => {
    const confirmed = run(picking, { type: 'pageClick', now: 1000, doubleClickMs: DBL }, { type: 'captureReady' }).state
    expect(run(confirmed, { type: 'pageClick', now: 1000 + DBL - 1, doubleClickMs: DBL }).state.surface).toBe('menu')
    expect(run(confirmed, { type: 'pageClick', now: 1000 + DBL, doubleClickMs: DBL }).state.surface).toBe('none')
  })

  it('025-AC-063 Ctrl/Cmd+L, a toolbar click, F6 and Shift+F6 close the menu and move focus', () => {
    expect(run(frozenMenu, { type: 'menuClose', reason: 'focusAddress' }).effects).toEqual([
      { type: 'discardCapture' },
      { type: 'unfreeze' },
      { type: 'focus', target: 'address' }
    ])
    expect(run(frozenMenu, { type: 'menuClose', reason: 'f6' }).effects.at(-1)).toEqual({ type: 'focus', target: 'pickButton' })
    expect(run(frozenMenu, { type: 'menuClose', reason: 'shiftF6' }).effects.at(-1)).toEqual({
      type: 'focus',
      target: 'previousZoneLast'
    })
    const toolbar = run(withMenu, { type: 'pickButton' })
    expect(toolbar.state).toMatchObject({ surface: 'none', pick: true, focus: 'toolbar' })
    expect(run(withMenu, { type: 'menuClose', reason: 'esc' }).state).toMatchObject({ pick: true, focus: 'page' })
    expect(run(browsing, { type: 'menuClose', reason: 'esc' }).effects).toEqual([])
  })

  it('025-AC-064 the dialog is modal: page clicks and the pick button do nothing', () => {
    expect(run(withDialog, { type: 'pageClick', now: 9000, doubleClickMs: DBL })).toEqual({ state: withDialog, effects: [] })
    expect(run(withDialog, { type: 'pickButton' })).toEqual({ state: withDialog, effects: [] })
  })

  it('025-AC-064 the dialog has no way back to the menu (no ← Actions, #509): it keeps the freeze until Cancel unfreezes', () => {
    const again = run(withDialog, { type: 'dialogOpen' })
    expect(again).toEqual({ state: withDialog, effects: [] })
    expect(withDialog.frozen).toBe(true)
    const cancel = run(withDialog, { type: 'dialogClose' })
    expect(cancel.state).toMatchObject({ surface: 'none', frozen: false, pick: true })
    expect(cancel.effects).toEqual([{ type: 'discardCapture' }, { type: 'unfreeze' }])
  })

  it('025-AC-065 toolbar focus never leaves pick mode', () => {
    const toolbar = run(picking, { type: 'focusToolbar' }).state
    expect(run(toolbar, { type: 'pickEsc' }).state.pick).toBe(true)
    expect(run(toolbar, { type: 'pickShortcut', now: 1 })).toEqual({ state: toolbar, effects: [] })
  })

  it('025-AC-066 leaving by key or hiding the tab ends pick mode and discards without a notice', () => {
    for (const s of [picking, withMenu, frozenMenu, withDialog]) {
      const r = run(s, { type: 'endSilently' })
      expect(r.state).toMatchObject({ pick: false, surface: 'none', frozen: false })
      expect(r.effects.some(e => e.type === 'notice')).toBe(false)
      expect(r.effects.at(-1)).toEqual({ type: 'pickMode', on: false })
    }
    expect(run(frozenMenu, { type: 'endSilently' }).effects).toEqual([
      { type: 'discardCapture' },
      { type: 'unfreeze' },
      { type: 'pickMode', on: false }
    ])
  })
})

describe('capture and send (025-FR-028, 025-FR-053)', () => {
  it('every confirm starts a capture that freezes (plan D10)', () => {
    const confirms: RoutingEvent[] = [
      { type: 'pageClick', now: 5000, doubleClickMs: DBL },
      { type: 'enter', now: 5000 },
      { type: 'pickShortcut', now: 5000 },
      { type: 'contextMenuPick' }
    ]
    for (const e of confirms) {
      const r = run(picking, e)
      expect(r.effects).toEqual([{ type: 'startCapture' }])
      // Main freezes after the reads: the menu of any confirm takes the freeze.
      expect(run(r.state, { type: 'captureReady' }, { type: 'frozen' }).state).toMatchObject({ surface: 'menu', frozen: true })
    }
    expect(frozenMenu.frozen).toBe(true)
    expect(withMenu.frozen).toBe(false)
    expect(run(picking, { type: 'frozen' }).effects).toEqual([{ type: 'unfreeze' }])
  })

  it('a right press in Select mode confirms: the mouse router sends it as the same page click', () => {
    // browserMouseRouter dispatches pageClick for a right press in Select mode with no surface (plan D11).
    const r = run(picking, { type: 'pageClick', now: 7000, doubleClickMs: DBL })
    expect(r.effects).toEqual([{ type: 'startCapture' }])
    expect(r.state).toMatchObject({ capturing: true, ignoreClicksUntil: 7000 + DBL })
  })

  it('the click guard applies to right presses: one pageClick rule for both buttons', () => {
    const shifted = run(picking, { type: 'rowShift', now: 7000, pointerOverPage: true }).state
    const r = run(shifted, { type: 'pageClick', now: 7000 + CLICK_GUARD_MS - 1, doubleClickMs: DBL })
    expect(r.effects).toEqual([{ type: 'note', note: 'pageMoved' }])
    expect(r.state.capturing).toBe(false)
  })

  it('picks at once from a pointer right-click', () => {
    const r = run(browsing, { type: 'contextMenuPick' })
    expect(r.state).toMatchObject({ pick: true, capturing: true })
    expect(r.effects).toEqual([{ type: 'pickMode', on: true }, { type: 'startCapture' }])
    expect(run(withMenu, { type: 'contextMenuPick' }).effects).toEqual([])
  })

  it('sent keeps Select mode on and unfreezes, without discarding the sent capture (#509, plan D24)', () => {
    const r = run(withDialog, { type: 'sent', now: 1000, doubleClickMs: 500 })
    expect(r.state).toMatchObject({ pick: true, surface: 'none', frozen: false, highlighted: false, focus: 'page' })
    expect(r.effects).toEqual([{ type: 'unfreeze' }])
    expect(r.effects.some((e) => e.type === 'discardCapture' || e.type === 'pickMode')).toBe(false)
    expect(routingMode(r.state)).toBe('pick')
    // From the menu, not frozen: nothing to resume, mode still on.
    expect(run(withMenu, { type: 'sent', now: 1000, doubleClickMs: 500 })).toMatchObject({ state: { pick: true, surface: 'none' }, effects: [] })
  })

  it('a key confirm within the double-press interval after a send, nothing outlined since, is the rest of that press: dropped, silently (025-FR-049, 025-FR-060)', () => {
    const sent = run(withMenu, { type: 'sent', now: 1000, doubleClickMs: 500 }).state
    expect(sent.ignoreKeyConfirmsUntil).toBe(1500)
    for (const event of [{ type: 'enter', now: 1499 }, { type: 'pickShortcut', now: 1200 }] as const) {
      const stray = run(sent, event)
      expect(stray.effects).toEqual([])
      expect(stray.state).toEqual(sent)
    }
    // Past the interval a key confirms again (nothing outlined: main seeds the start target first).
    expect(run(sent, { type: 'enter', now: 1500 }).effects).toEqual([{ type: 'seedThenConfirm' }])
  })

  it('a new outline right after a send ends that interval: a deliberate pick confirms at once', () => {
    const sent = run(withMenu, { type: 'sent', now: 1000, doubleClickMs: 500 }).state
    const hovered = run(sent, { type: 'hover', element: true }).state
    expect(hovered.ignoreKeyConfirmsUntil).toBe(0)
    expect(run(hovered, { type: 'enter', now: 1100 }).effects).toEqual([{ type: 'startCapture' }])
    // The pointer leaving every element keeps it.
    expect(run(sent, { type: 'hover', element: false }).state.ignoreKeyConfirmsUntil).toBe(1500)
  })

  it('words the notes and the page-changed notice in Select mode terms', () => {
    expect(STATUS_NOTES.elementGone.text).toBe('That element is gone – select again')
    expect(PAGE_CHANGED_NOTICE).toBe('The page changed – select the element again')
  })

  it('a page navigation closes the menu with a notice, but keeps the dialog with pick mode off', () => {
    const menu = run(withMenu, { type: 'pageNavigated' })
    expect(menu.state).toMatchObject({ pick: false, surface: 'none' })
    expect(menu.effects).toContainEqual({ type: 'notice', text: PAGE_CHANGED_NOTICE })
    const dialog = run(withDialog, { type: 'pageNavigated' })
    expect(dialog.state).toMatchObject({ pick: false, surface: 'dialog', frozen: false, dialogAfterReload: true })
    expect(run(dialog.state, { type: 'dialogOpen' }).state.surface).toBe('dialog')
    expect(run(dialog.state, { type: 'dialogClose' }).state).toMatchObject({ pick: false, surface: 'none' })
    expect(run(picking, { type: 'pageNavigated' }).effects).toEqual([{ type: 'pickMode', on: false }])
  })
})

describe('frozen page under the menu (025-FR-065 "Page paused")', () => {
  it('025-AC-081 is frozen only while the menu holds the capture; Esc in the menu unfreezes and keeps Select mode on', () => {
    expect(frozenMenu).toMatchObject({ frozen: true, surface: 'menu', pick: true })
    expect(routingMode(frozenMenu)).toBe('menu')
    const esc = run(frozenMenu, { type: 'menuClose', reason: 'esc' })
    expect(esc.state).toMatchObject({ frozen: false, surface: 'none', pick: true, focus: 'page' })
    expect(esc.effects).toContainEqual({ type: 'unfreeze' })
    expect(routingMode(esc.state)).toBe('pick')
  })
})

describe('pressConfirms (#530 "Click and selection": the press main holds)', () => {
  it('is true exactly where a page click would confirm a pick', () => {
    expect(pressConfirms(picking, 2000)).toBe(true)
    expect(run(picking, { type: 'pageClick', now: 2000, doubleClickMs: DBL }).effects).toContainEqual({ type: 'startCapture' })
  })

  it('is false browsing, with a menu or dialog open, with focus outside the tab, or under the first-click rule', () => {
    expect(pressConfirms(browsing, 2000)).toBe(false)
    expect(pressConfirms(withMenu, 2000)).toBe(false)
    expect(pressConfirms(withDialog, 2000)).toBe(false)
    expect(pressConfirms(run(picking, { type: 'focusOut' }).state, 2000)).toBe(false)
    expect(pressConfirms(run(picking, { type: 'focusOut' }, { type: 'focusPage', from: 'outside' }).state, 2000)).toBe(false)
  })

  it('is false inside the click guard, the double-click window and while a capture is taken', () => {
    expect(pressConfirms(run(picking, { type: 'rowShift', now: 2000, pointerOverPage: true }).state, 2100)).toBe(false)
    const clicked = run(picking, { type: 'pageClick', now: 2000, doubleClickMs: DBL }).state
    expect(pressConfirms(clicked, 2100)).toBe(false)
    expect(pressConfirms({ ...clicked, capturing: false }, 2100)).toBe(false)
    expect(pressConfirms({ ...clicked, capturing: false }, 2000 + DBL)).toBe(true)
  })

  it('is true with focus in the toolbar: a click on the page confirms from there too', () => {
    expect(pressConfirms(run(picking, { type: 'focusToolbar' }).state, 2000)).toBe(true)
  })
})

describe('a click selects, the bubble opens the menu (owner decisions 2026-12-16)', () => {
  it('a page click with `select` only selects: no capture starts and no double-click window opens', () => {
    const clicked = run(picking, { type: 'pageClick', now: 2000, doubleClickMs: DBL, select: true })
    expect(clicked.effects).toEqual([{ type: 'select' }])
    expect(clicked.state.capturing).toBe(false)
    expect(pressConfirms(clicked.state, 2001)).toBe(true)
  })

  it('a page click with `select` keeps the first-click rule and the click guard', () => {
    const back = run(picking, { type: 'focusOut' }, { type: 'focusPage', from: 'outside' }).state
    expect(run(back, { type: 'pageClick', now: 2000, doubleClickMs: DBL, select: true }).effects).toEqual([])
    const shifted = run(picking, { type: 'rowShift', now: 2000, pointerOverPage: true }).state
    expect(run(shifted, { type: 'pageClick', now: 2100, doubleClickMs: DBL, select: true }).effects).toEqual([{ type: 'note', note: 'pageMoved' }])
  })

  it('Enter with `select` selects the outlined element, and seeds the keyboard start target with none outlined', () => {
    expect(run(picking, { type: 'enter', now: 2000, select: true }).effects).toEqual([{ type: 'select' }])
    const none = run(picking, { type: 'hover', element: false }).state
    expect(run(none, { type: 'enter', now: 2000, select: true }).effects).toEqual([{ type: 'seedThenConfirm' }])
  })

  it('openMenu starts the capture for what is selected; a bubble click opens the double-click window', () => {
    const byKey = run(picking, { type: 'openMenu', now: 2000 })
    expect(byKey.effects).toEqual([{ type: 'startCapture', forSelected: true }])
    expect(byKey.state.capturing).toBe(true)
    const byBubble = run(run(picking, { type: 'focusToolbar' }).state, { type: 'openMenu', now: 2000, doubleClickMs: DBL })
    expect(byBubble.effects).toEqual([{ type: 'startCapture', forSelected: true }])
    expect(byBubble.state).toMatchObject({ focus: 'page', capturing: true, ignoreClicksUntil: 2000 + DBL })
  })

  it('openMenu keeps the guards: the after-send double press, the click guard, a capture or a menu already there', () => {
    const sent = run(withMenu, { type: 'sent', now: 2000, doubleClickMs: DBL }).state
    expect(run(sent, { type: 'openMenu', now: 2100 }).effects).toEqual([])
    expect(run(sent, { type: 'openMenu', now: 2000 + DBL }).effects).toEqual([{ type: 'startCapture', forSelected: true }])
    const shifted = run(picking, { type: 'rowShift', now: 2000, pointerOverPage: true }).state
    expect(run(shifted, { type: 'openMenu', now: 2100, doubleClickMs: DBL }).effects).toEqual([{ type: 'note', note: 'pageMoved' }])
    expect(run(shifted, { type: 'openMenu', now: 2100 }).effects).toEqual([{ type: 'note', note: 'pageMoved' }])
    expect(run(withMenu, { type: 'openMenu', now: 3000 }).effects).toEqual([])
    expect(run({ ...picking, capturing: true }, { type: 'openMenu', now: 3000 }).effects).toEqual([])
    expect(run(browsing, { type: 'openMenu', now: 3000 }).effects).toEqual([])
  })
})
