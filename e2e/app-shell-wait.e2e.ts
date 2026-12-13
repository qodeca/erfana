// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The launch fixtures' app-shell wait (e2e/fixtures/appShell.ts): a timeout
 * says whether the machine stalled or the app was slow.
 */
import { test, expect } from './fixtures/index'
import { APP_SHELL_TIMEOUT_MS, describeAppShellTimeout, waitForAppShell } from './fixtures/appShell'
import { TEST_IDS } from '../src/renderer/src/constants/testids'

/** How long the runner's own event loop is held, to stand in for a machine stall. */
const SIMULATED_STALL_MS = 1_500

test.describe('app-shell wait: the timeout note', () => {
  test('a long runner pause is reported as a machine stall', () => {
    const note = describeAppShellTimeout(10_004, 8_400)
    expect(note).toContain('not visible after 10004 ms')
    expect(note).toContain('8400 ms')
    expect(note).toContain('the machine (CI host, VM or container) stalled, not the app')
  })

  test('a short runner pause is reported as the app being slow', () => {
    const note = describeAppShellTimeout(10_002, 40)
    expect(note).toContain('40 ms')
    expect(note).toContain('the app itself was slow or stuck')
  })

  test('the boundary pause counts as a machine stall', () => {
    expect(describeAppShellTimeout(10_000, 1_000)).toContain('stalled, not the app')
    expect(describeAppShellTimeout(10_000, 999)).toContain('slow or stuck')
  })
})

test.describe('app-shell wait: a real timeout', () => {
  test('keeps the Playwright timeout and adds the measured runner pause', async ({ window }) => {
    test.setTimeout(APP_SHELL_TIMEOUT_MS + 30_000)
    await window.evaluate((id) => document.querySelector(`[data-testid="${id}"]`)?.remove(), TEST_IDS.ACTIVITY_BAR)

    const waiting = waitForAppShell(window).then(
      () => null,
      (error: unknown) => error
    )
    // Hold the runner's event loop, as a paused machine would
    const until = Date.now() + SIMULATED_STALL_MS
    while (Date.now() < until) {
      // busy-wait on purpose
    }
    const error = await waiting

    expect(error).toBeInstanceOf(Error)
    const message = (error as Error).message
    expect(message).toContain(`Timeout ${APP_SHELL_TIMEOUT_MS}ms exceeded`)
    expect(message).toMatch(/Longest pause of the test runner's own event loop during the wait: \d+ ms/)
    expect(message).toContain('stalled, not the app')
  })
})
