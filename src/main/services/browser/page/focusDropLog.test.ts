// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The rate-capped focus-drop line (025-AC-070 diagnostics).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }))

import { logger } from '../../LoggingService'
import { FOCUS_DROP_LOG_BURST, FOCUS_DROP_LOG_WINDOW_MS, FocusDropLog } from './focusDropLog'

const DROPPED = 'Browser tab page focus request dropped'

let clock: number
let log: FocusDropLog

beforeEach(() => {
  vi.clearAllMocks()
  clock = 0
  log = new FocusDropLog('browser-tab-3', () => clock)
})

describe('FocusDropLog', () => {
  it('writes the tab id, the reason and the context at the level asked', () => {
    log.report('info', 'detached')
    log.report('warn', 'not-taken', { windowFocused: true })
    expect(logger.info).toHaveBeenCalledWith(DROPPED, { tabId: 'browser-tab-3', reason: 'detached' })
    expect(logger.warn).toHaveBeenCalledWith(DROPPED, { tabId: 'browser-tab-3', reason: 'not-taken', windowFocused: true })
  })

  it('writes the first line at clock zero', () => {
    log.report('info', 'detached')
    expect(logger.info).toHaveBeenCalledTimes(1)
  })

  it('lets a burst through per window, then counts the rest into the next line written', () => {
    for (let i = 0; i < FOCUS_DROP_LOG_BURST + 3; i++) log.report('info', 'detached')
    expect(logger.info).toHaveBeenCalledTimes(FOCUS_DROP_LOG_BURST)
    clock = FOCUS_DROP_LOG_WINDOW_MS - 1
    log.report('info', 'detached')
    expect(logger.info).toHaveBeenCalledTimes(FOCUS_DROP_LOG_BURST)
    clock = FOCUS_DROP_LOG_WINDOW_MS
    log.report('warn', 'not-taken', { windowFocused: false })
    expect(logger.warn).toHaveBeenCalledWith(DROPPED, { tabId: 'browser-tab-3', reason: 'not-taken', windowFocused: false, suppressed: 4 })
    log.report('info', 'destroyed')
    expect(logger.info).toHaveBeenLastCalledWith(DROPPED, { tabId: 'browser-tab-3', reason: 'destroyed' })
  })

  it('caps each tab on its own', () => {
    for (let i = 0; i < FOCUS_DROP_LOG_BURST; i++) log.report('info', 'detached')
    new FocusDropLog('browser-tab-4', () => clock).report('info', 'detached')
    expect(logger.info).toHaveBeenLastCalledWith(DROPPED, { tabId: 'browser-tab-4', reason: 'detached' })
    expect(logger.info).toHaveBeenCalledTimes(FOCUS_DROP_LOG_BURST + 1)
  })
})
