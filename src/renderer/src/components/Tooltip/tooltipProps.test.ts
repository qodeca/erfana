// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { tooltipProps } from './tooltipProps'

describe('tooltip trigger props (#530)', () => {
  it('tooltipProps carries the text, lines and all, in data-tip only', () => {
    expect(tooltipProps('Back (⌘[)\nForward: ⌘]')).toEqual({ 'data-tip': 'Back (⌘[)\nForward: ⌘]' })
  })

  it('keeps an empty tooltip empty (no bubble is drawn for it)', () => {
    expect(tooltipProps('')).toEqual({ 'data-tip': '' })
  })
})
