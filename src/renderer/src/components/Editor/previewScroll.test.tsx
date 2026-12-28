// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handOverTabView } from '../../services/tabViewHandover'
import { requestHeadingJump } from './headingJumps'
import { usePreviewScroll } from './previewScroll'

function Preview({ visible, filePath = '/p/guide.md' }: { visible: boolean; filePath?: string }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePreviewScroll(filePath, ref, visible, false)
  return (
    <div ref={ref} data-testid="preview">
      <h2 id="part">Part</h2>
    </div>
  )
}

const preview = (): HTMLElement => screen.getByTestId('preview')
const scrollTo = (top: number, left = 0): void => {
  preview().scrollTop = top
  preview().scrollLeft = left
  preview().dispatchEvent(new Event('scroll'))
}
/** What the dock does to a hidden tab: out of the page and back in, at the top. */
const dockHidesAndShows = (show: (visible: boolean) => void, whileHidden = (): void => {}): void => {
  show(false)
  preview().scrollTop = 0
  preview().scrollLeft = 0
  preview().dispatchEvent(new Event('scroll'))
  whileHidden()
  show(true)
}

// jsdom has none, so a test that needs it adds its own
const scrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')

describe('usePreviewScroll', () => {
  afterEach(() => {
    if (scrollIntoView) Object.defineProperty(Element.prototype, 'scrollIntoView', scrollIntoView)
    else Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })

  it('puts the reader back where they were when the tab is shown again, every time', () => {
    const { rerender } = render(<Preview visible />)
    const show = (visible: boolean): void => rerender(<Preview visible={visible} />)
    scrollTo(640, 12)
    dockHidesAndShows(show)
    expect(preview()).toMatchObject({ scrollTop: 640, scrollLeft: 12 })
    dockHidesAndShows(show)
    expect(preview().scrollTop).toBe(640)
    scrollTo(100)
    dockHidesAndShows(show)
    expect(preview().scrollTop).toBe(100)
  })

  it('the page of a renamed file opens where the reader was under the old name', () => {
    // jsdom draws nothing: this page is long enough to scroll
    const height = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(5000)
    const old = render(<Preview visible />)
    scrollTo(640)
    handOverTabView('markdown', '/p/guide.md', '/p/manual.md')
    old.unmount()
    render(<Preview visible filePath="/p/manual.md" />)
    expect(preview().scrollTop).toBe(640)
    height.mockRestore()
  })

  it('leaves a tab that was never scrolled at the top', () => {
    const { rerender } = render(<Preview visible={false} />)
    rerender(<Preview visible />)
    expect(preview().scrollTop).toBe(0)
  })

  it('a jump to a heading asked for while the tab is hidden wins over the old place', () => {
    const jump = vi.fn()
    Element.prototype.scrollIntoView = jump
    const { rerender } = render(<Preview visible />)
    scrollTo(640)
    dockHidesAndShows(
      (visible) => rerender(<Preview visible={visible} />),
      () => requestHeadingJump('/p/guide.md', 'part')
    )
    expect(jump).toHaveBeenCalledOnce()
    expect(preview().scrollTop).toBe(0)
  })

  it('a link to a heading that does not exist leaves the reader where they were', () => {
    const { rerender } = render(<Preview visible />)
    scrollTo(640)
    dockHidesAndShows(
      (visible) => rerender(<Preview visible={visible} />),
      () => requestHeadingJump('/p/guide.md', 'missing')
    )
    expect(preview().scrollTop).toBe(640)
  })
})

/**
 * A page with a layout, which jsdom does not have: `[id, height at reading width,
 * height at full width]`, one block under the other. The list holds two items.
 * `space` is the margin between two blocks: no element is there.
 */
const PAGE: ReadonlyArray<readonly [string, number, number]> = [
  ['intro', 400, 100],
  ['long', 600, 300],
  ['item-1', 200, 50],
  ['item-2', 200, 100],
  ['end', 2000, 1000],
  ['closed', 100, 100],
  ['space', 60, 60],
  ['after', 500, 250]
]
const VIEW_TOP = 40

function Page({ visible = true, fullWidth = false, dropped = false }: { visible?: boolean; fullWidth?: boolean; dropped?: boolean }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePreviewScroll('/p/guide.md', ref, visible, fullWidth)
  return (
    <div ref={ref} data-testid="preview" data-wide={fullWidth}>
      <div className="markdown-preview-content">
        <p id="intro" />
        {dropped ? <h2 id="other" /> : <p id="long" />}
        <ul>
          <li id="item-1" />
          <li id="item-2" />
        </ul>
        <p id="end" />
        {/* No summary of its own, so its first child is content that a closed section does not lay out */}
        <details id="closed">
          <p id="unseen" />
        </details>
        <p id="after" />
      </div>
    </div>
  )
}

/** Where a block starts and ends on the page, at the width the preview has now. */
function span(id: string): { start: number; end: number } {
  const height = preview().dataset.wide === 'true' ? 2 : 1
  const at = PAGE.findIndex(([name]) => name === id)
  const start = PAGE.slice(0, at).reduce((sum, block) => sum + block[height], 0)
  return { start, end: start + PAGE[at][height] }
}

function pageRect(this: Element): DOMRect {
  if (this === preview()) return new DOMRect(0, VIEW_TOP, 800, 500)
  const ids = this.tagName === 'UL' ? ['item-1', 'item-2'] : [this.id]
  if (!PAGE.some(([name]) => name === ids[0])) return new DOMRect()
  const { start } = span(ids[0])
  return new DOMRect(0, VIEW_TOP + start - preview().scrollTop, 800, span(ids[ids.length - 1]).end - start)
}

describe('usePreviewScroll when the width changes', () => {
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(pageRect)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    ['a block that starts at the top', 400, 100],
    ['the same part of a block the reader is in the middle of', 700, 250],
    ['the item of a list, not the list', 1200, 450],
    ['the block after a list', 1400, 550],
    ['a closed section, not the content it hides', 3450, 1600],
    ['the distance to the next block when the view starts between two', 3530, 1680]
  ])('keeps %s, there and back', (_name, reading, full) => {
    const { rerender } = render(<Page />)
    scrollTo(reading)
    rerender(<Page fullWidth />)
    expect(preview().scrollTop).toBe(full)
    // No scroll event in between: the place is taken again by the change itself
    rerender(<Page />)
    expect(preview().scrollTop).toBe(reading)
  })

  it('stays at the very top', () => {
    const { rerender } = render(<Page />)
    rerender(<Page fullWidth />)
    expect(preview().scrollTop).toBe(0)
    scrollTo(300)
    scrollTo(0)
    rerender(<Page />)
    expect(preview().scrollTop).toBe(0)
  })

  it('keeps the block when the default changes in Settings while the tab is hidden', () => {
    const { rerender } = render(<Page />)
    scrollTo(1200)
    dockHidesAndShows((visible) => rerender(<Page visible={visible} fullWidth />))
    expect(preview().scrollTop).toBe(450)
  })

  it('does not jump when the block is gone from the page', () => {
    const { rerender } = render(<Page />)
    scrollTo(700)
    rerender(<Page dropped />)
    rerender(<Page dropped fullWidth />)
    expect(preview().scrollTop).toBe(700)
  })
})
