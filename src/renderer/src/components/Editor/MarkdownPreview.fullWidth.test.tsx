// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The class that lifts the preview's reading width; the CSS itself is checked by hand (PV-S14). */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MarkdownPreview } from './MarkdownPreview'
import { ToastProvider } from '../Toast/ToastContext'
import { TEST_IDS } from '../../constants/testids'

const FULL = 'markdown-preview--full-width'

describe('MarkdownPreview full width', () => {
  it('keeps the reading width unless told otherwise, and changes without a remount', () => {
    const { rerender } = render(<MarkdownPreview content="# Hi" />, { wrapper: ToastProvider })
    const root = screen.getByTestId(TEST_IDS.EDITOR_PREVIEW)
    expect(root).toHaveClass('markdown-preview')
    expect(root).not.toHaveClass(FULL)
    rerender(<MarkdownPreview content="# Hi" fullWidth />)
    expect(screen.getByTestId(TEST_IDS.EDITOR_PREVIEW)).toBe(root)
    expect(root).toHaveClass('markdown-preview', FULL)
  })
})
