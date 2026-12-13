// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The wait every launch fixture makes before it hands a window to a test: the
 * app shell (the activity bar) is drawn.
 *
 * A timeout here has two very different causes, and the bare Playwright error
 * cannot tell them apart:
 *
 * - the app is slow or stuck – what this wait exists to catch;
 * - the machine paused – the CI host, VM or container stopped running every
 *   process for a while. The wait's wall-clock budget runs out during the
 *   pause and the timer fires the moment the machine resumes, before the app
 *   has had any CPU time to draw. Linux CI run 49085376869 (2026-12-13) was
 *   this: tests on BOTH workers ran 3–5× their usual time in the same minutes,
 *   one launch hit this wait, and the window showed the full, healthy UI a few
 *   seconds after the timeout.
 *
 * So the error also reports the longest pause of the test runner's OWN event
 * loop during the wait. The runner is idle while it waits, so a long pause
 * there means the machine stalled; a short one means the app was slow.
 */

import type { Page } from '@playwright/test'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { byTestId } from '../utils/locators'

/** How long a launched app gets to draw its shell after `domcontentloaded`. */
export const APP_SHELL_TIMEOUT_MS = 10_000

/** Tick interval of the runner's pause watch. */
const LOOP_SAMPLE_MS = 20

/** A runner pause at least this long is reported as a machine stall. */
const MACHINE_STALL_MS = 1_000

/**
 * The note appended to a timed-out wait.
 *
 * @param waitedMs - Wall-clock time the wait took
 * @param longestPauseMs - Longest gap between the runner's event-loop samples
 */
export function describeAppShellTimeout(waitedMs: number, longestPauseMs: number): string {
  const verdict =
    longestPauseMs >= MACHINE_STALL_MS
      ? 'the test runner is idle while it waits, so a pause that long means the machine ' +
        '(CI host, VM or container) stalled, not the app'
      : 'the test runner ran normally, so the app itself was slow or stuck'
  return (
    `\n[app shell] the activity bar was not visible after ${waitedMs} ms. ` +
    `Longest pause of the test runner's own event loop during the wait: ${longestPauseMs} ms – ${verdict}.`
  )
}

/**
 * Watch the test runner's own event loop for pauses, from now until `stop()`.
 *
 * Hand-rolled rather than `perf_hooks.monitorEventLoopDelay`: that monitor
 * drops a pause that comes before its first sample, and `stop()` here also
 * counts the gap since the last tick, so a pause that ends just as the wait
 * times out is not lost.
 *
 * @returns `stop()`, which ends the watch (safe to call twice) and gives the
 *   longest pause in ms
 */
function watchRunnerPauses(): { stop: () => number } {
  let last = performance.now()
  let longest = 0
  const timer = setInterval(() => {
    const now = performance.now()
    longest = Math.max(longest, now - last)
    last = now
  }, LOOP_SAMPLE_MS)
  return {
    stop: () => {
      clearInterval(timer)
      return Math.round(Math.max(longest, performance.now() - last))
    }
  }
}

/**
 * Wait until the app shell is drawn in `window`.
 *
 * @throws Playwright's TimeoutError after {@link APP_SHELL_TIMEOUT_MS}, its
 *   message extended by {@link describeAppShellTimeout}
 */
export async function waitForAppShell(window: Page): Promise<void> {
  const pauses = watchRunnerPauses()
  const started = performance.now()
  try {
    await byTestId(window, TEST_IDS.ACTIVITY_BAR).waitFor({ state: 'visible', timeout: APP_SHELL_TIMEOUT_MS })
  } catch (error) {
    if (error instanceof Error) {
      error.message += describeAppShellTimeout(Math.round(performance.now() - started), pauses.stop())
    }
    throw error
  } finally {
    pauses.stop() // idempotent: clearing a cleared interval is a no-op
  }
}
