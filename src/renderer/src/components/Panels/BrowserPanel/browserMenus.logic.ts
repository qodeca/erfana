// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The words of the browser tab's two menus (spec 025, 025-FR-057, 025-FR-008,
 * 025-FR-012, 025-FR-023; deck *Page right-click menu* and *More menu
 * items*). Pure: no React, no IPC – the components bind the actions.
 */
import type { ContextActionRequest } from '../../../../../shared/ipc/browser-tab-bridge-types'
import type { OriginPartsPayload } from '../../../../../shared/ipc/browser-tab-schema'
import { presetChange, WIDTH_PRESETS, type PresetChange, type PresetChangeContext, type WidthPresetId } from '../../../../../shared/browser/widthPresets'
import { DEVICE_PROFILES, type DeviceIdentityId } from '../../../../../shared/browser/deviceProfiles'
import { ZOOM_MAX_PERCENT, ZOOM_MIN_PERCENT } from '../../../../../shared/browser/zoomSteps'
import { hostText } from '../../../../../shared/browser/originFormat'

export type ContextAction = ContextActionRequest['action']

/**
 * Where a point of the page view – view px from its top-left, as main sends a menu's point – lies in the window.
 * At a width preset narrower than the page area (Phone, Tablet) the page view sits centred in the area, as the
 * still image does (plan D12), so the point moves right by half the room left beside it.
 *
 * @param point - The point in the page view
 * @param area - The page area's window position and width
 * @param pageWidth - The page view's width in the same px (the still image's); a wider one fills the area
 * @returns The point in the window
 */
export function pageViewPointInWindow(
  point: { readonly x: number; readonly y: number },
  area: { readonly left: number; readonly top: number; readonly width: number },
  pageWidth: number
): { x: number; y: number } {
  const inset = (area.width - Math.min(pageWidth, area.width)) / 2
  return { x: area.left + inset + point.x, y: area.top + point.y }
}

/** The page menu's item names (spec-fixed, deck *Items*). */
export const CONTEXT_ACTION_LABELS: Readonly<Record<ContextAction, string>> = {
  back: 'Back',
  forward: 'Forward',
  reload: 'Reload',
  copy: 'Copy',
  paste: 'Paste',
  selectAll: 'Select all',
  openLinkInNewTab: 'Open link in new tab',
  openLinkInSystemBrowser: 'Open link in system browser',
  copyLinkAddress: 'Copy link address',
  copyImage: 'Copy image',
  openImageInNewTab: 'Open image in new tab',
  pickThisElement: 'Select this element',
  inspect: 'Inspect'
}

/**
 * The hint beside a page-menu item (deck): ⌘[ ⌘] ⌘R ⌘C ⌘V ⌘A on macOS,
 * Alt+← Alt+→ Ctrl+R Ctrl+C Ctrl+V Ctrl+A elsewhere, Inspect F12. **Select this
 * element has no hint** (M-35); link and image items have none.
 *
 * @param action - The item
 * @param mac - Whether the platform is macOS
 * @returns The hint, or `undefined`
 */
export function contextActionShortcut(action: ContextAction, mac: boolean): string | undefined {
  const mod = mac ? '⌘' : 'Ctrl+'
  switch (action) {
    case 'back':
      return mac ? '⌘[' : 'Alt+←'
    case 'forward':
      return mac ? '⌘]' : 'Alt+→'
    case 'reload':
      return `${mod}R`
    case 'copy':
      return `${mod}C`
    case 'paste':
      return `${mod}V`
    case 'selectAll':
      return `${mod}A`
    case 'inspect':
      return 'F12'
    default:
      return undefined
  }
}

/** Where a separator goes: before the first item of each group after the first. */
const GROUP_OF: Readonly<Record<ContextAction, number>> = {
  back: 0,
  forward: 0,
  reload: 0,
  copy: 1,
  paste: 1,
  selectAll: 1,
  openLinkInNewTab: 2,
  openLinkInSystemBrowser: 2,
  copyLinkAddress: 2,
  copyImage: 3,
  openImageInNewTab: 3,
  pickThisElement: 4,
  inspect: 4
}

/** Whether the item edits the page as its keys do: the engine does that only for a page that has the window's focus. */
export function needsPageFocus(action: ContextAction): boolean {
  return action === 'copy' || action === 'paste' || action === 'selectAll'
}

/** One entry of the page menu as the component draws it. */
export type PageMenuEntry = { readonly separator: true } | { readonly separator: false; readonly action: ContextAction }

