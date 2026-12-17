// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Refinement before a confirm and the held capture while the Select menu or
 * the dialog is open (spec 025, 025-FR-027, 025-FR-030; solution design
 * § 6.1). Kept out of `BrowserTabPick.ts`.
 *
 * - {@link liveStep}: one Up or Down before a confirm, on the hovered
 *   element's chain of the live page. Once the menu is open the arrows move
 *   between its items and a held capture is never refined (plan D34).
 * - {@link closeEvent}: which routing event a `closePick` reason is.
 * - {@link navigationKind}: a reload or a navigation elsewhere under the
 *   held capture (plan D32).
 */
import { DEFAULT_DOUBLE_CLICK_MS, type PickSurface, type RoutingEvent } from '../../../../shared/browser/routingState'
import type { ClosePickReason } from '../../../../shared/ipc/browser-tab-pick-schema'
import type { NavigationKind } from '../capture/BrowserCapture'
import type { PickNode } from './pickCdp'
import type { ElementChain } from './pickElement'

/**
 * One Up (`parent`) or Down (`child`) step before a confirm (025-FR-027),
 * from `index` on the hovered element's `chain` (`null`: at the hovered
 * element; a `null` chain could not be read). Answers the element to outline
 * and the new index (`null` again back at the hovered element), or the note
 * the step shows instead.
 */
export function liveStep(
  chain: ElementChain | null,
  index: number | null,
  move: 'parent' | 'child'
): { readonly node: PickNode; readonly index: number | null } | { readonly note: 'elementGone' | 'topOfPage' | 'backAtStart' } {
  if (chain === null) return { note: 'elementGone' }
  const last = chain.entries.length - 1
  const at = index ?? last
  const next = move === 'parent' ? at - 1 : at + 1
  if (next < 0) return { note: 'topOfPage' }
  if (next > last) return { note: 'backAtStart' }
  const node = chain.entries[next].node
  if (node === null) return { note: 'elementGone' }
  return { node, index: next === last ? null : next }
}

/**
 * The routing event of a `closePick` reason while `surface` is open, `now` the close's time: a send's stray second
 * key confirm is dropped within the double-click interval after it (`ignoreKeyConfirmsUntil`).
 */
export function closeEvent(reason: ClosePickReason, surface: PickSurface, now: number): RoutingEvent {
  switch (reason) {
    case 'sent':
      return { type: 'sent', now, doubleClickMs: DEFAULT_DOUBLE_CLICK_MS }
    case 'tabHidden':
      return { type: 'endSilently' }
    case 'focusLeft':
      return { type: 'focusOut' }
    default:
      if (surface === 'dialog') return { type: 'dialogClose' }
      return { type: 'menuClose', reason: reason === 'toolbar' ? 'toolbarClick' : 'esc' }
  }
}

/** `url` without its fragment; an unparsable one cut at its first `#`. */
function withoutFragment(url: string): string {
  try {
    const parsed = new URL(url)
    parsed.hash = ''
    return parsed.href
  } catch {
    return url.split('#')[0]
  }
}

/**
 * How the top document's commit at `committed` relates to the capture taken
 * at `captured` (plan D32): the same address, fragment aside, is a
 * `reload`; anything else is `elsewhere`.
 */
export function navigationKind(captured: string, committed: string): NavigationKind {
  return withoutFragment(captured) === withoutFragment(committed) ? 'reload' : 'elsewhere'
}
