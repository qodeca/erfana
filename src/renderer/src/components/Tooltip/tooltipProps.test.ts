// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { tooltipFor, tooltipOnly, tooltipProps } from './tooltipProps'

describe('tooltip trigger props (#530)', () => {
  it('tooltipProps describes the control with the text, lines joined', () => {
    expect(tooltipProps('Back (⌘[)\nForward: ⌘]')).toEqual({
      'data-tip': 'Back (⌘[)\nForward: ⌘]',
      'aria-description': 'Back (⌘[) – Forward: ⌘]'
    })
  })

  it('tooltipOnly adds the bubble and nothing a screen reader hears', () => {
    expect(tooltipOnly('Restart terminal')).toEqual({ 'data-tip': 'Restart terminal' })
  })

  describe('tooltipFor – what a native title did', () => {
    it('does not describe a control whose name says the same words', () => {
      expect(tooltipFor('Restart terminal', 'Restart terminal')).toEqual({ 'data-tip': 'Restart terminal' })
    })

    it('ignores case and surrounding spaces when comparing', () => {
      expect(tooltipFor('Inline Code', ' inline code ')).toEqual({ 'data-tip': 'Inline Code' })
    })

    it('describes a control when the tooltip says more than its name', () => {
      expect(tooltipFor('Find (⌘F)', 'Find')).toEqual({ 'data-tip': 'Find (⌘F)', 'aria-description': 'Find (⌘F)' })
    })

    it('describes a control with the reason it cannot act', () => {
      expect(tooltipFor('Select mode is unavailable: read-only', 'Select mode')['aria-description']).toBe(
        'Select mode is unavailable: read-only'
      )
    })

    it('keeps an empty tooltip empty (no bubble is drawn for it)', () => {
      expect(tooltipFor('', 'Back')).toEqual({ 'data-tip': '', 'aria-description': '' })
    })
  })
})
