// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The clock test hook (spec 025 solution design § 12, T1): it moves main's
 * clock, fires what fell due, and waits for every follower. That the move
 * runs off the inspector interrupt is the registry's job, tested in
 * `index.test.ts` (#547).
 */
import { describe, expect, it, vi } from 'vitest'
import { createManualClock, type Clock } from '../../shared/clock'
import { createClockTestHook, installClockTestHook } from './clockHook'

describe('createClockTestHook', () => {
  it('moves the clock, fires due timers and reports the total moved', async () => {
    const clock = createManualClock(1_000)
    const fired = vi.fn()
    clock.setTimeout(fired, 500)
    const hook = createClockTestHook(clock)

    await hook.advance(499)
    expect(fired).not.toHaveBeenCalled()
    await hook.advance(1)
    expect(fired).toHaveBeenCalledTimes(1)
    expect(hook.now()).toBe(1_500)
    expect(hook.advancedMs()).toBe(500)
  })

  it('resolves only after every follower has caught up, each told the new total', async () => {
    const seen: number[] = []
    let release: () => void = () => {}
    const slow = vi.fn(
      (total: number) =>
        new Promise<void>(resolve => {
          seen.push(total)
          release = resolve
        })
    )
    const fast = vi.fn(async (total: number) => {
      seen.push(total)
    })
    const hook = createClockTestHook(createManualClock(), [slow, fast])

    let settled = false
    const advancing = hook.advance(300).then(() => {
      settled = true
    })
    await vi.waitFor(() => expect(seen).toEqual([300, 300]))
    expect(settled).toBe(false)
    release()
    await advancing
    expect(settled).toBe(true)
  })

  it('rejects, without telling followers, when the move is refused', async () => {
    const follower = vi.fn(async () => {})
    const hook = createClockTestHook(createManualClock(), [follower])
    await expect(hook.advance(-1)).rejects.toThrow(RangeError)
    expect(follower).not.toHaveBeenCalled()
  })
})

describe('installClockTestHook', () => {
  it('puts an offset clock over the base clock in force and drives it', async () => {
    const base = createManualClock(10_000)
    let installed: Clock | undefined
    const hook = installClockTestHook(base, clock => {
      installed = clock
    })
    expect(installed?.now()).toBe(10_000)

    const fired = vi.fn()
    installed?.setTimeout(fired, 500)
    await hook.advance(500)
    expect(fired).toHaveBeenCalledTimes(1)
    expect(installed?.now()).toBe(10_500)
    expect(hook.advancedMs()).toBe(500)
  })

  it('a held clock counts no real time, moves only by advance, and catches up on release', async () => {
    const base = createManualClock(10_000)
    let installed: Clock | undefined
    const hook = installClockTestHook(base, clock => {
      installed = clock
    })
    const guard = vi.fn()
    const late = vi.fn()
    installed?.setTimeout(guard, 500)
    installed?.setTimeout(late, 3_000)

    hook.hold()
    base.advance(1_000)
    // Holding again does not move the held time.
    hook.hold()
    base.advance(1_000)
    expect(installed?.now()).toBe(10_000)
    expect(guard).not.toHaveBeenCalled()

    await hook.advance(499)
    expect(guard).not.toHaveBeenCalled()
    await hook.advance(1)
    expect(guard).toHaveBeenCalledTimes(1)
    expect(installed?.now()).toBe(10_500)
    expect(late).not.toHaveBeenCalled()

    // 2 s of real time went by, and 500 ms were added.
    hook.release()
    expect(installed?.now()).toBe(12_500)
    expect(late).not.toHaveBeenCalled()
    base.advance(499)
    expect(late).not.toHaveBeenCalled()
    base.advance(1)
    expect(late).toHaveBeenCalledTimes(1)
  })

  it('release fires at once what fell due during the hold', () => {
    const base = createManualClock()
    let installed: Clock | undefined
    const hook = installClockTestHook(base, clock => {
      installed = clock
    })
    const fired = vi.fn()
    installed?.setTimeout(fired, 500)
    hook.hold()
    base.advance(2_000)
    expect(fired).not.toHaveBeenCalled()
    hook.release()
    expect(fired).toHaveBeenCalledTimes(1)
  })

  it('a clock with no stoppable time refuses a hold', () => {
    expect(() => createClockTestHook(createManualClock()).hold()).toThrow('cannot be held')
  })

  it('passes on a refused install', () => {
    expect(() =>
      installClockTestHook(createManualClock(), () => {
        throw new Error('too late')
      })
    ).toThrow('too late')
  })
})
