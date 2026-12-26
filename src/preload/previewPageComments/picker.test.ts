// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The keyboard picker and the hover label (docs/designs/comments/html-preview-comments.md
 * §10.2, §10.8, §10.10; J-001, J-002, J-010).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTION_BUBBLE_GAP_PX as GAP } from '../../shared/comments/overlayCore/actionBubble'
import { COMMENT_PICK_CHANNEL, TOKEN_ATTRIBUTE } from './constants'
import { byId, createHarness, dispatchTrusted, drawnText, lastMoved, microtasks, mount, token, userKey, userMouse, userMove, type Harness } from './__test-helpers__/harness'

const T = TOKEN_ATTRIBUTE
const PAGE = [
  `<main id="main" ${T}="${token(1)}">`,
  `<h1 id="title" ${T}="${token(2)}">Title</h1>`,
  `<ul id="list" ${T}="${token(3)}"><li id="one" ${T}="${token(4)}">one</li><li id="two" ${T}="${token(5)}">two</li></ul>`,
  `<script id="js">1</script>`,
  `<p id="last" ${T}="${token(6)}">last</p>`,
  '</main>',
  `<footer id="foot" ${T}="${token(7)}">foot</footer>`
].join('')
const BOXES = {
  main: { left: 0, top: 0, width: 800, height: 500 },
  title: { left: 0, top: 0, width: 800, height: 40 },
  list: { left: 0, top: 50, width: 800, height: 80 },
  one: { left: 0, top: 50, width: 800, height: 40 },
  two: { left: 0, top: 90, width: 800, height: 40 },
  last: { left: 0, top: 300, width: 800, height: 40 },
  foot: { left: 0, top: 520, width: 800, height: 40 }
}

let h: Harness

beforeEach(async () => {
  h = createHarness()
  mount(PAGE, BOXES, h.doubles)
  h.doubles.setBox(document.body, { left: 0, top: 0, width: 800, height: 600 })
  await microtasks()
  h.controller.documentReady()
  h.state({ mode: true })
})

afterEach(() => {
  vi.restoreAllMocks()
  h.dispose()
})

/** The outlined target's words, as the mode tab names them (#530: the one label). */
const label = (): string | undefined => {
  const tab = h.root()?.querySelector('.erf-hpc-tab')
  if (tab === null || tab === undefined || tab.classList.contains('erf-hpc-hidden')) return undefined
  return drawnText(tab)?.replace(/^Select( mode)? · /, '').replace(/ · Esc to leave$/, '')
}
/** The outline's top, while it shows. */
const outlineTop = (): string | undefined => {
  const outline = h.root()?.querySelector('.erf-hpc-outline') as HTMLElement | null | undefined
  return outline === null || outline === undefined || outline.classList.contains('erf-hpc-hidden') ? undefined : outline.style.top
}
/** Where the keyboard picker last moved the selection, as `"tag#id"`. */
const moved = (): string | undefined => lastMoved(h)
/** How many moves the keyboard picker has made: a key at an end makes none. */
const moves = (): number => h.doubles.scrolledIntoView.length
const picks = (): Array<Record<string, unknown>> => h.sent(COMMENT_PICK_CHANNEL) as Array<Record<string, unknown>>

