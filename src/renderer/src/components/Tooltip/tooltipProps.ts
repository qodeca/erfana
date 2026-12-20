// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * How a control opts in to the app tooltip (#530; moved here from the
 * browser toolbar's in-row tooltip, which slice 10 removed).
 *
 * `data-tip` carries the text (lines split on `\n`); the app tooltip finds
 * triggers by that attribute and draws the bubble.
 */

/** The props a control spreads to take a tooltip. */
export interface TooltipTriggerProps {
  readonly 'data-tip': string
}

/**
 * The props that give a control its tooltip.
 *
 * @param text - The tooltip's text; `\n` separates its lines
 * @returns Props to spread on the control
 *
 * @example
 * ```tsx
 * <button aria-label="Reload" {...tooltipProps('Reload (⌘R)')} />
 * ```
 */
export function tooltipProps(text: string): TooltipTriggerProps {
  return { 'data-tip': text }
}
