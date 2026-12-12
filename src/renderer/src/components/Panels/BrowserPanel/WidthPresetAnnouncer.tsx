// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tab's always-mounted, visually hidden polite region for a
 * page-width change (spec 025, 025-FR-012; design § Announcements; #499
 * addition, D10). The width button changes silently otherwise, and it leaves
 * the pick row in some tiers, so it cannot host the region itself.
 *
 * When the active tab's chosen preset changes it says "Page width: {label}."
 * – and for a rotation of the same device, which applies in place
 * (`presetChange` with the state before the change), "Page width: {label}.
 * Turned without reloading.", the outcome a user would not expect. Nothing for
 * a cancelled change: the chosen preset falling back as the preset reload
 * ends is a **Stay** at the leave-page prompt (a reload that runs keeps the
 * chosen preset), which the user just answered. Nothing on mount or on a tab
 * switch: the "seen" preset starts over when `tabId`
 * changes. Each sentence replaces the region's child under a new key, so the
 * same sentence said twice in a row is still announced (as `PickAnnouncer`).
 */
import { useState } from 'react'
import { presetChange, widthPreset, type WidthPresetId } from '../../../../../shared/browser/widthPresets'
import type { BrowserTabState } from '../../../stores/useBrowserTabStore'
import { BROWSER_TEST_IDS } from './browserTestIds'

/** What the region reads of the tab state. */
export type WidthAnnounceState = Pick<BrowserTabState, 'widthPreset' | 'presetReloading' | 'erfanaPage'>

/** Props for {@link WidthPresetAnnouncer}. */
export interface WidthPresetAnnouncerProps {
  readonly tabId: string | null
  /** The active tab's state, or `null` before it arrives. */
  readonly state: WidthAnnounceState | null
}

interface Seen {
  readonly tabId: string | null
  readonly state: WidthAnnounceState | null
}

/**
 * The sentence for a change from `prev` to `next`, or `null` when the chosen preset did not change.
 *
 * @param prev - The state before the change; its context decides whether the change was a rotation
 * @param next - The state now
 */
export function widthAnnouncement(prev: WidthAnnounceState, next: WidthAnnounceState): string | null {
  if (prev.widthPreset === next.widthPreset) return null
  // Stay at the leave-page prompt: the reload ended without applying, so the choice was cancelled.
  if (prev.presetReloading === true && next.presetReloading !== true) return null
  const sentence = `Page width: ${widthPreset(next.widthPreset).label}.`
  const ctx = { reloading: prev.presetReloading === true, dormant: prev.erfanaPage !== null }
  return presetChange(prev.widthPreset, next.widthPreset, ctx) === 'rotate' ? `${sentence} Turned without reloading.` : sentence
}

/**
 * Renders the region.
 *
 * @param props - {@link WidthPresetAnnouncerProps}
 * @returns The hidden live region
 */
export function WidthPresetAnnouncer({ tabId, state }: WidthPresetAnnouncerProps): JSX.Element {
  const [seen, setSeen] = useState<Seen>({ tabId, state })
  const [said, setSaid] = useState({ text: '', seq: 0 })
  // A change is said once, adjusted during render (React's pattern for state derived from a change).
  const preset: WidthPresetId | null = state?.widthPreset ?? null
  if (seen.tabId !== tabId) {
    setSeen({ tabId, state })
  } else if ((seen.state?.widthPreset ?? null) !== preset) {
    setSeen({ tabId, state })
    const text = seen.state === null || state === null ? null : widthAnnouncement(seen.state, state)
    if (text !== null) setSaid(prev => ({ text, seq: prev.seq + 1 }))
  } else if (seen.state !== state) {
    // The context of the next change (a reload in flight, an Erfana page) is read from the latest state.
    setSeen({ tabId, state })
  }
  return (
    <span className="erf-brw-hidden" aria-live="polite" data-testid={BROWSER_TEST_IDS.WIDTH_ANNOUNCER}>
      <span key={said.seq}>{said.text}</span>
    </span>
  )
}
