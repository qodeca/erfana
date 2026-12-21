// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The 500 ms pointer guard of a DOM surface over a `<webview>` page (engine plan A7, G-28): armed only on
 * DOM pages and over a shown page, for presses inside the surface, re-armed when its key changes, never for
 * keys.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import type { BrowserRect } from '../../../shared/ipc/browser-tab-schema'
import { crossesPage, PAGE_POINTER_GUARD_MS, usePagePointerGuard, type PagePointerGuardSources } from './usePagePointerGuard'

const PAGE: BrowserRect = { x: 200, y: 100, width: 800, height: 600 }
const OVER_PAGE = { left: 300, top: 150, width: 200, height: 120, right: 500, bottom: 270, x: 300, y: 150 }
const BESIDE_PAGE = { left: 10, top: 150, width: 150, height: 120, right: 160, bottom: 270, x: 10, y: 150 }

let now = 1_000
const sources = (over: Partial<PagePointerGuardSources> = {}): PagePointerGuardSources => ({
  pagesInDom: () => true,
  pageRects: () => [PAGE],
  now: () => now,
  ...over
})

function Surface({ armKey, guardSources, onPress, onKey }: { armKey: string | null; guardSources: PagePointerGuardSources; onPress: () => void; onKey?: () => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePagePointerGuard(ref, armKey, guardSources)
  return (
    <div ref={ref}>
      <button type="button" onClick={onPress} onMouseDown={onPress} onKeyDown={onKey}>
        Item
      </button>
    </div>
  )
}

function placeSurface(rect: typeof OVER_PAGE): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ ...rect, toJSON: () => rect } as DOMRect)
}

beforeEach(() => {
  now = 1_000
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('usePagePointerGuard (engine plan A7, G-28)', () => {
  it('drops presses inside the surface for 500 ms after it opens over a page, then lets them through', () => {
    placeSurface(OVER_PAGE)
    const onPress = vi.fn()
    const guardSources = sources()
    render(<Surface armKey="open" guardSources={guardSources} onPress={onPress} />)
    const item = screen.getByRole('button', { name: 'Item' })

    fireEvent.mouseDown(item)
    fireEvent.click(item)
    now += PAGE_POINTER_GUARD_MS - 1
    fireEvent.click(item)
    expect(onPress).not.toHaveBeenCalled()

    now += 1
    fireEvent.click(item)
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('cancels the dropped press, so nothing below acts on it either', () => {
    placeSurface(OVER_PAGE)
    render(<Surface armKey="open" guardSources={sources()} onPress={vi.fn()} />)
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    screen.getByRole('button', { name: 'Item' }).dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('never guards keys', () => {
    placeSurface(OVER_PAGE)
    const onKey = vi.fn()
    render(<Surface armKey="open" guardSources={sources()} onPress={vi.fn()} onKey={onKey} />)
    fireEvent.keyDown(screen.getByRole('button', { name: 'Item' }), { key: 'Enter' })
    expect(onKey).toHaveBeenCalledTimes(1)
  })

  it('leaves presses outside the surface alone', () => {
    placeSurface(OVER_PAGE)
    render(<Surface armKey="open" guardSources={sources()} onPress={vi.fn()} />)
    const outside = document.createElement('button')
    const onOutside = vi.fn()
    outside.addEventListener('click', onOutside)
    document.body.appendChild(outside)
    fireEvent.click(outside)
    expect(onOutside).toHaveBeenCalledTimes(1)
    outside.remove()
  })

  it('re-arms when the key changes (a new item set), not on a re-render with the same key', () => {
    placeSurface(OVER_PAGE)
    const onPress = vi.fn()
    const guardSources = sources()
    const { rerender } = render(<Surface armKey="a" guardSources={guardSources} onPress={onPress} />)
    now += PAGE_POINTER_GUARD_MS
    rerender(<Surface armKey="a" guardSources={guardSources} onPress={onPress} />)
    fireEvent.click(screen.getByRole('button', { name: 'Item' }))
    expect(onPress).toHaveBeenCalledTimes(1)

    rerender(<Surface armKey="b" guardSources={guardSources} onPress={onPress} />)
    fireEvent.click(screen.getByRole('button', { name: 'Item' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the native-view engine (the menu layer guards there)', sources({ pagesInDom: () => false }), OVER_PAGE],
    ['a surface beside the page', sources(), BESIDE_PAGE],
    ['no page shown', sources({ pageRects: () => [] }), OVER_PAGE]
  ])('arms nothing on %s', (_name, guardSources, rect) => {
    placeSurface(rect)
    const onPress = vi.fn()
    render(<Surface armKey="open" guardSources={guardSources} onPress={onPress} />)
    fireEvent.click(screen.getByRole('button', { name: 'Item' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('arms nothing while closed (key null)', () => {
    placeSurface(OVER_PAGE)
    const onPress = vi.fn()
    render(<Surface armKey={null} guardSources={sources()} onPress={onPress} />)
    fireEvent.click(screen.getByRole('button', { name: 'Item' }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('stops listening once the surface goes', () => {
    placeSurface(OVER_PAGE)
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = render(<Surface armKey="open" guardSources={sources()} onPress={vi.fn()} />)
    unmount()
    expect(remove.mock.calls.filter(([type]) => type === 'click')).toHaveLength(1)
  })
})

describe('crossesPage', () => {
  it.each([
    ['inside', { left: 300, top: 200, width: 10, height: 10 }, true],
    ['overlapping the left edge by 1 px', { left: 151, top: 200, width: 50, height: 10 }, true],
    ['flush left of the page', { left: 150, top: 200, width: 50, height: 10 }, false],
    ['below the page', { left: 300, top: 700, width: 10, height: 10 }, false]
  ])('%s → %s', (_name, rect, expected) => {
    expect(crossesPage(rect, [PAGE])).toBe(expected)
  })
})
