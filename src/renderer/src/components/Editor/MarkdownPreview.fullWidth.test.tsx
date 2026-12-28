// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The class that lifts the preview's reading width; the width it gives is measured in `e2e/reading-width-font-and-recents.e2e.ts`. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MarkdownPreview } from './MarkdownPreview'
import { ToastProvider } from '../Toast/ToastContext'
import { TEST_IDS } from '../../constants/testids'

const FULL = 'markdown-preview--full-width'

describe('MarkdownPreview full width', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps the reading width unless told otherwise, and changes without a remount', () => {
    const { rerender } = render(<MarkdownPreview content="# Hi" />, { wrapper: ToastProvider })
    const root = screen.getByTestId(TEST_IDS.EDITOR_PREVIEW)
    expect(root).toHaveClass('markdown-preview')
    expect(root).not.toHaveClass(FULL)
    rerender(<MarkdownPreview content="# Hi" fullWidth />)
    expect(screen.getByTestId(TEST_IDS.EDITOR_PREVIEW)).toBe(root)
    expect(root).toHaveClass('markdown-preview', FULL)
  })
  it('keeps the paragraph at the top of the view when the width changes', () => {
    const page = (fullWidth: boolean): JSX.Element => <MarkdownPreview content={'First\n\nSecond'} fullWidth={fullWidth} />
    const { rerender } = render(page(false), { wrapper: ToastProvider })
    const root = screen.getByTestId(TEST_IDS.EDITOR_PREVIEW)
    // jsdom has no layout: the first paragraph is 400px high, 100px at full width
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const first = root.classList.contains(FULL) ? 100 : 400
      if (this.textContent === 'First') return new DOMRect(0, -root.scrollTop, 800, first)
      if (this.textContent === 'Second') return new DOMRect(0, first - root.scrollTop, 800, 900)
      return new DOMRect(0, 0, 800, 500)
    })
    root.scrollTop = 400
    root.dispatchEvent(new Event('scroll'))
    rerender(page(true))
    expect(root.scrollTop).toBe(100)
  })
})
