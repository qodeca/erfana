// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { LANDSCAPE_ICON_CLASS, WidthPresetIcon, isLandscapePreset } from './WidthPresetIcon'

afterEach(cleanup)

describe('WidthPresetIcon', () => {
  it.each([
    ['full', 'lucide-monitor', false],
    ['phone', 'lucide-smartphone', false],
    ['phoneLandscape', 'lucide-smartphone', true],
    ['tablet', 'lucide-tablet', false],
    ['tabletLandscape', 'lucide-tablet', true]
  ] as const)('%s draws %s, turned: %s, at 16px and hidden from assistive tech', (preset, icon, turned) => {
    const { container } = render(<WidthPresetIcon preset={preset} />)
    const svg = container.querySelector('svg')
    expect(svg).toHaveClass(icon)
    expect(svg?.classList.contains(LANDSCAPE_ICON_CLASS)).toBe(turned)
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('width', '16')
    expect(isLandscapePreset(preset)).toBe(turned)
  })
})
