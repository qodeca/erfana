// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The log line a browser tab writes when a request to focus its page comes
 * to nothing (spec 025, 025-AC-070 diagnostics).
 *
 * Focus requests arrive over IPC from the renderer, so a renderer stuck in a
 * loop could ask many times a second. A fixed window lets a short burst
 * through – the lines that explain one failure usually come together – and
 * drops the rest, counting them into the next line written.
 *
 * The context carries ids, booleans and counts only: never a URL, a title or
 * anything else of the page.
 */
import { logger } from '../../LoggingService'

/** Lines written per window, per tab. */
export const FOCUS_DROP_LOG_BURST = 5
/** Window length in milliseconds. */
export const FOCUS_DROP_LOG_WINDOW_MS = 10_000

/**
 * Why a focus request came to nothing, as logged. `window-inactive`: the page was shown, but its window never became
 * the active one within the time limit – the user is in another app, or the platform did not report the window active.
 */
export type FocusDropReason = 'detached' | 'destroyed' | 'not-taken' | 'window-inactive'

/** A focus-drop context value: an id, a flag or a count, never page content. */
type FocusDropValue = string | number | boolean

/** One tab's focus-drop log, rate-capped. */
export class FocusDropLog {
  private windowStart = Number.NEGATIVE_INFINITY
  private written = 0
  private suppressed = 0

  /**
   * @param tabId - The tab's internal id (`browser-tab-N`), carried on every line
   * @param now - Monotonic clock in milliseconds
   */
  constructor(
    private readonly tabId: string,
    private readonly now: () => number = () => performance.now()
  ) {}

  /**
   * Write one line for a dropped focus request, unless this window's burst
   * is used up; a later line carries `suppressed`, the count skipped.
   *
   * @param level - `info` for an expected race, `warn` for focus that did not take
   * @param reason - Where the request was lost
   * @param context - Ids and flags only
   */
  report(level: 'info' | 'warn', reason: FocusDropReason, context: Readonly<Record<string, FocusDropValue>> = {}): void {
    const at = this.now()
    if (at - this.windowStart >= FOCUS_DROP_LOG_WINDOW_MS) {
      this.windowStart = at
      this.written = 0
    }
    if (this.written >= FOCUS_DROP_LOG_BURST) {
      this.suppressed += 1
      return
    }
    this.written += 1
    const suppressed = this.suppressed > 0 ? { suppressed: this.suppressed } : {}
    this.suppressed = 0
    logger[level]('Browser tab page focus request dropped', { tabId: this.tabId, reason, ...context, ...suppressed })
  }
}
