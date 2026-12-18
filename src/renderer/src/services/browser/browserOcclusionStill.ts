// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The still picture behind an occluded browser page (#530 plan slice 3, UAT 6,
 * QG A1).
 *
 * A browser page is a native view drawn above all of Erfana's DOM, so the
 * native-view guard hides it under any overlay that covers it. Main keeps no
 * cached frame for a browser page (the HTML preview has one), so a bare hide
 * left Erfana's empty background where the page was – the UAT 6 bug. This
 * subscriber puts the page's still picture there first:
 *
 * - it hears the guard's occlusion result (`IOverlayGuard.subscribeOcclusion`:
 *   the browser views an overlay covers now);
 * - a tab entering that set is held with {@link OCCLUSION_STILL_HOLDER}
 *   (`browserStill.hold`, which captures, paints and covers the page); a tab
 *   leaving it is released;
 * - it publishes a synchronous per-tab state – `pending`, then `shown` or
 *   `failed` – that the guard reads ({@link OcclusionStillSource}).
 *
 * The guard stays the single owner of show/hide: it hides an occluded page
 * once the state is `shown` or `failed`, or once its own wait runs out. This
 * module never calls into the guard: it reacts a microtask after a guard
 * notification, and it emits only when a capture settles, so a recompute never
 * re-enters itself through here.
 *
 * Holders are named in `browserStill`, so this one shares the picture with a
 * browser-owned surface (the page menu, the Select menu) that already holds it.
 */
import type { OcclusionStillSource, OcclusionStillState } from '../preview/nativeViewKinds'
import { logger } from '../../utils/logger'
import { browserStill, type BrowserStill } from './browserStill'

/** The `browserStill` holder name of the overlay-occlusion picture. */
export const OCCLUSION_STILL_HOLDER = 'occluder'

/** What {@link BrowserOcclusionStill.connect} listens to: the guard's occlusion result. */
export interface OcclusionResultSource {
  subscribeOcclusion: (listener: (viewIds: ReadonlySet<string>) => void) => () => void
}

/** The subscriber: the guard's still-state source plus its connection to the guard. */
export interface BrowserOcclusionStill extends OcclusionStillSource {
  /**
   * Start following `source`. Disconnecting releases every picture this
   * module holds.
   *
   * @param source - The guard
   * @returns The disconnect
   */
  connect: (source: OcclusionResultSource) => () => void
}

/**
 * Builds the subscriber over the still path.
 *
 * @param still - The hold and release of `browserStill`
 * @returns {@link BrowserOcclusionStill}
 *
 * @example
 * ```ts
 * const occlusionStill = createBrowserOcclusionStill(browserStill)
 * const disconnect = occlusionStill.connect(guard)
 * occlusionStill.stateOf('browser-tab-1') // 'pending' | 'shown' | 'failed' | null
 * ```
 */
export function createBrowserOcclusionStill(still: Pick<BrowserStill, 'hold' | 'release'>): BrowserOcclusionStill {
  const states = new Map<string, OcclusionStillState>()
  /** Per held tab, the hold it is waiting on; a settled answer for an older hold is ignored. */
  const holds = new Map<string, number>()
  const listeners = new Set<() => void>()
  let wanted: ReadonlySet<string> = new Set()
  let scheduled = false
  let lastHold = 0

  const emit = (): void => {
    for (const listener of [...listeners]) listener()
  }

  const settle = (tabId: string, hold: number, state: OcclusionStillState): void => {
    if (holds.get(tabId) !== hold) return
    states.set(tabId, state)
    emit()
  }

  const release = (tabId: string): void => {
    holds.delete(tabId)
    states.delete(tabId)
    still.release(tabId, OCCLUSION_STILL_HOLDER)
  }

  const reconcile = (): void => {
    scheduled = false
    for (const tabId of [...holds.keys()]) {
      if (!wanted.has(tabId)) release(tabId)
    }
    for (const tabId of wanted) {
      if (holds.has(tabId)) continue
      const hold = ++lastHold
      holds.set(tabId, hold)
      // Not emitted: the guard already treats a view with no state as waiting.
      states.set(tabId, 'pending')
      still.hold(tabId, OCCLUSION_STILL_HOLDER).then(
        (shown) => settle(tabId, hold, shown ? 'shown' : 'failed'),
        (error: unknown) => {
          logger.warn('Browser occlusion still failed', { error: error instanceof Error ? error.message : String(error) })
          settle(tabId, hold, 'failed')
        }
      )
    }
  }

  return {
    stateOf: (tabId) => states.get(tabId) ?? null,

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    connect: (source) => {
      const off = source.subscribeOcclusion((viewIds) => {
        wanted = new Set(viewIds)
        // Out of the guard's call: releasing lifts a cover, which the guard hears.
        if (scheduled) return
        scheduled = true
        queueMicrotask(reconcile)
      })
      return () => {
        off()
        wanted = new Set()
        reconcile()
      }
    }
  }
}

/** The production subscriber, over `browserStill`. */
export const browserOcclusionStill: BrowserOcclusionStill = createBrowserOcclusionStill(browserStill)
