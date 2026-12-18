// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const METHODS = ['log', 'error', 'warn', 'info', 'debug'] as const
type Method = (typeof METHODS)[number]

describe('installSafeConsole', () => {
  let saved: Record<Method, (...args: unknown[]) => void>
  let spies: Record<Method, ReturnType<typeof vi.fn<(...args: unknown[]) => void>>>

  beforeEach(() => {
    vi.resetModules()
    saved = { ...console } as Record<Method, (...args: unknown[]) => void>
    spies = {} as typeof spies
    for (const m of METHODS) {
      spies[m] = vi.fn<(...args: unknown[]) => void>()
      console[m] = spies[m]
    }
  })

  afterEach(() => {
    for (const m of METHODS) console[m] = saved[m]
  })

  it('writes each call once through the original method instead of recursing into itself', async () => {
    const { installSafeConsole } = await import('./safeConsole')
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    try {
      installSafeConsole()
      for (const m of METHODS) {
        spies[m].mockClear()
        expect(console[m]).not.toBe(spies[m])
        console[m]('hello', m)
        expect(spies[m]).toHaveBeenCalledTimes(1)
        expect(spies[m]).toHaveBeenCalledWith('hello', m)
      }
      // The old code overflowed the stack and reported it on stderr.
      expect(stderr).not.toHaveBeenCalled()
    } finally {
      stderr.mockRestore()
    }
  })

  it('stays a single wrapper when installed twice', async () => {
    const { installSafeConsole } = await import('./safeConsole')
    installSafeConsole()
    installSafeConsole()
    spies.error.mockClear()
    console.error('twice')
    expect(spies.error).toHaveBeenCalledTimes(1)
  })

  it('swallows EPIPE from the underlying stream', async () => {
    const { installSafeConsole } = await import('./safeConsole')
    installSafeConsole()
    spies.error.mockImplementation(() => {
      throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })
    })
    expect(() => console.error('x')).not.toThrow()
  })
})
