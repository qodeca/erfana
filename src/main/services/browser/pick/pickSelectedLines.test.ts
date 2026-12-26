// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The press test of a selected element, line by line: moved with the element, and the box around the lines while they are not known. */
import { describe, expect, it, vi } from 'vitest'

import type { PickNode, PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'
import { IDENTITY, type Box } from './pickGeometry'
import { SelectedLines } from './pickSelectedLines'

const NODE: PickNode = { sessionKey: '', backendNodeId: 7, frameId: 'top' }
const BOX: Box = { x: 100, y: 200, width: 100, height: 40 }
const quad = (x: number, y: number, w: number, h: number): number[] => [x, y, x + w, y, x + w, y + h, x, y + h]
/** The first line starts at the middle, the second ends there. */
const TWO_LINES = [quad(150, 200, 50, 20), quad(100, 220, 50, 20)]
const doubled = (box: Box): Box => ({ x: box.x * 2, y: box.y * 2, width: box.width * 2, height: box.height * 2 })

function setup(answer: () => Promise<unknown>) {
  const call = vi.fn(answer)
  const deps = { reader: { call } as unknown as PickReader, frames: { toView: async () => IDENTITY } as unknown as PickFrames }
  return { call, deps, lines: new SelectedLines() }
}

describe('SelectedLines', () => {
  it('takes a point on a line, in the view\'s own scale, and none in the empty part of the box', async () => {
    const { deps, lines } = setup(async () => ({ quads: TWO_LINES }))
    await lines.read(deps, NODE)
    expect(lines.at({ x: 320, y: 410 }, BOX, doubled)).toBe(true)
    expect(lines.at({ x: 220, y: 450 }, BOX, doubled)).toBe(true)
    expect(lines.at({ x: 220, y: 410 }, BOX, doubled)).toBe(false)
    expect(lines.at({ x: 320, y: 450 }, BOX, doubled)).toBe(false)
  })

  it('the lines move with the element: a scroll asks for nothing more', async () => {
    const { call, deps, lines } = setup(async () => ({ quads: TWO_LINES }))
    await lines.read(deps, NODE)
    const scrolled = { ...BOX, y: 120 }
    lines.follow(deps, NODE, scrolled)
    expect(lines.at({ x: 160, y: 130 }, scrolled, (box) => box)).toBe(true)
    expect(lines.at({ x: 110, y: 130 }, scrolled, (box) => box)).toBe(false)
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('another size: the box around it counts, and the lines are read again', async () => {
    const { call, deps, lines } = setup(async () => ({ quads: TWO_LINES }))
    await lines.read(deps, NODE)
    const wider = { ...BOX, width: 160 }
    expect(lines.at({ x: 110, y: 210 }, wider, (box) => box)).toBe(true)
    lines.follow(deps, NODE, wider)
    expect(call).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['no answer', async () => Promise.reject(new Error('gone'))],
    ['no boxes', async () => ({ quads: [] })],
    ['only an empty line', async () => ({ quads: [quad(100, 200, 0, 20)] })]
  ])('%s: the box around it counts', async (_name, answer) => {
    const { deps, lines } = setup(answer)
    await lines.read(deps, NODE)
    expect(lines.at({ x: 110, y: 210 }, BOX, (box) => box)).toBe(true)
    expect(lines.at({ x: 210, y: 210 }, BOX, (box) => box)).toBe(false)
  })

  it('an older read that answers later is dropped', async () => {
    let late: (answer: unknown) => void = () => undefined
    const { call, deps, lines } = setup(async () => ({ quads: TWO_LINES }))
    call.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
    const first = lines.read(deps, NODE)
    await lines.read(deps, NODE)
    late({ quads: [quad(100, 200, 100, 40)] })
    await first
    expect(lines.at({ x: 110, y: 210 }, BOX, (box) => box)).toBe(false)
  })
})
