// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The log line a browser tab writes each time main moves keyboard focus into
 * its page (spec 025, 025-AC-063 diagnostics; the companion of
 * `focusDropLog.ts`). A page that takes focus nobody asked for blurs the
 * address bar (`BrowserPanel` `releaseAddress`) – Linux e2e, 13–14 Dec 2026 –
 * and the line names which of main's calls did it:
 *
 * - `request`: `TabPageFocus.request`, the page shown (a renderer `focusPage`,
 *   a refocus after an overlay);
 * - `shown`: `TabPageFocus.shownChanged`, a waiting request fulfilled as the
 *   page came back into its window;
 * - `routing`: the routing's `focus` effect with target `page`;
 * - `mouse`: the mouse router (a press on the page).
 *
 * Rate-capped per tab like `focusDropLog.ts`, with the same burst and window.
 * The context carries ids, booleans and counts only: never a URL, a title or
 * anything else of the page.
 */
import { logger } from '../../LoggingService'
import { FOCUS_DROP_LOG_BURST, FOCUS_DROP_LOG_WINDOW_MS } from './focusDropLog'

/** Which of main's calls moved focus into the page. */
export type FocusSource = 'request' | 'shown' | 'routing' | 'mouse'

/** A context value: an id, a flag or a count, never page content. */
type FocusSourceValue = string | number | boolean

/** One tab's focus-source log, rate-capped. */
export class FocusSourceLog {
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
   * Write one info line for a focus move into the page, unless this window's
   * burst is used up; a later line carries `suppressed`, the count skipped.
   *
   * @param source - Which call moved focus
   * @param context - Ids and flags only
   */
  report(source: FocusSource, context: Readonly<Record<string, FocusSourceValue>> = {}): void {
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
    logger.info('Browser tab page focus moved', { tabId: this.tabId, source, ...context, ...suppressed })
  }
}

/**
 * A new log for the tab `tabId`, as the callback a focus module is given: it reports the source alone.
 * `before` runs first on each report (the window's key guard lets go, engine plan A4).
 */
export function focusSourceReporter(tabId: string, before?: () => void): (source: FocusSource) => void {
  const log = new FocusSourceLog(tabId)
  return (source) => {
    before?.()
    log.report(source)
  }
}
