// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The rate-capped line naming which of main's calls moved focus into a page (025-AC-063 diagnostics).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn() } }))

import { logger } from '../../LoggingService'
import { FOCUS_DROP_LOG_BURST, FOCUS_DROP_LOG_WINDOW_MS } from './focusDropLog'
import { FocusSourceLog } from './focusSourceLog'

const MOVED = 'Browser tab page focus moved'

let clock: number
let log: FocusSourceLog

beforeEach(() => {
  vi.clearAllMocks()
  clock = 0
  log = new FocusSourceLog('browser-tab-3', () => clock)
})

describe('FocusSourceLog', () => {
  it('writes the tab id, the source and the flags at info level, for each source', () => {
    log.report('request')
    log.report('shown')
    log.report('routing', { shown: true })
    log.report('mouse', { shown: false })
    expect(vi.mocked(logger.info).mock.calls).toEqual([
      [MOVED, { tabId: 'browser-tab-3', source: 'request' }],
      [MOVED, { tabId: 'browser-tab-3', source: 'shown' }],
      [MOVED, { tabId: 'browser-tab-3', source: 'routing', shown: true }],
      [MOVED, { tabId: 'browser-tab-3', source: 'mouse', shown: false }]
    ])
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('lets a burst through per window, then counts the rest into the next line written', () => {
    for (let i = 0; i < FOCUS_DROP_LOG_BURST + 2; i++) log.report('shown')
    expect(logger.info).toHaveBeenCalledTimes(FOCUS_DROP_LOG_BURST)
    clock = FOCUS_DROP_LOG_WINDOW_MS
    log.report('request')
    expect(logger.info).toHaveBeenLastCalledWith(MOVED, { tabId: 'browser-tab-3', source: 'request', suppressed: 2 })
  })
})
