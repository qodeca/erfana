// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Page width ▾ on the browser's second row (spec 025, 025-FR-012; #508, #530
 * slice 10; design § Row 2, frame #row2-width): a dropdown button showing the
 * preset's icon (`WidthPresetIcon`: lucide `monitor`, `smartphone`, `tablet`;
 * turned a quarter-turn counter-clockwise for the landscape presets) and a
 * caret – the button widens its own box for the caret instead of eating the
 * gap to its neighbours (A19). It opens the five radio choices directly under
 * the button, start edges aligned, a separator between Full width and each
 * device; each choice leads with the same icon, and the current one carries
 * the lime check at the inline end (Menu card, D11). Each device choice's
 * reason line says what choosing it does now (`presetChange`). Like every
 * menu that crosses into the page area it opens over the page's still image
 * (ADR 0011; slice 12 moves it to the menu layer).
 *
 * The status bar that said the preset, the scale and "Width only" is gone
 * (#530): the button's name and tooltip say them (`widthPreset.logic.ts`).
 *
 * **Disabled** (#499) while a pick menu or dialog is open: `aria-disabled`, so
 * the keyboard still reaches it (Toolbar card); it opens nothing, and its
 * tooltip and name say why.
 */
import { ChevronDown } from 'lucide-react'
import type { PresetChangeContext, WidthPresetId } from '../../../../../shared/browser/widthPresets'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { tooltipProps } from '../../Tooltip/tooltipProps'
import type { StillSurface } from './useStillSurface'
import { fitPercent, widthPresetItems } from './browserMenus.logic'
import { PICK_SURFACE_REASON, widthButtonName, widthTooltip } from './widthPreset.logic'
import { useRowDropdown } from './useRowDropdown'
import { isLandscapePreset, WidthPresetIcon, widthPresetIconName } from './WidthPresetIcon'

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
      // and `checked` says it to assistive tech.
      icon: <WidthPresetIcon preset={item.id} />,
      iconName: widthPresetIconName(item.id),
      iconTurned: isLandscapePreset(item.id),
      checked: item.id === preset,
      checkKind: 'radio',
      radioMark: 'check',
      action: () => onChoose(item.id),
      ...(item.reason === undefined ? {} : { reason: item.reason })
    })
  }
  return entries
}

/**
 * The width preset button and its menu.
 *
 * @param props - {@link WidthPresetMenuProps}
 * @returns The button, and the menu while open
 */
export function WidthPresetMenu({ preset, onChoose, fitScale, deviceNote, still, disabled = false, reloading = false, dormant = false }: WidthPresetMenuProps): JSX.Element {
  const dropdown = useRowDropdown(still, disabled)
  const scaled = fitPercent(fitScale)
  const name = widthButtonName(preset, scaled, deviceNote)
  return (
    <>
      <button
        type="button"
        className="erf-brw-drop"
        // aria-disabled alone does not say why; the reason is part of the name (the tooltip is not announced).
        aria-label={disabled ? `${name}. ${PICK_SURFACE_REASON}` : name}
        {...tooltipProps(widthTooltip(preset, scaled, deviceNote, disabled))}
        aria-disabled={disabled || undefined}
        {...dropdown.buttonProps}
      >
        <WidthPresetIcon preset={preset} />
        <ChevronDown className="erf-brw-drop__caret" size={12} strokeWidth={2} aria-hidden="true" />
      </button>
      {dropdown.isOpen && <ContextMenu {...dropdown.menuProps} items={widthMenuItems(preset, onChoose, { reloading, dormant })} ariaLabel="Page width" />}
    </>
  )
}
