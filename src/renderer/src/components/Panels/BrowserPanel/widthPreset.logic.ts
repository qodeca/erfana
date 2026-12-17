// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The page width's words on the width button (#530 slice 10; design § Row 2,
 * "Where the old status-bar values went"): the status bar that used to say the
 * preset, the scale and "Width only" is gone, so the button says them – its
 * icon shows the preset, its name and tooltip the rest. Pure.
 *
 * - **Name** (unchanged from #508): "Page width: Phone landscape, 844px, 72%",
 *   with ", width only" when device mode could not start.
 * - **Tooltip**: "Page width: Phone width, 390px · scaled to 72% · Width only",
 *   then a line for why device mode could not start, then – while a pick menu
 *   or dialog is open – why the button does nothing.
 */
import { widthPreset, type WidthPresetId } from '../../../../../shared/browser/widthPresets'

/** Said when device mode could not start, so the page shows the preset width only (#499). */
export const WIDTH_ONLY_NOTE = 'Width only'
/** Why "Width only" shows, in the tooltip. */
export const WIDTH_ONLY_REASON = 'Device mode could not start – the page is shown at the preset width only'
/** Why the button does nothing while a pick menu or dialog is open (#499). */
export const PICK_SURFACE_REASON = 'Close the menu to change the page width'

/**
 * The preset as the button words it: "Phone landscape, 844px"; "Full width" for the panel's width.
 *
 * @param preset - The preset
 * @returns Its words
 */
export function presetText(preset: WidthPresetId): string {
  const { recordName, width } = widthPreset(preset)
  return width === null ? recordName : `${recordName}, ${width}px`
}

/**
 * The button's accessible name: "Page width: Phone landscape, 844px, 72%", with ", width only" when device
 * mode could not start.
 *
 * @param preset - The preset
 * @param scaled - The shrink-to-fit scale in percent, or `null`
 * @param note - `widthOnly` when device mode could not start
 * @returns The name, without the disabled reason
 */
export function widthButtonName(preset: WidthPresetId, scaled: number | null, note: 'widthOnly' | undefined): string {
  const parts = [`Page width: ${presetText(preset)}`]
  if (scaled !== null) parts.push(`${scaled}%`)
  if (note === 'widthOnly') parts.push(WIDTH_ONLY_NOTE.toLowerCase())
  return parts.join(', ')
}

/**
 * The button's tooltip (design § Routine choices): the preset, " · scaled to N%" while the page is shrunk to fit,
 * " · Width only" when device mode could not start; then the reason lines.
 *
 * @param preset - The preset
 * @param scaled - The shrink-to-fit scale in percent, or `null`
 * @param note - `widthOnly` when device mode could not start
 * @param disabled - A pick menu or dialog is open
 * @returns The tooltip text, lines split by `\n`
 *
 * @example
 * ```ts
 * widthTooltip('phone', 72, undefined, false) // 'Page width: Phone width, 390px · scaled to 72%'
 * ```
 */
export function widthTooltip(preset: WidthPresetId, scaled: number | null, note: 'widthOnly' | undefined, disabled: boolean): string {
  const first = [`Page width: ${presetText(preset)}`]
  if (scaled !== null) first.push(`scaled to ${scaled}%`)
  if (note === 'widthOnly') first.push(WIDTH_ONLY_NOTE)
  const lines = [first.join(' · ')]
  if (note === 'widthOnly') lines.push(WIDTH_ONLY_REASON)
  if (disabled) lines.push(PICK_SURFACE_REASON)
  return lines.join('\n')
}
