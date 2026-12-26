// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestHeadingJump } from './headingJumps'
import { usePreviewScroll } from './previewScroll'

function Preview({ visible }: { visible: boolean }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePreviewScroll('/p/guide.md', ref, visible)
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
