// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's click-selects, bubble-opens interaction (owner decisions
 * 2026-12-16): the real mouse router, the real routing reducer, the pick's
 * real selection and a real outline band over a fake surface.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { ACTION_BUBBLE_SIZE_PX } from '../../../../shared/comments/overlayCore/actionBubble'
import { BrowserMouseRouter, type RoutedMouseInput } from '../input/browserMouseRouter'
import { pickHarness, settle, type PickHarness } from './__test-helpers__/pickHarness'
import { OutlineBand, type BandStrip } from './pickBand'
import { BUBBLE_INK } from './pickOutlineColours'

/** On `button#save` (20–120, 20–50) but outside `span#label` (30–70, 25–45). */
const ON_BUTTON = { x: 25, y: 22 }
/** The button's top-right corner would clip above the view, so its bubble sits outside the bottom-right one. */
const BUBBLE = { x: 124, y: 54, width: ACTION_BUBBLE_SIZE_PX, height: ACTION_BUBBLE_SIZE_PX }
const ON_BUBBLE = { x: 130, y: 60 }

interface Rig {
  readonly h: PickHarness
  readonly band: OutlineBand
  readonly draws: BandStrip[][]
  readonly prevented: string[]
}

function rig(): Rig {
  const draws: BandStrip[][] = []
  const surface = { draw: vi.fn((_bounds: unknown, strips: readonly BandStrip[]) => void draws.push([...strips])), hide: vi.fn(), destroy: vi.fn() }
  const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: { x: 0, y: 0, width: 800, height: 600 }, view: { x: 0, y: 0, width: 800, height: 600 }, zoom: 1 }) })
  const h = pickHarness({ band })
  const prevented: string[] = []
  const router = new BrowserMouseRouter({
    state: () => h.state(),
    dispatch: (event) => h.routing.dispatch(event),
    now: () => h.clock.now(),
    doubleClickMs: 500,
    focusPage: () => undefined,
    selection: () => h.pick.selection,
    clickPoint: () => h.pick.pointers,
    selected: () => h.pick.selected
  })
  // Ahead of the pick's own listener, as in a tab: the router decides before the pick records the event.
  h.contents.prependListener('before-mouse-event', (_event: unknown, mouse: RoutedMouseInput) =>
    router.handle({ preventDefault: () => void prevented.push(`${mouse.type}:${mouse.button ?? ''}`) }, mouse)
  )
  return { h, band, draws, prevented }
}

async function selectModeOn(h: PickHarness): Promise<void> {
  h.routing.dispatch({ type: 'pickButton' })
  await settle()
}

async function click(h: PickHarness, at: { x: number; y: number }, button = 'left'): Promise<void> {
  h.contents.mouse('mouseDown', at.x, at.y, button)
  h.contents.mouse('mouseUp', at.x, at.y, button)
  await settle()
}

const kinds = (h: PickHarness): string[] => h.events.map((e) => e.kind)

