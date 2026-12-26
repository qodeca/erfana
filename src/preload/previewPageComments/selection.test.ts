// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Selection comments through the controller and the guards (spec 024
 * 024-FR-004, 024-AC-004 preload half; OD-01; comments-v2 C-11, C-12, C-16,
 * C-17; #530 "Click and selection"): the right-click outside comment mode,
 * the drag that selects (no Comment chip), the click on or off the words, the
 * comment marks and their clicks, and pins that are visual only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTION_BUBBLE_GAP_PX as GAP, ACTION_BUBBLE_SIZE_PX as SIZE } from '../../shared/comments/overlayCore/actionBubble'
import { COMMENT_PICK_CHANNEL, TOKEN_ATTRIBUTE } from './constants'
import { SELECTION_BUTTON_DELAY_MS } from '../../shared/comments/overlayCore/selectionRules'
import { byId, createHarness, microtasks, mount, token, userKey, userMouse, userMove, type Harness } from './__test-helpers__/harness'

const T = TOKEN_ATTRIBUTE
const PAGE =
  `<main id="main" ${T}="${token(1)}">` +
  `<p id="ship" ${T}="${token(2)}">We ship the beta to ten customers by Friday.</p>` +
  `<p id="other" ${T}="${token(3)}">Other text</p>` +
  '</main>'
const BOXES = {
  main: { left: 0, top: 0, width: 800, height: 600 },
  ship: { left: 0, top: 100, width: 600, height: 20 },
  other: { left: 0, top: 200, width: 600, height: 20 }
}
const WORDS = { exact: 'ten customers', prefix: 'We ship the beta to ', suffix: ' by Friday.' }
/** Where the selection's (and a mark's) one line is drawn. */
const LINE = { left: 160, top: 100, width: 104, height: 20 }

let h: Harness
const realRects = Range.prototype.getClientRects

beforeEach(async () => {
  h = createHarness()
  mount(PAGE, BOXES, h.doubles)
  await microtasks()
  h.controller.documentReady()
  // jsdom lays nothing out: every range is drawn as one line.
  Range.prototype.getClientRects = function getClientRects() {
    const rect = { ...LINE, x: LINE.left, y: LINE.top, right: LINE.left + LINE.width, bottom: LINE.top + LINE.height }
    return [{ ...rect, toJSON: () => rect }] as unknown as DOMRectList
  }
})

afterEach(() => {
  Range.prototype.getClientRects = realRects
  window.getSelection()?.removeAllRanges()
  vi.useRealTimers()
  h.dispose()
})

const picks = (): Array<Record<string, unknown>> =>
  h.sent(COMMENT_PICK_CHANNEL) as Array<Record<string, unknown>>

/** Select the words "ten customers" in #ship. */
function selectWords(): void {
  const node = byId('ship').firstChild as Text
  const range = document.createRange()
  range.setStart(node, 20)
  range.setEnd(node, 33)
  window.getSelection()!.removeAllRanges()
  window.getSelection()!.addRange(range)
}

const overlay = (selector: string): HTMLElement[] => [...(h.root()?.querySelectorAll<HTMLElement>(selector) ?? [])]

/** The "…" bubble as drawn now, or `null` while hidden (#530, owner decisions 2026-12-16). */
function drawnBubble(): HTMLElement | null {
  h.controller.renderNow()
  const bubble = h.root()?.querySelector<HTMLElement>('.erf-hpc-bubble') ?? null
  return bubble === null || bubble.classList.contains('erf-hpc-hidden') ? null : bubble
}

/** A trusted click on the overlay inside the "…" bubble: what asks main for the Select menu (#530). */
function clickBubble(): void {
  const bubble = drawnBubble()
  if (bubble === null) throw new Error('no bubble drawn')
  const at = { x: Number.parseFloat(bubble.style.left) + 2, y: Number.parseFloat(bubble.style.top) + 2, button: 0 }
  userMouse(h.host()!, 'mousedown', at)
  userMouse(h.host()!, 'mouseup', at)
  userMouse(h.host()!, 'click', at)
}

