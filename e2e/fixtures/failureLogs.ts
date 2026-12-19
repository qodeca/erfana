// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Attach the app's own log lines to a test that failed.
 *
 * The app logs into the worker's sandbox home (`appLogsDir(homeDir)`), which
 * the `homeDir` fixture deletes when the worker ends – so on CI a failure's
 * `main.log` was gone before anyone could read it. The launch fixtures mark
 * the end of each log file before the app starts and, once it has closed
 * (logs flushed), attach what that launch appended when the test did not end
 * as expected. The attachments are in-memory bodies, not files in the test's
 * results folder: they show in the reporter's failure output and in the HTML
 * report, which the Linux job already uploads (`e2e-linux.yml`).
 *
 * `main.log` holds the main process; `renderer.log` the windows' own lines
 * (`combined.log` is the two interleaved, so it is not attached again). The
 * home is worker-scoped, so the mark keeps earlier tests' lines out.
 */

import * as path from 'path'

import type { TestInfo } from '@playwright/test'
import { appLogsDir } from './isolation'
import { LogTail } from './logTail'

/** The log files attached on failure. */
export const FAILURE_LOG_FILES = ['main.log', 'renderer.log'] as const

/** Characters kept per attachment; a longer log keeps its end, where a failure is. */
export const FAILURE_LOG_MAX_CHARS = 2 * 1024 * 1024

/** Whether the test ended other than expected (failed, timed out, or passed under `test.fail`). */
export function testFailed(testInfo: Pick<TestInfo, 'status' | 'expectedStatus'>): boolean {
  return testInfo.status !== testInfo.expectedStatus
}

/** Keep the last {@link FAILURE_LOG_MAX_CHARS} characters, saying how much was cut. */
export function keepTail(text: string, max = FAILURE_LOG_MAX_CHARS): string {
  if (text.length <= max) return text
  return `[failureLogs] first ${text.length - max} characters cut\n${text.slice(text.length - max)}`
}

/** One launch's log files, marked at launch. */
export class FailureLogs {
  private constructor(private readonly tails: ReadonlyArray<{ name: string; tail: LogTail }>) {}

  /** Mark the current end of each log file in `homeDir`'s logs folder; call before the launch. */
  static async mark(homeDir: string): Promise<FailureLogs> {
    const tails = FAILURE_LOG_FILES.map(name => ({ name, tail: new LogTail(path.join(appLogsDir(homeDir), name)) }))
    for (const { tail } of tails) await tail.mark()
    return new FailureLogs(tails)
  }

  /**
   * When the test failed, attach what each log gained since the mark as
   * `app-<file>`. A read error is reported on the console and never fails
   * the teardown it runs in.
   */
  async attachIfFailed(testInfo: TestInfo): Promise<void> {
    if (!testFailed(testInfo)) return
    for (const { name, tail } of this.tails) {
      try {
        const text = await tail.appended()
        if (text === '') continue
        await testInfo.attach(`app-${name}`, { body: keepTail(text), contentType: 'text/plain' })
      } catch (error) {
        console.warn(`[fixture] could not attach ${name}:`, error)
      }
    }
  }
}
