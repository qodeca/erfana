// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The held capture while the Select menu or the dialog is open (spec 025,
 * 025-FR-030; solution design § 6.1). Kept out of `BrowserTabPick.ts`. The
 * arrows before a confirm are `pickWalk.ts`.
 *
 * - {@link closeEvent}: which routing event a `closePick` reason is.
 * - {@link navigationKind}: a reload or a navigation elsewhere under the
 *   held capture (plan D32).
 */
import { DEFAULT_DOUBLE_CLICK_MS, type PickSurface, type RoutingEvent } from '../../../../shared/browser/routingState'
import type { ClosePickReason } from '../../../../shared/ipc/browser-tab-pick-schema'
import type { NavigationKind } from '../capture/BrowserCapture'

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
