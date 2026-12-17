// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// @vitest-environment jsdom
/**
 * The pinned pick functions run for real, against a jsdom document. Each
 * source is a string the page runs, so nothing else in the suite would execute
 * it; `new Function` turns it into a function to call with the element as
 * `this`, as `Runtime.callFunctionOn` does.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { CDP_PAGE_FUNCTIONS, type CdpPageFunction } from './cdpPinned'
import {
  COMPUTED_STYLE_NAMES,
  PICK_ANCESTOR,
  PICK_ANCHOR_FACTS,
  PICK_ANCHOR_SIBLINGS_MAX,
  PICK_CHAIN,
  PICK_CHAIN_MAX,
  PICK_FOCUSED,
  PICK_PAGE_FUNCTIONS,
  PICK_PATH,
  PICK_SELECTION,
  PICK_SELECTION_RECTS_MAX,
  PICK_SELECTION_TEXT_MAX,
  PICK_SIBLING,
  PICK_STRING_MAX,
  PICK_STYLES,
  REACT_DEBUG_STACK,
  REACT_LOOKUP,
  SOURCE_ATTRIBUTE_NAMES
} from './cdpPickFunctions'

type PageFn = (this: unknown, ...args: unknown[]) => unknown

function compile(fn: CdpPageFunction): PageFn {
  return new Function(`return (${fn.source})`)() as PageFn
}

interface ChainValue {
  chain: Array<{ tag: string; id: string; cls: string; shadow: string | null; attrs: string[][]; w: number }>
  selectors: string[]
  closed: boolean
  connected: boolean
}

const chainOf = (el: Element): ChainValue => compile(PICK_CHAIN).call(el) as ChainValue
const byId = (id: string): HTMLElement => document.getElementById(id)!

describe('pinned pick functions', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main id="app" class="shell">
        <ul><li>one</li><li><button id="save" class="btn primary extra more" data-source="src/Save.tsx:4" data-other="x">Save</button></li></ul>
        <div id="1st:odd.id"><span>x</span></div>
        <div class="dup"></div><div class="dup"></div>
        <section id="host"></section>
        <section id="closed-host"></section>
      </main>`
  })

  it('are all registered in the pinned registry, read-only', () => {
    expect(PICK_PAGE_FUNCTIONS).toEqual([PICK_CHAIN, PICK_ANCESTOR, PICK_STYLES, REACT_LOOKUP, REACT_DEBUG_STACK, PICK_FOCUSED, PICK_SIBLING, PICK_ANCHOR_FACTS, PICK_PATH])
    for (const fn of PICK_PAGE_FUNCTIONS) {
      expect(CDP_PAGE_FUNCTIONS).toContain(fn)
      expect(fn.throwOnSideEffect).toBe(true)
      expect(() => compile(fn)).not.toThrow()
    }
  })

  describe('pickChain', () => {
    it('lists the element and its ancestors to the root element, with the source attributes only', () => {
      const value = chainOf(byId('save'))
      expect(value.chain.map((e) => e.tag)).toEqual(['button', 'li', 'ul', 'main', 'body', 'html'])
      expect(value.chain[0]).toMatchObject({ id: 'save', cls: 'btn primary extra more', shadow: null, attrs: [['data-source', 'src/Save.tsx:4']] })
      expect(value.connected).toBe(true)
      expect(value.closed).toBe(false)
      expect(SOURCE_ATTRIBUTE_NAMES).toContain('data-source')
    })

    it('builds a unique selector, stopping at an id', () => {
      expect(chainOf(byId('save')).selectors).toEqual(['button#save'])
      expect(chainOf(document.querySelectorAll('li')[0]).selectors).toEqual(['li:nth-of-type(1)'])
      expect(chainOf(document.querySelectorAll('.dup')[1]).selectors).toEqual(['div.dup:nth-of-type(3)'])
    })

    it('escapes identifiers as CSSOM does: a leading digit, a colon and a dot', () => {
      const [selector] = chainOf(byId('1st:odd.id')).selectors
      expect(selector).toBe('div#\\31 st\\:odd\\.id')
      expect(document.querySelector(selector)).toBe(byId('1st:odd.id'))
    })

    it('escapes a lone dash, a NUL, control characters and a digit after a dash', () => {
      for (const id of ['-', 'a\u0000b', 'tab\tid', '-1x', 'ünï', 'a b']) {
        const el = document.createElement('i')
        el.id = id
        document.body.append(el)
        const [selector] = chainOf(el).selectors
        expect(document.querySelector(selector), id).toBe(id.includes('\u0000') ? null : el)
      }
    })

    it('crosses an open shadow root to its host, with one selector per root', () => {
      const root = byId('host').attachShadow({ mode: 'open' })
      root.innerHTML = '<p><b id="deep">x</b></p>'
      const value = chainOf(root.getElementById('deep')!)
      expect(value.chain.map((e) => [e.tag, e.shadow])).toEqual([
        ['b', 'open'],
        ['p', 'open'],
        ['section', null],
        ['main', null],
        ['body', null],
        ['html', null]
      ])
      expect(value.selectors).toEqual(['section#host', 'b#deep'])
    })

    it('ends the selectors at a closed shadow root and says so (025-FR-033)', () => {
      const root = byId('closed-host').attachShadow({ mode: 'closed' })
      root.innerHTML = '<em id="hidden">x</em>'
      const value = chainOf(root.querySelector('em')!)
      expect(value.closed).toBe(true)
      expect(value.selectors).toEqual(['section#closed-host'])
      expect(value.chain[0].shadow).toBe('closed')
    })

    it('cuts page strings to 500 code units and reports a detached element', () => {
      const el = document.createElement('div')
      el.className = 'c'.repeat(PICK_STRING_MAX + 50)
      const value = chainOf(el)
      expect(value.chain[0].cls).toHaveLength(PICK_STRING_MAX)
      expect(value.connected).toBe(false)
      expect(PICK_CHAIN_MAX).toBe(1000)
    })
  })

  it('pickAncestor walks k steps up, crossing a shadow root to its host; null past the root', () => {
    const ancestor = compile(PICK_ANCESTOR)
    const save = byId('save')
    expect(ancestor.call(save, 0)).toBe(save)
    expect(ancestor.call(save, 2)).toBe(save.closest('ul'))
    expect(ancestor.call(save, 99)).toBeNull()
    const root = byId('host').attachShadow({ mode: 'open' })
    root.innerHTML = '<b>x</b>'
    expect(ancestor.call(root.querySelector('b'), 1)).toBe(byId('host'))
  })

  it('pickStyles reads the 41 computed styles in order and a layout chain of up to three ancestors', () => {
    const value = compile(PICK_STYLES).call(byId('save')) as { styles: string[][]; layout: Array<{ tag: string }> }
    expect(value.styles.map(([name]) => name)).toEqual(COMPUTED_STYLE_NAMES)
    expect(COMPUTED_STYLE_NAMES).toHaveLength(41)
    expect(value.layout.map((l) => l.tag)).toEqual(['li', 'ul', 'main'])
    expect(value.styles.find(([n]) => n === 'display')?.[1]).toBe('inline-block')
  })

  describe('reactLookup', () => {
    const lookup = (el: unknown) => compile(REACT_LOOKUP).call(el) as { component: string | null; owners: string[]; source: unknown } | null

    it('answers null for an element React does not own', () => {
      expect(lookup(byId('save'))).toBeNull()
    })

    it('reads the nearest component, its owners and the JSX source of a React 18 development fiber', () => {
      function App(): null {
        return null
      }
      const Page = { displayName: 'PricingPage' }
      const ownerApp = { type: App, _debugOwner: null }
      const ownerPage = { type: { render: Page }, _debugOwner: ownerApp }
      const hero = { type: { displayName: 'Hero' }, _debugOwner: ownerPage, return: null }
      const host = { type: 'button', return: hero, _debugSource: { fileName: 'src/Hero.tsx', lineNumber: 42, columnNumber: 3 } }
      const el = byId('save') as unknown as Record<string, unknown>
      el['__reactFiber$abc'] = host
      expect(lookup(el)).toEqual({ component: 'Hero', owners: ['PricingPage', 'App'], source: { file: 'src/Hero.tsx', line: 42, column: 3 } })
    })

    it('finds the fiber on an ancestor (a text-only child), and gives no source without _debugSource', () => {
      const el = byId('save').parentElement as unknown as Record<string, unknown>
      el['__reactInternalInstance$x'] = { type: 'li', return: { type: function Row() {}, return: null } }
      expect(lookup(byId('save'))).toEqual({ component: 'Row', owners: [], source: null })
    })

    it('answers null for a fiber that is not an object, and cuts names', () => {
      const el = byId('save') as unknown as Record<string, unknown>
      el['__reactFiber$1'] = 'junk'
      expect(lookup(el)).toBeNull()
      el['__reactFiber$1'] = { type: 'b', return: { type: { displayName: 'N'.repeat(600) }, return: null }, _debugSource: { fileName: 5 } }
      expect(lookup(el)?.component).toHaveLength(PICK_STRING_MAX)
    })
  })

  describe('reactDebugStack (React 19)', () => {
    const debugStack = (el: unknown) => compile(REACT_DEBUG_STACK).call(el)

    it("answers the host fiber's _debugStack, by reference", () => {
      const stack = new Error('react-stack-top-frame')
      const el = byId('save') as unknown as Record<string, unknown>
      el['__reactFiber$abc'] = { type: 'button', _debugStack: stack, return: { type: function Row() {}, _debugStack: new Error('owner') } }
      expect(debugStack(el)).toBe(stack)
    })

    it('walks up to the nearest fiber with one, finding the fiber on an ancestor element', () => {
      const ownerStack = new Error('owner')
      const parent = byId('save').parentElement as unknown as Record<string, unknown>
      parent['__reactFiber$x'] = { type: 'li', return: { type: function Row() {}, _debugStack: ownerStack, return: null } }
      expect(debugStack(byId('save'))).toBe(ownerStack)
    })

    it('answers null without a fiber, for a fiber that is not an object, or with no _debugStack (production, React 18)', () => {
      expect(debugStack(byId('save'))).toBeNull()
      const el = byId('save') as unknown as Record<string, unknown>
      el['__reactFiber$1'] = 'junk'
      expect(debugStack(el)).toBeNull()
      el['__reactFiber$1'] = { type: 'b', _debugStack: 'text', return: { type: 'div', return: null } }
      expect(debugStack(el)).toBeNull()
    })
  })

  describe('pickFocused (the keyboard start target, plan D29)', () => {
    const focused = (on: unknown) => compile(PICK_FOCUSED).call(on)

    it('answers the focused element of the document it is called on, by reference', () => {
      byId('save').focus()
      expect(focused(document)).toBe(byId('save'))
      // Called on any node of the document: its owner document's focus.
      expect(focused(byId('app'))).toBe(byId('save'))
    })

    it('answers null when focus is on body, on html or nowhere', () => {
      byId('save').blur()
      expect(document.activeElement).toBe(document.body)
      expect(focused(document)).toBeNull()
      const doc = { nodeType: 9, activeElement: null, body: {}, documentElement: {} }
      expect(focused(doc)).toBeNull()
      const html = { nodeType: 9, activeElement: null as unknown, body: {}, documentElement: {} }
      html.activeElement = html.documentElement
      expect(focused(html)).toBeNull()
    })

    it('is pinned read-only, by its exact source', () => {
      expect(PICK_FOCUSED.throwOnSideEffect).toBe(true)
      expect(CDP_PAGE_FUNCTIONS.filter((fn) => fn.source === PICK_FOCUSED.source)).toEqual([PICK_FOCUSED])
    })
  })
  describe('pickSibling (Left and Right, #530 "Keys")', () => {
    const sibling = (on: unknown, forward: boolean) => compile(PICK_SIBLING).call(on, forward)
    const drawn = (el: Element, size: number): void => {
      el.getBoundingClientRect = () => ({ x: 0, y: 0, width: size, height: size, top: 0, left: 0, right: size, bottom: size, toJSON: () => ({}) })
    }

    beforeEach(() => {
      document.body.innerHTML = '<div id="row"><p id="a">a</p><script id="s"></script><p id="hidden"></p><p id="b">b</p><p id="c">c</p></div>'
      for (const id of ['a', 'b', 'c', 's']) drawn(byId(id), 10)
      drawn(byId('hidden'), 0)
    })

    it('answers the next and previous drawn element at the same level, by reference', () => {
      expect(sibling(byId('a'), true)).toBe(byId('b'))
      expect(sibling(byId('b'), true)).toBe(byId('c'))
      expect(sibling(byId('c'), false)).toBe(byId('b'))
      // A script and an element with no box are stepped over.
      expect(sibling(byId('b'), false)).toBe(byId('a'))
    })

    it('answers null at either end of the level; it never climbs', () => {
      expect(sibling(byId('c'), true)).toBeNull()
      expect(sibling(byId('a'), false)).toBeNull()
    })

    it('is pinned read-only, by its exact source', () => {
      expect(PICK_SIBLING.throwOnSideEffect).toBe(true)
      expect(CDP_PAGE_FUNCTIONS.filter((fn) => fn.source === PICK_SIBLING.source)).toEqual([PICK_SIBLING])
    })
  })

  describe('pickAnchorFacts (#530 slice 13, QG A7)', () => {
    type Facts = { steps: Array<{ tag: string; nth: number; id: string; cls: string }>; shadow: boolean; complete: boolean; connected: boolean }
    const facts = (on: unknown) => compile(PICK_ANCHOR_FACTS).call(on) as Facts

    it('lists the document element down to the element, with each place among same-tag siblings', () => {
      const value = facts(byId('save'))
      expect(value.steps.map((s) => `${s.tag}:${s.nth}`)).toEqual(['html:1', 'body:1', 'main:1', 'ul:1', 'li:2', 'button:1'])
      expect(value.steps.at(-1)).toEqual({ tag: 'button', nth: 1, id: 'save', cls: 'btn primary extra more' })
      expect(value).toMatchObject({ shadow: false, complete: true, connected: true })
      expect(facts(document.querySelectorAll('.dup')[1]).steps.at(-1)).toMatchObject({ tag: 'div', nth: 3, id: '', cls: 'dup' })
    })

    it('says an element in a shadow root is in one, and stops at its root', () => {
      const root = byId('host').attachShadow({ mode: 'open' })
      root.innerHTML = '<p><b id="deep">x</b></p>'
      const value = facts(root.getElementById('deep'))
      expect(value.shadow).toBe(true)
      expect(value.steps.map((s) => s.tag)).toEqual(['p', 'b'])
    })

    it('cuts ids and classes, and gives up past its sibling bound', () => {
      byId('save').setAttribute('id', 'x'.repeat(PICK_STRING_MAX + 20))
      expect(facts(document.querySelector('button')).steps.at(-1)?.id).toHaveLength(PICK_STRING_MAX)
      let previous: { localName: string; previousElementSibling: unknown } | null = null
      for (let i = 0; i <= PICK_ANCHOR_SIBLINGS_MAX; i++) previous = { localName: 'p', previousElementSibling: previous }
      const far = { localName: 'p', previousElementSibling: previous, parentElement: null, parentNode: null, getAttribute: () => null, isConnected: true }
      expect(facts(far).complete).toBe(false)
    })

    it('is pinned read-only, by its exact source', () => {
      expect(PICK_ANCHOR_FACTS.throwOnSideEffect).toBe(true)
      expect(CDP_PAGE_FUNCTIONS.filter((fn) => fn.source === PICK_ANCHOR_FACTS.source)).toEqual([PICK_ANCHOR_FACTS])
    })
  })

  describe('pickPath (owner UAT 2026-12-16, the in-page selected mark)', () => {
    const path = (on: unknown) => compile(PICK_PATH).call(on) as number[] | null
    /** The walk `pickPageMarkScript.ts` makes from the document element. */
    const walk = (steps: number[]): Element | null => {
      let el: Element | null = document.documentElement
      for (const step of steps) {
        const parent: ParentNode | null = step < 0 ? (el?.shadowRoot ?? null) : el
        el = parent?.children[step < 0 ? -step - 1 : step] ?? null
      }
      return el
    }

    it('gives the child indexes from the document element down, which lead back to the element', () => {
      expect(path(byId('save'))).toEqual([1, 0, 0, 1, 0])
      expect(walk(path(byId('save'))!)).toBe(byId('save'))
      expect(path(document.documentElement)).toEqual([])
    })

    it('marks a step into an open shadow root, and gives none for a closed one or a detached element', () => {
      const root = byId('host').attachShadow({ mode: 'open' })
      root.innerHTML = '<i></i><p><b id="deep">x</b></p>'
      const deep = root.getElementById('deep')!
      expect(path(deep)!.slice(-2)).toEqual([-2, 0])
      expect(walk(path(deep)!)).toBe(deep)
      const closed = byId('closed-host').attachShadow({ mode: 'closed' })
      closed.innerHTML = '<p>x</p>'
      expect(path(closed.querySelector('p'))).toBeNull()
      expect(path(document.createElement('div'))).toBeNull()
    })

    it('is pinned read-only, by its exact source', () => {
      expect(PICK_PATH.throwOnSideEffect).toBe(true)
      expect(CDP_PAGE_FUNCTIONS.filter((fn) => fn.source === PICK_PATH.source)).toEqual([PICK_PATH])
    })
  })

  describe('pickSelection (#530 "Click and selection", plan T23)', () => {
    const read = (on: unknown) => compile(PICK_SELECTION).call(on) as { text: string; rects: Array<{ x: number; y: number; w: number; h: number }> } | null
    const rect = (x: number, w = 10) => ({ x, y: 2, width: w, height: 8 })
    const docWith = (selection: unknown) => ({ nodeType: 9, getSelection: () => selection })
    const selectionOf = (text: string, ranges: Array<Array<ReturnType<typeof rect>>>) => ({
      isCollapsed: false,
      rangeCount: ranges.length,
      toString: () => text,
      getRangeAt: (i: number) => ({ getClientRects: () => ranges[i] })
    })

    it('answers the selected text and its drawn line boxes, from the document or any node of it', () => {
      const doc = docWith(selectionOf('Dark mode', [[rect(1), rect(5, 0)], [rect(20)]]))
      expect(read(doc)).toEqual({ text: 'Dark mode', rects: [{ x: 1, y: 2, w: 10, h: 8 }, { x: 20, y: 2, w: 10, h: 8 }] })
      expect(read({ nodeType: 1, ownerDocument: doc })).toEqual(read(doc))
    })

    it('answers null for no selection, a collapsed one, or one with no range', () => {
      expect(read(docWith(null))).toBeNull()
      expect(read(docWith({ ...selectionOf('x', [[rect(1)]]), isCollapsed: true }))).toBeNull()
      expect(read(docWith({ ...selectionOf('x', []), rangeCount: 0 }))).toBeNull()
    })

    it('cuts the text and the line boxes in the page', () => {
      const many = Array.from({ length: PICK_SELECTION_RECTS_MAX + 10 }, (_, i) => rect(i))
      const value = read(docWith(selectionOf('x'.repeat(PICK_SELECTION_TEXT_MAX + 50), [many, many])))
      expect(value?.text).toHaveLength(PICK_SELECTION_TEXT_MAX)
      expect(value?.rects).toHaveLength(PICK_SELECTION_RECTS_MAX)
    })

    it('reads a real jsdom selection', () => {
      const range = document.createRange()
      range.selectNodeContents(byId('save'))
      document.getSelection()?.removeAllRanges()
      document.getSelection()?.addRange(range)
      if (typeof Range.prototype.getClientRects !== 'function') Range.prototype.getClientRects = () => [] as unknown as DOMRectList
      expect(read(document)).toEqual({ text: 'Save', rects: [] })
    })

    it('is not pinned: CDP never runs it (the side-effect check rejects the Selection API); pickSelection.ts runs it in the isolated world', () => {
      expect(CDP_PAGE_FUNCTIONS.filter((fn) => fn.source === PICK_SELECTION.source)).toEqual([])
    })
  })
})
