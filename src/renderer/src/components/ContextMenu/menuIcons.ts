// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A menu item's icon from a registry name (a prompt template's `icon`), at the
 * one size every menu draws icons – and, for a name the menu layer knows, the
 * name too, so the item draws the same in the layer over a live page (#530
 * slice 12, QG F13). Moved here from `Comments/overlay/selectMenuItems.ts`
 * (QG-6 M1): every menu reaches it, not only the Select menu.
 *
 * @module components/ContextMenu/menuIcons
 */
import type { ReactNode } from 'react'
import { renderIcon } from '../../utils/iconRegistry'
import { isMenuIconName } from '../../../../shared/menuLayer/menuIconNames'
import type { ContextMenuItem } from './contextMenuTypes'

/**
 * A menu item's icon, at the menu's icon size – one size in every menu.
 *
 * @param name - The icon's registry name (a template's `icon`)
 * @returns The decorative icon
 */
export function menuIcon(name: string): ReactNode {
  return renderIcon(name, { 'aria-hidden': true })
}

/**
 * A menu item's icon and, for a registry name the layer knows, the name too.
 *
 * @param name - The icon's registry name (a template's `icon`)
 * @returns The `icon` and `iconName` fields of a menu item
 */
export function menuIconFields(name: string): Pick<ContextMenuItem, 'icon' | 'iconName'> {
  const icon = menuIcon(name)
  return isMenuIconName(name) ? { icon, iconName: name } : { icon }
}
