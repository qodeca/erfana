// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which `contextmenu` events are a right-click. No imports, no DOM.
 *
 * The Menu key and Shift+F10 can fire one too, and Select mode acts on those keys itself.
 */

/** What the rule reads of a mouse event. */
export interface RightClickEvent {
  readonly type: string
  readonly button: number
  readonly ctrlKey: boolean
}

/** A press of the right button, or Ctrl+click on a Mac (reported with the left button). */
export function isRightClick(event: RightClickEvent): boolean {
  return event.type === 'contextmenu' && (event.button === 2 || event.ctrlKey)
}