describe('OD-01 the right-click outside comment mode', () => {
  it('OD-01 024-AC-004 (a) on selected words: after the page had its say, a context pick with the words on their paragraph', async () => {
    h.state({ mode: false })
    selectWords()
    const event = userMouse(byId('ship'), 'contextmenu', { x: 170, y: 105, button: 2 })
    // Nothing is sent while the event is still the page's.
    expect(picks()).toEqual([])
    expect(event.defaultPrevented).toBe(false)
    await vi.waitFor(() => expect(picks()).toHaveLength(1))
    expect(picks()[0]).toMatchObject({ kind: 'context', via: 'pointer', token: token(2), tag: 'p', sel: WORDS })
  })

  it('OD-01 with no selection: a context pick on the element under the pointer, with no words', async () => {
    h.state({ mode: false })
    userMouse(byId('other'), 'contextmenu', { x: 10, y: 205, button: 2 })
    await vi.waitFor(() => expect(picks()).toHaveLength(1))
    expect(picks()[0]).toMatchObject({ kind: 'context', token: token(3) })
    expect(picks()[0]).not.toHaveProperty('sel')
  })

  it('OD-01 a page that cancels its own right-click keeps it: nothing is sent', async () => {
    h.state({ mode: false })
    const cancel = (event: Event): void => event.preventDefault()
    window.addEventListener('contextmenu', cancel)
    userMouse(byId('other'), 'contextmenu', { x: 10, y: 205, button: 2 })
    window.removeEventListener('contextmenu', cancel)
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(picks()).toEqual([])
  })

  it('OD-01 a forged right-click, or one in a page main cannot comment in, sends nothing', async () => {
    h.state({ mode: false })
    byId('other').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    h.state({ mode: false, commentable: false })
    userMouse(byId('other'), 'contextmenu', { x: 10, y: 205, button: 2 })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(picks()).toEqual([])
  })
})

describe('024-AC-004 (b) comment mode: a drag selects, a click picks (C-16)', () => {
  it('024-AC-004 (b) #530 (HTML) a drag selects and opens nothing – no Comment chip; a click on the words keeps them, and their bubble opens the menu about them', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'mouseup', { x: 264, y: 110 })
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    h.clock.now += SELECTION_BUTTON_DELAY_MS
    h.controller.renderNow()
    expect(picks()).toEqual([])
    expect(overlay('.erf-hpc-button, button')).toEqual([])
    // A press on the selected words keeps them: its default would clear them before the click.
    const press = userMouse(byId('ship'), 'mousedown', { x: 170, y: 110 })
    expect(press.defaultPrevented).toBe(true)
    userMouse(byId('ship'), 'mouseup', { x: 170, y: 110 })
    userMouse(byId('ship'), 'click', { x: 170, y: 110 })
    // Owner decisions 2026-12-16: the click on the words changes nothing; the bubble at their end opens the menu.
    expect(picks()).toEqual([])
    clickBubble()
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', token: token(2), sel: WORDS })])
    // The selection stays after the menu opens (#530).
    expect(window.getSelection()?.toString()).toBe(WORDS.exact)
  })

  it('#530 (HTML) a click off the selected words lets go of them and opens nothing; the element is outlined', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    const press = userMouse(byId('other'), 'mousedown', { x: 10, y: 205 })
    // Off the words the press keeps its default, which clears them in Chromium.
    expect(press.defaultPrevented).toBe(false)
    userMouse(byId('other'), 'click', { x: 10, y: 205 })
    expect(picks()).toEqual([])
    h.controller.renderNow()
    expect((overlay('.erf-hpc-outline')[0] as HTMLElement).style.top).toBe('200px')
    h.clock.now += 1_000
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', token: token(3) })
    expect(picks().at(-1)).not.toHaveProperty('sel')
  })

  it('#530 (HTML) a drag that ends with no click (it left the element it began on) still holds its words for Enter', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('other'), 'mouseup', { x: 40, y: 205 })
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'keyboard', token: token(2), sel: WORDS })
  })

  it('#530 (HTML) Enter on fresh words opens the menu about them even after the pointer moved onto another element', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'mouseup', { x: 264, y: 110 })
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    userMove(10, 205, byId('other'))
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'keyboard', token: token(2), sel: WORDS })
  })

  it('#530 (HTML) a right-click on fresh words opens the menu about them, and so does their bubble', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'mouseup', { x: 264, y: 110 })
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    userMouse(byId('ship'), 'contextmenu', { x: 200, y: 110, button: 2 })
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', token: token(2), sel: WORDS })])
    expect(window.getSelection()?.toString()).toBe(WORDS.exact)
    clickBubble()
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'pointer', token: token(2), sel: WORDS })
  })

  it('024-AC-004 (c) #509 D17 #530 a click with no selection selects the element; its bubble asks for the Select menu of it, with no words', () => {
    h.state({ mode: true })
    userMouse(byId('other'), 'mousedown', { x: 10, y: 205 })
    userMouse(byId('other'), 'click', { x: 11, y: 205 })
    expect(picks()).toEqual([])
    clickBubble()
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', token: token(3) })])
    expect(picks()[0]).not.toHaveProperty('sel')
  })

  it('#509 D17 (HTML) Enter, like the menu keys, opens the Select menu on the words a drag selected', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    // The drag ends in a click that only selects: nothing is picked yet.
    expect(picks()).toEqual([])
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'keyboard', sel: WORDS })
  })

  it('K-11 #530 a keyboard menu on the words opens under their bubble, just after the selection’s last line (menu matrix § 4)', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    h.clock.now += 1_000
    userKey({ key: 'F10', code: 'F10', shiftKey: true })
    // The bubble sits after the line's end, centred on it; the menu opens at the bubble's foot.
    const bubbleTop = LINE.top + (LINE.height - SIZE) / 2
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'keyboard', sel: WORDS, point: { x: LINE.left + LINE.width + GAP, y: bubbleTop + SIZE } })
  })

  it('K-11 a keyboard move lets go of the words: the selection moves to an element, and Enter is about it, not words left behind', () => {
    h.state({ mode: true })
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    userKey({ key: 'ArrowRight', code: 'ArrowRight' })
    h.clock.now += 1_000
    // Owner decision 2026-12-17: the move selected the element it reached, so one Enter opens its menu.
    expect(picks()).toEqual([])
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'keyboard' })
    expect(picks().at(-1)).not.toHaveProperty('sel')
  })

  it('024-AC-004 (a) #530 a right-click on words that were selected before the mode came on does nothing and keeps them; the drag’s bubble is the selection menu', () => {
    h.state({ mode: true })
    selectWords()
    const right = userMouse(byId('ship'), 'contextmenu', { x: 170, y: 105, button: 2 })
    expect(picks()).toEqual([])
    // Cancelled: on macOS the default of a contextmenu selects the word under the pointer, which would drop the words.
    expect(right.defaultPrevented).toBe(true)
    expect(window.getSelection()?.toString()).toBe(WORDS.exact)
    // The selection menu is the bubble's, once a drag selected the words.
    userMouse(byId('ship'), 'mousedown', { x: 160, y: 110 })
    selectWords()
    userMouse(byId('ship'), 'mouseup', { x: 264, y: 110 })
    userMouse(byId('ship'), 'click', { x: 264, y: 110 })
    clickBubble()
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', token: token(2), sel: WORDS })])
  })

  it('#530 (HTML) turning the mode on with words selected only turns it on, around them – no chip; Enter is about them', () => {
    selectWords()
    h.state({ mode: true })
    expect(picks()).toEqual([])
    h.controller.renderNow()
    expect(overlay('.erf-hpc-button, button')).toEqual([])
    expect((overlay('.erf-hpc-outline')[0] as HTMLElement).style.top).toBe('100px')
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', token: token(2), sel: WORDS })
  })
})

