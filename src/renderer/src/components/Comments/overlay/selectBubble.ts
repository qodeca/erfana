// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown preview's Select-mode actions bubble, in viewport coordinates
 * (owner decisions 2026-12-16): the shared placement rule
 * (`overlayCore/actionBubble`) applied to the preview's scroller. The layer
 * draws the bubble there; a key opens the menu at the same place.
 *
 * @module components/Comments/overlay/selectBubble
 */
import {
  ACTION_BUBBLE_SIZE_PX,
  placeActionBubble,
  placeActionBubbleAfter,
  type BubbleBox
} from '../../../../../shared/comments/overlayCore/actionBubble'

/** What Select mode has selected: an element (a click on commented words names that thread), or the selected words. */
export type SelectChoice =
  | { readonly kind: 'element'; readonly target: HTMLElement; readonly threadKey?: string }
  | { readonly kind: 'words' }

/** The scroller's visible box: its client area, without its scrollbars. */
export function scrollerView(scroller: HTMLElement): BubbleBox {
  const rect = scroller.getBoundingClientRect()
  const width = scroller.clientWidth > 0 ? Math.min(scroller.clientWidth, rect.width) : rect.width
  const height = scroller.clientHeight > 0 ? Math.min(scroller.clientHeight, rect.height) : rect.height
  return { left: rect.left, top: rect.top, width, height }
}

function overlaps(box: BubbleBox, view: BubbleBox): boolean {
  return box.left < view.left + view.width && box.left + box.width > view.left && box.top < view.top + view.height && box.top + box.height > view.top
}

/**
 * The bubble's viewport box for `choice`, or `null` when what is selected is out of view (or gone).
 *
 * @param choice - What Select mode has selected.
 * @param scroller - The preview's scroller.
 * @param lastLine - The selection's last line box, or `null` with nothing selected.
 */
export function selectBubbleBox(choice: SelectChoice, scroller: HTMLElement, lastLine: () => DOMRect | null): BubbleBox | null {
  const view = scrollerView(scroller)
  const size = ACTION_BUBBLE_SIZE_PX
  if (choice.kind === 'words') {
    const line = lastLine()
    if (line === null || !overlaps(line, view)) return null
    const at = placeActionBubbleAfter(line, view)
    return { left: at.left, top: at.top, width: size, height: size }
  }
  if (!choice.target.isConnected) return null
  const rect = choice.target.getBoundingClientRect()
  if (!overlaps(rect, view)) return null
  const at = placeActionBubble(rect, view)
  return { left: at.left, top: at.top, width: size, height: size }
}
