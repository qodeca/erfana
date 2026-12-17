// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { ACTION_BUBBLE_GAP_PX as GAP, ACTION_BUBBLE_SIZE_PX as SIZE } from '../../../../../shared/comments/overlayCore/actionBubble'
import { selectBubbleBox } from './selectBubble'

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

/** A scroller whose visible box is 800 × 600 at the window's origin. */
function scroller(): HTMLElement {
  const el = document.createElement('div')
  el.getBoundingClientRect = () => rect(0, 0, 800, 600)
  return el
}

function target(box: DOMRect): HTMLElement {
  const el = document.createElement('p')
  el.getBoundingClientRect = () => box
  document.body.appendChild(el)
  return el
}

describe('selectBubbleBox (the Markdown preview)', () => {
  it('selected words that end in view: just after their last line', () => {
    const lines = [rect(100, 100, 400, 20), rect(100, 120, 150, 20)]
    expect(selectBubbleBox({ kind: 'words' }, scroller(), () => lines)).toEqual({ left: 250 + GAP, top: 120 + (20 - SIZE) / 2, width: SIZE, height: SIZE })
  })

  it('#530: selected words that end below the view keep a bubble, after their last line that shows, fully in view', () => {
    const lines = [rect(100, 540, 400, 20), rect(100, 560, 400, 20), rect(100, 620, 400, 20), rect(100, 900, 150, 20)]
    const at = selectBubbleBox({ kind: 'words' }, scroller(), () => lines)
    expect(at).toEqual({ left: 500 + GAP, top: 560 + (20 - SIZE) / 2, width: SIZE, height: SIZE })
  })

  it('selected words wholly out of view, or none: no bubble', () => {
    expect(selectBubbleBox({ kind: 'words' }, scroller(), () => [rect(100, 700, 100, 20)])).toBeNull()
    expect(selectBubbleBox({ kind: 'words' }, scroller(), () => [])).toBeNull()
  })

  it('an element: outside its top-right corner', () => {
    const el = target(rect(100, 100, 200, 50))
    expect(selectBubbleBox({ kind: 'element', target: el }, scroller(), () => [])).toEqual({ left: 300 + GAP, top: 100 - GAP - SIZE, width: SIZE, height: SIZE })
  })

  it('#530 M33: a comment icon at that corner keeps its place – the bubble takes the next corner and never covers it', () => {
    const el = target(rect(100, 100, 200, 50))
    const icon = { left: 302, top: 74, width: 24, height: 24 }
    expect(selectBubbleBox({ kind: 'element', target: el }, scroller(), () => [], [icon])).toEqual({ left: 300 + GAP, top: 150 + GAP, width: SIZE, height: SIZE })
  })

  it('an element out of view or removed: no bubble', () => {
    expect(selectBubbleBox({ kind: 'element', target: target(rect(100, 700, 200, 50)) }, scroller(), () => [])).toBeNull()
    const gone = target(rect(100, 100, 200, 50))
    gone.remove()
    expect(selectBubbleBox({ kind: 'element', target: gone }, scroller(), () => [])).toBeNull()
  })
})
