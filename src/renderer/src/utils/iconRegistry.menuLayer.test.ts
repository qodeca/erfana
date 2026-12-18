// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The menu layer's icon names are the registry's (#530 slice 12, QG F13): a
 * name the schema accepts always draws its icon in the layer, and a registry
 * icon added without the list fails here, not at a menu over a page.
 */
import { describe, expect, it } from 'vitest'
import { MENU_ICON_NAMES } from '../../../shared/menuLayer/menuIconNames'
import { getAllIconNames } from './iconRegistry'

describe('menu-layer icon names', () => {
  it('are exactly the icon registry names', () => {
    expect([...MENU_ICON_NAMES].sort()).toEqual([...getAllIconNames()].sort())
  })

  it('carry no duplicate', () => {
    expect(new Set(MENU_ICON_NAMES).size).toBe(MENU_ICON_NAMES.length)
  })
})
