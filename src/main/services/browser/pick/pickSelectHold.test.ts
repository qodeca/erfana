// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import type { TimerHandle } from '../../../../shared/clock'
import { PageCallGate } from './pickCdp'
import { HOLD_DRAIN_TRIES, HOLD_RETRY_MS, PickSelectHold } from './pickSelectHold'

vi.mock('../../LoggingService', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))

interface Rig {
  hold: PickSelectHold
  gate: PageCallGate
  log: string[]
  wanted: { now: boolean }
  /** Whether the page has drawn the selected mark, and how often the hold asked. */
  drawn: { now: boolean; asked: number }
  timers: Array<{ run: () => void; ms: number }>
}

function rig(): Rig {
  const gate = new PageCallGate()
  const log: string[] = []
  const wanted = { now: true }
  const drawn = { now: true, asked: 0 }
  const timers: Rig['timers'] = []
  const clock = { setTimeout: (run: () => void, ms: number) => timers.push({ run, ms }) as unknown as TimerHandle, clearTimeout: () => undefined }
  const hold = new PickSelectHold({
    clock,
    gate,
    wanted: () => wanted.now,
    painted: async () => (drawn.asked++, drawn.now),
    freeze: async () => void log.push('freeze'),
    thaw: async () => void log.push('thaw')
  })
  return { hold, gate, log, wanted, drawn, timers }
}

