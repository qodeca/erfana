// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * One log line for each confirm in Select mode – a key or a click on the page – with what the routing did with it
 * (issue #720). The routing drops some of them by rule (the page just moved, a capture is being taken), and a
 * dropped one looks like a lost one: nothing is selected. Ids and fixed words only, never anything of the page.
 *
 * No line for a confirm means that it never came here: Select mode was off, or the key went elsewhere.
 */
import type { RoutingEvent, RoutingResult, RoutingState } from '../../../../shared/browser/routingState'
import { logger } from '../../LoggingService'

const TAKEN: ReadonlySet<string> = new Set(['select', 'startCapture', 'seedThenConfirm'])

/** Why the routing in state `s` took no confirm at `now` (`routingState.ts`, `confirmByKey` and `pageClick`). */
function dropReason(s: RoutingState, now: number, click: boolean): string {
  if (s.focus === 'out') return 'focus outside the tab'
  if (!click && s.focus !== 'page') return 'focus not in the page'
  if (s.capturing) return 'a capture is being taken'
  if (click && s.firstClickOnlyFocuses) return 'the first click only focuses'
  if (now < s.clickGuardUntil) return 'the page moved'
  return 'the rest of a double press'
}

/**
 * Log `event` when it is a confirm in Select mode with no menu or dialog open.
 *
 * @param before - The routing state the event met
 * @param result - What the reducer answered; returned as it is
 */
export function reportConfirm(tabId: string, before: RoutingState, event: RoutingEvent, result: RoutingResult): RoutingResult {
  if (event.type !== 'enter' && event.type !== 'openMenu' && event.type !== 'pageClick') return result
  if (!before.pick || before.surface !== 'none') return result
  const click = event.type === 'pageClick' || (event.type === 'openMenu' && event.doubleClickMs !== undefined)
  const taken = result.effects.find((effect) => TAKEN.has(effect.type))
  if (taken !== undefined) logger.info('Browser pick: confirm taken', { tabId, by: event.type, step: taken.type })
  else logger.info('Browser pick: confirm dropped', { tabId, by: event.type, reason: dropReason(before, event.now, click) })
  return result
}
