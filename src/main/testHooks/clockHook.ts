// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The clock test hook (spec 025 solution design § 12, T1): main owns time in
 * an e2e test build, and a test moves it forward with
 * `globalThis.__erfanaTestHooks.clock.advance(ms)` from `app.evaluate`.
 *
 * Test builds only – reached through `./index`, never from production code.
 */
import { createOffsetClock, realClock, type Clock, type TestClock, type TimerHandle } from '../../shared/clock'
import { replaceMainClock } from '../utils/mainClock'

/**
 * Something that must catch up after main's clock moved – for example a
 * renderer, which is told the new offset and acks. `advance` resolves only
 * after every follower has resolved.
 */
export type ClockFollower = (advancedMs: number) => Promise<void>

/** What a test reaches as `__erfanaTestHooks.clock`. */
export interface ClockTestHook {
  /** Main's current time, in epoch ms. */
  now(): number
  /** Total ms the test has moved main's clock. */
  advancedMs(): number
  /**
   * Moves main's clock forward by `ms`, fires the timers that fell due, then
   * waits for every follower. Synchronous up to the followers: the registry
   * (`./index`) is what runs it off the inspector interrupt (`./offInterrupt`,
   * #547), as it does every hook.
   */
  advance(ms: number): Promise<void>
  /**
   * Stops main's clock: real time no longer counts, only {@link advance} moves it. For a step that must land
   * inside a short window (an input guard) however slow the computer is. Holding a held clock changes nothing.
   */
  hold(): void
  /** Lets real time count again, the time held included, and fires what fell due meanwhile. */
  release(): void
}

/** Real time that can be stopped: while held, {@link Clock.now} stays where it was and no timeout fires. */
export interface HoldableClock extends Clock {
  hold(): void
  release(): void
}

/**
 * `base` with a stoppable time. A hold takes the pending timeouts off `base`; the release puts them back for the time
 * they were due at. Intervals pass straight through: the offset clock over this one arms timeouts only.
 */
export function createHoldableClock(base: Clock): HoldableClock {
  let heldAt: number | undefined
  let nextId = 1
  const pending = new Map<number, { readonly run: () => void; readonly at: number; armed?: TimerHandle }>()
  const now = (): number => heldAt ?? base.now()
  const arm = (id: number): void => {
    const timer = pending.get(id)
    if (timer === undefined || heldAt !== undefined) return
    timer.armed = base.setTimeout(() => {
      pending.delete(id)
      timer.run()
    }, Math.max(0, timer.at - base.now()))
  }
  return {
    now,
    setTimeout: (callback, delayMs) => {
      const id = nextId++
      pending.set(id, { run: callback, at: now() + delayMs })
      arm(id)
      return id as unknown as TimerHandle
    },
    clearTimeout: handle => {
      const id = handle as unknown as number
      base.clearTimeout(pending.get(id)?.armed)
      pending.delete(id)
    },
    setInterval: (callback, intervalMs) => base.setInterval(callback, intervalMs),
    clearInterval: handle => base.clearInterval(handle),
    hold: () => {
      heldAt ??= base.now()
      for (const timer of pending.values()) base.clearTimeout(timer.armed)
    },
    release: () => {
      if (heldAt === undefined) return
      heldAt = undefined
      for (const id of [...pending.keys()]) arm(id)
    }
  }
}

/** The hook over `clock`; `followers` are told each new total after a move; `time` is what a hold stops. */
export function createClockTestHook(
  clock: TestClock,
  followers: readonly ClockFollower[] = [],
  time?: Pick<HoldableClock, 'hold' | 'release'>
): ClockTestHook {
  return {
    now: () => clock.now(),
    advancedMs: () => clock.advancedMs(),
    advance: async ms => {
      clock.advance(ms)
      await Promise.all(followers.map(follow => follow(clock.advancedMs())))
    },
    hold: () => {
      if (time === undefined) throw new Error('This clock cannot be held')
      time.hold()
    },
    release: () => {
      time?.release()
      clock.advance(0)
    }
  }
}

/**
 * Puts an offset clock over `base` in force as main's clock and returns its
 * hook. Throws when main already scheduled a timer (`replaceMainClock`).
 */
export function installClockTestHook(
  base: Clock = realClock,
  install: (clock: Clock) => void = replaceMainClock
): ClockTestHook {
  const time = createHoldableClock(base)
  const clock = createOffsetClock(time)
  install(clock)
  // Renderer sync (push the offset to each renderer and await its ack) is a
  // follower added by a later commit.
  return createClockTestHook(clock, [], time)
}
