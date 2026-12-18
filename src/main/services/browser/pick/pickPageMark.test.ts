// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
// @vitest-environment jsdom
/**
 * The in-page selected mark (owner UAT 2026-12-16): the script runs for real
 * against a jsdom document – nothing else in the suite would execute it – with
 * boxes stubbed, since jsdom lays nothing out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { PICK_PATH } from '../cdp/cdpPickFunctions'
import { PAINTED_SCRIPT, parseMarkRead, parsePath, PickPageMark, showScript, type PageMarkLook } from './pickPageMark'
import { PAGE_MARK_GLOBAL } from './pickPageMarkScript'

const LOOK: PageMarkLook = { scale: 1, line: '#7c5cff', body: '#7c5cff', hover: '#9b82ff', ink: '#0a0a0a' }

const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top })

/** Runs each script in the document's own global, as the isolated world would. */
const contents = {
  scripts: [] as string[],
  executeJavaScriptInIsolatedWorld(_worldId: number, scripts: Array<{ code: string }>): Promise<unknown> {
    let result: unknown
    for (const script of scripts) {
      this.scripts.push(script.code)
      result = (0, eval)(script.code)
    }
    return Promise.resolve(result)
  }
}

const pathOf = (el: Element): number[] => (new Function(`return (${PICK_PATH.source})`)() as (this: Element) => number[]).call(el)
const marks = (): Element[] => [...document.documentElement.children].filter((el) => el !== document.head && el !== document.body)