describe('#530 one label: the mode tab names the outlined target (J-001)', () => {
  const part = (cls: string): HTMLElement => h.root()?.querySelector(cls) as HTMLElement

  it('J-001 outlines the element under the pointer and names it in the mode tab – never in a label on the element', () => {
    userMove(10, 60)
    h.controller.renderNow()
    expect(label()).toBe('List item “one”')
    expect(drawnText(part('.erf-hpc-tab'))).toBe('Select mode · List item “one” · Esc to leave')
    expect(h.root()?.querySelector('[class*="erf-hpc-label"]')).toBeNull()
    const outline = part('.erf-hpc-outline')
    expect(outline.style.left).toBe('0px')
    expect(outline.style.top).toBe('50px')
    expect(outline.style.width).toBe('800px')
  })

  it('J-001 adds “ · script” for a JS-built element and the comment count of its pin; never the code or the size', () => {
    const built = document.createElement('span')
    built.id = 'built'
    byId('last').append(built)
    h.doubles.setBox(built, { left: 10, top: 305, width: 50, height: 20 })
    userMove(20, 310)
    h.controller.renderNow()
    expect(label()).toBe('Section · script')

    h.state({ mode: true, showIcons: true, icons: [{ key: 'k', token: token(4), count: 2, status: 'open' }] })
    userMove(10, 60)
    userKey({ key: 'Alt', code: 'AltLeft', altKey: true })
    h.controller.renderNow()
    expect(label()).toBe('List item “one” · 2 comments')
    expect(drawnText(part('.erf-hpc-tab'))).not.toContain('800×40')
  })

  it('nothing outlined: the tab says the mode alone', () => {
    h.controller.renderNow()
    expect(drawnText(part('.erf-hpc-tab'))).toBe('Select mode · Esc to leave')
  })

  it('QG F14 draws the first of the window’s forms that fits the tab, measured in the page', () => {
    const forms = ['Select mode · click the preview to continue', 'Select · click the preview to continue']
    const tab = part('.erf-hpc-tab')
    vi.spyOn(tab, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(tab, 'scrollWidth', 'get').mockImplementation(() => ((tab.getAttribute('data-text') ?? '').length > 40 ? 320 : 280))
    h.state({ mode: true, labelShortenings: forms })
    h.controller.renderNow()
    expect(drawnText(tab)).toBe(forms[1])
  })

  it('QG F14 nothing fits: the shortest form, which the tab’s ellipsis ends', () => {
    const tab = part('.erf-hpc-tab')
    vi.spyOn(tab, 'clientWidth', 'get').mockReturnValue(10)
    vi.spyOn(tab, 'scrollWidth', 'get').mockReturnValue(500)
    userMove(10, 60)
    h.controller.renderNow()
    expect(drawnText(tab)).toBe('Select · List item “one” · Esc to leave')
  })

  it('QG M7 an empty list from the window (a dialog): the frame with no label', () => {
    h.state({ mode: true, labelShortenings: [] })
    h.controller.renderNow()
    expect(part('.erf-hpc-frame')).not.toHaveClass('erf-hpc-hidden')
    expect(part('.erf-hpc-tab')).toHaveClass('erf-hpc-hidden')
  })
})

describe('Alt+↑ / Alt+↓ (J-002)', () => {
  // Owner decision 2026-12-17: a move key moves the selection, and Alt+↓ (or ↓) is always the first child.
  it('J-002 the first key selects what is outlined; Alt+↑ goes to the parent, Alt+↓ to the first child – never back the way up', () => {
    userMove(10, 100) // li#two
    userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    expect(moved()).toBe('li#two')
    userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    expect(moved()).toBe('ul#list')
    userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    expect(moved()).toBe('main#main')
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moved()).toBe('h1#title')
    userKey({ key: 'Tab' })
    expect(moved()).toBe('ul#list')
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moved()).toBe('li#one')
    // Every move took the selection – its bubble's menu is for where the keys ended.
    userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    userKey({ key: 'Tab' })
    expect(moved()).toBe('footer#foot')
    userKey({ key: 'Enter', code: 'Enter' })
    expect(picks().at(-1)).toMatchObject({ kind: 'menu', via: 'keyboard', token: token(7) })
  })

  it('J-002 stops at a leaf and at <body>', () => {
    userMove(10, 305)
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moved()).toBe('p#last')
    const atLeaf = moves()
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moves()).toBe(atLeaf)
    expect(moved()).toBe('p#last')
    userMove(10, 60)
    for (let i = 0; i < 4; i += 1) userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    expect(moved()).toBe('body')
    const atTop = moves()
    userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    expect(moves()).toBe(atTop)
    expect(picks()).toEqual([])
  })

  it('in a frame, Alt+↑ from <body> asks main to move to the <iframe> in the parent', async () => {
    h.dispose()
    h = createHarness({ isTop: false })
    mount(PAGE, BOXES, h.doubles)
    h.doubles.setBox(document.body, { left: 0, top: 0, width: 800, height: 600 })
    await microtasks()
    h.controller.documentReady()
    h.state({ mode: true })
    userMove(10, 60)
    // The first selects li#one; then ul, main, body, and out.
    for (let i = 0; i < 5; i += 1) userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    expect(picks()).toEqual([{ kind: 'parent', via: 'keyboard', view: expect.any(Object) }])
  })
})