/**
 * The page menu's entries in main's order, with a separator between groups.
 *
 * @param items - What main offered for this menu
 * @returns Entries to draw
 */
export function pageMenuEntries(items: readonly ContextAction[]): PageMenuEntry[] {
  const entries: PageMenuEntry[] = []
  let group: number | null = null
  for (const action of items) {
    if (group !== null && GROUP_OF[action] !== group) entries.push({ separator: true })
    group = GROUP_OF[action]
    entries.push({ separator: false, action })
  }
  return entries
}

/**
 * The link menu's accessible name (OD-12; #530: a menu has no header, so the
 * host line it drew became the name): the link's host through the formatter; a
 * non-web link is named by its scheme (*Link – non-web*).
 *
 * @param origin - The link's origin parts from main, or `null` for a menu without a link
 * @returns The name, or `undefined`
 */
export function linkMenuName(origin: OriginPartsPayload | null): string | undefined {
  if (origin === null) return undefined
  if (origin.kind === 'web') return hostText(origin)
  if (origin.kind === 'file') return 'Local file'
  return origin.scheme === 'mailto' ? 'mailto: link – opens your email app' : `${origin.scheme}: link – opens another app`
}

/** One page-width choice: its group is the identity it presents (`full` for Full width) – separators go between groups. */
export interface WidthPresetItem {
  readonly id: WidthPresetId
  readonly label: string
  readonly group: 'full' | DeviceIdentityId
  readonly reason?: string
}

/** What each outcome of choosing a device preset says after the device's name (#499 addition, plan-landscape § 1.1). */
const REASON_TAIL: Readonly<Record<PresetChange, string>> = {
  reload: 'mobile, touch, reloads the page',
  rotate: 'turns the device, no reload',
  dormant: 'mobile, touch, applies to the next page',
  joinReload: 'mobile, touch, joins the reload under way',
  none: 'mobile, touch'
}

/**
 * The page-width choices of the pick row's button and of More (deck *Width presets*): label, group, and for a
 * device preset the reason line naming the Chrome device and what choosing it does now – read from
 * `presetChange`, the rule main applies, so the line never promises another outcome (#499 addition, D9).
 *
 * @param current - The chosen preset (`state.widthPreset`)
 * @param ctx - From the tab state: `reloading` is `presetReloading === true`, `dormant` is `erfanaPage !== null`
 */
export function widthPresetItems(current: WidthPresetId, ctx: PresetChangeContext): readonly WidthPresetItem[] {
  // WIDTH_PRESETS is in menu order already: Full first, as the deck orders the group, rotation partners together.
  return WIDTH_PRESETS.map(preset => {
    if (preset.device === null) return { id: preset.id, label: preset.label, group: 'full' }
    const profile = DEVICE_PROFILES[preset.device]
    const reason = `${profile.deviceName} – ${REASON_TAIL[presetChange(current, preset.id, ctx)]}`
    return { id: preset.id, label: preset.label, group: profile.identity, reason }
  })
}

/**
 * The shrink-to-fit scale (#497) in whole percent for the width preset
 * button, or `null` when the page is drawn at its own size. Kept within
 * 1–99, so a scaled page never reads "100%".
 *
 * @param fitScale - `state.fitScale`: below 1 while scaled, absent otherwise
 *
 * @example
 * ```ts
 * fitPercent(0.7234) // 72
 * fitPercent(undefined) // null
 * ```
 */
export function fitPercent(fitScale: number | undefined): number | null {
  if (fitScale === undefined || !(fitScale > 0 && fitScale < 1)) return null
  return Math.min(99, Math.max(1, Math.round(fitScale * 100)))
}

/**
 * How large the page is drawn, in percent of its CSS px: its zoom times the
 * shrink-to-fit scale (#497). The still image's outline and the pick panel's
 * anchor use it.
 *
 * @param state - The tab's state, or `null` (100%)
 */
export function drawnPercent(state: { readonly zoomPercent: number; readonly fitScale?: number } | null): number {
  if (state === null) return 100
  return state.zoomPercent * (state.fitScale ?? 1)
}

/** Whether zoom can step further in `step`'s direction from `percent`. */
export function canZoom(percent: number, step: 'in' | 'out'): boolean {
  return step === 'in' ? percent < ZOOM_MAX_PERCENT : percent > ZOOM_MIN_PERCENT
}

/** The find row's count (deck *Find – count*, spec-fixed "N of M"). */
export function findCount(result: { active: number; total: number } | undefined): string {
  return result === undefined ? '' : `${result.active} of ${result.total}`
}