/** Let the steps already queued run up to their next wait. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

describe('PickSelectHold – the selected element holds the page (owner decision D9)', () => {
  it('holding closes the page-call gate, freezes the page and keeps the pointer', async () => {
    const r = rig()
    await r.hold.hold()
    expect(r.log).toEqual(['freeze'])
    expect(r.gate.isClosed).toBe(true)
    expect(r.hold.isOn).toBe(true)
    expect(r.hold.holdsPointer).toBe(true)
  })

  it('holding a held page freezes nothing again', async () => {
    const r = rig()
    await r.hold.hold()
    await r.hold.hold()
    expect(r.log).toEqual(['freeze'])
  })

  it('does nothing while it is not wanted: nothing selected, a capture held, Select mode off', async () => {
    const r = rig()
    r.wanted.now = false
    await r.hold.hold()
    expect(r.log).toEqual([])
    expect(r.gate.isClosed).toBe(false)
    expect(r.hold.holdsPointer).toBe(false)
  })

  it('release resumes the page, opens the gate and gives the pointer back', async () => {
    const r = rig()
    await r.hold.hold()
    await r.hold.release()
    expect(r.log).toEqual(['freeze', 'thaw'])
    expect(r.gate.isClosed).toBe(false)
    expect(r.hold.isOn).toBe(false)
    expect(r.hold.holdsPointer).toBe(false)
  })

  it('pause lets the page run for a capture but keeps the pointer where the page last saw it', async () => {
    const r = rig()
    await r.hold.hold()
    await r.hold.pause()
    expect(r.log).toEqual(['freeze', 'thaw'])
    expect(r.gate.isClosed).toBe(false)
    expect(r.hold.holdsPointer).toBe(true)
  })

  it('a release asked while the hold is still freezing resumes only after that freeze', async () => {
    const r = rig()
    const held = r.hold.hold()
    const released = r.hold.release()
    await Promise.all([held, released])
    // Overtaken before it froze: nothing was frozen, so nothing is resumed.
    expect(r.log).toEqual([])
    expect(r.gate.isClosed).toBe(false)
    expect(r.hold.isOn).toBe(false)
  })

  it('never pauses under a page function still running: the hold is skipped and the gate opens again', async () => {
    const r = rig()
    let answer: () => void = () => undefined
    void r.gate.track(new Promise<void>((resolve) => (answer = resolve)))
    const held = r.hold.hold()
    await flush()
    expect(r.gate.isClosed).toBe(true)
    // The drain wait ran out with the call still in flight.
    for (const timer of r.timers.splice(0)) timer.run()
    await held
    expect(r.log).toEqual([])
    expect(r.gate.isClosed).toBe(false)
    expect(r.hold.isOn).toBe(false)
    // The pointer is still held: the page keeps showing what it showed.
    expect(r.hold.holdsPointer).toBe(true)
    answer()
  })

  it('waits for a page function in flight, then freezes', async () => {
    const r = rig()
    let answer: () => void = () => undefined
    void r.gate.track(new Promise<void>((resolve) => (answer = resolve)))
    const held = r.hold.hold()
    await Promise.resolve()
    expect(r.log).toEqual([])
    answer()
    await held
    expect(r.log).toEqual(['freeze'])
  })

  it('lift lets the page run for a press; restore holds it again only when it was held', async () => {
    const r = rig()
    await r.hold.restore()
    expect(r.log).toEqual([])
    await r.hold.lift()
    await r.hold.restore()
    expect(r.log, 'never held: a press that changed nothing holds nothing').toEqual([])
    await r.hold.hold()
    await r.hold.lift()
    expect(r.hold.holdsPointer).toBe(false)
    await r.hold.restore()
    expect(r.log).toEqual(['freeze', 'thaw', 'freeze'])
    expect(r.hold.holdsPointer).toBe(true)
    // A release in between (Esc cleared the selection) forgets the lift.
    await r.hold.lift()
    await r.hold.release()
    await r.hold.restore()
    expect(r.log).toEqual(['freeze', 'thaw', 'freeze', 'thaw'])
  })

  it('a selection drawn by an arrow holds the page after the last arrow in flight', async () => {
    const r = rig()
    void r.hold.walkStart()
    void r.hold.walkStart()
    r.hold.drawn()
    r.hold.walkEnd()
    await r.hold.pause()
    expect(r.log, 'another arrow is still moving').toEqual([])
    r.hold.walkEnd()
    await r.hold.hold()
    expect(r.log).toEqual(['freeze'])
  })

  it('an arrow that moved nothing leaves the page as it was: held again when it was, running when it was', async () => {
    const r = rig()
    await r.hold.walkStart()
    r.hold.walkEnd()
    await r.hold.restore()
    expect(r.log).toEqual([])
    await r.hold.hold()
    await r.hold.walkStart()
    expect(r.log).toEqual(['freeze', 'thaw'])
    r.hold.walkEnd()
    await r.hold.restore()
    expect(r.log).toEqual(['freeze', 'thaw', 'freeze'])
  })

  describe('a page that has not drawn the selected mark (its view is out of the window under a still picture)', () => {
    it('is not frozen – a paused page would never paint the line and the "…" bubble – but the pointer is held', async () => {
      const r = rig()
      r.drawn.now = false
      await r.hold.hold()
      expect(r.log).toEqual([])
      expect(r.hold.isOn).toBe(false)
      // The gate never closed: the page runs, and main goes on reading it.
      expect(r.gate.isClosed).toBe(false)
      expect(r.hold.holdsPointer).toBe(true)
      expect(r.timers.map((timer) => timer.ms)).toEqual([HOLD_RETRY_MS])
    })

    it('is asked again, and frozen once it has drawn the mark', async () => {
      const r = rig()
      r.drawn.now = false
      await r.hold.hold()
      r.timers.shift()!.run()
      await flush()
      expect(r.log, 'still no frame').toEqual([])
      expect(r.drawn.asked).toBe(2)
      r.drawn.now = true
      r.timers.shift()!.run()
      await flush()
      expect(r.log).toEqual(['freeze'])
      expect(r.hold.isOn).toBe(true)
      expect(r.gate.isClosed).toBe(true)
      expect(r.timers, 'nothing more is asked once frozen').toEqual([])
    })

    it('is not asked again after a release, a capture or a lift took over: an old wait freezes nothing', async () => {
      for (const next of ['release', 'pause', 'forget', 'lift'] as const) {
        const r = rig()
        r.drawn.now = false
        await r.hold.hold()
        if (next === 'forget') r.hold.forget()
        else await r.hold[next]()
        r.drawn.now = true
        for (const timer of r.timers.splice(0)) timer.run()
        await flush()
        expect(r.log, next).toEqual([])
        expect(r.hold.isOn, next).toBe(false)
      }
    })

    it('is not frozen when the selection went while the page was asked', async () => {
      const r = rig()
      let answer: (drawn: boolean) => void = () => undefined
      const hold = new PickSelectHold({
        clock: { setTimeout: () => 0 as unknown as TimerHandle, clearTimeout: () => undefined },
        gate: r.gate,
        wanted: () => r.wanted.now,
        painted: () => new Promise<boolean>((resolve) => (answer = resolve)),
        freeze: async () => void r.log.push('freeze'),
        thaw: async () => void r.log.push('thaw')
      })
      const held = hold.hold()
      await flush()
      r.wanted.now = false
      answer(true)
      await held
      expect(r.log).toEqual([])
      expect(r.gate.isClosed).toBe(false)
    })
  })

  describe('review fixes (#530 final review)', () => {
    /** A clock whose pending timers can be listed and cleared. */
    function timedRig(freeze: () => Promise<void> = async () => undefined) {
      const gate = new PageCallGate()
      const log: string[] = []
      const pending = new Map<number, () => void>()
      let next = 0
      const clock = {
        setTimeout: (run: () => void, _ms: number) => (pending.set(++next, run), next as unknown as TimerHandle),
        clearTimeout: (handle: TimerHandle | undefined) => void pending.delete(handle as unknown as number)
      }
      const drawn = { now: false }
      const hold = new PickSelectHold({
        clock,
        gate,
        wanted: () => true,
        painted: async () => drawn.now,
        freeze: async () => (log.push('freeze'), freeze()),
        frozen: () => void log.push('frozen'),
        thaw: async () => void log.push('thaw')
      })
      const fire = async (): Promise<void> => {
        const due = [...pending.entries()]
        pending.clear()
        for (const [, run] of due) run()
        await flush()
      }
      return { hold, gate, log, pending, drawn, fire }
    }

    it.each(['release', 'pause', 'forget'] as const)('%s clears the pending ask-again timer', async (next) => {
      const r = timedRig()
      await r.hold.hold()
      expect(r.pending.size).toBe(1)
      if (next === 'forget') r.hold.forget()
      else await r.hold[next]()
      expect(r.pending.size).toBe(0)
    })

    it('keeps at most one ask-again timer, however often the hold is asked', async () => {
      const r = timedRig()
      await r.hold.hold()
      await r.hold.hold()
      await r.fire()
      expect(r.pending.size).toBe(1)
    })

    it('tells device mode the page is frozen only when the hold still stands', async () => {
      const r = timedRig()
      r.drawn.now = true
      await r.hold.hold()
      expect(r.log).toEqual(['freeze', 'frozen'])
    })

    it('a forget (a navigation resumed the page) while the freeze is in flight: the page is thawed and device mode never hears "frozen"', async () => {
      let answer: () => void = () => undefined
      const r = timedRig(() => new Promise<void>((resolve) => (answer = resolve)))
      r.drawn.now = true
      const held = r.hold.hold()
      await flush()
      expect(r.log).toEqual(['freeze'])
      r.hold.forget()
      answer()
      await held
      expect(r.log).toEqual(['freeze', 'thaw'])
      expect(r.hold.isOn).toBe(false)
    })

    it('a release while the freeze is in flight resumes once, through its own step', async () => {
      let answer: () => void = () => undefined
      const r = timedRig(() => new Promise<void>((resolve) => (answer = resolve)))
      r.drawn.now = true
      const held = r.hold.hold()
      await flush()
      const released = r.hold.release()
      answer()
      await Promise.all([held, released])
      expect(r.log).toEqual(['freeze', 'thaw'])
    })

    it(`a freeze skipped under a running page function is tried again, ${HOLD_DRAIN_TRIES} times in all, then the pointer goes back to the page`, async () => {
      const r = timedRig()
      r.drawn.now = true
      void r.gate.track(new Promise<void>(() => undefined))
      void r.hold.hold()
      for (let i = 1; i <= HOLD_DRAIN_TRIES; i++) {
        await flush()
        expect(r.hold.holdsPointer, `try ${i}`).toBe(true)
        // The drain wait runs out; after it, the ask-again timer (none after the last try).
        await r.fire()
        expect(r.gate.isClosed, `try ${i}`).toBe(false)
        if (i < HOLD_DRAIN_TRIES) await r.fire()
      }
      expect(r.log).toEqual([])
      expect(r.pending.size).toBe(0)
      expect(r.hold.holdsPointer).toBe(false)
    })

    it('a freeze skipped once is frozen on the next try when the page function answered', async () => {
      const r = timedRig()
      r.drawn.now = true
      let answer: () => void = () => undefined
      void r.gate.track(new Promise<void>((resolve) => (answer = resolve)))
      void r.hold.hold()
      await flush()
      await r.fire()
      answer()
      await r.fire()
      expect(r.log).toEqual(['freeze', 'frozen'])
      expect(r.hold.holdsPointer).toBe(true)
    })
  })

  it('forget: the page was resumed by a capture – the hold is over, and a later release resumes nothing', async () => {
    const r = rig()
    await r.hold.hold()
    r.hold.forget()
    expect(r.hold.isOn).toBe(false)
    expect(r.hold.holdsPointer).toBe(false)
    await r.hold.release()
    expect(r.log).toEqual(['freeze'])
  })

  it('a failing freeze is logged, never thrown, and later steps still run', async () => {
    const gate = new PageCallGate()
    const thaw = vi.fn(async () => undefined)
    const hold = new PickSelectHold({
      clock: { setTimeout: () => 0 as unknown as TimerHandle, clearTimeout: () => undefined },
      gate,
      wanted: () => true,
      freeze: async () => Promise.reject(new Error('gone')),
      thaw
    })
    await expect(hold.hold()).resolves.toBeUndefined()
    await hold.release()
    expect(thaw).toHaveBeenCalledTimes(1)
    expect(gate.isClosed).toBe(false)
  })
})
