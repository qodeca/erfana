// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { ANCHOR_GAP_PX, EDGE_MARGIN_PX, POINT_OFFSET_PX, placeMenu, toDipBounds } from './menuPlacement'

const VIEWPORT = { width: 1200, height: 800 }
const SIZE = { width: 180, height: 120 }

describe('placeMenu (#530 slice 12: one placement for the DOM host and the layer)', () => {
  it('opens a point menu right of and below the point', () => {
    expect(placeMenu({ kind: 'point', x: 100, y: 40 }, SIZE, VIEWPORT)).toEqual({ left: 100 + POINT_OFFSET_PX, top: 40 + POINT_OFFSET_PX, ...SIZE })
  })

  it('keeps a point menu inside the window at the right and bottom edges', () => {
    expect(placeMenu({ kind: 'point', x: 1150, y: 760 }, SIZE, VIEWPORT)).toEqual({
      left: VIEWPORT.width - SIZE.width - EDGE_MARGIN_PX,
      top: VIEWPORT.height - SIZE.height - EDGE_MARGIN_PX,
      ...SIZE
    })
  })

  it('never puts a menu above or left of the edge margin, even one larger than the window', () => {
    const huge = { width: 2000, height: 2000 }
    const placed = placeMenu({ kind: 'point', x: 0, y: 0 }, huge, VIEWPORT)
    expect(placed.left).toBe(EDGE_MARGIN_PX)
    expect(placed.top).toBe(EDGE_MARGIN_PX)
  })

  it('lines a dropdown up under its button by the end edge (default) or the start edge', () => {
    const rect = { left: 600, top: 40, width: 32, height: 24 }
    expect(placeMenu({ kind: 'rect', rect, align: 'end' }, SIZE, VIEWPORT)).toEqual({ left: 632 - 180, top: 64 + ANCHOR_GAP_PX, ...SIZE })
    expect(placeMenu({ kind: 'rect', rect, align: 'start' }, SIZE, VIEWPORT)).toEqual({ left: 600, top: 64 + ANCHOR_GAP_PX, ...SIZE })
  })

  it('flips an end-aligned dropdown to the start edge near the left edge, and above the button near the bottom', () => {
    const rect = { left: 10, top: 760, width: 32, height: 24 }
    const placed = placeMenu({ kind: 'rect', rect, align: 'end' }, SIZE, VIEWPORT)
    expect(placed.left).toBe(10)
    expect(placed.top).toBe(760 - ANCHOR_GAP_PX - SIZE.height)
  })
})

describe('toDipBounds', () => {
  it('is the rect itself at 100 %', () => {
    expect(toDipBounds({ left: 10, top: 20, width: 30, height: 40 }, 1)).toEqual({ x: 10, y: 20, width: 30, height: 40 })
  })

  it('scales by the zoom factor and rounds outward, so nothing is clipped', () => {
    expect(toDipBounds({ left: 10.5, top: 20.2, width: 100.1, height: 50 }, 1.25)).toEqual({ x: 13, y: 25, width: 126, height: 63 })
  })

  it('treats a zoom that is not a positive number as 100 %, and never gives a negative size', () => {
    expect(toDipBounds({ left: 1, top: 2, width: 3, height: 4 }, Number.NaN)).toEqual({ x: 1, y: 2, width: 3, height: 4 })
    expect(toDipBounds({ left: 1, top: 2, width: -3, height: 4 }, 0)).toMatchObject({ width: 0 })
  })
})
