// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `offInterrupt` (#547): a hook's body never runs in the caller's turn – an
 * inspector interrupt – nor in the microtasks right after it, only on a later
 * macrotask; what it returns or throws reaches the caller unchanged.
 */
import { describe, expect, it, vi } from 'vitest'
import { nextMacrotask, offInterrupt } from './offInterrupt'

describe('offInterrupt', () => {
  it('runs nothing in the caller’s turn or its microtasks, then the hook on a later macrotask', async () => {
    const body = vi.fn(() => 7)
    const hook = offInterrupt({ read: body })

    const calling = hook.read()
    expect(body).not.toHaveBeenCalled()
    // Microtasks drain before any macrotask: the hook must still not have run.
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(body).not.toHaveBeenCalled()

    await expect(calling).resolves.toBe(7)
    expect(body).toHaveBeenCalledTimes(1)
  })

  it('runs after a setImmediate queued before the call, so the body is in a later check-phase turn', async () => {
    const order: string[] = []
    const hook = offInterrupt({ act: () => order.push('hook') })
    setImmediate(() => order.push('earlier immediate'))
    await hook.act()
    expect(order).toEqual(['earlier immediate', 'hook'])
  })

  it('passes the arguments and the hook as `this`, and resolves what an async hook resolves', async () => {
    const original = {
      base: (): number => 10,
      async add(this: { base(): number }, a: number, b: number): Promise<number> {
        return this.base() + a + b
      }
    }
    await expect(offInterrupt(original).add(1, 2)).resolves.toBe(13)
  })

  it('turns a synchronous throw into a rejection, and passes a rejection on', async () => {
    const hook = offInterrupt({
      throws: (): never => {
        throw new RangeError('no')
      },
      rejects: async (): Promise<never> => {
        throw new Error('later no')
      }
    })
    const thrown = hook.throws()
    expect(thrown).toBeInstanceOf(Promise)
    await expect(thrown).rejects.toThrow(RangeError)
    await expect(hook.rejects()).rejects.toThrow('later no')
  })

  it('refuses a member that is not a function, which would bypass the deferral', () => {
    expect(() => offInterrupt({ ok: () => 1, count: 3 })).toThrow(/"count" is not a function/)
  })

  it('returns a frozen object with exactly the hook’s methods, leaving the hook itself alone', () => {
    const original = { a: () => 1, b: () => 2 }
    const hook = offInterrupt(original)
    expect(Object.keys(hook)).toEqual(['a', 'b'])
    expect(Object.isFrozen(hook)).toBe(true)
    expect(original.a()).toBe(1)
  })

  it('wraps an empty hook into an empty frozen object', () => {
    const hook = offInterrupt({})
    expect(Object.keys(hook)).toEqual([])
    expect(Object.isFrozen(hook)).toBe(true)
  })
})

describe('nextMacrotask', () => {
  it('resolves only after the microtasks queued with it', async () => {
    const order: string[] = []
    const waiting = nextMacrotask().then(() => order.push('macrotask'))
    void Promise.resolve().then(() => order.push('microtask'))
    await waiting
    expect(order).toEqual(['microtask', 'macrotask'])
  })
})
