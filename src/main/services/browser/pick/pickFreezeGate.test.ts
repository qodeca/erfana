// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { createManualClock } from '../../../../shared/clock'
import type { BrowserCapture } from '../capture/BrowserCapture'
import { PageCallGate, PickReader } from './pickCdp'
import { FakePickCdp } from './__test-helpers__/fakePickCdp'
import { CAPTURE_READS_DEADLINE_MS, FREEZE_DRAIN_MS, freezeAfterReads, readsBeforeFreeze } from './pickFreezeGate'

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A capture whose facts read answers when `facts` settles. */
function fakeCapture(facts: Promise<unknown>) {
  const cutReads = vi.fn()
  const capture = {
    facts: () => facts,
    hints: async () => ({}),
    renderMoment: async () => ({}),
    prefetchAll: async () => undefined,
    cutReads
  } as unknown as BrowserCapture
  return { capture, cutReads }
}

describe('readsBeforeFreeze', () => {
  it('is true once the reads finish, false at the deadline', async () => {
    const clock = createManualClock(0)
    await expect(readsBeforeFreeze(fakeCapture(Promise.resolve()).capture, clock)).resolves.toBe(true)
    const late = readsBeforeFreeze(fakeCapture(new Promise(() => undefined)).capture, clock)
    clock.advance(CAPTURE_READS_DEADLINE_MS - 1)
    let done: boolean | null = null
    void late.then((v) => (done = v))
    await flush()
    expect(done).toBeNull()
    clock.advance(1)
    await expect(late).resolves.toBe(false)
  })
})

describe('freezeAfterReads', () => {
  it('closes the gate before the freeze; nothing in flight freezes at once', async () => {
    const clock = createManualClock(0)
    const gate = new PageCallGate()
    const order: string[] = []
    const { capture, cutReads } = fakeCapture(Promise.resolve())
    await freezeAfterReads(capture, {
      clock,
      gate,
      holds: () => true,
      readsDone: () => order.push('reads'),
      freeze: async () => void order.push(`freeze, gate ${gate.isClosed ? 'closed' : 'open'}`)
    })
    expect(order).toEqual(['reads', 'freeze, gate closed'])
    expect(cutReads).not.toHaveBeenCalled()
  })

  it('freezes only once the line under the menu is drawn', async () => {
    const clock = createManualClock(0)
    const freeze = vi.fn(async () => undefined)
    let paint = (): void => undefined
    const drawn = (): Promise<void> => new Promise((resolve) => (paint = resolve))
    const run = freezeAfterReads(fakeCapture(Promise.resolve()).capture, { clock, gate: new PageCallGate(), holds: () => true, readsDone: () => undefined, drawn, freeze })
    await flush()
    expect(freeze).not.toHaveBeenCalled()
    paint()
    await run
    expect(freeze).toHaveBeenCalledTimes(1)
  })

  it('a line that is never drawn holds the freeze no longer than the reads may take, and cuts no read', async () => {
    const clock = createManualClock(0)
    const freeze = vi.fn(async () => undefined)
    const { capture, cutReads } = fakeCapture(Promise.resolve())
    const run = freezeAfterReads(capture, { clock, gate: new PageCallGate(), holds: () => true, readsDone: () => undefined, drawn: () => new Promise(() => undefined), freeze })
    await flush()
    clock.advance(CAPTURE_READS_DEADLINE_MS)
    await run
    expect(freeze).toHaveBeenCalledTimes(1)
    expect(cutReads).not.toHaveBeenCalled()
  })

  it('cuts the reads at the deadline and skips the freeze while a call is still in flight after the drain', async () => {
    const clock = createManualClock(0)
    const gate = new PageCallGate()
    void gate.track(new Promise(() => undefined))
    const freeze = vi.fn(async () => undefined)
    const { capture, cutReads } = fakeCapture(new Promise(() => undefined))
    const run = freezeAfterReads(capture, { clock, gate, holds: () => true, readsDone: () => undefined, freeze })
    clock.advance(CAPTURE_READS_DEADLINE_MS)
    await flush()
    expect(cutReads).toHaveBeenCalledTimes(1)
    expect(gate.isClosed).toBe(true)
    clock.advance(FREEZE_DRAIN_MS)
    await run
    expect(freeze).not.toHaveBeenCalled()
    expect(gate.isClosed).toBe(true)
  })

  it('does not close the gate or freeze when the menu closed during the reads', async () => {
    const clock = createManualClock(0)
    const gate = new PageCallGate()
    const freeze = vi.fn(async () => undefined)
    await freezeAfterReads(fakeCapture(Promise.resolve()).capture, { clock, gate, holds: () => false, readsDone: () => undefined, freeze })
    expect(gate.isClosed).toBe(false)
    expect(freeze).not.toHaveBeenCalled()
  })

  it('QG-8 F9: closes the gate and cuts the reads before the menu gets the summary again', async () => {
    const clock = createManualClock(0)
    const gate = new PageCallGate()
    const order: string[] = []
    const { capture, cutReads } = fakeCapture(new Promise(() => undefined))
    cutReads.mockImplementation(() => void order.push('cut'))
    const run = freezeAfterReads(capture, {
      clock,
      gate,
      holds: () => true,
      readsDone: () => void order.push(`reads, gate ${gate.isClosed ? 'closed' : 'open'}`),
      freeze: async () => void order.push('freeze')
    })
    clock.advance(CAPTURE_READS_DEADLINE_MS)
    await run
    expect(order).toEqual(['cut', 'reads, gate closed', 'freeze'])
  })

  it('a call in flight that answers within the drain lets the freeze go ahead', async () => {
    const clock = createManualClock(0)
    const gate = new PageCallGate()
    let answer: () => void = () => undefined
    void gate.track(new Promise<void>((resolve) => (answer = resolve)))
    const freeze = vi.fn(async () => undefined)
    const run = freezeAfterReads(fakeCapture(Promise.resolve()).capture, { clock, gate, holds: () => true, readsDone: () => undefined, freeze })
    await flush()
    expect(gate.isClosed).toBe(true)
    clock.advance(FREEZE_DRAIN_MS - 1)
    answer()
    await run
    expect(freeze).toHaveBeenCalledTimes(1)
  })

  it('does not freeze when the menu closes during the drain', async () => {
    const clock = createManualClock(0)
    const gate = new PageCallGate()
    let answer: () => void = () => undefined
    void gate.track(new Promise<void>((resolve) => (answer = resolve)))
    let held = true
    const freeze = vi.fn(async () => undefined)
    const run = freezeAfterReads(fakeCapture(Promise.resolve()).capture, { clock, gate, holds: () => held, readsDone: () => undefined, freeze })
    await flush()
    expect(gate.isClosed).toBe(true)
    held = false
    answer()
    await run
    expect(freeze).not.toHaveBeenCalled()
  })
})

describe('PickReader behind a closed gate', () => {
  it('refuses a page function at once and never sends it; other commands still go', async () => {
    const cdp = new FakePickCdp()
    const reader = new PickReader(cdp)
    reader.gate.close()
    await expect(reader.call('Runtime.callFunctionOn', { functionDeclaration: 'function () {}' }, '')).rejects.toMatchObject({ name: 'PickReadError', fn: 'gated' })
    expect(cdp.calls('Runtime.callFunctionOn')).toEqual([])
    expect(reader.gate.pending).toBe(0)
    reader.gate.open()
    void reader.call('Runtime.callFunctionOn', { functionDeclaration: 'function () {}' }, '').catch(() => undefined)
    expect(cdp.calls('Runtime.callFunctionOn')).toHaveLength(1)
  })
})
