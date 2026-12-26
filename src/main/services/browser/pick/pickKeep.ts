// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select one element in place of whatever is selected: a click does it, and so does **Select this element**, whose
 * element stays selected – line and "…" bubble – once its Select menu closes (owner decision 2026-12-25).
 */
import type { PickSelected, SelectedTarget } from './pickSelected'
import type { PickSelection } from './pickSelection'

/**
 * Selected words give way to the element: only one thing is selected at a time.
 *
 * @param words - The page's text selection
 * @param elements - What Select mode has selected
 * @param target - The element to select
 * @returns The same target, for the capture that follows
 */
export async function keepSelected(
  words: Pick<PickSelection, 'text' | 'clear'>,
  elements: Pick<PickSelected, 'select'>,
  target: SelectedTarget
): Promise<SelectedTarget> {
  if (words.text !== null) words.clear()
  await elements.select(target.node, target.viewPoint)
  return target
}
