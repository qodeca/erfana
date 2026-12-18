// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The icon of a width preset (spec 025, 025-FR-012; deck *Width presets*):
 * lucide `monitor` for Full width, `smartphone` and `tablet` for the
 * devices, the landscape presets drawing the portrait icon turned a
 * quarter-turn counter-clockwise (`erf-brw-width__icon--landscape`,
 * PickRow.css). One mapping for the pick row's width button and every Page
 * width menu item (the button's menu and More), so the two never disagree.
 * Always decorative: the button and the items name the preset in text.
 */
import { Monitor, Smartphone, Tablet } from 'lucide-react'
import type { WidthPresetId } from '../../../../../shared/browser/widthPresets'
import { widthPreset } from '../../../../../shared/browser/widthPresets'
import { DEVICE_PROFILES } from '../../../../../shared/browser/deviceProfiles'

const ICONS: Readonly<Record<WidthPresetId, typeof Monitor>> = {
  full: Monitor,
  phone: Smartphone,
  phoneLandscape: Smartphone,
  tablet: Tablet,
  tabletLandscape: Tablet
}

/** The preset's icon as a registry name, for a menu drawn in the menu layer (#530 slice 12). */
const ICON_NAMES: Readonly<Record<WidthPresetId, 'monitor' | 'smartphone' | 'tablet'>> = {
  full: 'monitor',
  phone: 'smartphone',
  phoneLandscape: 'smartphone',
  tablet: 'tablet',
  tabletLandscape: 'tablet'
}

/** The registry name of `preset`'s icon (the layer turns it for a landscape preset, as {@link WidthPresetIcon} does). */
export function widthPresetIconName(preset: WidthPresetId): 'monitor' | 'smartphone' | 'tablet' {
  return ICON_NAMES[preset]
}

/** The class that turns a landscape preset's icon (PickRow.css). */
export const LANDSCAPE_ICON_CLASS = 'erf-brw-width__icon--landscape'

/** Whether `preset`'s device is held sideways: its icon is drawn turned. */
export function isLandscapePreset(preset: WidthPresetId): boolean {
  const device = widthPreset(preset).device
  return device !== null && DEVICE_PROFILES[device].orientation === 'landscape'
}

/** Props for {@link WidthPresetIcon}. */
export interface WidthPresetIconProps {
  readonly preset: WidthPresetId
}

/**
 * The preset's icon at `--icon-size-sm` (16px, Icon card: toolbars and menus), hidden from assistive tech.
 *
 * @param props - {@link WidthPresetIconProps}
 * @returns The lucide icon, turned for a landscape preset
 */
export function WidthPresetIcon({ preset }: WidthPresetIconProps): JSX.Element {
  const Icon = ICONS[preset]
  return <Icon size={16} strokeWidth={2} aria-hidden="true" className={isLandscapePreset(preset) ? LANDSCAPE_ICON_CLASS : undefined} />
}
