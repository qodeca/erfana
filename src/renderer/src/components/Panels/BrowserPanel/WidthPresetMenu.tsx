// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The width preset in the pick row (spec 025, 025-FR-012; design § Anatomy
 * zone 3, § Tiers "Width preset", deck *Width presets*): a menu button named
 * "Page width: {preset}" with the preset's icon (`WidthPresetIcon`: lucide
 * `monitor`, `smartphone`, `tablet`; turned a quarter-turn counter-clockwise
 * for the landscape presets) and – with room – its label, opening the same five
 * radio choices More holds under *Page width*, a separator between Full width
 * and each device. Each choice leads with the same icon; the current one is
 * marked by the lime check at the inline end (Toolbar overflow card, rules 6
 * and 7: the icon slot keeps the icon). Each device choice's reason line says what choosing it does
 * now (`presetChange`: reloads, turns the device in place, joins the reload
 * under way, applies to the next page). Like every menu that crosses into the
 * page area it opens over the page's still image (ADR 0011).
 *
 * The tooltip's first line names the preset, so the icon-only button still
 * says which one is on.
 *
 * Folding is CSS (`PickRow.css`): the label goes below 700px and while pick
 * mode is on or the send notice shows; the button leaves the row while
 * picking below 520px and while the send notice shows below 800px – the choice
 * then stays in More (*Page width*), which always carries it.
 *
 * **Fit** (#497, #499): while the page is drawn scaled down to fit the page
 * area, the button shows the scale ("72%") at every width, its name and
 * tooltip saying "scaled to 72%".
 *
 * **Width only** (#499): when device mode could not start, the button shows
 * the note "Width only" and its tooltip says why.
 *
 * **Disabled** (#499) while a pick menu or dialog is open: `aria-disabled`, so
 * the keyboard still reaches it (Toolbar card); it opens nothing, and its
 * tooltip and name say why.
 */
import { useRef, useState } from 'react'
import type { PresetChangeContext, WidthPresetId } from '../../../../../shared/browser/widthPresets'
import { widthPreset } from '../../../../../shared/browser/widthPresets'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import type { StillSurface } from './useStillSurface'
import { fitPercent, widthPresetItems } from './browserMenus.logic'
import { tooltipProps } from './ToolbarTooltip'
import { WidthPresetIcon } from './WidthPresetIcon'

const NO_CHANGE_CONTEXT: PresetChangeContext = { reloading: false, dormant: false }
const SEPARATOR: ContextMenuItem = { label: '', action: () => undefined, separator: true }

/** Props for {@link WidthPresetMenu}. */
export interface WidthPresetMenuProps {
  readonly preset: WidthPresetId
  readonly onChoose: (preset: WidthPresetId) => void
  /** `state.fitScale`: the scale the page is drawn at while shrunk to fit; absent when not scaled. */
  readonly fitScale?: number
  /** `state.deviceNote`: device mode could not start, so the page shows the preset width only (#499). */
  readonly deviceNote?: 'widthOnly'
  /** Opens the menu over the page's still image; without it the menu opens at once. */
  readonly still?: StillSurface
  /** A pick menu or dialog is open (#499): the button is reached but does nothing. */
  readonly disabled?: boolean
  /** `state.presetReloading`: a preset reload is in flight, so a choice joins it (the reason lines say so). */
  readonly reloading?: boolean
  /** `state.erfanaPage !== null`: one of Erfana's own pages shows, so a choice applies to the next page. */
  readonly dormant?: boolean
}

/**
 * The five choices, each with its preset's icon and the current one checked, as menu items, a separator between Full width and
 * each device (Phone width, Phone landscape | Tablet width, Tablet landscape).
 *
 * @param preset - The current preset
 * @param onChoose - Called with the chosen preset
 * @param ctx - What the reason lines read besides the presets (`presetChange`)
 */
export function widthMenuItems(preset: WidthPresetId, onChoose: (id: WidthPresetId) => void, ctx: PresetChangeContext = NO_CHANGE_CONTEXT): ContextMenuItem[] {
  const entries: ContextMenuItem[] = []
  let group: string | null = null
  for (const item of widthPresetItems(preset, ctx)) {
    if (group !== null && item.group !== group) entries.push(SEPARATOR)
    group = item.group
    entries.push({
      label: item.label,
      // Radio choices: the icon slot keeps the preset's icon, the lime check at the end marks the current one
      // and `checked` says it to assistive tech (as in More).
      icon: <WidthPresetIcon preset={item.id} />,
      checked: item.id === preset,
      checkKind: 'radio',
      radioMark: 'check',
      action: () => onChoose(item.id),
      ...(item.reason === undefined ? {} : { reason: item.reason })
    })
  }
  return entries
}

/** The toolbar note while device mode could not start (#499). */
export const WIDTH_ONLY_NOTE = 'Width only'
/** Why the note shows, in the tooltip and the button's name. */
export const WIDTH_ONLY_REASON = 'Device mode could not start – the page is shown at the preset width only'
/** Why the button does nothing while a pick menu or dialog is open (#499). */
export const PICK_SURFACE_REASON = 'Close the menu to change the page width'

function buttonName(label: string, scaled: number | null, note: 'widthOnly' | undefined, disabled: boolean): string {
  const parts = [`Page width: ${label}`]
  if (scaled !== null) parts.push(`scaled to ${scaled}%`)
  if (note === 'widthOnly') parts.push(WIDTH_ONLY_NOTE.toLowerCase())
  const name = parts.join(', ')
  // aria-disabled alone does not say why; the reason is part of the name (the tooltip is not announced).
  return disabled ? `${name}. ${PICK_SURFACE_REASON}` : name
}

function buttonTooltip(label: string, scaled: number | null, note: 'widthOnly' | undefined, disabled: boolean): string {
  const lines = [`Page width: ${label}`]
  if (scaled !== null) lines.push(`Scaled to ${scaled}% to fit the panel`)
  if (note === 'widthOnly') lines.push(WIDTH_ONLY_REASON)
  if (disabled) lines.push(PICK_SURFACE_REASON)
  return lines.join('\n')
}

/**
 * The width preset button and its menu.
 *
 * @param props - {@link WidthPresetMenuProps}
 * @returns The button, and the menu while open
 */
export function WidthPresetMenu({ preset, onChoose, fitScale, deviceNote, still, disabled = false, reloading = false, dormant = false }: WidthPresetMenuProps): JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const label = widthPreset(preset).label
  const scaled = fitPercent(fitScale)
  const show = (): void => {
    const rect = buttonRef.current?.getBoundingClientRect()
    // ContextMenu opens 8px right of and below its anchor; anchor it on the button's bottom-left.
    setAt(rect === undefined ? { x: 0, y: 0 } : { x: rect.left - 8, y: rect.bottom - 8 })
  }
  const open = (): void => {
    if (disabled) return
    if (still === undefined) show()
    else still.open(show)
  }
  const close = (): void => {
    setAt(null)
    still?.close()
  }
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="erf-brw-width"
        aria-label={buttonName(label, scaled, deviceNote, disabled)}
        {...tooltipProps(buttonTooltip(label, scaled, deviceNote, disabled))}
        aria-haspopup="menu"
        aria-disabled={disabled || undefined}
        aria-expanded={at !== null}
        onClick={() => (at === null ? open() : close())}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' && at === null) {
            event.preventDefault()
            open()
          }
        }}
      >
        <WidthPresetIcon preset={preset} />
        <span className="erf-brw-width__label">{label}</span>
        {scaled !== null && (
          <span className="erf-brw-width__scale" aria-hidden="true">
            {scaled}%
          </span>
        )}
        {deviceNote === 'widthOnly' && (
          <span className="erf-brw-width__note" aria-hidden="true">
            {WIDTH_ONLY_NOTE}
          </span>
        )}
      </button>
      {at !== null && !disabled && <ContextMenu x={at.x} y={at.y} items={widthMenuItems(preset, onChoose, { reloading, dormant })} ariaLabel="Page width" onClose={close} />}
    </>
  )
}
