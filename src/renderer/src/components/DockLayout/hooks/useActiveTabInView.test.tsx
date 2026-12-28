// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link useActiveTabInView}: the active tab stays whole in the strip (DT-030),
 * and a user who scrolls it away keeps the place they scrolled to.
 *
 * jsdom has no layout, so the strip here is 200 px wide and answers for its
 * tabs from their widths and its own scroll.
 */
import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useActiveTabInView } from './useActiveTabInView'

const ROOM = 200

/** The elements each live observer watches, with its callback. The shared mock forgets an observer at `disconnect`. */
const observers = new Map<object, { heard: () => void; watched: Set<Element> }>()
class FakeResizeObserver {
  constructor(heard: () => void) {
    observers.set(this, { heard, watched: new Set() })
  }
  observe(target: Element): void {
    observers.get(this)?.watched.add(target)
  }
  disconnect(): void {
    observers.get(this)?.watched.clear()
  }
}
const watched = (): Element[] => [...observers.values()].flatMap((observer) => [...observer.watched])

/** Dockview's strip: its tabs with `widths`, the one at `active` active. */
function Area({ widths, active }: { widths: number[]; active: number }): JSX.Element {
  const areaRef = useRef<HTMLDivElement>(null)
  useActiveTabInView(areaRef)
  return (
    <div ref={areaRef}>
      <div data-testid="scroller">
        <div className="dv-tabs-container" data-testid="strip">
          {widths.map((width, index) => (
            <div key={index} className={`dv-tab ${index === active ? 'dv-active-tab' : 'dv-inactive-tab'}`} data-width={width} />
          ))}
        </div>
        <div className="dv-scrollbar-horizontal" data-testid="scrollbar" />
      </div>
    </div>
  )
}

const widthOf = (element: Element): number => Number((element as HTMLElement).dataset.width)

