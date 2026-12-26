// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Where the engine paints the "…" bubble under its open menu: the place the band had it, from the node's first box. */
import { describe, expect, it, vi } from 'vitest'

import type { PickNode, PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'
import type { Box } from './pickGeometry'
import { heldBubble, type HeldBubbleDeps } from './pickHeldBubble'
import { BUBBLE_INK } from './pickOutlineColours'

const NODE: PickNode = { sessionKey: 'f', backendNodeId: 7, frameId: 'frame' }
const quad = (x: number, y: number, w: number, h: number): number[] => [x, y, x + w, y, x + w, y + h, x, y + h]
const BUBBLE: Box = { x: 300, y: 90, width: 24, height: 24 }

function deps(quads: unknown, over: Partial<HeldBubbleDeps> = {}): HeldBubbleDeps {
  return {
    reader: { call: vi.fn(async () => ({ quads })) } as unknown as PickReader,
    frames: { toView: async () => ({ a: 1, b: 0, c: 0, d: 1, e: 10, f: 20 }) } as unknown as PickFrames,
    bubble: () => BUBBLE,
    refreshViewport: async () => undefined,
    toView: (box) => ({ x: box.x * 2, y: box.y * 2, width: box.width * 2, height: box.height * 2 }),
    body: () => '#112233',
    ...over
  }
}

describe('heldBubble', () => {
  it('measures from the first line of a wrapped element, through its frame and the zoom', async () => {
    // First line at 100, 5 in the frame: 110, 25 in the page, 220, 50 in the view.
    const at = await heldBubble(deps([quad(100, 5, 40, 10), quad(0, 15, 140, 10)]), NODE)
    expect(at).toEqual({ offsetX: 80, offsetY: 40, size: 24, body: '#112233', ink: BUBBLE_INK })
  })

  it('takes the bubble as it was when asked, and maps with the pan and pinch read after', async () => {
    let bubble: Box | null = BUBBLE
    let zoom = 1
    const asked = heldBubble(
      deps([quad(0, 0, 10, 10)], { bubble: () => bubble, refreshViewport: async () => void (zoom = 3), toView: (box) => ({ ...box, x: box.x * zoom, y: box.y * zoom }) }),
      NODE
    )
    bubble = null
    expect(await asked).toMatchObject({ offsetX: 270, offsetY: 30 })
  })

  it('asks the page nothing while no bubble shows', async () => {
    const d = deps([quad(0, 0, 10, 10)], { bubble: () => null })
    expect(await heldBubble(d, NODE)).toBeNull()
    expect(d.reader.call).not.toHaveBeenCalled()
  })

  it.each([
    ['no box', []],
    ['an answer that is none', undefined],
    ['a box further away than the engine takes', [quad(0, -20_000, 10, 10)]]
  ])('answers null for %s', async (_name, quads) => {
    expect(await heldBubble(deps(quads), NODE)).toBeNull()
  })

  it('answers null when the element went before it could be read', async () => {
    const gone = { call: async () => Promise.reject(new Error('gone')) } as unknown as PickReader
    expect(await heldBubble(deps([], { reader: gone }), NODE)).toBeNull()
  })
})