describe('keyboard picker (J-010)', () => {
  it('J-010 starts on the hovered element, else at the viewport centre, and Tab walks the level', () => {
    // No pointer yet: the element at the centre of the 1024 × 768 test viewport. The first key lands on it (K-6).
    vi.spyOn(document, 'elementFromPoint').mockImplementationOnce(() => byId('title'))
    userKey({ key: 'Tab' })
    expect(moved()).toBe('h1#title')
    userKey({ key: 'Tab' })
    expect(moved()).toBe('ul#list')
    userKey({ key: 'Tab' })
    // <script> is skipped.
    expect(moved()).toBe('p#last')
    userKey({ key: 'Tab', shiftKey: true })
    expect(moved()).toBe('ul#list')
    // Each move scrolls the element into view.
    expect(h.doubles.scrolledIntoView.at(-1)).toEqual({
      element: byId('list'),
      options: { block: 'nearest', inline: 'nearest', behavior: 'instant' }
    })
  })

  it('A-15 Tab at the end of a level stays: it never climbs to the parent’s next sibling', () => {
    userMove(10, 100) // li#two, the last item
    userKey({ key: 'Tab' })
    expect(moved()).toBe('li#two')
    const atLast = moves()
    userKey({ key: 'Tab' })
    expect(moves()).toBe(atLast)
    userKey({ key: 'Tab', shiftKey: true })
    expect(moved()).toBe('li#one')
    const atFirst = moves()
    userKey({ key: 'Tab', shiftKey: true })
    expect(moves()).toBe(atFirst)
    expect(moved()).toBe('li#one')
  })

  it('024-AC-018 C-10 (HTML) Shift+Tab on the first element stays put', () => {
    userMove(10, 60) // li#one
    for (let i = 0; i < 6; i += 1) userKey({ key: 'Tab', shiftKey: true })
    expect(moved()).toBe('li#one')
    userKey({ key: 'Tab' })
    expect(moved()).toBe('li#two')
  })

  it('J-010 #509 D17 #530 Enter selects; Enter again, Shift+F10 and the Menu key all open the Select menu – keyboard picks under the bubble', () => {
    userMove(10, 60)
    userKey({ key: 'Enter' })
    expect(picks()).toEqual([])
    userKey({ key: 'Enter' })
    userKey({ key: 'F10', shiftKey: true })
    userKey({ key: 'ContextMenu' })
    // li#one (0, 50, 800 × 40): the bubble sits outside its top-right corner, the menu opens at the bubble's foot.
    const point = { x: 800 + GAP, y: 50 - GAP }
    expect(picks()).toEqual([
      expect.objectContaining({ kind: 'menu', via: 'keyboard', token: token(4), point }),
      expect.objectContaining({ kind: 'menu', via: 'keyboard', token: token(4), point }),
      expect.objectContaining({ kind: 'menu', via: 'keyboard', token: token(4), point })
    ])
    expect(picks().every(p => p.screen === undefined)).toBe(true)
    // The contextmenu event the Menu key also fires does not pick a second time; a right-click on the selected element does.
    h.clock.now += 100
    userMouse(byId('one'), 'contextmenu', { button: 0 })
    expect(picks()).toHaveLength(3)
    h.clock.now += 2_000
    userMouse(byId('one'), 'contextmenu', { button: 2 })
    expect(picks()).toHaveLength(4)
    expect(picks()[3]).toMatchObject({ kind: 'menu', via: 'pointer', token: token(4) })
  })

  it('#530 Shift+F10 on an element not yet selected selects it, draws its bubble and opens the menu at once', () => {
    userMove(10, 60)
    let drawnWhenSent: boolean | undefined
    h.send.mockImplementation(() => {
      const bubble = h.root()?.querySelector('.erf-hpc-bubble')
      drawnWhenSent = bubble !== null && bubble !== undefined && !bubble.classList.contains('erf-hpc-hidden')
    })
    userKey({ key: 'F10', shiftKey: true })
    // The first key selects and draws the bubble before the pick goes out, so the menu still opens under it.
    expect(drawnWhenSent).toBe(true)
    expect(picks()).toEqual([expect.objectContaining({ kind: 'menu', via: 'keyboard', token: token(4), point: { x: 800 + GAP, y: 50 - GAP } })])
  })

  it('paints the picked element selected before the pick goes out (the fresh still, R3-6)', () => {
    userMove(10, 60)
    let selectedWhenSent: boolean | undefined
    h.send.mockImplementation(() => {
      selectedWhenSent = h.root()?.querySelector('.erf-hpc-outline')?.classList.contains('erf-hpc-outline--selected')
    })
    // #530: the first Enter selects; the second opens the menu – the pick.
    userKey({ key: 'Enter' })
    expect(selectedWhenSent).toBeUndefined()
    userKey({ key: 'Enter' })
    expect(selectedWhenSent).toBe(true)
    // The next pointer move ends the selection.
    userMove(10, 100)
    h.controller.renderNow()
    expect(h.root()?.querySelector('.erf-hpc-outline')?.classList.contains('erf-hpc-outline--selected')).toBe(false)
  })

  it('does nothing when there is nowhere to start', () => {
    const empty = vi.spyOn(document, 'elementFromPoint').mockReturnValue(null)
    Object.defineProperty(document, 'body', { configurable: true, get: () => null })
    try {
      userKey({ key: 'Tab' }, document.documentElement)
      expect(picks()).toEqual([])
    } finally {
      delete (document as unknown as Record<string, unknown>).body
      empty.mockRestore()
    }
  })
})

