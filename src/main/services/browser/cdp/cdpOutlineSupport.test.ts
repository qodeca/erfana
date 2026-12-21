// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({
  mockLogger: { trace: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { CdpRefusedError, checkCdpCommand } from './cdpAllowList'
import { isMethodNotFound, METHOD_NOT_FOUND_CODE, OUTLINE_PROBE_METHOD, persistentOutlineSupport, type OutlineProbeSession } from './cdpOutlineSupport'

/** What Electron's `debugger.sendCommand` rejects with on an engine without the patch: the protocol text, no code. */
const NOT_FOUND = new Error(`'${OUTLINE_PROBE_METHOD}' wasn't found`)

/** A session whose sends answer from `answers`, in order; the last answer repeats. */
function session(...answers: Array<'ok' | Error | (() => never)>): OutlineProbeSession & { send: ReturnType<typeof vi.fn> } {
  let call = 0
  const send = vi.fn((method: string, params?: unknown) => {
    const answer = answers[Math.min(call++, answers.length - 1)]
    // The check is sent through the real allow-list rule, as BrowserCdpSession.send does.
    checkCdpCommand('tab', method, params)
    if (typeof answer === 'function') answer()
    return answer === 'ok' ? Promise.resolve({}) : Promise.reject(answer)
  })
  return { send }
}

describe('G-24: the run-time check for the persistent outline (engine plan S5)', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sends only the pinned clear, with no parameters, and reads an answer as present', async () => {
    const s = session('ok')
    await expect(persistentOutlineSupport(s)).resolves.toBe('present')
    expect(s.send).toHaveBeenCalledExactlyOnceWith(OUTLINE_PROBE_METHOD)
  })

  it('reads "method not found" as missing – the in-page mark stays – and keeps that for the session', async () => {
    const s = session(NOT_FOUND, 'ok')
    await expect(persistentOutlineSupport(s)).resolves.toBe('missing')
    await expect(persistentOutlineSupport(s)).resolves.toBe('missing')
    expect(s.send).toHaveBeenCalledOnce()
    expect(mockLogger.info).toHaveBeenCalledOnce()
  })

  it('keeps present for the session and shares a check in flight', async () => {
    const s = session('ok')
    const [a, b] = [persistentOutlineSupport(s), persistentOutlineSupport(s)]
    expect(await a).toBe('present')
    expect(await b).toBe('present')
    await expect(persistentOutlineSupport(s)).resolves.toBe('present')
    expect(s.send).toHaveBeenCalledOnce()
  })

  it('reads any other failure as unknown and asks again next time', async () => {
    const s = session(new Error('Target closed'), NOT_FOUND)
    await expect(persistentOutlineSupport(s)).resolves.toBe('unknown')
    await expect(persistentOutlineSupport(s)).resolves.toBe('missing')
    expect(s.send).toHaveBeenCalledTimes(2)
    expect(mockLogger.debug).toHaveBeenCalledWith('Browser CDP: the persistent outline check failed', { error: 'Error: Target closed' })
  })

  it('passes a refusal on (Erfana asked outside pick mode) and does not keep it', async () => {
    const refused = new CdpRefusedError(OUTLINE_PROBE_METHOD, 'pick mode is off')
    const s = session(() => {
      throw refused
    }, 'ok')
    await expect(persistentOutlineSupport(s)).rejects.toBe(refused)
    await expect(persistentOutlineSupport(s)).resolves.toBe('present')
  })

  it('each session asks for itself', async () => {
    const [a, b] = [session('ok'), session(NOT_FOUND)]
    await expect(persistentOutlineSupport(a)).resolves.toBe('present')
    await expect(persistentOutlineSupport(b)).resolves.toBe('missing')
  })
})

describe('isMethodNotFound', () => {
  it('matches the code, or Chromium\'s exact text for this method', () => {
    expect(isMethodNotFound(NOT_FOUND, OUTLINE_PROBE_METHOD)).toBe(true)
    expect(isMethodNotFound({ code: METHOD_NOT_FOUND_CODE, message: 'x' }, OUTLINE_PROBE_METHOD)).toBe(true)
  })

  it.each([
    ["'Overlay.setPersistentOutline' wasn't found", 'another method'],
    [`'${OUTLINE_PROBE_METHOD}' wasn't found.`, 'not the exact text'],
    ['Invalid parameters', 'another error'],
    ['', 'empty']
  ])('does not match %j (%s)', (message) => {
    expect(isMethodNotFound(new Error(message), OUTLINE_PROBE_METHOD)).toBe(false)
  })

  it.each([null, undefined, `'${OUTLINE_PROBE_METHOD}' wasn't found`, { code: -32602 }])('does not match %j', (error) => {
    expect(isMethodNotFound(error, OUTLINE_PROBE_METHOD)).toBe(false)
  })
})
