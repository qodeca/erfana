// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The basic menu a preview shows for a right-click outside Select mode (#530
 * A6, frame #md-outside): **Copy** and **Select all**, nothing else – no
 * comment item, no prompt item. Comment and prompt actions live in one place,
 * Select mode (§ Rules – Menus).
 *
 * @module ContextMenu/basicPreviewMenu
 */
import type { ContextMenuItem } from './ContextMenu'
import { clipboardMenuItems } from './clipboardMenuItems'
import { TEST_IDS } from '../../constants/testids'
import { renderIcon } from '../../utils/iconRegistry'
import { formatShortcut } from '../../utils/shortcutLabel'
import { textClipboard } from '../../services/textClipboard'

/** The visible label of Select all. */
export const SELECT_ALL_LABEL = 'Select all'

/** The basic menu's accessible name. */
export const BASIC_PREVIEW_MENU_LABEL = 'Preview actions'

/** Test id of the Select all item. */
export const SELECT_ALL_TEST_ID = 'context-menu-item-select-all'

/** What the basic menu does. */
export interface BasicPreviewMenuSpec {
  /** Copies the selected text. */
  readonly copy: () => void | Promise<void>
  /** Text is selected: Copy is enabled. Without it Copy stays, greyed out. */
  readonly canCopy: boolean
  /**
   * Selects the whole preview. Absent: no Select all item – the HTML preview's
   * page runs in its own process and has no route for it yet.
   */
  readonly selectAll?: () => void
}

/**
 * Copy, then Select all.
 *
 * @param spec - {@link BasicPreviewMenuSpec}
 * @returns The items for `ContextMenu`: Copy, and Select all when the preview can do it
 */
export function basicPreviewMenuItems(spec: BasicPreviewMenuSpec): ContextMenuItem[] {
  const [copy] = clipboardMenuItems([{ action: 'copy', run: spec.copy, disabled: !spec.canCopy, testId: TEST_IDS.CONTEXT_MENU_ITEM_COPY }])
  if (spec.selectAll === undefined) return [copy]
  return [
    copy,
    {
      label: SELECT_ALL_LABEL,
      icon: renderIcon('text-select', { 'aria-hidden': true }),
      shortcut: formatShortcut('A', { mod: true }),
      action: spec.selectAll,
      testId: SELECT_ALL_TEST_ID
    }
  ]
}

/**
 * Select every word in a preview, and nothing outside it.
 *
 * @param root - The preview's content element
 */
export function selectAllIn(root: Node): void {
  root.ownerDocument?.getSelection()?.selectAllChildren(root)
}

/**
 * The words selected inside `root`, or `''` – a selection elsewhere in the
 * window is not the preview's to copy.
 *
 * @param root - The preview's content element
 */
export function selectedTextIn(root: Node): string {
  const selection = root.ownerDocument?.getSelection() ?? null
  if (selection === null || selection.rangeCount === 0) return ''
  const text = selection.toString()
  return text.trim().length > 0 && root.contains(selection.getRangeAt(0).commonAncestorContainer) ? text : ''
}

/**
 * The basic menu of a preview Erfana draws in its own DOM (the Markdown
 * preview): Copy the words selected in it now, Select all of it.
 *
 * @param root - The preview's content element
 * @param onWords - The right-click landed on the selected words (I-22, as a
 *   browser's own menu offers Copy only there); `false` greys Copy out.
 * @returns The items for `ContextMenu`
 */
export function domPreviewMenuItems(root: HTMLElement, onWords = true): ContextMenuItem[] {
  // Read at open, as the editor's Copy is: the menu copies what was selected when it opened.
  const text = selectedTextIn(root)
  return basicPreviewMenuItems({
    // Transport errors are owned by the textClipboard service (issue #203).
    copy: () => textClipboard.writeText(text).then(() => undefined),
    canCopy: onWords && text.length > 0,
    selectAll: () => selectAllIn(root)
  })
}
