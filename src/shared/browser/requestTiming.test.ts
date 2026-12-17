// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../clock'
import { REQUEST_STALL_LOG_MS, requestErrorCode, startTimedRequest } from './requestTiming'

function setup() {
  const clock = createManualClock(1000)
  const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
  return { clock, log }
}

describe('startTimedRequest', () => {
  it('logs the start, then the answer with its duration and fields, and no stall line', () => {
    const { clock, log } = setup()
    const timing = startTimedRequest('Browser still request', { tabId: 'browser-tab-1', holder: 'more' }, log, clock)
    expect(log.info).toHaveBeenCalledWith('Browser still request started', { tabId: 'browser-tab-1', holder: 'more' })
    clock.advance(40)
    timing.answered({ outcome: 'still' })
    expect(log.info).toHaveBeenLastCalledWith('Browser still request answered', {
      tabId: 'browser-tab-1',
      holder: 'more',
      outcome: 'still',
      durationMs: 40
    })
    clock.advance(REQUEST_STALL_LOG_MS)
    expect(log.warn).not.toHaveBeenCalled()
    expect(clock.pendingTimers()).toBe(0)
  })

  it('logs "not answered" once the request has waited the stall time, and still logs the late answer', () => {
    const { clock, log } = setup()
    const timing = startTimedRequest('Browser still request', { tabId: 'browser-tab-1' }, log, clock)
    clock.advance(REQUEST_STALL_LOG_MS - 1)
    expect(log.warn).not.toHaveBeenCalled()
    clock.advance(1)
    expect(log.warn).toHaveBeenCalledWith('Browser still request not answered', { tabId: 'browser-tab-1', afterMs: REQUEST_STALL_LOG_MS })
    clock.advance(2000)
    timing.answered()
    expect(log.info).toHaveBeenLastCalledWith('Browser still request answered', { tabId: 'browser-tab-1', durationMs: REQUEST_STALL_LOG_MS + 2000 })
  })

  it('logs a failure with its code, settles once, and ignores later calls', () => {
    const { clock, log } = setup()
    const timing = startTimedRequest('Browser still request', {}, log, clock)
    clock.advance(5)
    timing.failed('TypeError')
    timing.answered()
    timing.failed('Error')
    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(log.warn).toHaveBeenCalledWith('Browser still request failed', { error: 'TypeError', durationMs: 5 })
    expect(log.info).toHaveBeenCalledTimes(1)
    expect(clock.pendingTimers()).toBe(0)
  })

  it('at debug progress, logs started and answered at debug and keeps the stall and failure lines at warn', () => {
    const { clock, log } = setup()
    const answered = startTimedRequest('Browser suggestions request', {}, log, clock, 'debug')
    clock.advance(3)
    answered.answered({ rows: 2 })
    expect(log.debug.mock.calls).toEqual([
      ['Browser suggestions request started', {}],
      ['Browser suggestions request answered', { rows: 2, durationMs: 3 }]
    ])
    const hung = startTimedRequest('Browser suggestions request', {}, log, clock, 'debug')
    clock.advance(REQUEST_STALL_LOG_MS)
    hung.failed('Error')
    expect(log.warn.mock.calls).toEqual([
      ['Browser suggestions request not answered', { afterMs: REQUEST_STALL_LOG_MS }],
      ['Browser suggestions request failed', { error: 'Error', durationMs: REQUEST_STALL_LOG_MS }]
    ])
    expect(log.info).not.toHaveBeenCalled()
  })
})

describe('requestErrorCode', () => {
  it('keeps the error name and drops the message', () => {
    expect(requestErrorCode(new TypeError('secret text'))).toBe('TypeError')
    expect(requestErrorCode('secret text')).toBe('unknown')
  })
})