describe('picker edges', () => {
  it('Alt+↓ goes to the first child that can be shown', () => {
    vi.spyOn(document, 'elementFromPoint').mockImplementationOnce(() => byId('title'))
    userKey({ key: 'Tab' })
    userKey({ key: 'Tab' })
    expect(moved()).toBe('ul#list')
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moved()).toBe('li#one')
    // A hidden first child is passed over: with the selection gone (Esc), the first key selects main, the next goes in.
    h.doubles.setVisible(byId('title'), false)
    userKey({ key: 'Escape', code: 'Escape' })
    userMove(10, 200) // main itself
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moved()).toBe('main#main')
    userKey({ key: 'ArrowDown', code: 'ArrowDown', altKey: true })
    expect(moved()).toBe('ul#list')
  })

  it('Shift+Tab passes over what cannot be shown, too', () => {
    userMove(10, 305) // p#last
    userKey({ key: 'Tab', shiftKey: true })
    userKey({ key: 'Tab', shiftKey: true })
    expect(moved()).toBe('ul#list')
  })

  it('keeps the keyboard’s element when the pointer leaves the frame, and drops a hovered one', () => {
    userMove(10, 60)
    userKey({ key: 'Tab' })
    userKey({ key: 'Tab' })
    dispatchTrusted(document, new MouseEvent('pointerout', { bubbles: true, relatedTarget: null }))
    h.controller.renderNow()
    expect(label()).toBe('List item “two”')

    userMove(10, 305)
    dispatchTrusted(document, new MouseEvent('pointerout', { bubbles: true, relatedTarget: null }))
    h.controller.renderNow()
    expect(outlineTop()).toBeUndefined()
  })

  it('a pin under the pointer stands for its element', () => {
    h.state({ mode: true, showIcons: true, icons: [{ key: 'k', token: token(6), count: 1, status: 'open' }] })
    const pin = h.root()?.querySelector('.erf-hpc-pin') as HTMLElement
    userMove(Number.parseFloat(pin.style.left) + 12, Number.parseFloat(pin.style.top) + 12, h.host() as HTMLElement)
    h.controller.renderNow()
    expect(label()).toBe('Paragraph “last” · 1 comment')
  })

  it('starts at the viewport centre when nothing is under the pointer', () => {
    const at = vi.spyOn(document, 'elementFromPoint')
    at.mockReturnValueOnce(null).mockReturnValueOnce(null).mockReturnValueOnce(byId('title'))
    userMove(10, 60)
    userKey({ key: 'Tab' })
    expect(moved()).toBe('h1#title')
  })

  it('works in a document without a <body>', () => {
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.documentElement)
    Object.defineProperty(document, 'body', { configurable: true, get: () => null })
    try {
      userKey({ key: 'Tab' }, document.documentElement)
      const atTop = moves()
      userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true }, document.documentElement)
      expect(moves()).toBe(atTop)
      expect(moved()).toBe('html')
    } finally {
      delete (document as unknown as Record<string, unknown>).body
    }
  })

  it('on a page with nothing to show the picker stands on <body>, and Tab stays there', () => {
    document.body.innerHTML = '<script id="js">1</script>'
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body)
    // The first key lands on <body> (K-6).
    userKey({ key: 'Tab' })
    expect(moved()).toBe('body')
    const onBody = moves()
    userKey({ key: 'Tab' })
    userKey({ key: 'Tab', shiftKey: true })
    expect(moves()).toBe(onBody)
  })

  it('picks nothing in a frame that cannot take comments, and at most 5 per second elsewhere', () => {
    h.controller.applyState({ mode: true })
    userMove(10, 60)
    userKey({ key: 'Enter' })
    expect(picks()).toEqual([])

    h.state({ mode: true })
    userMove(10, 60)
    for (let i = 0; i < 8; i += 1) userKey({ key: 'Enter' })
    expect(picks()).toHaveLength(5)
    h.clock.now += 1_000
    userKey({ key: 'Enter' })
    expect(picks()).toHaveLength(6)
  })

  it('ignores a pointer move the page made', () => {
    userMove(10, 60)
    document.body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 305 }))
    h.controller.renderNow()
    expect(label()).toBe('List item “one”')
  })
})

