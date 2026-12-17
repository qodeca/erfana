// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { PICK_SURFACE_REASON, WIDTH_ONLY_REASON, presetText, widthButtonName, widthTooltip } from './widthPreset.logic'

describe('width button words (#530 slice 10 – the status bar’s width values moved here)', () => {
  it('words a preset with its width, and Full width alone', () => {
    expect(presetText('tabletLandscape')).toBe('Tablet landscape, 1024px')
    expect(presetText('phone')).toBe('Phone width, 390px')
    expect(presetText('full')).toBe('Full width')
  })

  it('names the button with the preset, the scale, then ", width only"', () => {
    expect(widthButtonName('phoneLandscape', 72, undefined)).toBe('Page width: Phone landscape, 844px, 72%')
    expect(widthButtonName('phoneLandscape', 72, 'widthOnly')).toBe('Page width: Phone landscape, 844px, 72%, width only')
    expect(widthButtonName('full', null, undefined)).toBe('Page width: Full width')
  })

  it('words the tooltip as the design does: "· scaled to N%" and "· Width only" on the first line', () => {
    expect(widthTooltip('full', null, undefined, false)).toBe('Page width: Full width')
    expect(widthTooltip('phone', 72, undefined, false)).toBe('Page width: Phone width, 390px · scaled to 72%')
    expect(widthTooltip('phone', 72, 'widthOnly', false)).toBe(`Page width: Phone width, 390px · scaled to 72% · Width only\n${WIDTH_ONLY_REASON}`)
    expect(widthTooltip('tablet', null, 'widthOnly', false)).toBe(`Page width: Tablet width, 768px · Width only\n${WIDTH_ONLY_REASON}`)
  })

  it('adds why the button does nothing while a pick menu or dialog is open, last', () => {
    expect(widthTooltip('tablet', null, undefined, true)).toBe(`Page width: Tablet width, 768px\n${PICK_SURFACE_REASON}`)
    expect(widthTooltip('tablet', 50, 'widthOnly', true).split('\n')).toEqual([
      'Page width: Tablet width, 768px · scaled to 50% · Width only',
      WIDTH_ONLY_REASON,
      PICK_SURFACE_REASON
    ])
  })
})
