// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Start / answer log lines for a browser tab request that a surface waits on –
 * the still image under a menu and the address suggestions (spec 025,
 * 025-FR-054, 025-FR-064).
 *
 * Both requests have no timeout on purpose: a surface opens only once they
 * answer. When one never does (a capture of a page that left the window draws
 * no frame on Linux), the surface silently never opens; these lines name the
 * request that hung and for how long. {@link REQUEST_STALL_LOG_MS} only adds a
 * "not answered" line – the request keeps waiting, nothing is cancelled.
 *
 * Logging contract (025-FR-064): the caller passes only the event name, the tab
 * id and internal codes (the holder's name, an error code). Typed text, URLs and
 * page content never go in. Durations are numbers measured here.
 *
 * Main and renderer run the same code; each passes its own logger and clock.
 * A frequent request (the suggestions, one per keystroke) logs `started` and
 * `answered` at debug; `not answered` and `failed` stay at warn, so the stall
 * line alone names a hung request in an info-level log.
 */
import type { Clock, TimerHandle } from '../clock'

/** How long a request may go unanswered before a "not answered" line is logged; it keeps waiting. */
export const REQUEST_STALL_LOG_MS = 5000

/** Fields of a request line: internal codes and numbers only, never user data. */
export type RequestLogFields = Readonly<Record<string, string | number>>

/** The levels a request line uses. */
export interface RequestLogger {
  debug(message: string, context?: Record<string, unknown>): void
  info(message: string, context?: Record<string, unknown>): void
  warn(message: string, context?: Record<string, unknown>): void
}

/** The level of the `started` and `answered` lines. */
export type RequestProgressLevel = 'info' | 'debug'

/** One logged request. Settle it once; later calls are ignored. */
export interface TimedRequest {
  /** The request answered; `fields` adds codes or counts of the answer (`{ outcome: 'still' }`). */
  answered(fields?: RequestLogFields): void
  /** The request failed with `code` (an error name or a fixed reason, never a message with user data). */
  failed(code: string): void
}

/**
 * Logs `<event> started` now, `<event> not answered` after {@link REQUEST_STALL_LOG_MS},
 * and `<event> answered` / `<event> failed` with the time it took.
 *
 * @param event - The event name, e.g. `Browser still request`
 * @param fields - Tab id and internal codes
 * @param log - The process's logger
 * @param clock - The process's clock
 * @param progressLevel - Level of `started` / `answered`: `debug` for a request made on every keystroke
 * @returns The handle to settle
 *
 * @example
 * ```ts
 * const timing = startTimedRequest('Browser still request', { tabId, holder }, logger, realClock)
 * try { const answer = await capture(); timing.answered({ outcome: 'still' }) }
 * catch (error) { timing.failed(errorCode(error)); throw error }
 * ```
 */
export function startTimedRequest(
  event: string,
  fields: RequestLogFields,
  log: RequestLogger,
  clock: Clock,
  progressLevel: RequestProgressLevel = 'info'
): TimedRequest {
  const startedAt = clock.now()
  let settled = false
  const progress = (message: string, context: Record<string, unknown>): void =>
    progressLevel === 'debug' ? log.debug(message, context) : log.info(message, context)
  progress(`${event} started`, { ...fields })
  const stall: TimerHandle = clock.setTimeout(() => {
    log.warn(`${event} not answered`, { ...fields, afterMs: clock.now() - startedAt })
  }, REQUEST_STALL_LOG_MS)
  const settle = (): number | null => {
    if (settled) return null
    settled = true
    clock.clearTimeout(stall)
    return clock.now() - startedAt
  }
  return {
    answered: (answer = {}) => {
      const durationMs = settle()
      if (durationMs !== null) progress(`${event} answered`, { ...fields, ...answer, durationMs })
    },
    failed: code => {
      const durationMs = settle()
      if (durationMs !== null) log.warn(`${event} failed`, { ...fields, error: code, durationMs })
    }
  }
}

/**
 * The code to log for a thrown value: its error name, never its message (a message can carry user data).
 *
 * @param error - What was thrown
 * @returns `error.name` for an `Error`, else `'unknown'`
 */
export function requestErrorCode(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown'
}
