// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi, type Mock, type MockInstance } from 'vitest'
import { ATTACH_TIMEOUT_MS, FOCUS_BLINK_MS, LEAVE_TIMEOUT_MS, WEBVIEW_SRC_PREFIX, createPageHostLayer, type PageHostLayer } from './pageHostLayer'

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

describe('pageHostLayer focus reports', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('reports each change of the page element that holds the window\'s focus, once, and focuses the element main names', async () => {
    const report = vi.fn<(tabId: string, focused: boolean) => void>()
    let ask: (tabId: string) => void = () => undefined
    const layer = createPageHostLayer(undefined, undefined, undefined, undefined, { report, listen: (focus) => (ask = focus) })
    for (const n of [1, 2]) {
      const mounted = layer.mount(`browser-panel-${n}`, TICKET)
      attach(`browser-panel-${n}`)
      await mounted
      layer.adopt(`browser-panel-${n}`, `browser-tab-${n}`)
      layer.place(`browser-tab-${n}`, { x: 0, y: 0, width: 10, height: 10 }, true)
      pageOf(`browser-panel-${n}`)!.tabIndex = 0
    }
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    expect(report).not.toHaveBeenCalled()
    ask('browser-tab-1')
    expect(document.activeElement).toBe(pageOf('browser-panel-1'))
    expect(report.mock.calls).toEqual([['browser-tab-1', true]])
    pageOf('browser-panel-2')!.focus()
    expect(report.mock.calls.slice(1)).toEqual([['browser-tab-1', false], ['browser-tab-2', true]])
    field.focus()
    expect(report.mock.calls.slice(3)).toEqual([['browser-tab-2', false]])
  })

  it('names the page of a press the engine gave to the window; a press on a control of Erfana names none (#721)', async () => {
    const pressed = vi.fn<(tabId: string) => void>()
    let real = true
    const layer = createPageHostLayer(undefined, undefined, undefined, undefined, { report: vi.fn(), listen: vi.fn(), pressed }, undefined, () => real)
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    const page = pageOf('browser-panel-1')!
    page.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(pressed).not.toHaveBeenCalled()
    layer.adopt('browser-panel-1', 'browser-tab-1')
    document.body.appendChild(document.createElement('button')).dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(pressed).not.toHaveBeenCalled()
    page.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(pressed.mock.calls).toEqual([['browser-tab-1']])
    real = false
    page.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(pressed).toHaveBeenCalledTimes(1)
  })

  it('takes no press that a script made: it would release the key guard (#721)', async () => {
    const pressed = vi.fn<(tabId: string) => void>()
    const layer = createPageHostLayer(undefined, undefined, undefined, undefined, { report: vi.fn(), listen: vi.fn(), pressed })
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    layer.adopt('browser-panel-1', 'browser-tab-1')
    pageOf('browser-panel-1')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(pressed).not.toHaveBeenCalled()
  })

  describe('when the window loses its focus with the page element still the active one', () => {
    let report: Mock<(tabId: string, focused: boolean) => void>
    let hasFocus: MockInstance<() => boolean>
    const windowFocus = (on: boolean): void => {
      hasFocus.mockReturnValue(on)
      window.dispatchEvent(new Event(on ? 'focus' : 'blur'))
    }
    beforeEach(async () => {
      // Its own per test: the layers of the tests before still listen on this document.
      report = vi.fn()
      const layer = createPageHostLayer(undefined, undefined, undefined, undefined, { report, listen: () => undefined })
      const mounted = layer.mount('browser-panel-1', TICKET)
      attach('browser-panel-1')
      await mounted
      layer.adopt('browser-panel-1', 'browser-tab-1')
      pageOf('browser-panel-1')!.tabIndex = 0
      hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      pageOf('browser-panel-1')!.focus()
      expect(report.mock.calls).toEqual([['browser-tab-1', true]])
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    // The engine does this each time focus moves into a page (measured, Electron 46). Reported, it read as the user
    // coming back from another app, and the next click on the page only gave focus instead of selecting.
    it('says nothing when the window has it back at once', () => {
      windowFocus(false)
      windowFocus(true)
      vi.runAllTimers()
      expect(report).toHaveBeenCalledTimes(1)
    })

    it('reports the loss when the window stays without it, and the return', () => {
      windowFocus(false)
      expect(report).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(FOCUS_BLINK_MS)
      expect(report.mock.calls.slice(1)).toEqual([['browser-tab-1', false]])
      windowFocus(true)
      expect(report.mock.calls.slice(2)).toEqual([['browser-tab-1', true]])
    })

    it('reports a move to one of Erfana\'s controls at once, also while it waits', () => {
      windowFocus(false)
      hasFocus.mockReturnValue(true)
      document.body.appendChild(document.createElement('input')).focus()
      expect(report.mock.calls.slice(1)).toEqual([['browser-tab-1', false]])
      vi.runAllTimers()
      expect(report).toHaveBeenCalledTimes(2)
    })
  })

  it('reports a page that had focus before its panel adopted the tab, and nothing more for a removed one', async () => {
    const report = vi.fn<(tabId: string, focused: boolean) => void>()
    const layer = createPageHostLayer(undefined, undefined, undefined, undefined, { report, listen: () => undefined })
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    const page = pageOf('browser-panel-1')!
    page.tabIndex = 0
    page.focus()
    expect(report).not.toHaveBeenCalled()
    layer.adopt('browser-panel-1', 'browser-tab-1')
    expect(report.mock.calls).toEqual([['browser-tab-1', true]])
    layer.remove('browser-panel-1')
    document.body.appendChild(document.createElement('input')).focus()
    expect(report).toHaveBeenCalledTimes(1)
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

// Regression: on Linux a click on the row above a page that waits in `confirm` went to the page and was lost
describe('a frozen page that moves', () => {
  const at = (y: number): { x: number; y: number; width: number; height: number } => ({ x: 0, y, width: 300, height: 200 })
  const open = async (keepsOldPlace: boolean): Promise<{ layer: PageHostLayer; clip: HTMLElement }> => {
    const layer = createPageHostLayer(undefined, undefined, undefined, undefined, undefined, () => keepsOldPlace)
    const mounted = layer.mount('browser-panel-1', TICKET)
    attach('browser-panel-1')
    await mounted
    layer.adopt('browser-panel-1', 'browser-tab-1')
    layer.place('browser-tab-1', at(20), true)
    return { layer, clip: clipOf('browser-panel-1')! }
  }
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('leaves the picture for two frames, and only when it moved', async () => {
    const { layer, clip } = await open(true)
    layer.freeze('browser-tab-1', true)
    layer.place('browser-tab-1', at(20), true)
    expect(clip.dataset.redraw).toBeUndefined()
    layer.place('browser-tab-1', at(90), true)
    expect(clip.dataset.redraw).toBe('true')
    vi.advanceTimersToNextFrame()
    expect(clip.dataset.redraw).toBe('true')
    vi.advanceTimersToNextFrame()
    expect(clip.dataset.redraw).toBeUndefined()
  })

  it('stays in the picture when it is not frozen, no longer frozen, or the engine needs no help', async () => {
    const { layer, clip } = await open(true)
    layer.place('browser-tab-1', at(50), true)
    expect(clip.dataset.redraw).toBeUndefined()
    layer.freeze('browser-tab-1', true)
    layer.freeze('browser-tab-1', false)
    layer.place('browser-tab-1', at(90), true)
    expect(clip.dataset.redraw).toBeUndefined()
    document.body.innerHTML = ''
    const other = await open(false)
    other.layer.freeze('browser-tab-1', true)
    other.layer.place('browser-tab-1', at(90), true)
    expect(other.clip.dataset.redraw).toBeUndefined()
  })

  it('gets the focus back when the two frames took it, and leaves it where the user put it', async () => {
    const { layer, clip } = await open(true)
    const page = pageOf('browser-panel-1')!
    page.tabIndex = 0
    layer.freeze('browser-tab-1', true)
    page.focus()
    layer.place('browser-tab-1', at(90), true)
    page.blur()
    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(document.activeElement).toBe(page)
    const field = document.body.appendChild(document.createElement('input'))
    layer.place('browser-tab-1', at(20), true)
    field.focus()
    vi.advanceTimersToNextFrame()
    vi.advanceTimersToNextFrame()
    expect(document.activeElement).toBe(field)
    expect(clip.dataset.redraw).toBeUndefined()
  })
})
