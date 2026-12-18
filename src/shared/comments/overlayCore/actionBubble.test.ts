// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { ACTION_BUBBLE_GAP_PX as GAP, ACTION_BUBBLE_SIZE_PX as SIZE, placeActionBubble, placeActionBubbleAfter, type BubbleBox } from './actionBubble'

const VIEW: BubbleBox = { left: 0, top: 0, width: 800, height: 600 }

function inside(at: { left: number; top: number }, view: BubbleBox = VIEW): boolean {
  return at.left >= view.left && at.top >= view.top && at.left + SIZE <= view.left + view.width && at.top + SIZE <= view.top + view.height
}

function overlapsTarget(at: { left: number; top: number }, target: BubbleBox): boolean {
  return at.left < target.left + target.width && at.left + SIZE > target.left && at.top < target.top + target.height && at.top + SIZE > target.top
}

describe('placeActionBubble (owner decisions 2026-12-16)', () => {
  it('sits diagonally outside the top-right corner by default, one gap away', () => {
    const target = { left: 100, top: 100, width: 200, height: 50 }
    expect(placeActionBubble(target, VIEW)).toEqual({ left: 300 + GAP, top: 100 - GAP - SIZE, corner: 'top-right' })
  })

  it('takes the bottom-right corner when the top-right would be clipped by the top edge', () => {
    const target = { left: 100, top: 5, width: 200, height: 50 }
    expect(placeActionBubble(target, VIEW)).toEqual({ left: 300 + GAP, top: 55 + GAP, corner: 'bottom-right' })
  })

  it('takes a left corner when the right edge leaves no room', () => {
    const target = { left: 100, top: 100, width: 690, height: 50 }
    expect(placeActionBubble(target, VIEW).corner).toBe('top-left')
  })

  it('a target as wide as the view: above it, flush with its right side, never over it', () => {
    const target = { left: 0, top: 100, width: 800, height: 50 }
    const at = placeActionBubble(target, VIEW)
    expect(at).toEqual({ left: 800 - SIZE, top: 100 - GAP - SIZE, corner: 'top-right' })
    expect(overlapsTarget(at, target)).toBe(false)
  })

  it('a target that fills the view: inside its visible top-right, fully visible', () => {
    const target = { left: -10, top: -500, width: 900, height: 2000 }
    const at = placeActionBubble(target, VIEW)
    expect(inside(at)).toBe(true)
    expect(at.left).toBe(800 - GAP - SIZE)
  })

  it('is always fully inside the view, for targets at every edge and corner', () => {
    for (const left of [-50, 0, 10, 400, 780, 790]) {
      for (const top of [-50, 0, 10, 300, 580, 590]) {
        for (const size of [1, 30, 400, 1000]) {
          expect(inside(placeActionBubble({ left, top, width: size, height: size }, VIEW)), `${left},${top},${size}`).toBe(true)
        }
      }
    }
  })

  it('a comment icon at the top-right corner is in the way: the bubble takes the bottom-right corner (#530 M33)', () => {
    const target = { left: 100, top: 100, width: 200, height: 50 }
    const icon = { left: 302, top: 74, width: 24, height: 24 }
    expect(placeActionBubble(target, VIEW, SIZE, GAP, [icon])).toEqual({ left: 300 + GAP, top: 150 + GAP, corner: 'bottom-right' })
  })

  it('never covers a box to avoid while any spot is free of it, for an icon at every spot of the order', () => {
    const target = { left: 100, top: 100, width: 200, height: 50 }
    for (const iconLeft of [70, 100, 276, 300, 304]) {
      for (const iconTop of [70, 72, 150, 154]) {
        const icon = { left: iconLeft, top: iconTop, width: 24, height: 24 }
        const at = placeActionBubble(target, VIEW, SIZE, GAP, [icon])
        expect(overlapsTarget(at, icon), `${iconLeft},${iconTop}`).toBe(false)
        expect(inside(at)).toBe(true)
      }
    }
  })

  it('a target that fills the view with an icon in its top-right: inside another corner, off the icon', () => {
    const target = { left: -10, top: -500, width: 900, height: 2000 }
    const icon = { left: 772, top: 4, width: 24, height: 24 }
    const at = placeActionBubble(target, VIEW, SIZE, GAP, [icon])
    expect(inside(at)).toBe(true)
    expect(overlapsTarget(at, icon)).toBe(false)
    expect(at.corner).toBe('bottom-right')
  })

  it('every spot covered: it goes where it would with nothing in the way', () => {
    const target = { left: 100, top: 100, width: 200, height: 50 }
    expect(placeActionBubble(target, VIEW, SIZE, GAP, [VIEW])).toEqual(placeActionBubble(target, VIEW))
  })

  it('works in a view that does not start at 0, 0', () => {
    const view = { left: 200, top: 100, width: 400, height: 300 }
    const at = placeActionBubble({ left: 200, top: 100, width: 400, height: 40 }, view)
    expect(inside(at, view)).toBe(true)
  })
})

describe('placeActionBubbleAfter (selected words)', () => {
  it('sits just after the last line, centred on it', () => {
    const line = { left: 100, top: 200, width: 150, height: 20 }
    expect(placeActionBubbleAfter(line, VIEW)).toEqual({ left: 250 + GAP, top: 200 + (20 - SIZE) / 2, corner: 'bottom-right' })
  })

  it('goes below the line end when the line runs to the right edge', () => {
    const line = { left: 100, top: 200, width: 700, height: 20 }
    expect(placeActionBubbleAfter(line, VIEW)).toEqual({ left: 800 - SIZE, top: 220 + GAP, corner: 'bottom-right' })
  })

  it('stays inside the view at its bottom-right corner', () => {
    const line = { left: 100, top: 590, width: 700, height: 20 }
    expect(inside(placeActionBubbleAfter(line, VIEW))).toBe(true)
  })

  it('an icon just after the line: the bubble goes below the line end; with that covered too, above it', () => {
    const line = { left: 100, top: 200, width: 150, height: 20 }
    const icon = { left: 250, top: 190, width: 24, height: 24 }
    expect(placeActionBubbleAfter(line, VIEW, SIZE, GAP, [icon])).toEqual({ left: 250 - SIZE, top: 220 + GAP, corner: 'bottom-right' })
    const both = [icon, { left: 220, top: 222, width: 24, height: 24 }]
    expect(placeActionBubbleAfter(line, VIEW, SIZE, GAP, both)).toEqual({ left: 250 - SIZE, top: 200 - GAP - SIZE, corner: 'bottom-right' })
  })

  it('with nothing to avoid it never goes above the line', () => {
    const line = { left: 100, top: 590, width: 700, height: 20 }
    expect(placeActionBubbleAfter(line, VIEW).top).toBeGreaterThan(line.top - SIZE)
  })
})
