// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Reload brings back a page that hangs (`previewHangRecovery.ts`). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { logger } from '../LoggingService'
import { createPreviewHangRecovery, PROCESS_END_TIMEOUT_MS, type PreviewHangRecovery } from './previewHangRecovery'

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(logger.warn).mockClear()
})
afterEach(() => vi.useRealTimers())

function setup() {
  const contents = { forcefullyCrashRenderer: vi.fn() }
  return { contents, recovery: createPreviewHangRecovery('panel-A', contents), start: vi.fn() }
}

describe('createPreviewHangRecovery', () => {
  it('reloads a page that answers at once, and ends nothing', () => {
    const { contents, recovery, start } = setup()
    recovery.reload(start)
    expect(start).toHaveBeenCalledTimes(1)
    expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('ends the process of a hung page first, and reloads once it is gone', () => {
    const { contents, recovery, start } = setup()
    recovery.unresponsive()
    recovery.reload(start)
    expect(contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()

    expect(recovery.processGone()).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('a second press while the process ends does not end it twice, and loads the page once', () => {
    const { contents, recovery, start } = setup()
    const second = vi.fn()
    recovery.unresponsive()
    recovery.reload(start)
    recovery.reload(second)
    recovery.processGone()
    expect(contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(1)
    expect(start).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('a process that ends by itself is a crash to report, and the next reload is a plain one', () => {
    const { contents, recovery, start } = setup()
    recovery.unresponsive()
    expect(recovery.processGone()).toBe(false)
    recovery.reload(start)
    expect(start).toHaveBeenCalledTimes(1)
    expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('a page that answers again is told once, and is reloaded like any other', () => {
    const { contents, recovery, start } = setup()
    expect(recovery.responsive()).toBe(false)
    recovery.unresponsive()
    expect(recovery.responsive()).toBe(true)
    expect(recovery.responsive()).toBe(false)
    recovery.reload(start)
    expect(start).toHaveBeenCalledTimes(1)
    expect(contents.forcefullyCrashRenderer).not.toHaveBeenCalled()
  })

  it('an answer that comes while the process is being ended changes nothing', () => {
    const { recovery, start } = setup()
    recovery.unresponsive()
    recovery.reload(start)
    expect(recovery.responsive()).toBe(false)
    expect(recovery.processGone()).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('a process that never says it ended: the wait is given up and logged, and the next reload ends it again', () => {
    const { contents, recovery, start } = setup()
    const second = vi.fn()
    recovery.unresponsive()
    recovery.reload(start)
    vi.advanceTimersByTime(PROCESS_END_TIMEOUT_MS - 1)
    expect(logger.warn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('panel-A')

    recovery.reload(second)
    expect(contents.forcefullyCrashRenderer).toHaveBeenCalledTimes(2)
    recovery.processGone()
    expect(start).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the process ended in time', (recovery: PreviewHangRecovery) => void recovery.processGone()],
    ['the view is gone', (recovery: PreviewHangRecovery) => recovery.dispose()]
  ])('no time limit is left when %s', (_name, end) => {
    const { recovery, start } = setup()
    recovery.unresponsive()
    recovery.reload(start)
    end(recovery)
    vi.advanceTimersByTime(PROCESS_END_TIMEOUT_MS)
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('knows whether the page hangs, until it answers or its process is gone', () => {
    const { recovery } = setup()
    expect(recovery.isHung()).toBe(false)
    recovery.unresponsive()
    expect(recovery.isHung()).toBe(true)
    recovery.responsive()
    expect(recovery.isHung()).toBe(false)
    recovery.unresponsive()
    recovery.processGone()
    expect(recovery.isHung()).toBe(false)
  })
})
