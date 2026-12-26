// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The click point of a confirm (#530): a right press at its press; a held left press at its release, at the press point. */
import { describe, expect, it } from 'vitest'
import { PickPointers } from './pickPointers'

const at = (type: string, x: number, button = 'left') => ({ type, x, y: 0, globalX: 0, globalY: 0, button })

describe('PickPointers', () => {
  it('a right press is a click point at once, for this event only', async () => {
    const pointers = new PickPointers()
    pointers.record(at('mouseDown', 5, 'right'))
    expect(pointers.takeClick()).toMatchObject({ x: 5 })
    expect(pointers.takeClick()).toBeNull()
    pointers.record(at('mouseDown', 6, 'right'))
    await Promise.resolve()
    expect(pointers.takeClick()).toBeNull()
  })

  it('a left release is a click point at its press', async () => {
    const pointers = new PickPointers()
    pointers.record(at('mouseDown', 5))
    await Promise.resolve()
    pointers.record(at('mouseUp', 9))
    expect(pointers.takeClick()).toMatchObject({ x: 5 })
    expect(pointers.last).toMatchObject({ x: 9 })
  })

  it('a press and its release in one task: the press\'s expiry does not take the release\'s click point (#530 Fix A)', async () => {
    // `sendInputEvent` delivers both in one task. The press's expiry was queued first, then the confirm the
    // release's routing queued, then the release's record: the confirm must still get the press point.
    const pointers = new PickPointers()
    pointers.record(at('mouseDown', 5))
    let taken: ReturnType<PickPointers['takeClick']> | undefined
    queueMicrotask(() => {
      taken = pointers.takeClick()
    })
    pointers.record(at('mouseUp', 9))
    await Promise.resolve()
    expect(taken).toMatchObject({ x: 5 })
    // Still one event only: once the release's own expiry ran, nothing is left.
    pointers.record(at('mouseDown', 7))
    pointers.record(at('mouseUp', 7))
    await Promise.resolve()
    await Promise.resolve()
    expect(pointers.takeClick()).toBeNull()
  })

  it('a move, a middle press or a right release is no click point', () => {
    const pointers = new PickPointers()
    for (const event of [at('mouseMove', 1), at('mouseDown', 1, 'middle'), at('mouseUp', 1, 'right')]) pointers.record(event)
    expect(pointers.takeClick()).toBeNull()
  })

  it('#530 an armed click point (a click decided after its release) outlives an earlier expiry and is taken once', async () => {
    const pointers = new PickPointers()
    pointers.record(at('mouseDown', 5))
    pointers.record(at('mouseUp', 5))
    pointers.arm({ x: 25, y: 22, globalX: 125, globalY: 122 })
    await Promise.resolve()
    await Promise.resolve()
    expect(pointers.takeClick()).toEqual({ x: 25, y: 22, globalX: 125, globalY: 122 })
    expect(pointers.takeClick()).toBeNull()
  })

  it('a left press the router took as a right one is right with its release, and the next press is left again', () => {
    const pointers = new PickPointers()
    pointers.pressIsRight()
    expect(pointers.buttonOf(at('mouseDown', 5))).toBe('right')
    expect(pointers.buttonOf(at('mouseUp', 5))).toBe('right')
    expect(pointers.buttonOf(at('mouseDown', 5))).toBe('left')
    expect(pointers.buttonOf(at('mouseUp', 5))).toBe('left')
    expect(pointers.buttonOf(at('mouseDown', 5, 'middle'))).toBe('middle')
  })
})
