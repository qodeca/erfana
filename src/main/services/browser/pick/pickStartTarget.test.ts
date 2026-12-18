// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { PICK_FOCUSED } from '../cdp/cdpPickFunctions'
import { PickReader, type PickNode } from './pickCdp'
import { PICK_OBJECT_GROUP } from '../cdp/cdpPinned'
import {
  FIRST_CONTENT_INSET_DIP,
  FOCUSED_MIN_VISIBLE_CSS_PX,
  START_GRID_COLUMNS,
  START_GRID_ROWS,
  findStartTarget,
  readingOrderPoints,
  type StartTargetDeps
} from './pickStartTarget'
import { samplePage } from './__test-helpers__/samplePage'

const top = (id: number): PickNode => ({ sessionKey: '', backendNodeId: id, frameId: 'top' })

function setup(over: Partial<StartTargetDeps> = {}) {
  const page = samplePage({ crossSite: false })
  const reader = new PickReader(page.cdp)
  const hits = new Map<string, number>([[`${FIRST_CONTENT_INSET_DIP},${FIRST_CONTENT_INSET_DIP}`, 3]])
  const atViewDip = vi.fn(async (p: { x: number; y: number }) => {
    const id = hits.get(`${p.x},${p.y}`)
    return id === undefined ? null : { node: top(id), viewPoint: p }
  })
  const serialise = vi.fn((_key: string, task: () => Promise<unknown>) => task())
  const deps: StartTargetDeps = { reader, atViewDip, viewSize: () => ({ width: 800, height: 600 }), serialise: serialise as StartTargetDeps['serialise'], ...over }
  return { page, deps, hits, atViewDip, serialise }
}

