// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Clear data ▾ on the browser's second row (#530 slice 10; design § Row 2,
 * frame #row2-clear; spec 025, 025-FR-023): a dropdown button (lucide
 * `eraser` and a caret) whose two items each still open their confirm dialog
 * – **Clear browsing data** (`ClearDataDialog`) and **Forget this project's
 * browser data** (`ForgetDataDialog`, lucide `trash-2`, the danger item, last).
 * No "…" on either label (owner, 2026-12-13). The menu opens directly under
 * the button, start edges aligned, over the page's still image.
 */
import { ChevronDown, Eraser, Trash2 } from 'lucide-react'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { tooltipProps } from '../../Tooltip/tooltipProps'
import type { StillSurface } from './useStillSurface'
import { useRowDropdown } from './useRowDropdown'

/** The button's name and tooltip. */
export const CLEAR_DATA_NAME = 'Clear data'

const ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const

/** What the two items open. */
export interface ClearDataActions {
  readonly clearData: () => void
  readonly forget: () => void
}

/**
 * The dropdown's two items, the danger one last; the "…" menu lists the same items when the button moves there.
 *
 * @param actions - {@link ClearDataActions}
 * @returns The menu items
 */
export function clearDataItems(actions: ClearDataActions): ContextMenuItem[] {
  return [
    { label: 'Clear browsing data', icon: <Eraser {...ICON} />, iconName: 'eraser', action: actions.clearData },
    { label: "Forget this project's browser data", icon: <Trash2 {...ICON} />, iconName: 'trash-2', action: actions.forget, danger: true }
  ]
}

/** Props for {@link ClearDataMenu}. */
export interface ClearDataMenuProps extends ClearDataActions {
  /** Opens the menu over the page's still image; without it the menu opens at once. */
  readonly still?: StillSurface
}

/**
 * The Clear data button and its menu.
 *
 * @param props - {@link ClearDataMenuProps}
 * @returns The button, and the menu while open
 */
export function ClearDataMenu({ still, ...actions }: ClearDataMenuProps): JSX.Element {
  const dropdown = useRowDropdown(still)
  return (
    <>
      <button type="button" className="erf-brw-drop" aria-label={CLEAR_DATA_NAME} {...tooltipProps(CLEAR_DATA_NAME)} {...dropdown.buttonProps}>
        <Eraser {...ICON} />
        <ChevronDown className="erf-brw-drop__caret" size={12} strokeWidth={2} aria-hidden="true" />
      </button>
      {dropdown.isOpen && <ContextMenu {...dropdown.menuProps} items={clearDataItems(actions)} ariaLabel={CLEAR_DATA_NAME} />}
    </>
  )
}
