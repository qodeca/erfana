// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Viewport width presets (spec 025, 025-FR-012, 025-FR-013, 025-FR-033;
 * naming contract "Width presets").
 *
 * A preset sets the page view's width in CSS pixels at 100% zoom. Phone and
 * Tablet, in portrait and in landscape, also name the Chrome device they
 * stand for (`device`, a `deviceProfiles.ts` id – #499); the profile's width
 * is the preset's width.
 * Full width follows the panel and stands for no device. The context file
 * records the preset's name, or `none` when DevTools device mode overrides
 * the page size (025-FR-013).
 */

import { DEVICE_PROFILES, rotationPartner, type DeviceProfileId } from './deviceProfiles'

/** Every preset id, in menu order: rotation partners sit next to each other (#499 addition, D2). */
export const WIDTH_PRESET_IDS = ['full', 'phone', 'phoneLandscape', 'tablet', 'tabletLandscape'] as const

export type WidthPresetId = (typeof WIDTH_PRESET_IDS)[number]

export interface WidthPreset {
  readonly id: WidthPresetId
  /** The toolbar label (naming contract). */
  readonly label: string
  /** The name the context file records. */
  readonly recordName: 'Phone width' | 'Phone landscape' | 'Tablet width' | 'Tablet landscape' | 'Full width'
  /** Width in CSS pixels, or `null` for the panel's width. */
  readonly width: number | null
  /** The device profile the preset stands for, or `null` (Full width). */
  readonly device: DeviceProfileId | null
}

/** The preset data by id: a missing or extra preset fails the typecheck. */
const PRESET_DATA: Readonly<Record<WidthPresetId, Omit<WidthPreset, 'id'>>> = {
  full: { label: 'Full width', recordName: 'Full width', width: null, device: null },
  phone: { label: 'Phone width (390px)', recordName: 'Phone width', width: 390, device: 'phone' },
  phoneLandscape: { label: 'Phone landscape (844px)', recordName: 'Phone landscape', width: 844, device: 'phoneLandscape' },
  tablet: { label: 'Tablet width (768px)', recordName: 'Tablet width', width: 768, device: 'tablet' },
  tabletLandscape: { label: 'Tablet landscape (1024px)', recordName: 'Tablet landscape', width: 1024, device: 'tabletLandscape' }
}

/** The presets in menu order ({@link WIDTH_PRESET_IDS}). */
export const WIDTH_PRESETS: readonly WidthPreset[] = Object.freeze(WIDTH_PRESET_IDS.map((id) => Object.freeze({ id, ...PRESET_DATA[id] })))

/** The preset that stands for each device profile: total by type. */
const PRESET_OF_DEVICE: Readonly<Record<DeviceProfileId, WidthPresetId>> = Object.freeze({
  phone: 'phone',
  phoneLandscape: 'phoneLandscape',
  tablet: 'tablet',
  tabletLandscape: 'tabletLandscape'
})

export const DEFAULT_WIDTH_PRESET: WidthPresetId = 'full'

/** The tolerance of the device-mode check, in CSS pixels (025-FR-013). */
export const DEVICE_MODE_TOLERANCE_PX = 1

/** The pixel-ratio slack of the device check at Phone and Tablet, after dividing by the page zoom (025-FR-013). */
export const DEVICE_PIXEL_RATIO_TOLERANCE = 0.01

export function widthPreset(id: WidthPresetId): WidthPreset {
  const preset = WIDTH_PRESETS.find(p => p.id === id)
  if (preset === undefined) throw new Error(`unknown width preset: ${String(id)}`)
  return preset
}

/** The preset that stands for device profile `id`. */
export function presetOfDevice(id: DeviceProfileId): WidthPresetId {
  return PRESET_OF_DEVICE[id]
}

/**
 * Whether `a` and `b` are the same device in its two orientations (Phone and Phone landscape, Tablet and
 * Tablet landscape): Chrome's rotate.
 */
export function isRotation(a: WidthPresetId, b: WidthPresetId): boolean {
  const from = widthPreset(a).device
  const to = widthPreset(b).device
  return from !== null && to !== null && rotationPartner(from) === to
}

/**
 * What choosing a preset does (#499 addition, D9) – the one rule the device-mode reducer and the menus'
 * reason lines read:
 * - `none`: `to` is already chosen;
 * - `dormant`: the tab shows one of Erfana's own pages, so the preset applies to the next page;
 * - `joinReload`: a preset reload is under way, and the choice joins it;
 * - `rotate`: the same device turned, applied in place without a reload;
 * - `reload`: one reload through the Reload path (an identity change).
 *
 * @param from - The chosen preset (`pending ?? applied`)
 * @param ctx - `reloading`: a preset reload is in flight; `dormant`: the tab shows one of Erfana's own pages
 */
export function presetChange(from: WidthPresetId, to: WidthPresetId, ctx: PresetChangeContext): PresetChange {
  if (to === from) return 'none'
  if (ctx.dormant) return 'dormant'
  if (ctx.reloading) return 'joinReload'
  if (isRotation(from, to)) return 'rotate'
  return 'reload'
}

export type PresetChange = 'none' | 'dormant' | 'joinReload' | 'rotate' | 'reload'

/**
 * What {@link presetChange} reads besides the two presets. Main has it from the reducer; the renderer from
 * the tab state: `reloading` is `presetReloading === true`, `dormant` is `erfanaPage !== null`.
 */
export interface PresetChangeContext {
  /** A preset reload is in flight, before its navigation starts. */
  readonly reloading: boolean
  /** The tab shows one of Erfana's own pages (empty, certificate, load error, crashed). */
  readonly dormant: boolean
}

/** The page view's width in CSS pixels for a preset in a panel `panelWidth` wide. */
export function presetViewWidth(id: WidthPresetId, panelWidth: number): number {
  return widthPreset(id).width ?? panelWidth
}

/** True when the panel is narrower than the preset, so the page is drawn shrunk to fit (#497). */
export function presetOverflowsPanel(id: WidthPresetId, panelWidth: number): boolean {
  return presetViewWidth(id, panelWidth) > panelWidth
}

/**
 * True when DevTools device mode overrides the page size: the page's
 * `innerWidth` times the zoom factor differs by more than 1 px from the width
 * Erfana set (025-FR-013).
 */
export function isDeviceModeOverride(innerWidth: number, zoomFactor: number, setWidth: number): boolean {
  return Math.abs(innerWidth * zoomFactor - setWidth) > DEVICE_MODE_TOLERANCE_PX
}

/** What the context file records for the preset (025-FR-033). */
export type WidthPresetRecord =
  | { readonly kind: 'preset'; readonly name: WidthPreset['recordName'] }
  | { readonly kind: 'none'; readonly width: number; readonly height: number }

/** What the page reports about its device, read with a capture (025-FR-013). */
export interface PageDeviceFacts {
  readonly screenWidth: number
  readonly screenHeight: number
  readonly devicePixelRatio: number
  readonly userAgent: string
  readonly innerWidth: number
  readonly innerHeight: number
}

/**
 * True when DevTools device mode overrides a Phone or Tablet page (025-FR-013,
 * rewritten for #499): its `screen.width` or `screen.height`, its
 * `devicePixelRatio` ({@link pixelRatioShowsDevice}), or its user agent
 * differs from the preset's device. Never `innerWidth`, which the page's own viewport tag
 * changes; a DevTools device identical to the preset's is no override.
 */
export function isDeviceOverride(device: DeviceProfileId, facts: PageDeviceFacts, zoomFactor: number): boolean {
  const profile = DEVICE_PROFILES[device]
  const zoom = zoomFactor > 0 ? zoomFactor : 1
  return (
    facts.screenWidth !== profile.width ||
    facts.screenHeight !== profile.height ||
    !pixelRatioShowsDevice(facts.devicePixelRatio, zoom, profile.deviceScaleFactor) ||
    facts.userAgent !== profile.userAgent
  )
}

/**
 * Whether a page's `devicePixelRatio` shows a device of `deviceScaleFactor` at page zoom `zoomFactor`:
 * the ratio itself, or the ratio over the zoom. Under Erfana's device mode the zoom keys leave the emulated
 * ratio as it is (measured, Electron 44.9.3: 3 at 110%), while a ratio that follows the zoom is the device's
 * times the zoom; either one within {@link DEVICE_PIXEL_RATIO_TOLERANCE}.
 */
export function pixelRatioShowsDevice(devicePixelRatio: number, zoomFactor: number, deviceScaleFactor: number): boolean {
  const zoom = zoomFactor > 0 ? zoomFactor : 1
  return (
    Math.abs(devicePixelRatio - deviceScaleFactor) <= DEVICE_PIXEL_RATIO_TOLERANCE ||
    Math.abs(devicePixelRatio / zoom - deviceScaleFactor) <= DEVICE_PIXEL_RATIO_TOLERANCE
  )
}

/**
 * The preset whose device the facts show (025-FR-013, #499 addition D6): the applied preset when its profile
 * matches, else its rotation partner's – a DevTools rotate of the same device is still that device – else
 * `null` (another DevTools device). `id` must be a device preset.
 */
export function matchedPreset(id: WidthPresetId, facts: PageDeviceFacts, zoomFactor: number): WidthPresetId | null {
  const device = widthPreset(id).device
  if (device === null) return null
  if (!isDeviceOverride(device, facts, zoomFactor)) return id
  const partner = rotationPartner(device)
  return isDeviceOverride(partner, facts, zoomFactor) ? null : presetOfDevice(partner)
}

/**
 * The preset record of a capture from the facts read with it (025-FR-013,
 * 025-FR-033): at Phone and Tablet under device mode the device check
 * ({@link isDeviceOverride}); at Full width, and in the width-only fallback
 * (`widthOnly`), the width check ({@link widthPresetRecord}) against the
 * width Erfana set. Without facts (not read, or the page frozen) the preset. A DevTools rotate of the applied
 * device records its partner ({@link matchedPreset}).
 */
export function deviceRecord(
  id: WidthPresetId,
  facts: PageDeviceFacts | null,
  page: { readonly zoomFactor: number; readonly panelWidth: number; readonly widthOnly: boolean }
): WidthPresetRecord {
  const preset: WidthPresetRecord = { kind: 'preset', name: widthPreset(id).recordName }
  if (facts === null) return preset
  const device = widthPreset(id).device
  if (device === null || page.widthOnly) {
    return widthPresetRecord(id, { innerWidth: facts.innerWidth, innerHeight: facts.innerHeight, zoomFactor: page.zoomFactor }, page.panelWidth)
  }
  const matched = matchedPreset(id, facts, page.zoomFactor)
  return matched === null ? { kind: 'none', width: facts.innerWidth, height: facts.innerHeight } : { kind: 'preset', name: widthPreset(matched).recordName }
}

/**
 * The preset record for the context file: the preset's name, or `none` with
 * the size the page reports when device mode overrides it.
 */
export function widthPresetRecord(
  id: WidthPresetId,
  page: { readonly innerWidth: number; readonly innerHeight: number; readonly zoomFactor: number },
  panelWidth: number
): WidthPresetRecord {
  const setWidth = presetViewWidth(id, panelWidth)
  if (isDeviceModeOverride(page.innerWidth, page.zoomFactor, setWidth)) {
    return { kind: 'none', width: page.innerWidth, height: page.innerHeight }
  }
  return { kind: 'preset', name: widthPreset(id).recordName }
}
