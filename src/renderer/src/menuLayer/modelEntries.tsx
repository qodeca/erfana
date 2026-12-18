// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A layer menu model's items as `MenuList` entries (#530 plan slice 12, QG
 * F13): icon names back to the registry's icons, at the menu's icon size,
 * decorative; a turned icon for a landscape width preset.
 */
import type { MenuModel } from '../../../shared/ipc/menu-layer-schema'
import type { MenuListEntry } from '../components/ContextMenu/MenuList'
import { renderIcon } from '../utils/iconRegistry'

/** The class that turns a landscape preset's icon (menuLayer.css; PickRow.css has the app's own). */
export const TURNED_ICON_CLASS = 'erf-menu-layer__icon--turned'

/**
 * The list entries of `model`.
 *
 * @param model - A strict-parsed menu model
 */
export function modelEntries(model: MenuModel): MenuListEntry[] {
  return model.items.map(({ icon, iconTurned, iconSize, ...item }) => ({
    ...item,
    ...(icon === undefined
      ? {}
      : { icon: renderIcon(icon, { 'aria-hidden': true, ...(iconSize === undefined ? {} : { size: iconSize }), ...(iconTurned === true ? { className: TURNED_ICON_CLASS } : {}) }) })
  }))
}