describe('C-12, C-17 and C-11 (HTML) marks and pins', () => {
  const withWords = { key: 'p1', token: token(2), count: 1, status: 'open', words: [WORDS] }

  it('C-12 (HTML) the words of an open thread are marked in the overlay, never in the page', () => {
    const before = byId('ship').outerHTML
    h.state({ showIcons: true, icons: [withWords] })
    const marks = overlay('.erf-hpc-mark')
    expect(marks).toHaveLength(1)
    expect(marks[0].style.left).toBe(`${LINE.left}px`)
    expect(marks[0].parentElement?.getAttribute('aria-hidden')).toBe('true')
    expect(byId('ship').outerHTML).toBe(before)
    // Pins and marks hidden together (the icons toggle).
    h.state({ showIcons: false, icons: [withWords] })
    expect(overlay('.erf-hpc-mark')).toHaveLength(0)
  })

  it('C-17 (HTML) #509 M33 #530 in Select mode a click on a mark selects it; its bubble asks for the Select menu naming its words; outside it the page keeps the click', () => {
    h.state({ mode: true, showIcons: true, icons: [withWords] })
    userMouse(h.host()!, 'click', { x: LINE.left + 10, y: LINE.top + 10 })
    expect(picks()).toEqual([])
    clickBubble()
    // The menu's first item is "Open thread" (main names the thread); the thread never opens directly.
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', key: 'p1-w0', token: token(2) })])
    expect(picks().some(pick => pick.kind === 'icon')).toBe(false)
    expect(overlay('.erf-hpc-marks--clickable')).toHaveLength(1)
    h.state({ mode: false, showIcons: true, icons: [withWords] })
    expect(overlay('.erf-hpc-marks--clickable')).toHaveLength(0)
    expect(h.controller.overlayHit({ x: LINE.left + 10, y: LINE.top + 10 })).toBeNull()
  })

  it('I-13 (HTML) #509 M33 a click on a mark names the place of its words, so the menu offers that one thread', () => {
    const second = { exact: 'by Friday', prefix: 'ten customers ', suffix: '.' }
    h.state({ mode: true, showIcons: true, icons: [{ ...withWords, count: 2, words: [WORDS, second] }] })
    userMouse(h.host()!, 'click', { x: LINE.left + 10, y: LINE.top + 10 })
    expect(picks()).toEqual([])
    clickBubble()
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', key: 'p1-w0' })])
    expect(picks()[0]).not.toHaveProperty('sel')
  })

  it('#509 D17 M33 #530 a right-click on a mark does nothing: it selects nothing and draws no bubble', () => {
    h.state({ mode: true, showIcons: true, icons: [withWords] })
    userMouse(h.host()!, 'contextmenu', { x: LINE.left + 10, y: LINE.top + 10, button: 2 })
    expect(picks()).toEqual([])
    expect(drawnBubble()).toBeNull()
    // The left click and the bubble open the same Select menu naming the mark.
    userMouse(h.host()!, 'click', { x: LINE.left + 10, y: LINE.top + 10 })
    clickBubble()
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', key: 'p1-w0', token: token(2) })])
  })

  it('#530 (HTML) a right-click on a mark in the selected element opens that element’s menu', () => {
    h.state({ mode: true, showIcons: true, icons: [withWords] })
    userMouse(h.host()!, 'click', { x: LINE.left + 10, y: LINE.top + 10 })
    userMouse(h.host()!, 'contextmenu', { x: LINE.left + 10, y: LINE.top + 10, button: 2 })
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'pointer', key: 'p1-w0', token: token(2) })])
  })

  it('I-13 (HTML) in comment mode the pointer on a mark raises the words and puts the pin in its hover look; off it, neither', () => {
    h.state({ mode: true, showIcons: true, icons: [withWords] })
    h.controller.pointerAt({ x: LINE.left + 10, y: LINE.top + 10 })
    h.controller.renderNow()
    expect(overlay('.erf-hpc-mark--active')).toHaveLength(1)
    expect(overlay('.erf-hpc-pin--hover')).toHaveLength(1)
    h.controller.pointerAt({ x: 700, y: 500 })
    h.controller.renderNow()
    expect(overlay('.erf-hpc-mark--active')).toHaveLength(0)
    expect(overlay('.erf-hpc-pin--hover')).toHaveLength(0)
  })

  it('I-13 (HTML) in comment mode the pointer on a pin raises all its words', () => {
    const second = { exact: 'by Friday', prefix: 'ten customers ', suffix: '.' }
    h.state({ mode: true, showIcons: true, icons: [{ ...withWords, count: 2, words: [WORDS, second] }] })
    const [pin] = overlay('.erf-hpc-pin')
    h.controller.pointerAt({ x: Number.parseFloat(pin.style.left) + 2, y: Number.parseFloat(pin.style.top) + 2 })
    h.controller.renderNow()
    expect(overlay('.erf-hpc-mark--active')).toHaveLength(overlay('.erf-hpc-mark').length)
    expect(overlay('.erf-hpc-mark').length).toBeGreaterThan(0)
  })

  it('I-13 (HTML) outside comment mode nothing raises: the page keeps its pointer', () => {
    h.state({ showIcons: true, icons: [withWords] })
    h.controller.pointerAt({ x: LINE.left + 10, y: LINE.top + 10 })
    h.controller.renderNow()
    expect(overlay('.erf-hpc-mark--active')).toHaveLength(0)
    expect(overlay('.erf-hpc-pin--hover')).toHaveLength(0)
  })

  it('C-17 (HTML) a click on a stack pin in comment mode names every pin merged into it', () => {
    const icons = Array.from({ length: 5 }, (_, i) => ({ key: `p${i}`, token: token(2), count: 1, status: 'open' }))
    h.state({ mode: true, showIcons: true, icons })
    const [stack] = overlay('.erf-hpc-pin--stack')
    expect(stack.dataset.name).toBe('2 more commented sections here. Open.')
    userMouse(h.host()!, 'click', { x: Number.parseFloat(stack.style.left) + 5, y: Number.parseFloat(stack.style.top) + 5 })
    expect(picks()).toEqual([expect.objectContaining({ kind: 'icon', key: 'p3', stack: ['p4'] })])
  })

  it('C-11 (HTML) pins are visual only: no role, name or tab stop, in an aria-hidden layer', () => {
    h.state({ showIcons: true, icons: [withWords] })
    const [pin] = overlay('.erf-hpc-pin')
    expect(pin.getAttribute('role')).toBeNull()
    expect(pin.getAttribute('aria-label')).toBeNull()
    expect(pin.hasAttribute('tabindex')).toBe(false)
    expect(pin.parentElement?.getAttribute('aria-hidden')).toBe('true')
    expect(h.root()?.querySelector('[role="button"]')).toBeNull()
  })
})