describe('findStartTarget (plan D29)', () => {
  it('takes the focused element first, read in the isolated world through the pinned function, with no pick point', async () => {
    const s = setup()
    s.page.focusedId = 4
    expect(await findStartTarget(s.deps)).toEqual({ node: top(4), viewPoint: null })
    const calls = s.page.cdp.calls('Runtime.callFunctionOn')
    expect(calls).toHaveLength(1)
    expect(calls[0].params).toMatchObject({ functionDeclaration: PICK_FOCUSED.source, throwOnSideEffect: true, returnByValue: false })
    // The document read runs in the node-id queue (DOM.getDocument resets node ids).
    expect(s.serialise).toHaveBeenCalledWith('', expect.any(Function))
    expect(s.page.cdp.calls('DOM.getDocument')[0].params).toEqual({ depth: 0 })
    expect(s.atViewDip).not.toHaveBeenCalled()
  })

  it('F-06 the focused element\'s handle is in the pick object group, released with the others as Select mode ends', async () => {
    const s = setup()
    s.page.focusedId = 4
    await findStartTarget(s.deps)
    expect(s.page.cdp.calls('Runtime.callFunctionOn')[0].params).toMatchObject({ objectGroup: PICK_OBJECT_GROUP })
    expect(s.page.cdp.calls('DOM.resolveNode')[0].params).toMatchObject({ objectGroup: PICK_OBJECT_GROUP })
  })

  describe('SEC-002 a focused element counts only when enough of it shows in the visible page', () => {
    /** The sample page with its focused button moved to `box`. */
    function focusedAt(box: readonly [number, number, number, number]) {
      const s = setup()
      s.page.add({ id: 4, tag: 'button', parent: 3, attrs: { id: 'save' }, box })
      s.page.focusedId = 4
      return s
    }
    const MIN = FOCUSED_MIN_VISIBLE_CSS_PX

    it('falls through to the first content point for one parked off screen – below, above, to either side', async () => {
      for (const box of [[20, 2000, 100, 30], [20, -500, 100, 30], [-400, 20, 100, 30], [900, 20, 100, 30]] as const) {
        expect(await findStartTarget(focusedAt(box).deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
      }
    })

    it('falls through for one shrunk below the minimum either way, or with no box at all', async () => {
      for (const box of [[20, 20, MIN - 1, 30], [20, 20, 100, MIN - 1], [20, 20, 0, 0]] as const) {
        expect(await findStartTarget(focusedAt(box).deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
      }
      const boxless = setup()
      boxless.page.add({ id: 4, tag: 'button', parent: 3 })
      boxless.page.focusedId = 4
      expect(await findStartTarget(boxless.deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
    })

    it('takes one showing exactly the minimum at the page\'s edge, and one mostly off screen that still shows enough', async () => {
      expect(await findStartTarget(focusedAt([800 - MIN, 600 - MIN, 100, 100]).deps)).toEqual({ node: top(4), viewPoint: null })
      expect(await findStartTarget(focusedAt([-90, 20, 100, 30]).deps)).toEqual({ node: top(4), viewPoint: null })
    })

    it('measures against the visual viewport when the page reports one (a pinch zoom)', async () => {
      const s = focusedAt([500, 20, 100, 30])
      s.page.cdp.handle('Page.getLayoutMetrics', () => ({ cssLayoutViewport: { clientWidth: 800, clientHeight: 600 }, cssVisualViewport: { clientWidth: 400, clientHeight: 300 } }))
      expect(await findStartTarget(s.deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
    })

    it('falls through when the box or the page size cannot be read', async () => {
      const quads = focusedAt([20, 20, 100, 30])
      quads.page.cdp.handle('DOM.getContentQuads', () => {
        throw new Error('gone')
      })
      expect(await findStartTarget(quads.deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
      const metrics = focusedAt([20, 20, 100, 30])
      metrics.page.cdp.handle('Page.getLayoutMetrics', () => ({}))
      expect(await findStartTarget(metrics.deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
    })
  })

  it('with focus on body or nowhere, takes the element 16 DIP in from the top-left', async () => {
    const s = setup()
    expect(await findStartTarget(s.deps)).toEqual({ node: top(3), viewPoint: { x: 16, y: 16 } })
  })

  it('#530 025-FR-027: a gap at the view\'s centre is no blank page – the first element in view below the corner is found', async () => {
    const s = setup()
    s.hits.set('16,16', 2)
    // The centre falls between two blocks: the body (the run that showed "move the mouse" on a page full of content).
    s.hits.set('400,300', 2)
    // The first point of the second row, at the left edge: under the corner.
    const below = readingOrderPoints({ width: 800, height: 600 }).find((p) => p.y > FIRST_CONTENT_INSET_DIP && p.x === FIRST_CONTENT_INSET_DIP)!
    s.hits.set(`${below.x},${below.y}`, 5)
    expect(await findStartTarget(s.deps)).toEqual({ node: top(5), viewPoint: below })
  })

  it('takes the first element in reading order: a row before the next, left to right in a row', async () => {
    const s = setup()
    s.hits.set('16,16', 2)
    const points = readingOrderPoints({ width: 800, height: 600 })
    const firstRowRight = points.find((p) => p.y === 16 && p.x > 400)!
    const nextRowLeft = points.find((p) => p.y > 16 && p.x === 16)!
    s.hits.set(`${nextRowLeft.x},${nextRowLeft.y}`, 6)
    s.hits.set(`${firstRowRight.x},${firstRowRight.y}`, 5)
    expect(await findStartTarget(s.deps)).toEqual({ node: top(5), viewPoint: firstRowRight })
  })

  it('still finds an element that fills only the middle of the view, between the grid\'s points', async () => {
    const s = setup()
    s.hits.set('16,16', 2)
    s.hits.set('400,300', 5)
    expect(await findStartTarget(s.deps)).toEqual({ node: top(5), viewPoint: { x: 400, y: 300 } })
  })

  it('takes the first element in view when the corner holds nothing at all', async () => {
    const s = setup()
    s.hits.delete('16,16')
    s.hits.set('208,16', 5)
    expect(await findStartTarget(s.deps)).toEqual({ node: top(5), viewPoint: { x: 208, y: 16 } })
  })

  it('never starts on html or body (plan D29 run decision): none on a blank page, after a bounded number of hit tests', async () => {
    const blank = setup()
    const points = readingOrderPoints({ width: 800, height: 600 })
    for (const p of points) blank.hits.set(`${p.x},${p.y}`, p.y % 2 === 0 ? 1 : 2)
    await expect(findStartTarget(blank.deps)).resolves.toBeNull()
    expect(blank.atViewDip).toHaveBeenCalledTimes(points.length)
    expect(points.length).toBeLessThanOrEqual(2 + START_GRID_ROWS * START_GRID_COLUMNS)
    const empty = setup()
    empty.hits.set('16,16', 2)
    await expect(findStartTarget(empty.deps)).resolves.toBeNull()
  })

  it('stops between points once it is no longer wanted (Select mode ended)', async () => {
    let wanted = true
    const s = setup({ stillWanted: () => wanted })
    s.hits.set('16,16', 2)
    s.atViewDip.mockImplementation(async (p) => {
      wanted = false
      return { node: top(2), viewPoint: p }
    })
    await expect(findStartTarget(s.deps)).resolves.toBeNull()
    expect(s.atViewDip).toHaveBeenCalledOnce()
  })

  it('describes the page\'s html or body once per search, however many points hit it', async () => {
    const s = setup()
    const points = readingOrderPoints({ width: 800, height: 600 })
    for (const p of points) s.hits.set(`${p.x},${p.y}`, 2)
    await expect(findStartTarget(s.deps)).resolves.toBeNull()
    expect(s.atViewDip).toHaveBeenCalledTimes(points.length)
    expect(s.page.cdp.calls('DOM.describeNode').filter((c) => (c.params as { backendNodeId?: number }).backendNodeId === 2)).toHaveLength(1)
  })

  it('tries only the first content point while the view is not placed', async () => {
    const unplaced = setup({ viewSize: () => null })
    unplaced.hits.set('16,16', 2)
    await expect(findStartTarget(unplaced.deps)).resolves.toBeNull()
    expect(unplaced.atViewDip).toHaveBeenCalledOnce()
  })

  describe('readingOrderPoints', () => {
    it('starts at the first content point, then reads the grid row by row, left to right, each point once and inside the view', () => {
      const points = readingOrderPoints({ width: 800, height: 600 })
      expect(points[0]).toEqual({ x: FIRST_CONTENT_INSET_DIP, y: FIRST_CONTENT_INSET_DIP })
      expect(new Set(points.map((p) => `${p.x},${p.y}`)).size).toBe(points.length)
      // The grid with the centre; the grid's own first point is the first content point.
      expect(points).toHaveLength(START_GRID_ROWS * START_GRID_COLUMNS + 1)
      expect(points).toContainEqual({ x: 400, y: 300 })
      for (const p of points) {
        expect(p.x).toBeGreaterThanOrEqual(FIRST_CONTENT_INSET_DIP)
        expect(p.x).toBeLessThanOrEqual(800 - FIRST_CONTENT_INSET_DIP)
        expect(p.y).toBeGreaterThanOrEqual(FIRST_CONTENT_INSET_DIP)
        expect(p.y).toBeLessThanOrEqual(600 - FIRST_CONTENT_INSET_DIP)
      }
      const order = points.slice(1).map((p) => p.y * 10_000 + p.x)
      expect(order).toEqual([...order].sort((a, b) => a - b))
    })

    it('folds the grid on a view smaller than its insets to the points inside it, and gives only the corner for a view not placed or empty', () => {
      expect(readingOrderPoints({ width: 20, height: 20 })).toEqual([{ x: 16, y: 16 }, { x: 10, y: 10 }])
      // Narrower than the inset: the corner and the grid fall outside, the centre is all that is left.
      expect(readingOrderPoints({ width: 12, height: 300 })).toEqual([{ x: 6, y: 150 }])
      expect(readingOrderPoints(null)).toEqual([{ x: 16, y: 16 }])
      expect(readingOrderPoints({ width: 0, height: 600 })).toEqual([{ x: 16, y: 16 }])
    })
  })

  it('moves on when a read fails, and answers null when the page offers nothing; never rejects', async () => {
    const s = setup({ atViewDip: async () => Promise.reject(new Error('gone')) })
    s.page.focusedId = 4
    s.page.cdp.handle('Page.getFrameTree', () => {
      throw new Error('detached')
    })
    await expect(findStartTarget(s.deps)).resolves.toBeNull()
    const none = setup({ atViewDip: async () => null })
    await expect(findStartTarget(none.deps)).resolves.toBeNull()
  })
})
