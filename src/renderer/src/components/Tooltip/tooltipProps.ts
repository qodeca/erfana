// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * How a control opts in to the app tooltip (#530; moved here from the
 * browser toolbar's in-row tooltip, which slice 10 removed).
 *
 * `data-tip` carries the text (lines split on `\n`) and `aria-description` the
 * same text, so the description reaches assistive tech whether or not the
 * bubble shows. A control whose name already says the tooltip's words takes
 * {@link tooltipOnly} instead, so a screen reader does not read them twice.
 */

/** The props a control spreads to take a tooltip. */
export interface TooltipTriggerProps {
  readonly 'data-tip': string
  readonly 'aria-description'?: string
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
  return { 'data-tip': text, 'aria-description': text.replace(/\n/g, ' – ') }
}

/**
 * The props that give a control a tooltip that repeats its accessible name:
 * the bubble shows on hover and focus, but nothing is added to what a screen
 * reader says.
 *
 * @param text - The tooltip's text, the same words as the control's name
 * @returns Props to spread on the control
 */
export function tooltipOnly(text: string): TooltipTriggerProps {
  return { 'data-tip': text }
}

/**
 * The props that replace a native `title`: {@link tooltipOnly} when the text
 * says what the control's name already says, {@link tooltipProps} otherwise –
 * what Chromium did with a `title`, which it exposes as the description only
 * when it differs from the name. Case and surrounding spaces do not count as a
 * difference ("Inline Code" repeats "Inline code").
 *
 * @param text - The tooltip's text; `\n` separates its lines
 * @param accessibleName - The control's accessible name
 * @returns Props to spread on the control
 *
 * @example
 * ```tsx
 * <button aria-label="Find" {...tooltipFor('Find (⌘F)', 'Find')} />      // described
 * <button aria-label="Back" {...tooltipFor('Back', 'Back')} />           // not described
 * ```
 */
export function tooltipFor(text: string, accessibleName: string): TooltipTriggerProps {
  const same = text.trim().toLowerCase() === accessibleName.trim().toLowerCase()
  return same ? tooltipOnly(text) : tooltipProps(text)
}