describe('the in-page selected mark', () => {
  const original = Element.prototype.getBoundingClientRect
  let target = rect(20, 30, 100, 40)

  beforeEach(() => {
    contents.scripts.length = 0
    target = rect(20, 30, 100, 40)
    document.body.innerHTML = '<main><p>one</p><button id="save">Save</button></main>'
    for (const [name, value] of Object.entries({ clientWidth: 800, clientHeight: 600, scrollWidth: 800, scrollHeight: 2000 })) {
      Object.defineProperty(document.documentElement, name, { value, configurable: true })
    }
    // The button is where the test puts it; any other element (the mark's node) is where its styles put it.
    Element.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.id === 'save') return target as DOMRect
      const px = (name: string): number => Number.parseFloat(this.style.getPropertyValue(name)) || 0
      return rect(px('left'), px('top'), px('width'), px('height')) as DOMRect
    }
  })

  afterEach(() => {
    // Through the runtime, so its frame loop stops: left running it would put its node back into the next test's document.
    const scope = globalThis as unknown as Record<string, { remove(): unknown } | undefined>
    scope[PAGE_MARK_GLOBAL]?.remove()
    scope[PAGE_MARK_GLOBAL] = undefined
    Element.prototype.getBoundingClientRect = original
  })

  it('draws one node on the document element, its parts in a closed shadow root, and says where the element and the bubble are', async () => {
    const mark = new PickPageMark(contents)
    const read = await mark.show({ path: pathOf(document.getElementById('save')!) }, LOOK)
    expect(read).toEqual({ box: { x: 20, y: 30, width: 100, height: 40 }, bubble: { x: 124, y: 2, width: 24, height: 24 } })
    const [host] = marks() as HTMLElement[]
    expect(marks()).toHaveLength(1)
    expect(host.shadowRoot).toBeNull()
    expect(host.childNodes).toHaveLength(0)
    // The line is 2 px outside the box, and the node takes no pointer input.
    expect(['left', 'top', 'width', 'height'].map((name) => host.style.getPropertyValue(name))).toEqual(['18px', '28px', '104px', '44px'])
    expect(host.style.getPropertyValue('pointer-events')).toBe('none')
    expect(host.style.getPropertyPriority('pointer-events')).toBe('important')
  })

  it('follows the element at a read, leaves the page for a capture and comes back, and is removed', async () => {
    const mark = new PickPageMark(contents)
    await mark.show({ path: pathOf(document.getElementById('save')!) }, LOOK)
    const [host] = marks() as HTMLElement[]
    target = rect(20, 300, 100, 40)
    expect(await mark.read(1)).toEqual({ box: { x: 20, y: 300, width: 100, height: 40 }, bubble: { x: 124, y: 272, width: 24, height: 24 } })
    expect(host.style.getPropertyValue('top')).toBe('298px')
    expect(await mark.conceal(true)).toEqual({ box: { x: 20, y: 300, width: 100, height: 40 }, bubble: null })
    // Out of the document: a capture reads the page's elements too.
    expect(marks()).toHaveLength(0)
    expect((await mark.conceal(false))?.bubble).toEqual({ x: 124, y: 272, width: 24, height: 24 })
    expect(marks()).toEqual([host])
    expect(host.style.getPropertyValue('display')).toBe('block')
    mark.remove()
    expect(marks()).toHaveLength(0)
    expect(await mark.read(1)).toBeNull()
  })

  it('a new mark takes the place of the one before, and an element that is not there gets none', async () => {
    const mark = new PickPageMark(contents)
    await mark.show({ path: pathOf(document.getElementById('save')!) }, LOOK)
    await mark.show({ path: pathOf(document.getElementById('save')!) }, LOOK)
    expect(marks()).toHaveLength(1)
    expect(await mark.show({ path: [1, 0, 7] }, LOOK)).toBeNull()
    expect(marks()).toHaveLength(0)
  })

  it('painted: waits two animation frames of the page once a mark is shown, asks nothing before, and is not counted by the freeze gate', async () => {
    const sent: string[] = []
    const tracked: Array<Promise<unknown>> = []
    const page = { executeJavaScriptInIsolatedWorld: (_world: number, scripts: Array<{ code: string }>) => (sent.push(scripts[0].code), Promise.resolve(true)) }
    const mark = new PickPageMark(page, (call) => (tracked.push(call), call))
    // No mark in the page: nothing to wait for.
    expect(await mark.painted()).toBe(true)
    expect(sent).toEqual([])
    await mark.show({ path: [1, 0] }, LOOK)
    expect(await mark.painted()).toBe(true)
    expect(sent.at(-1)).toBe(PAINTED_SCRIPT)
    expect(PAINTED_SCRIPT.match(/requestAnimationFrame/g)).toHaveLength(2)
    // Only the show: the read-only probe would keep a freeze waiting on a page that draws no frame.
    expect(tracked).toHaveLength(1)
  })

  it('painted: a probe the page never answers leaves no call in flight for the gate, and at most one probe goes out', async () => {
    vi.useFakeTimers()
    try {
      const sent: string[] = []
      let inFlight = 0
      const page = {
        executeJavaScriptInIsolatedWorld: (_world: number, scripts: Array<{ code: string }>) =>
          (sent.push(scripts[0].code), scripts[0].code === PAINTED_SCRIPT ? new Promise(() => undefined) : Promise.resolve(null))
      }
      const track = (call: Promise<unknown>): Promise<unknown> => {
        inFlight++
        const done = (): void => void inFlight--
        call.then(done, done)
        return call
      }
      const mark = new PickPageMark(page, track)
      await mark.show({ path: [1, 0] }, LOOK)
      for (let i = 0; i < 3; i++) {
        const waited = mark.painted()
        await vi.advanceTimersByTimeAsync(250)
        await expect(waited).resolves.toBe(false)
      }
      expect(sent.filter((code) => code === PAINTED_SCRIPT)).toHaveLength(1)
      expect(inFlight).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('painted: a probe sent before the latest mark does not count as that mark drawn; the next one does', async () => {
    let answer: (value: unknown) => void = () => undefined
    const page = {
      executeJavaScriptInIsolatedWorld: (_world: number, scripts: Array<{ code: string }>) =>
        scripts[0].code === PAINTED_SCRIPT ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(null)
    }
    const mark = new PickPageMark(page)
    await mark.show({ path: [1, 0] }, LOOK)
    const old = mark.painted()
    await mark.show({ path: [1, 1] }, LOOK)
    answer(true)
    expect(await old).toBe(false)
    const fresh = mark.painted()
    answer(true)
    expect(await fresh).toBe(true)
  })

  it('painted: a page that draws no frame (its view out of the window under a still picture) answers false at the cap, so it is not frozen without its mark', async () => {
    vi.useFakeTimers()
    try {
      const page = { executeJavaScriptInIsolatedWorld: (_world: number, scripts: Array<{ code: string }>) => (scripts[0].code === PAINTED_SCRIPT ? new Promise(() => undefined) : Promise.resolve(null)) }
      const mark = new PickPageMark(page)
      await mark.show({ path: [1, 0] }, LOOK)
      const waited = mark.painted()
      await vi.advanceTimersByTimeAsync(250)
      await expect(waited).resolves.toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('builds its script from checked numbers and colours only', () => {
    expect(showScript({ path: [1, 0] }, { ...LOOK, line: 'red;}' })).toBeNull()
    expect(showScript({ path: [1, 0.5] }, LOOK)).toBeNull()
    expect(showScript({ path: [1, -2] }, { ...LOOK, scale: Number.NaN })).toContain('"path":[1,-2],"words":false,"k":1,')
    expect(parsePath([0, '1'])).toBeNull()
    expect(parsePath('x')).toBeNull()
  })

  it('takes only finite geometry from the page', () => {
    expect(parseMarkRead({ b: [1, 2, 3, 4], u: [5, 6, 24] })).toEqual({ box: { x: 1, y: 2, width: 3, height: 4 }, bubble: { x: 5, y: 6, width: 24, height: 24 } })
    expect(parseMarkRead({ b: null, u: null })).toEqual({ box: null, bubble: null })
    expect(parseMarkRead({ b: [1, 2, 3, 'x'], u: null })).toBeNull()
    expect(parseMarkRead({ b: [1, 2, Number.POSITIVE_INFINITY, 4], u: null })).toBeNull()
    expect(parseMarkRead({ b: [1, 2, 3, 4], u: [5, 6] })).toBeNull()
    expect(parseMarkRead(0)).toBeNull()
  })
})