describe('BrowserTabPick – a click selects, the bubble opens the menu (owner decisions 2026-12-16)', () => {
  let r: Rig
  beforeEach(async () => {
    r = rig()
    await selectModeOn(r.h)
  })

  it('a left click selects the element: its line and the bubble are drawn, and no capture is taken', async () => {
    await click(r.h, ON_BUTTON)
    expect(kinds(r.h)).not.toContain('capturing')
    expect(r.h.contents.captures).toBe(0)
    expect(r.h.state().surface).toBe('none')
    expect(r.h.pick.selected.target?.node).toBeDefined()
    expect(r.band.bubble).toEqual(BUBBLE)
    const last = r.draws.at(-1) ?? []
    // The bubble's body, then its three ink dots, on top of everything else.
    expect(last.slice(-4).map((strip) => strip.colour)).toEqual([expect.any(String), BUBBLE_INK, BUBBLE_INK, BUBBLE_INK])
    expect(last.at(-4)?.rect).toEqual(BUBBLE)
    // A click never reaches the page.
    expect(r.prevented).toEqual(['mouseDown:left', 'mouseUp:left'])
  })

  it('a right click does nothing at all: no selection, no capture, and the page never sees it', async () => {
    await click(r.h, ON_BUTTON, 'right')
    r.h.contents.mouse('contextMenu', ON_BUTTON.x, ON_BUTTON.y, 'right')
    await settle()
    expect(r.h.pick.selected.target).toBeNull()
    expect(r.band.bubble).toBeNull()
    expect(kinds(r.h)).not.toContain('capturing')
    expect(r.prevented).toEqual(['mouseDown:right', 'mouseUp:right', 'contextMenu:right'])
  })

  it('a click on the bubble opens the Select menu for the selected element, anchored below the bubble', async () => {
    await click(r.h, ON_BUTTON)
    await click(r.h, ON_BUBBLE)
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.name).toMatch(/^button#save/)
    expect(captured.pickPoint).toEqual({ x: BUBBLE.x, y: BUBBLE.y + BUBBLE.height + 2 })
    expect(r.h.state().surface).toBe('menu')
    // The line and the bubble stay drawn under the open menu.
    expect(r.band.bubble).toEqual(BUBBLE)
  })

  it('hover outlines other elements while one is selected; clicking the selected element changes nothing', async () => {
    await click(r.h, ON_BUTTON)
    const selected = r.h.pick.selected.target
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(r.h.pick.highlight.record?.label).toMatch(/^span#label /)
    expect(r.h.pick.selected.target).toBe(selected)
    expect(r.band.bubble).toEqual(BUBBLE)
    await click(r.h, ON_BUTTON)
    expect(r.h.pick.selected.target).toBe(selected)
    expect(kinds(r.h)).not.toContain('capturing')
  })

  it('over the bubble nothing is hit-tested, so the element under it never takes the outline', async () => {
    await click(r.h, ON_BUTTON)
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    const outlined = r.h.pick.highlight.record
    r.h.contents.mouse('mouseMove', ON_BUBBLE.x, ON_BUBBLE.y)
    await settle()
    expect(r.h.pick.highlight.record).toBe(outlined)
  })

  it('Enter selects the outlined element; Enter again opens the menu; Esc closes nothing but the selection first', async () => {
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(r.h.pick.selected.keyConfirm(false)).toBe('select')
    r.h.routing.dispatch({ type: 'enter', now: r.h.clock.now(), select: true })
    await settle()
    expect(kinds(r.h)).not.toContain('capturing')
    expect(r.band.bubble).not.toBeNull()
    expect(r.h.pick.selected.keyConfirm(false)).toBe('open')
    expect(r.h.pick.selected.dismiss()).toBe(true)
    expect(r.band.bubble).toBeNull()
    expect(r.h.pick.selected.dismiss()).toBe(false)
    expect(r.h.pick.isActive).toBe(true)
  })

  it('Shift+F10 or the Menu key opens the menu for the outlined element at once, which becomes the selected one', async () => {
    r.h.contents.mouse('mouseMove', 35, 30)
    await settle()
    expect(r.h.pick.selected.keyConfirm(true)).toBe('open')
    r.h.routing.dispatch({ type: 'openMenu', now: r.h.clock.now() })
    await settle()
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.name).toMatch(/^span#label/)
    expect(r.h.pick.selected.target).not.toBeNull()
    expect(captured.pickPoint).toBeDefined()
  })

  it('selected words get the bubble after their last line; a click on it opens the menu about that text', async () => {
    r.h.page.selection = { text: 'Save', rects: [{ x: 30, y: 25, w: 40, h: 20 }] }
    await r.h.pick.selection.read()
    // Right of the line's end, centred on it.
    expect(r.band.bubble).toEqual({ x: 74, y: 23, width: ACTION_BUBBLE_SIZE_PX, height: ACTION_BUBBLE_SIZE_PX })
    await click(r.h, { x: 80, y: 30 })
    const captured = r.h.events.find((e) => e.kind === 'captured')
    if (captured?.kind !== 'captured') throw new Error(`no capture: ${JSON.stringify(kinds(r.h))}`)
    expect(captured.summary.selection).toBe('Save')
  })

  it('the selection goes with Select mode', async () => {
    await click(r.h, ON_BUTTON)
    r.h.routing.dispatch({ type: 'pickButton' })
    await settle()
    expect(r.h.pick.selected.target).toBeNull()
    expect(r.band.bubble).toBeNull()
  })
})