describe('a pick’s menu or window holds the picker on its element (macOS: the view hides under the pointer)', () => {
  /** A leave with no `relatedTarget`: the pointer left the page – or the view hid under it. */
  const leave = (): void => dispatchTrusted(document, new MouseEvent('pointerout', { bubbles: true, relatedTarget: null }))
  /** The view hidden behind its still frame, or shown again, as Chromium reports it to the page. */
  const pageHidden = (hidden: boolean): void => {
    if (hidden) Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    else delete (document as unknown as Record<string, unknown>).visibilityState
    dispatchTrusted(document, new Event('visibilitychange'))
  }
  const outlineGone = (): boolean => outlineTop() === undefined
  const altUp = (): void => void userKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })
  /** #530: Enter selects, Enter again opens the Select menu – the pick. */
  const enterTwice = (): void => {
    userKey({ key: 'Enter' })
    userKey({ key: 'Enter' })
  }
  /** #530: a click selects, a click on its "…" bubble opens the Select menu – the pick. */
  const clickThenBubble = (): void => {
    userMouse(byId('one'), 'click', { x: 10, y: 60, button: 0 })
    h.controller.renderNow()
    const bubble = h.root()?.querySelector<HTMLElement>('.erf-hpc-bubble')
    if (bubble === null || bubble === undefined || bubble.classList.contains('erf-hpc-hidden')) throw new Error('no bubble drawn')
    const at = { x: Number.parseFloat(bubble.style.left) + 2, y: Number.parseFloat(bubble.style.top) + 2, button: 0 }
    userMouse(h.host() as HTMLElement, 'click', at)
  }

  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState
  })

  it.each([
    ['Enter twice', enterTwice],
    ['a click and its bubble', clickThenBubble],
    // #530: a right-click does nothing in Select mode; Shift+F10 is the one key that opens at once.
    ['Shift+F10', () => void userKey({ key: 'F10', shiftKey: true })]
  ])('hover → %s → window open → the leave on hide → window closed: Alt+↑ starts from the pick’s parent', (_, pick) => {
    userMove(10, 60) // li#one
    pick()
    expect(picks()).toHaveLength(1)
    pageHidden(true)
    leave()
    h.controller.renderNow()
    expect(outlineTop()).toBe('50px')
    // N1: main's still is captured with no tab in it – the window draws the one label over it.
    expect(label()).toBeUndefined()
    pageHidden(false)
    h.controller.renderNow()
    expect(label()).toBe('List item “one”')
    altUp()
    expect(moved()).toBe('ul#list')
  })

  it('holds it when the leave comes before the page is hidden, and through a move that lands while it is', () => {
    userMove(10, 60)
    enterTwice()
    leave()
    pageHidden(true)
    userMove(10, 60)
    leave()
    pageHidden(false)
    h.controller.renderNow()
    expect(outlineTop()).toBe('50px')
    expect(label()).toBe('List item “one”')
    altUp()
    expect(moved()).toBe('ul#list')
  })

  it('lets go at the first move on the shown page: a normal leave clears the outline again', () => {
    userMove(10, 60)
    enterTwice()
    // The pointer was not over the view when it hid: no leave, only the hide.
    pageHidden(true)
    pageHidden(false)
    userMove(12, 62) // still li#one
    leave()
    h.controller.renderNow()
    expect(outlineGone()).toBe(true)
  })

  it('a leave while the page is hidden is not a leave, with no pick too (a dialog or another tab over the page)', () => {
    userMove(10, 60)
    pageHidden(true)
    leave()
    pageHidden(false)
    h.controller.renderNow()
    expect(label()).toBe('List item “one”')
    altUp()
    expect(moved()).toBe('li#one')
    altUp()
    expect(moved()).toBe('ul#list')
  })

  it('a page’s own visibilitychange moves nothing', () => {
    userMove(10, 60)
    enterTwice()
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    delete (document as unknown as Record<string, unknown>).visibilityState
    // Had the forged hide counted, this move would end the hold and the leave clear the outline.
    userMove(12, 62)
    leave()
    h.controller.renderNow()
    expect(outlineTop()).toBe('50px')
  })
})
