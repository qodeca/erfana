// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ATTACH_TIMEOUT_MS, LEAVE_TIMEOUT_MS, WEBVIEW_SRC_PREFIX, createPageHostLayer, type PageHostLayer } from './pageHostLayer'

const TICKET = '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
const pageOf = (panelId: string): HTMLElement | null => document.querySelector(`[data-panel-id="${panelId}"] webview`)
const clipOf = (panelId: string): HTMLElement | null => document.querySelector(`[data-panel-id="${panelId}"]`)
const attach = (panelId: string): void => {
  pageOf(panelId)?.dispatchEvent(new Event('did-attach'))
}

describe('pageHostLayer (engine plan A3)', () => {
  let layer: PageHostLayer
  beforeEach(() => {
    vi.useFakeTimers()
    layer = createPageHostLayer()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('mounts one <webview> with the ticket src in a body-level layer, and resolves on did-attach', async () => {
    const mounted = layer.mount('browser-panel-1', TICKET)
    const host = document.getElementById('erf-page-host')
    expect(host?.parentElement).toBe(document.body)
    expect(pageOf('browser-panel-1')?.getAttribute('src')).toBe(`${WEBVIEW_SRC_PREFIX}${TICKET}`)
    attach('browser-panel-1')
    await expect(mounted).resolves.toEqual({ ok: true })
    expect(layer.size()).toBe(1)
  })

  it('fails and removes the element when the guest does not attach in time', async () => {
    const mounted = layer.mount('browser-panel-1', TICKET)
    vi.advanceTimersByTime(ATTACH_TIMEOUT_MS + 1)
    await expect(mounted).resolves.toEqual({ error: 'The page did not attach' })
    expect(layer.size()).toBe(0)
    expect(pageOf('browser-panel-1')).toBeNull()
  })

  describe('E14: the attach wait counts visible time only', () => {
    const setVisibility = (state: 'hidden' | 'visible'): void => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    afterEach(() => {
      Reflect.deleteProperty(document, 'visibilityState')
    })

    it('mounted while hidden: no timeout however long it stays hidden; attaches after it shows', async () => {
      setVisibility('hidden')
      const mounted = layer.mount('browser-panel-1', TICKET)
      vi.advanceTimersByTime(10 * 60_000)
      expect(pageOf('browser-panel-1')).not.toBeNull()
      setVisibility('visible')
      vi.advanceTimersByTime(ATTACH_TIMEOUT_MS - 1)
      attach('browser-panel-1')
      await expect(mounted).resolves.toEqual({ ok: true })
      expect(layer.size()).toBe(1)
    })

    it('hidden part-way: the wait pauses and starts again in full when it shows; a visible stall still fails', async () => {
      const mounted = layer.mount('browser-panel-1', TICKET)
      vi.advanceTimersByTime(ATTACH_TIMEOUT_MS - 1000)
      setVisibility('hidden')
      vi.advanceTimersByTime(60_000)
      setVisibility('visible')
      vi.advanceTimersByTime(ATTACH_TIMEOUT_MS - 1)
      expect(pageOf('browser-panel-1')).not.toBeNull()
      vi.advanceTimersByTime(2)
      await expect(mounted).resolves.toEqual({ error: 'The page did not attach' })
      expect(pageOf('browser-panel-1')).toBeNull()
    })
  })

  it('places and hides by CSS only: the element keeps its parent through every placement (no re-attach)', async () => {
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    layer.adopt('browser-panel-1', 'browser-tab-1')
    const page = pageOf('browser-panel-1')
    const parent = page?.parentElement
    layer.place('browser-tab-1', { x: 10, y: 20, width: 300, height: 200 }, true)
    const clip = clipOf('browser-panel-1')
    expect(clip?.style.left).toBe('10px')
    expect(clip?.style.top).toBe('20px')
    expect(clip?.style.width).toBe('300px')
    expect(clip?.style.height).toBe('200px')
    expect(clip?.dataset.shown).toBe('true')
    layer.place('browser-tab-1', { x: 500, y: 40, width: 100, height: 80 }, false)
    expect(clip?.dataset.shown).toBe('false')
    expect(pageOf('browser-panel-1')).toBe(page)
    expect(page?.parentElement).toBe(parent)
    expect(page?.isConnected).toBe(true)
  })

  it('ignores a placement for a tab it does not host (a native-view tab)', () => {
    expect(() => layer.place('browser-tab-9', { x: 0, y: 0, width: 1, height: 1 }, true)).not.toThrow()
  })

  it('removes the element on close, and a close during the attach wait answers "The tab closed"', async () => {
    const first = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await first
    layer.adopt('browser-panel-1', 'browser-tab-1')
    const attached = pageOf('browser-panel-1')!
    layer.remove('browser-panel-1')
    expect(layer.size()).toBe(0)
    layer.place('browser-tab-1', { x: 0, y: 0, width: 1, height: 1 }, true)
    // S4: an attached page stays, hidden and unnamed, until its guest is destroyed.
    expect(attached.isConnected).toBe(true)
    expect(attached.parentElement?.dataset).toMatchObject({ shown: 'false', leaving: 'true' })
    expect(document.querySelectorAll('#erf-page-host [data-panel-id], #erf-page-host [data-tab-id]')).toHaveLength(0)
    layer.gone('browser-tab-2')
    expect(attached.isConnected).toBe(true)
    layer.gone('browser-tab-1')
    expect(document.querySelectorAll('webview')).toHaveLength(0)

    const second = layer.mount('browser-panel-2', TICKET)
    const page = pageOf('browser-panel-2')
    layer.remove('browser-panel-2')
    page?.dispatchEvent(new Event('did-attach'))
    await expect(second).resolves.toEqual({ error: 'The tab closed' })
  })

  it('S4: a page whose tab main already reported gone leaves at once', async () => {
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    layer.adopt('browser-panel-1', 'browser-tab-1')
    layer.gone('browser-tab-1')
    layer.remove('browser-panel-1')
    expect(document.querySelectorAll('webview')).toHaveLength(0)
  })

  it('S4: takes an attached page out after LEAVE_TIMEOUT_MS when its guest never goes', async () => {
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    layer.remove('browser-panel-1')
    vi.advanceTimersByTime(LEAVE_TIMEOUT_MS - 1)
    expect(document.querySelectorAll('webview')).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(document.querySelectorAll('webview')).toHaveLength(0)
  })

  it('reports where the shown pages are, for the pointer guard (engine plan A7)', async () => {
    for (const panel of ['browser-panel-1', 'browser-panel-2']) {
      const mounted = layer.mount(panel, TICKET)
      attach(panel)
      await mounted
    }
    layer.adopt('browser-panel-1', 'browser-tab-1')
    layer.adopt('browser-panel-2', 'browser-tab-2')
    expect(layer.shownRects()).toEqual([])
    layer.place('browser-tab-1', { x: 10, y: 20, width: 300, height: 200 }, true)
    layer.place('browser-tab-2', { x: 400, y: 20, width: 300, height: 200 }, false)
    expect(layer.shownRects()).toEqual([{ x: 10, y: 20, width: 300, height: 200 }])
    // Hidden, or shown with no area: not a page anything lies over.
    layer.place('browser-tab-1', { x: 10, y: 20, width: 0, height: 200 }, true)
    layer.place('browser-tab-2', { x: 400, y: 20, width: 300, height: 200 }, true)
    expect(layer.shownRects()).toEqual([{ x: 400, y: 20, width: 300, height: 200 }])
    layer.remove('browser-panel-2')
    expect(layer.shownRects()).toEqual([])
  })

  it('lets clicks through every page while something is dragged', async () => {
    void layer.mount('browser-panel-1', TICKET)
    const host = document.getElementById('erf-page-host')
    document.dispatchEvent(new Event('dragstart'))
    expect(host?.dataset.dragging).toBe('true')
    document.dispatchEvent(new Event('drop'))
    expect(host?.dataset.dragging).toBe('false')
  })
})

describe('pageHostLayer focus claim (engine plan A4)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('claims once each time focus moves from a page to one of Erfana\'s controls, never before a page had focus', async () => {
    const claimFocus = vi.fn()
    const layer = createPageHostLayer(undefined, undefined, claimFocus)
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    const field = document.body.appendChild(document.createElement('input'))
    const other = document.body.appendChild(document.createElement('button'))
    const page = pageOf('browser-panel-1')!
    page.tabIndex = 0
    field.focus()
    expect(claimFocus).not.toHaveBeenCalled()
    page.focus()
    expect(claimFocus).not.toHaveBeenCalled()
    field.focus()
    expect(claimFocus).toHaveBeenCalledOnce()
    other.focus()
    expect(claimFocus).toHaveBeenCalledOnce()
    page.focus()
    other.focus()
    expect(claimFocus).toHaveBeenCalledTimes(2)
  })
})

