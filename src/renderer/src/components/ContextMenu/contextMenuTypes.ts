// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The public types of the shared `ContextMenu` (#530 slice 12: split out
 * of `ContextMenu.tsx`, which now only routes a menu to its host).
 *
 * @module components/ContextMenu/contextMenuTypes
 */
import type { ReactNode } from 'react'
import type { MenuIconName } from '../../../../shared/menuLayer/menuIconNames'
import type { DismissReason } from '../../../../shared/ipc/menu-layer-schema'
import type { AnchorAlign } from './placeUnderAnchor'

/**
 * One entry in a `ContextMenu`.
 *
 * A separator is an entry with `separator: true`; its other fields are ignored
 * and the keyboard skips it.
 */
export interface ContextMenuItem {
  /** Visible label; also what typeahead matches against */
  label: string
  /** Decorative icon; hidden from assistive tech */
  icon?: ReactNode
  /** Runs when the item is activated (click, Enter or Space) */
  action: () => void
  /** Destructive styling; a disabled item never shows it (disabled wins) */
  danger?: boolean
  /** Renders a separator instead of an item */
  separator?: boolean
  /** Greyed out and inert, but still reachable by the arrow keys */
  disabled?: boolean
  /** Shortcut hint, e.g. `⌘C`; exposed as `aria-keyshortcuts` (`Meta+C`) */
  shortcut?: string
  /** Optional test ID for automated UI testing */
  testId?: string
  /**
   * A second visible line inside the item, mainly to say why it is disabled
   * (Menu card `#reason`, decided). The item names itself from its label
   * (`aria-labelledby`) and points at the reason (`aria-describedby`);
   * typeahead never matches it.
   */
  reason?: string
  /**
   * Makes the item a `menuitemcheckbox` with this `aria-checked`, drawn with a
   * lime check when on (Toolbar overflow card, rule 7: a toolbar toggle that
   * moved into the "…" menu). Leave unset for a plain `menuitem`. With
   * `checkKind: 'radio'` it is one choice of a set instead – see there.
   */
  checked?: boolean
  /**
   * With `checked`, `'radio'` makes the item one choice of a set
   * (`menuitemradio`, e.g. the browser's width presets). By default its visible check
   * stays the caller's `icon`, so no lime check is drawn; `aria-checked`
   * carries the state to assistive tech, which ignores the icon. Default
   * `'checkbox'`.
   */
  checkKind?: 'checkbox' | 'radio'
  /**
   * How a radio item (`checkKind: 'radio'`) shows it is the current choice:
   * `'icon'` (default) leaves it to the caller's icon; `'check'` draws the lime
   * check at the inline end, as a checkbox item does – for a toolbar's view
   * modes in the "…" menu and the browser's width presets, whose icon slot
   * keeps the button's own icon (Toolbar overflow card, rules 6
   * and 7). Ignored on other items.
   */
  radioMark?: 'icon' | 'check'
  /**
   * The icon's registry name, for a menu drawn in the menu layer (#530 slice
   * 12, QG F13): a model crossing to the layer carries names, never markup.
   * Without it the layer draws the item with no icon.
   */
  iconName?: MenuIconName
  /** With `iconName`: draw it a quarter-turn counter-clockwise (a landscape width preset). */
  iconTurned?: boolean
}

/** Give either `x` and `y` (a right-click) or `anchorElement` (a menu button). */
export interface ContextMenuProps {
  /** Anchor x in viewport pixels (the menu opens 8 px right of it) */
  x?: number
  /** Anchor y in viewport pixels (the menu opens 8 px below it) */
  y?: number
  /**
   * A menu button to open under (`placeUnderAnchor`); wins over `x`/`y`. A press
   * on it is not an outside click (it toggles the menu), and focus returns to it.
   */
  anchorElement?: HTMLElement
  /** With `anchorElement`: line up the menu's `end` edge (default) or, for a dropdown, its `start` edge with the button's */
  anchorAlign?: AnchorAlign
  /** Entries in display order */
  items: ContextMenuItem[]
  /**
   * Called to close the menu; the parent unmounts it. A menu in the layer
   * says why it was dismissed (`outside`, `blur`, `escape`, …); the DOM menu
   * and a chosen item say nothing.
   */
  onClose: (reason?: DismissReason) => void
  /**
   * Splits "an item was chosen" from "the menu was closed" (issue #509, the
   * browser's Select menu). Without it an activated item hands focus back to
   * the opener, runs its action and then calls `onClose`. With it, the item's
   * action runs and then `onChosen(item)` – never `onClose`: the menu neither
   * closes itself nor moves focus on activation, and unmounting it after a
   * chosen item restores nothing. Escape, Tab and a click outside still call
   * `onClose`.
   *
   * With `onChosen` the caller owns focus: keep the menu mounted, or move focus
   * to a named element before unmounting it; focus must never fall to `<body>`.
   */
  onChosen?: (item: ContextMenuItem) => void
  /** `false` while the caller works on a chosen item (Explain sending, plan D31): Escape (still
   * consumed), Tab and a click outside do nothing and focus stays put. Default `true`. */
  dismissible?: boolean
  /** Optional test ID for the container element (overrides default) */
  containerTestId?: string
  /**
   * The menu's accessible name: what the menu is about (Menu card: "Element"
   * for a page element's menu; the link's host on a link menu). A menu holds
   * only action items – no header line above them (#530).
   */
  ariaLabel?: string
  /** Which item takes focus on open: the first (default) or the last (↑ on a menu button) */
  initialFocus?: 'first' | 'last'
  /** Extra class on the menu element */
  className?: string
}

