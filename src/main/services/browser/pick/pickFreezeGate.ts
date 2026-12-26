// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The capture's reads before the freeze that follows every confirm (#509,
 * plan D10; ADR 0008 decision 3). Kept out of `BrowserTabPick.ts`, which
 * runs the steps:
 *
 * 1. the menu shows with the still image (`captured`);
 * 2. the reads run – the source hints within their own 750 ms budget
 *    (`capture/sourceHints.ts`, 025-FR-053); the facts, the render moment
 *    and every chain entry's facts until done or until
 *    {@link CAPTURE_READS_DEADLINE_MS} ({@link readsBeforeFreeze});
 * 3. the page-call gate closes (`pickCdp.ts` `PageCallGate`): no new page
 *    function goes out, and reads cut off at the deadline resolve to the
 *    snapshot, marked not read (`BrowserCapture.cutReads`); only then does
 *    the menu get the summary again (`readsDone`), so it shows what a send
 *    reads;
 * 4. the page freezes once no page function is in flight, waiting up to
 *    {@link FREEZE_DRAIN_MS}; with one still in flight the page's main thread
 *    is blocked, and the freeze is skipped for this capture – the still
 *    image stays and input stays dropped.
 */
import type { Clock } from '../../../../shared/clock'
import { logger } from '../../LoggingService'
import type { BrowserCapture } from '../capture/BrowserCapture'
import type { PageCallGate } from './pickCdp'

/** Longest the facts, render moment and prefetch may run after `captured` before the gate closes. */
export const CAPTURE_READS_DEADLINE_MS = 1_500

/** Longest the freeze waits, gate closed, for page functions still in flight. */
export const FREEZE_DRAIN_MS = 250

/**
 * Run the reads a freeze needs first. Resolves `true` when they all
 * finished, `false` at {@link CAPTURE_READS_DEADLINE_MS} – the caller then
 * cuts them off. Never rejects; a read that keeps running is not cancelled
 * here (the gate stops what it may still send).
 */
export function readsBeforeFreeze(capture: BrowserCapture, clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>): Promise<boolean> {
  return inDeadline(Promise.all([capture.facts().catch(() => undefined), capture.hints(), capture.renderMoment(), capture.prefetchAll()]), clock)
}

/** Whether `work` settled by {@link CAPTURE_READS_DEADLINE_MS}: a page that hangs never holds the freeze. Never rejects. */
function inDeadline(work: Promise<unknown>, clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = clock.setTimeout(() => resolve(false), CAPTURE_READS_DEADLINE_MS)
    const done = (): void => {
      clock.clearTimeout(deadline)
      resolve(true)
    }
    work.then(done, done)
  })
}

export interface FreezeAfterReadsDeps {
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
  readonly gate: PageCallGate
  /** Whether the capture is still held with its menu or dialog open. */
  readonly holds: () => boolean
  /** The reads finished or were cut off: the menu gets the summary again. */
  readonly readsDone: () => void
  /** Resolves once the line under the menu is on screen: a paused page paints nothing new. Never rejects. */
  readonly drawn?: () => Promise<unknown>
  /** Pause the page now. */
  readonly freeze: () => Promise<void>
}

/** Steps 2 to 4 above for `capture`. Never rejects. */
export async function freezeAfterReads(capture: BrowserCapture, deps: FreezeAfterReadsDeps): Promise<void> {
  const [inTime] = await Promise.all([readsBeforeFreeze(capture, deps.clock), inDeadline(deps.drawn?.() ?? Promise.resolve(), deps.clock)])
  const holds = deps.holds()
  // Gate and cut first, so the summary the menu gets is the one the send reads (QG-8 F9).
  if (holds) {
    deps.gate.close()
    if (!inTime) capture.cutReads()
  }
  deps.readsDone()
  if (!holds) return
  if (!(await deps.gate.drained(FREEZE_DRAIN_MS, deps.clock))) {
    logger.info('Browser pick: freeze skipped – a page call is still running', { pending: deps.gate.pending })
    return
  }
  if (deps.holds()) await deps.freeze()
}
