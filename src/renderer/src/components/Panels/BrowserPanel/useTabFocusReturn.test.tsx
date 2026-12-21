// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Focus returns to a browser tab's page or address bar when its editor tab is shown again (engine plan M4, W3). */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusAtRest, useTabFocusReturn, type UseTabFocusReturnOptions } from './useTabFocusReturn'

/** A panel root with an address field and another toolbar control, and a dock tab header outside it. */
function mountDom(): { root: HTMLDivElement; address: HTMLInputElement; button: HTMLButtonElement; tab: HTMLDivElement; other: HTMLInputElement } {
  const tab = document.createElement('div')
  tab.className = 'dv-tab'
  tab.tabIndex = 0
  const root = document.createElement('div')
  const address = document.createElement('input')
  const button = document.createElement('button')
  root.append(address, button)
  const other = document.createElement('input')
  document.body.append(tab, root, other)
  return { root, address, button, tab, other }
}

let dom: ReturnType<typeof mountDom>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  dom = mountDom()
})

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

function render(initial: Partial<UseTabFocusReturnOptions> = {}): {
  rerender: (next: Partial<UseTabFocusReturnOptions>) => void
  focusPage: ReturnType<typeof vi.fn>
} {
  const focusPage = vi.fn()
  const base = { active: true, tabId: 'browser-tab-1', pageFocused: false, rootRef: { current: dom.root }, addressRef: { current: dom.address }, focusPage }
  const hook = renderHook((props: UseTabFocusReturnOptions) => useTabFocusReturn(props), { initialProps: { ...base, ...initial } })
  let current = { ...base, ...initial }
  return {
    rerender: next => {
      current = { ...current, ...next }
      hook.rerender(current)
    },
    focusPage
  }
}

/** Another editor tab is clicked (focus goes to its header, this tab goes inactive), then this one again. */
function switchAwayAndBack(rerender: (next: Partial<UseTabFocusReturnOptions>) => void, landOn: HTMLElement = dom.tab): void {
  act(() => {
    dom.tab.focus()
    rerender({ active: false, pageFocused: false })
  })
  act(() => {
    landOn.focus()
    rerender({ active: true })
  })
  act(() => vi.advanceTimersToNextFrame())
}

describe('useTabFocusReturn', () => {
  it('returns focus to the address bar, keeping its selection', () => {
    const { rerender, focusPage } = render()
    dom.address.value = 'http://127.0.0.1/page'
    act(() => dom.address.focus())
    dom.address.setSelectionRange(3, 5)
    switchAwayAndBack(rerender)
    expect(document.activeElement).toBe(dom.address)
    expect([dom.address.selectionStart, dom.address.selectionEnd]).toEqual([3, 5])
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('returns focus to the page when the page had it', () => {
    const { rerender, focusPage } = render()
    rerender({ pageFocused: true })
    switchAwayAndBack(rerender)
    expect(focusPage).toHaveBeenCalledTimes(1)
  })

  it('<webview> engine: a focus on this tab\'s page element is the page, while main\'s report stays "focused" (W3)', () => {
    const host = document.createElement('div')
    const clipA = document.createElement('div')
    clipA.dataset.tabId = 'browser-tab-1'
    // eslint-disable-next-line no-restricted-syntax -- a test stand-in for the A3 page host's <webview> (jsdom loads nothing)
    const pageA = document.createElement('webview')
    pageA.tabIndex = 0
    clipA.append(pageA)
    const clipB = document.createElement('div')
    clipB.dataset.tabId = 'browser-tab-2'
    // eslint-disable-next-line no-restricted-syntax -- a test stand-in for the A3 page host's <webview> (jsdom loads nothing)
    const pageB = document.createElement('webview')
    pageB.tabIndex = 0
    clipB.append(pageB)
    host.append(clipA, clipB)
    document.body.append(host)
    const { rerender, focusPage } = render({ pageFocused: true })
    act(() => dom.address.focus())
    act(() => pageA.focus())
    switchAwayAndBack(rerender)
    // switchAwayAndBack reports the page unfocused while away; here main kept it "focused" all along.
    expect(focusPage).toHaveBeenCalledTimes(1)

    // Another tab's page element is not this tab's page.
    act(() => dom.address.focus())
    act(() => pageB.focus())
    switchAwayAndBack(rerender)
    expect(document.activeElement).toBe(dom.address)
    expect(focusPage).toHaveBeenCalledTimes(1)
  })

  it('takes the latest place: the page after the address bar', () => {
    const { rerender, focusPage } = render()
    act(() => dom.address.focus())
    rerender({ pageFocused: true })
    switchAwayAndBack(rerender)
    expect(focusPage).toHaveBeenCalledTimes(1)
    expect(document.activeElement).not.toBe(dom.address)
  })

  it('restores nothing when another control of the tab had focus last', () => {
    const { rerender, focusPage } = render()
    act(() => dom.address.focus())
    act(() => dom.button.focus())
    switchAwayAndBack(rerender)
    expect(focusPage).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dom.tab)
  })

  it('restores nothing when the tab never had focus', () => {
    const { rerender, focusPage } = render()
    switchAwayAndBack(rerender)
    expect(focusPage).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dom.tab)
  })

  it('leaves focus the user put elsewhere on the way back', () => {
    const { rerender, focusPage } = render()
    act(() => dom.address.focus())
    switchAwayAndBack(rerender, dom.other)
    expect(document.activeElement).toBe(dom.other)
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('does nothing while the tab stays active', () => {
    const { rerender, focusPage } = render()
    rerender({ pageFocused: true })
    act(() => dom.tab.focus())
    rerender({ pageFocused: false })
    act(() => vi.advanceTimersToNextFrame())
    expect(focusPage).not.toHaveBeenCalled()
  })

  it('drops a pending return when the tab goes inactive again before the frame', () => {
    const { rerender, focusPage } = render()
    rerender({ pageFocused: true })
    act(() => rerender({ active: false, pageFocused: false }))
    act(() => rerender({ active: true }))
    act(() => rerender({ active: false }))
    act(() => vi.advanceTimersToNextFrame())
    expect(focusPage).not.toHaveBeenCalled()
  })
})

describe('focusAtRest', () => {
  it('is true for no element, the body and a dock tab header; false for a field', () => {
    expect(focusAtRest(null)).toBe(true)
    expect(focusAtRest(document.body)).toBe(true)
    expect(focusAtRest(dom.tab)).toBe(true)
    expect(focusAtRest(dom.other)).toBe(false)
  })
})
