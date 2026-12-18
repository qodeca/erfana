// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A menu's items as the data-only model the menu layer draws (#530 plan
 * slice 12 step 6, QG F13): labels, flags and icon names – never an action
 * or markup. The actions stay here; the layer reports an item's index.
 *
 * A menu the model cannot carry (too many items, a label past the bound)
 * gives `null`, and the menu stays in the DOM: the schema main checks would
 * refuse it whole.
 *
 * An item with an `icon` but no `iconName` draws without its icon in the
 * layer; in development that is logged, so a builder that forgot the name
 * shows up (QG-6 M1 – build prompt items with `promptMenuItems`).
 */
import { isValidElement, type ReactNode } from 'react'
import { MenuModelSchema, type MenuModel } from '../../../../shared/ipc/menu-layer-schema'
import type { ContextMenuItem } from './contextMenuTypes'
import { logger } from '../../utils/logger'

/** The size a DOM item's icon is drawn at, read from the icon element's `size` prop, so the layer draws the same. */
export function iconSizeOf(icon: ReactNode): number | undefined {
  if (!isValidElement<{ size?: unknown }>(icon)) return undefined
  const size = icon.props.size
  return typeof size === 'number' ? size : undefined
}

/** What the model says besides the items. */
export interface MenuModelOptions {
  readonly revision: number
  readonly ariaLabel?: string
  readonly initialFocus: 'first' | 'last'
  readonly dismissible: boolean
  readonly containerTestId?: string
}

/**
 * The layer model of `items`, or `null` when it cannot be carried.
 *
 * @param items - The menu's entries
 * @param options - {@link MenuModelOptions}
 */
export function toMenuModel(items: readonly ContextMenuItem[], options: MenuModelOptions): MenuModel | null {
  if (import.meta.env.DEV) warnIconsWithoutName(items)
  const model: MenuModel = {
    revision: options.revision,
    initialFocus: options.initialFocus,
    dismissible: { esc: options.dismissible, outside: options.dismissible, blur: options.dismissible },
    ...(options.ariaLabel === undefined ? {} : { ariaLabel: options.ariaLabel }),
    ...(options.containerTestId === undefined ? {} : { containerTestId: options.containerTestId }),
    items: items.map((item) =>
      item.separator === true
        ? { label: '', separator: true }
        : {
            label: item.label,
            ...(item.iconName === undefined ? {} : { icon: item.iconName }),
            ...(item.iconTurned === true ? { iconTurned: true } : {}),
            ...(item.iconName === undefined || iconSizeOf(item.icon) === undefined ? {} : { iconSize: iconSizeOf(item.icon) }),
            ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut }),
            ...(item.disabled === true ? { disabled: true } : {}),
            ...(item.reason === undefined ? {} : { reason: item.reason }),
            ...(item.checked === undefined ? {} : { checked: item.checked }),
            ...(item.checkKind === undefined ? {} : { checkKind: item.checkKind }),
            ...(item.radioMark === undefined ? {} : { radioMark: item.radioMark }),
            ...(item.danger === true ? { danger: true } : {}),
            ...(item.testId === undefined ? {} : { testId: item.testId })
          }
    )
  }
  return MenuModelSchema.safeParse(model).success ? model : null
}

/** Dev only: name each item whose DOM icon the layer cannot draw (no `iconName`). */
function warnIconsWithoutName(items: readonly ContextMenuItem[]): void {
  for (const item of items) {
    if (item.separator === true || item.icon === undefined || item.icon === null || item.iconName !== undefined) continue
    // The test id, never the label: a label may hold a file or page name.
    logger.warn('Menu layer: an item has an icon but no iconName; the layer draws it without one', { testId: item.testId ?? null })
  }
}
