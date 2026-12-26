// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Who draws the "…" bubble of an element that moves: the engine from the first move, the band again once it rests. A real band on a fake surface. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ACTION_BUBBLE_SIZE_PX as SIZE } from '../../../../shared/comments/overlayCore/actionBubble'
import { createManualClock, type TestClock } from '../../../../shared/clock'
import { OutlineBand, type BandMark, type BandStrip } from './pickBand'
import type { PickNode } from './pickCdp'
import type { EngineOutlineBubble } from './pickEngineOutline'
import type { Box } from './pickGeometry'
import { MOVING_SETTLE_MS, MovingBubble } from './pickMovingBubble'

const NODE: PickNode = { sessionKey: '', backendNodeId: 4, frameId: 'top' }
const OTHER: PickNode = { ...NODE, backendNodeId: 5 }
const VIEW: Box = { x: 0, y: 0, width: 800, height: 600 }
const markAt = (y: number, body = '#7680ff', height = 50): BandMark => {
  const box = { x: 100, y, width: 200, height }
  return { outline: box, anchor: box, after: false, line: '#7680ff', bubble: { body, ink: '#000000' } }
}
const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

let clock: TestClock
let band: OutlineBand
let strips: readonly BandStrip[]
let shown: Array<EngineOutlineBubble | null>
let taken: boolean
let painted: () => Promise<boolean>
let boxes: () => Promise<Box[]>
let moving: MovingBubble

/** The bubble's body as the band draws it now, or undefined. */
const onBand = (): Box | undefined => strips.find((strip) => strip.rect.width === SIZE && strip.rect.height === SIZE)?.rect

beforeEach(() => {
  clock = createManualClock()
  strips = []
  shown = []
  taken = true
  painted = async () => true
  boxes = async () => [{ x: 100, y: 0, width: 200, height: 50 }]
  const surface = { draw: vi.fn((_bounds: Box, next: readonly BandStrip[]) => void (strips = next)), hide: vi.fn(() => void (strips = [])), destroy: vi.fn() }
  band = new OutlineBand({ open: () => surface, placement: () => ({ clip: VIEW, view: VIEW, zoom: 1 }) })
  const engine = { show: vi.fn(async (_id: string, _node: PickNode, _line: string, bubble: EngineOutlineBubble | null = null) => (shown.push(bubble), bubble === null || taken)) }
  moving = new MovingBubble({ band, engine, clock, toView: (box) => box, boxes: () => boxes(), painted: () => painted() })
})

