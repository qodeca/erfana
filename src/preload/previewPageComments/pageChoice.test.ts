// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML preview's Select mode, select-then-act (owner decisions
 * 2026-12-16; `pageChoice.ts`): a click only selects, a right-click opens
 * the Select menu only on what is selected, the "…" bubble asks main for the Select menu, Enter selects and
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
  h.sent(COMMENT_PICK_CHANNEL) as Array<Record<string, unknown>>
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

  it('a right-click on the selected element asks for its menu at the pointer, on a child of it too', () => {
    clickPage('main', 400, 300)
    userMouse(byId('cta'), 'contextmenu', { x: 120, y: 110, button: 2 })
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', token: token(1), tag: 'main', screen: expect.anything() })])
  })

  it('a right-click on another element does nothing and keeps the selection', () => {
    clickPage('cta', 120, 110)
    userMouse(byId('para'), 'contextmenu', { x: 20, y: 210, button: 2 })
    expect(picks()).toEqual([])
    h.controller.renderNow()
    expect(shown(bubble())).toBe(true)
  })

  it('a right-click with nothing selected does nothing', () => {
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

describe('where the bubble goes (#530)', () => {
  const realRects = Range.prototype.getClientRects
  afterEach(() => {
    Range.prototype.getClientRects = realRects
    window.getSelection()?.removeAllRanges()
  })

  it('M33: a comment pin at the selected element\'s top-right corner keeps its clicks – the bubble takes the next corner', () => {
    h.state({ mode: true, showIcons: true, icons: [{ key: 'p1', token: token(2), count: 1, status: 'open' }] })
    clickPage('cta', 120, 110)
    h.controller.renderNow()
    const pin = (h.root() as ShadowRoot).querySelector('.erf-hpc-pin') as HTMLElement
    expect(pin).not.toBeNull()
    const drawn = bubble()
    expect(shown(drawn)).toBe(true)
    // Bottom-right, one gap outside: the top-right spot is the pin's.
    expect(px(drawn.style.left)).toBe(180 + GAP)
    expect(px(drawn.style.top)).toBe(130 + GAP)
    const [bl, bt, pl, pt] = [px(drawn.style.left), px(drawn.style.top), px(pin.style.left), px(pin.style.top)]
    const apart = bl >= pl + SIZE || pl >= bl + SIZE || bt >= pt + SIZE || pt >= bt + SIZE
    expect(apart).toBe(true)
  })

  it('selected words that end below the view keep their bubble: after their last line that shows', () => {
    const viewHeight = window.innerHeight
    const lines = [
      { left: 10, top: viewHeight - 60, width: 300, height: 20 },
      { left: 10, top: viewHeight - 40, width: 300, height: 20 },
      { left: 10, top: viewHeight + 200, width: 120, height: 20 }
    ]
    Range.prototype.getClientRects = function getClientRects() {
      return lines.map(l => ({ ...l, right: l.left + l.width, bottom: l.top + l.height, x: l.left, y: l.top, toJSON: () => ({}) })) as unknown as DOMRectList
    }
    h.state({ mode: false })
    const range = document.createRange()
    range.selectNodeContents(byId('para'))
    window.getSelection()!.addRange(range)
    h.state({ mode: true })
    h.controller.renderNow()
    const drawn = bubble()
    expect(shown(drawn)).toBe(true)
    expect(px(drawn.style.left)).toBe(310 + GAP)
    expect(px(drawn.style.top)).toBe(viewHeight - 40 + (20 - SIZE) / 2)
  })
})