describe('useActiveTabInView', () => {
  beforeEach(() => {
    observers.clear()
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const strip = this.parentElement
      if (!strip?.classList.contains('dv-tabs-container')) return new DOMRect(0, 0, ROOM, 40)
      const before = Array.from(strip.children).slice(0, Array.from(strip.children).indexOf(this))
      return new DOMRect(before.reduce((sum, tab) => sum + widthOf(tab), 0) - strip.scrollLeft, 0, widthOf(this), 40)
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  /** Opens the strip, and lets the hook hear of what the test changes. */
  async function open(widths: number[], active: number) {
    const view = render(<Area widths={widths} active={active} />)
    const strip = view.getByTestId('strip')
    // The observers answer in a microtask, as in a browser
    const settle = (): Promise<void> => act(async () => {})
    return {
      strip,
      show: async (next: { widths: number[]; active: number }) => {
        view.rerender(<Area {...next} />)
        await settle()
      },
      /** The strip or one of its tabs gets another size. */
      resize: async () => {
        for (const { heard, watched } of observers.values()) if (watched.size > 0) act(heard)
        await settle()
      },
      scrollBy: (left: number, how: 'wheel' | 'scrollbar') => {
        const target = view.getByTestId(how === 'wheel' ? 'strip' : 'scrollbar')
        if (how === 'scrollbar') target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        strip.scrollLeft = left
        if (how === 'wheel') target.dispatchEvent(new Event('wheel', { bubbles: true }))
        else document.dispatchEvent(new Event('pointerup'))
      },
      unmount: view.unmount
    }
  }

  it('scrolls to a tab that becomes active past the right edge, and back to one past the left edge', async () => {
    const tabs = await open([100, 100, 100, 100], 0)
    await tabs.show({ widths: [100, 100, 100, 100], active: 3 })
    expect(tabs.strip.scrollLeft).toBe(200)
    await tabs.show({ widths: [100, 100, 100, 100], active: 0 })
    expect(tabs.strip.scrollLeft).toBe(0)
  })

  it('stays where it is when the tab that becomes active is whole in view', async () => {
    const tabs = await open([100, 100, 100], 0)
    await tabs.show({ widths: [100, 100, 100], active: 1 })
    expect(tabs.strip.scrollLeft).toBe(0)
  })

  it('follows the active tab when a tab before it gets wider', async () => {
    const tabs = await open([100, 100, 100], 1)
    expect(tabs.strip.scrollLeft).toBe(0)
    // A warning badge on the first tab
    await tabs.show({ widths: [140, 100, 100], active: 1 })
    await tabs.resize()
    expect(tabs.strip.scrollLeft).toBe(40)
  })

  it('shows the start of an active tab that is wider than the strip', async () => {
    const tabs = await open([100, 300], 0)
    await tabs.show({ widths: [100, 300], active: 1 })
    expect(tabs.strip.scrollLeft).toBe(100)
  })

  it.each(['wheel', 'scrollbar'] as const)('leaves the strip where the user scrolled it by the %s, until a tab is activated', async (how) => {
    const tabs = await open([100, 100, 100, 100], 0)
    tabs.scrollBy(150, how)
    await tabs.resize()
    expect(tabs.strip.scrollLeft).toBe(150)

    await tabs.show({ widths: [100, 100, 100, 100], active: 1 })
    expect(tabs.strip.scrollLeft).toBe(100)
    // And it follows again
    await tabs.show({ widths: [180, 100, 100, 100], active: 1 })
    await tabs.resize()
    expect(tabs.strip.scrollLeft).toBe(100)
    await tabs.show({ widths: [250, 100, 100, 100], active: 1 })
    await tabs.resize()
    expect(tabs.strip.scrollLeft).toBe(150)
  })

  it('keeps following after a scroll that left the active tab in view', async () => {
    const tabs = await open([100, 100, 100], 1)
    tabs.scrollBy(50, 'wheel')
    await tabs.show({ widths: [200, 100, 100], active: 1 })
    await tabs.resize()
    expect(tabs.strip.scrollLeft).toBe(100)
  })

  describe("dockview's count of the hidden tabs", () => {
    /** Counts the times dockview is made to count, in a strip whose tabs take `scrollWidth`. */
    async function counted(scrollWidth: number, hasButton = false) {
      const tabs = await open([100, 100, 100], 0)
      Object.defineProperties(tabs.strip, { scrollWidth: { value: scrollWidth }, clientWidth: { value: ROOM } })
      if (hasButton) tabs.strip.parentElement!.append(Object.assign(document.createElement('div'), { className: 'dv-tabs-overflow-dropdown-root' }))
      const count = vi.fn()
      tabs.strip.addEventListener('scroll', count)
      await tabs.resize()
      return { tabs, count }
    }

    it('is asked for again, once, when a tab gets another size', async () => {
      const { count } = await counted(300)
      expect(count).toHaveBeenCalledTimes(1)
    })

    it('is asked for also while the user has scrolled the active tab away', async () => {
      const { tabs, count } = await counted(300)
      tabs.scrollBy(150, 'wheel')
      count.mockClear()
      await tabs.resize()
      expect(count).toHaveBeenCalledTimes(1)
      expect(tabs.strip.scrollLeft).toBe(150)
    })

    it('is asked for when all tabs fit again and the button is still there', async () => {
      expect((await counted(ROOM, true)).count).toHaveBeenCalledTimes(1)
    })

    it('is left alone when all tabs fit: a button for a rounding error would come and go for ever', async () => {
      expect((await counted(ROOM)).count).not.toHaveBeenCalled()
    })
  })

  it('watches a tab that was opened later', async () => {
    const tabs = await open([100], 0)
    await tabs.show({ widths: [100, 100], active: 1 })
    expect(watched()).toEqual([tabs.strip, ...tabs.strip.children])
  })

  it('stops with the area', async () => {
    const tabs = await open([100, 100, 100], 0)
    expect(watched()).toHaveLength(4)
    tabs.unmount()
    expect(watched()).toEqual([])
  })
})
