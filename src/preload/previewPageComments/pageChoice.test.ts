// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML preview's Select mode, select-then-act (owner decisions
 * 2026-12-16; `pageChoice.ts`): a click only selects, a right-click does
 * nothing, the "…" bubble asks main for the Select menu, Enter selects and
 * then opens, and Esc clears the selection before it leaves the mode.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ACTION_BUBBLE_GAP_PX as GAP, ACTION_BUBBLE_SIZE_PX as SIZE } from '../../shared/comments/overlayCore/actionBubble'
import { COMMENT_PICK_CHANNEL, TOKEN_ATTRIBUTE } from './constants'
import { byId, createHarness, microtasks, mount, token, userKey, userMouse, userMove, type Harness } from './__test-helpers__/harness'

const T = TOKEN_ATTRIBUTE
const PAGE = `<main id="main" ${T}="${token(1)}"><button id="cta" ${T}="${token(2)}">Buy</button><p id="para" ${T}="${token(3)}">Text</p></main>`
const BOXES = {
  main: { left: 0, top: 0, width: 800, height: 400 },
  cta: { left: 100, top: 100, width: 80, height: 30 },
  para: { left: 0, top: 200, width: 400, height: 40 }
}

let h: Harness

beforeEach(async () => {
  h = createHarness()
  mount(PAGE, BOXES, h.doubles)
  await microtasks()
  h.controller.documentReady()
  h.state({ mode: true })
})

afterEach(() => {
  h.dispose()
})

const picks = (): Array<Record<string, unknown>> =>
  (h.sent(COMMENT_PICK_CHANNEL) as Array<Record<string, unknown>>).filter(p => p.kind !== 'step')
const bubble = (): HTMLElement => (h.root() as ShadowRoot).querySelector('.erf-hpc-bubble') as HTMLElement
const shown = (el: HTMLElement): boolean => !el.classList.contains('erf-hpc-hidden')
const px = (value: string): number => Number.parseFloat(value)

/** A trusted click on the overlay at `x, y` – where the bubble is drawn. */
function clickOverlay(x: number, y: number): void {
  const host = h.host() as HTMLElement
  userMouse(host, 'mousedown', { x, y, button: 0 })
  userMouse(host, 'mouseup', { x, y, button: 0 })
  userMouse(host, 'click', { x, y, button: 0 })
}

function clickPage(id: string, x: number, y: number): void {
  userMove(x, y)
  userMouse(byId(id), 'mousedown', { x, y, button: 0 })
  userMouse(byId(id), 'mouseup', { x, y, button: 0 })
  userMouse(byId(id), 'click', { x, y, button: 0 })
}

describe('select, then act (owner decisions 2026-12-16)', () => {
  it('a click selects the element and draws the bubble outside its top-right corner – nothing goes to main', () => {
    clickPage('cta', 120, 110)
    h.controller.renderNow()
    expect(picks()).toEqual([])
    const drawn = bubble()
    expect(shown(drawn)).toBe(true)
    expect(px(drawn.style.left)).toBe(180 + GAP)
    expect(px(drawn.style.top)).toBe(100 - GAP - SIZE)
    expect(drawn.getAttribute('data-tip')).toBe('Actions')
  })

  it('the bubble asks main for the Select menu of the selected element, with the trusted screen point', () => {
    clickPage('cta', 120, 110)
    h.controller.renderNow()
    clickOverlay(180 + GAP + 2, 100 - GAP - SIZE + 2)
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', token: token(2), tag: 'button' })])
  })

  it('a right-click does nothing in Select mode', () => {
    userMove(120, 110)
    userMouse(byId('cta'), 'contextmenu', { x: 120, y: 110, button: 2 })
    h.controller.renderNow()
    expect(picks()).toEqual([])
    expect(shown(bubble())).toBe(false)
  })

  it('hover outlines another element while the selected one keeps its own outline and bubble', () => {
    clickPage('cta', 120, 110)
    userMove(100, 220)
    h.controller.renderNow()
    const outlines = [...(h.root() as ShadowRoot).querySelectorAll<HTMLElement>('.erf-hpc-outline')].filter(shown)
    expect(outlines).toHaveLength(2)
    expect(shown(bubble())).toBe(true)
  })

  it('Enter selects, Enter again opens the menu; Esc clears the selection, then leaves the mode', () => {
    userMove(120, 110)
    userKey({ key: 'Enter' })
    h.controller.renderNow()
    expect(picks()).toEqual([])
    expect(shown(bubble())).toBe(true)
    userKey({ key: 'Enter' })
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'keyboard', token: token(2), point: { x: 180 + GAP, y: 100 - GAP } })])
    userKey({ key: 'Escape' })
    h.controller.renderNow()
    expect(shown(bubble())).toBe(false)
    expect(picks().some(p => p.kind === 'exit')).toBe(false)
    userKey({ key: 'Escape' })
    expect(picks().at(-1)).toEqual(expect.objectContaining({ kind: 'exit' }))
  })
})