describe('MovingBubble', () => {
  it('the first move gives the bubble to the engine, at its place beside the element; the band only knows where it is', async () => {
    moving.draw(markAt(300), NODE)
    const rested = onBand()!
    expect(shown).toEqual([null])

    moving.draw(markAt(280), NODE)
    // Until the page has painted the engine's, the band goes on drawing it.
    expect(onBand()).toEqual({ ...rested, y: rested.y - 20 })
    await flush()
    expect(shown.at(-1)).toEqual({ offsetX: rested.x - 100, offsetY: rested.y - 300, size: SIZE, body: '#7680ff', ink: '#000000' })
    expect(onBand()).toBeUndefined()

    const given = shown.at(-1)
    for (const y of [240, 200, 160]) moving.draw(markAt(y), NODE)
    expect(onBand()).toBeUndefined()
    // The same badge each time: the engine moves it with the page, nothing is placed again.
    expect(shown.slice(-3)).toEqual([given, given, given])
    // A press is tested against the place the band works out.
    expect(band.bubble).toEqual({ ...rested, y: rested.y - 140 })
  })

  it('the band has it back once the element rests, where the element is then', async () => {
    moving.draw(markAt(300), NODE)
    const rested = onBand()!
    moving.draw(markAt(280), NODE)
    await flush()
    clock.advance(MOVING_SETTLE_MS - 1)
    moving.draw(markAt(260), NODE)
    clock.advance(MOVING_SETTLE_MS - 1)
    expect(onBand()).toBeUndefined()
    clock.advance(1)
    expect(onBand()).toEqual({ ...rested, y: rested.y - 40 })
    expect(shown.at(-1)).toBeNull()
  })

  it('an element on several lines: the engine places its bubble from the first line, not from the box around them', async () => {
    boxes = async () => [{ x: 220, y: 0, width: 80, height: 20 }, { x: 100, y: 20, width: 200, height: 30 }]
    moving.draw(markAt(300), NODE)
    const rested = onBand()!
    moving.draw(markAt(280), NODE)
    await flush()
    expect(shown.at(-1)).toMatchObject({ offsetX: rested.x - 220, offsetY: rested.y - 300 })
  })

  it('a corner that leaves the view: the band draws the bubble at the next one, so it never goes with the page', async () => {
    moving.draw(markAt(60), NODE)
    moving.draw(markAt(50), NODE)
    await flush()
    expect(onBand()).toBeUndefined()
    // No room above the element any more.
    moving.draw(markAt(10), NODE)
    expect(onBand()?.y).toBeGreaterThan(10)
    expect(shown.at(-1)).toBeNull()
  })

  it('a bubble that stays in view inside a tall element stays on the band', async () => {
    const tall = (y: number): BandMark => ({ ...markAt(y, '#7680ff', 3000), outline: { x: 0, y, width: 800, height: 3000 }, anchor: { x: 0, y, width: 800, height: 3000 } })
    moving.draw(tall(-500), NODE)
    const rested = onBand()!
    for (const y of [-540, -600, -700]) {
      moving.draw(tall(y), NODE)
      await flush()
      expect(onBand()).toEqual(rested)
    }
    expect(shown.every((bubble) => bubble === null)).toBe(true)
  })

  it.each([
    ['a drawing that is no move – the pointer came over the bubble', () => moving.draw(markAt(280, '#9aa0ff'), NODE)],
    ['another element', () => moving.draw(markAt(200), OTHER)],
    ['an element of another size', () => moving.draw(markAt(200, '#7680ff', 90), NODE)]
  ])('%s: the band draws it at once', async (_name, then) => {
    moving.draw(markAt(300), NODE)
    moving.draw(markAt(280), NODE)
    await flush()
    then()
    expect(onBand()).toBeDefined()
    expect(shown.at(-1)).toBeNull()
  })

  it('an engine that refuses the bubble is not asked again for this element: the band draws it all along', async () => {
    taken = false
    moving.draw(markAt(300), NODE)
    for (const y of [280, 260, 240]) {
      moving.draw(markAt(y), NODE)
      await flush()
      expect(onBand()).toBeDefined()
    }
    expect(shown.filter((bubble) => bubble !== null)).toHaveLength(1)
  })

  it('a page that draws no frame keeps the bubble on the band, and no badge is left behind', async () => {
    painted = async () => false
    moving.draw(markAt(300), NODE)
    moving.draw(markAt(280), NODE)
    await flush()
    expect(onBand()).toBeDefined()
    expect(shown.at(-1)).toBeNull()
  })

  it('another element selected while the page still paints the badge: the late answer leaves that one its bubble', async () => {
    let answer: (painted: boolean) => void = () => undefined
    painted = () => new Promise((resolve) => (answer = resolve))
    moving.draw(markAt(300), NODE)
    moving.draw(markAt(280), NODE)
    await flush()
    expect(shown.at(-1)).not.toBeNull()

    moving.draw(markAt(200), OTHER)
    const bubble = onBand()
    expect(bubble).toBeDefined()
    const before = shown.length
    answer(true)
    await flush()
    expect(onBand()).toEqual(bubble)
    expect(shown).toHaveLength(before)
    expect(shown.at(-1)).toBeNull()
  })

  it('stopped while the hand-over is out (a menu opens, the selection goes): nothing more is drawn', async () => {
    let answer: (boxes: Box[]) => void = () => undefined
    boxes = () => new Promise((resolve) => (answer = resolve))
    moving.draw(markAt(300), NODE)
    moving.draw(markAt(280), NODE)
    moving.stop()
    band.mark(null)
    const before = shown.length
    answer([{ x: 100, y: 0, width: 200, height: 50 }])
    await flush()
    clock.advance(MOVING_SETTLE_MS)
    expect(shown).toHaveLength(before)
    expect(band.bubble).toBeNull()
  })
})