describe('pageHostLayer focus (engine plan A4)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('focuses a shown tab\'s element only', async () => {
    const layer = createPageHostLayer()
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    expect(layer.focus('browser-tab-1')).toBe(false)
    layer.adopt('browser-panel-1', 'browser-tab-1')
    const page = pageOf('browser-panel-1')!
    page.tabIndex = 0
    layer.place('browser-tab-1', { x: 0, y: 0, width: 10, height: 10 }, false)
    expect(layer.focus('browser-tab-1')).toBe(false)
    expect(document.activeElement).not.toBe(page)
    layer.place('browser-tab-1', { x: 0, y: 0, width: 10, height: 10 }, true)
    expect(layer.focus('browser-tab-1')).toBe(true)
    expect(document.activeElement).toBe(page)
  })
})

describe('pageHostLayer device fit (engine plan A5)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('puts the element at main\'s rect in its clip, keeps it parented, fills the clip again on null, and holds a fit sent before adoption', async () => {
    let apply: ((tabId: string, page: { x: number; y: number; width: number; height: number } | null) => void) | null = null
    const listenFit = vi.fn((a: typeof apply) => (apply = a))
    const layer = createPageHostLayer(undefined, undefined, undefined, listenFit as never)
    const mounted = layer.mount('browser-panel-1', TICKET)
    expect(listenFit).toHaveBeenCalledOnce()
    attach('browser-panel-1')
    await mounted
    const page = pageOf('browser-panel-1')!
    const parent = page.parentElement
    // Sent before the panel adopted its tab: applied at adoption.
    apply!('browser-tab-1', { x: 202, y: 0, width: 195, height: 422 })
    expect(page.dataset.fit).toBeUndefined()
    layer.adopt('browser-panel-1', 'browser-tab-1')
    expect(page.dataset.fit).toBe('true')
    expect([page.style.left, page.style.top, page.style.width, page.style.height]).toEqual(['202px', '0px', '195px', '422px'])
    expect(page.parentElement).toBe(parent)
    apply!('browser-tab-1', null)
    expect(page.dataset.fit).toBeUndefined()
    expect([page.style.left, page.style.top, page.style.width, page.style.height]).toEqual(['', '', '', ''])
    // A second mount does not listen again.
    void layer.mount('browser-panel-2', TICKET)
    expect(listenFit).toHaveBeenCalledOnce()
  })
})
