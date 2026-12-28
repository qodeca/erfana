// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A tab whose file gets a new path keeps its cursor and its scroll place (DT-041). */
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HANDOVER_TTL_MS, handOverTabView, takeTabView } from '../services/tabViewHandover'
import { PAGE_GROWTH_WAIT_MS, useEditorViewHandover, useScrollHandover } from './useTabViewHandover'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('useEditorViewHandover', () => {
  const VIEW = { cursorState: [], viewState: {}, contributionsState: {} } as never
  const editor = (view: unknown) => ({ saveViewState: vi.fn(() => view as never), restoreViewState: vi.fn() })

  /** The old content is mounted for `/a.md`; the file is moved to `/b.md`. */
  function moveOpenFile(): void {
    const old = renderHook(() => useEditorViewHandover('/a.md', () => editor(VIEW)))
    handOverTabView('editor', '/a.md', '/b.md')
    old.unmount()
  }

  it('gives the editor of the new path the view of the old one, once', () => {
    moveOpenFile()
    const { result } = renderHook(() => useEditorViewHandover('/b.md', () => null))

    const first = editor(null)
    result.current(first)
    expect(first.restoreViewState).toHaveBeenCalledExactlyOnceWith(VIEW)

    const later = editor(null)
    result.current(later)
    expect(later.restoreViewState).not.toHaveBeenCalled()
  })

  it('keeps the view through a second move before the first editor was up', () => {
    moveOpenFile()
    const between = renderHook(() => useEditorViewHandover('/b.md', () => null))
    handOverTabView('editor', '/b.md', '/c.md')
    between.unmount()

    expect(takeTabView('editor', '/c.md')).toBe(VIEW)
  })

  it('gives an old view to nobody who opens the file later', () => {
    moveOpenFile()
    vi.advanceTimersByTime(HANDOVER_TTL_MS + 1)
    expect(takeTabView('editor', '/b.md')).toBeNull()
  })

  it('does not fail the move when the view cannot be read', () => {
    renderHook(() => useEditorViewHandover('/a.md', () => ({ ...editor(null), saveViewState: () => { throw new Error('disposed') } })))
    expect(() => handOverTabView('editor', '/a.md', '/b.md')).not.toThrow()
    expect(takeTabView('editor', '/b.md')).toBeNull()
  })
})

describe('useScrollHandover', () => {
  /** A page of `height` px in a view of 100 px; jsdom has no layout of its own. */
  function page(height: number) {
    const element = document.body.appendChild(document.createElement('div'))
    let length = height
    Object.defineProperty(element, 'scrollHeight', { get: () => length })
    Object.defineProperty(element, 'clientHeight', { get: () => 100 })
    return {
      element,
      grow: (to: number) => act(async () => { length = to; element.appendChild(document.createElement('p')); await Promise.resolve() })
    }
  }
  const scrollTo = (element: HTMLElement, top: number): void => {
    element.scrollTop = top
    element.dispatchEvent(new Event('scroll'))
  }
  const mount = (path: string, element: HTMLElement, isVisible = true) =>
    renderHook((visible: boolean) => useScrollHandover(path, { current: element }, visible), { initialProps: isVisible })

  /** Scrolled to 400 in `/a.md`, then moved to `/b.md`. */
  function moveScrolledPage(): void {
    const old = page(1000)
    const view = mount('/a.md', old.element)
    scrollTo(old.element, 400)
    handOverTabView('markdown', '/a.md', '/b.md')
    view.unmount()
  }

  it('goes to the old place once the new page is long enough', async () => {
    moveScrolledPage()
    const next = page(0)
    mount('/b.md', next.element)
    expect(next.element.scrollTop).toBe(0)

    await next.grow(300)
    expect(next.element.scrollTop).toBe(0)
    await next.grow(1000)
    expect(next.element.scrollTop).toBe(400)
  })

  it('lets a scroll of the user win', async () => {
    moveScrolledPage()
    const next = page(200)
    mount('/b.md', next.element)
    scrollTo(next.element, 50)
    await next.grow(1000)
    expect(next.element.scrollTop).toBe(50)
  })

  it('waits for a tab in the background to be shown', () => {
    moveScrolledPage()
    const next = page(1000)
    const view = mount('/b.md', next.element, false)
    expect(next.element.scrollTop).toBe(0)
    view.rerender(true)
    expect(next.element.scrollTop).toBe(400)
  })

  it('gives up on a page that stays short', async () => {
    moveScrolledPage()
    const next = page(200)
    mount('/b.md', next.element)
    await act(() => vi.advanceTimersByTimeAsync(PAGE_GROWTH_WAIT_MS))
    await next.grow(1000)
    expect(next.element.scrollTop).toBe(0)
  })
})
