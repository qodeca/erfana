// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { basicPreviewMenuItems } from './basicPreviewMenu'

describe('basicPreviewMenuItems', () => {
  // The menu over a live page is drawn in the menu layer, which gets names, never markup
  it('gives every item the name of its icon', () => {
    const items = basicPreviewMenuItems({ copy: vi.fn(), canCopy: true, selectAll: vi.fn() })
    expect(items.map(({ label, iconName }) => [label, iconName])).toEqual([['Copy', 'copy'], ['Select all', 'text-select']])
    expect(items.every(({ icon }) => icon !== undefined)).toBe(true)
  })
})
