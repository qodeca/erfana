// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's "…" bubble over a browser page (owner decisions 2026-12-16):
 * a click selects an element, and a small bubble just outside one of its
 * corners – or just after selected words – opens the Select menu.
 *
 * Where the page can draw it, the bubble is drawn inside the page, so it
 * scrolls with the content (`pickPageMark.ts`, owner UAT 2026-12-16); this
 * module is the bubble on the outline's own surface (`pickBand.ts`) – for an
 * element in a frame or a closed shadow root, and under an open menu: a square
 * in the outline's line colour with three ink dots, as plain strips. That
 * surface passes the mouse through, as the in-page bubble does, so a press on the bubble reaches the page
 * view, where main's mouse router sees it first (`before-mouse-event`) and
 * takes it for the bubble – the page never does. Nothing new can take focus
 * or sit in the way of the page.
 *
 * Where it goes is the shared rule of every preview
 * (`shared/comments/overlayCore/actionBubble.ts`): top-right first, another
 * corner when that one would be clipped, always fully inside the visible page.
 *
 * Pure: no Electron, no state.
 */
import {
  ACTION_BUBBLE_SIZE_PX,
  actionBubbleSpots,
  actionBubbleSpotsAfter,
  placeActionBubble,
  placeActionBubbleAfter,
  type BubbleBox
} from '../../../../shared/comments/overlayCore/actionBubble'
import { intersect, type Box } from './pickGeometry'

/** One dot's side, DIP. */
export const BUBBLE_DOT_PX = 4
/** The gap between two dots, DIP. */
export const BUBBLE_DOT_GAP_PX = 3
/** The body, then the three dots. */
export const BUBBLE_STRIP_COUNT = 4

const toBubbleBox = (box: Box): BubbleBox => ({ left: box.x, top: box.y, width: box.width, height: box.height })

/**
 * The bubble's box beside `anchor`, fully inside `visible` (one coordinate space, DIP), on whole DIP; null when
 * the anchor is out of the visible area, or the area has no room for a bubble.
 *
 * @param anchor - The selected element's box, or the selected words' last line.
 * @param visible - The visible part of the page view.
 * @param after - The anchor is a last line of words: the bubble goes just after its end.
 * @param avoid - Surfaces drawn over the page that the bubble must not sit under (the find bar, UAT U15): a spot
 *   they cover gives way to the next of the shared order; null when every spot is covered.
 */
export function placeBubble(anchor: Box, visible: Box, after: boolean, avoid: readonly Box[] = []): Box | null {
  const size = ACTION_BUBBLE_SIZE_PX
  if (visible.width < size || visible.height < size || intersect(anchor, visible) === null) return null
  const at = (after ? placeActionBubbleAfter : placeActionBubble)(toBubbleBox(anchor), toBubbleBox(visible))
  const first = snap(at, visible)
  if (clear(first, avoid)) return first
  const spots = (after ? actionBubbleSpotsAfter : actionBubbleSpots)(toBubbleBox(anchor))
  for (const spot of spots) {
    const box = { x: Math.round(spot.left), y: Math.round(spot.top), width: size, height: size }
    if (inside(box, visible) && clear(box, avoid)) return box
  }
  return null
}

/** `at` on whole DIP, as native views take them, clamped so a rounded edge stays inside `visible`. */
function snap(at: { readonly left: number; readonly top: number }, visible: Box): Box {
  const size = ACTION_BUBBLE_SIZE_PX
  const x = Math.min(Math.max(Math.round(at.left), Math.ceil(visible.x)), Math.floor(visible.x + visible.width) - size)
  const y = Math.min(Math.max(Math.round(at.top), Math.ceil(visible.y)), Math.floor(visible.y + visible.height) - size)
  return { x, y, width: size, height: size }
}

function inside(box: Box, area: Box): boolean {
  return box.x >= area.x && box.y >= area.y && box.x + box.width <= area.x + area.width && box.y + box.height <= area.y + area.height
}

function clear(box: Box, avoid: readonly Box[]): boolean {
  return avoid.every((cover) => intersect(box, cover) === null)
}

/** The bubble's rects at `box`: its body first, so it draws beneath, then the three dots in a row across its middle. */
export function bubbleRects(box: Box): { readonly body: Box; readonly dots: readonly Box[] } {
  const row = 3 * BUBBLE_DOT_PX + 2 * BUBBLE_DOT_GAP_PX
  const left = box.x + Math.floor((box.width - row) / 2)
  const top = box.y + Math.floor((box.height - BUBBLE_DOT_PX) / 2)
  const dots = [0, 1, 2].map((i) => ({ x: left + i * (BUBBLE_DOT_PX + BUBBLE_DOT_GAP_PX), y: top, width: BUBBLE_DOT_PX, height: BUBBLE_DOT_PX }))
  return { body: box, dots }
}

/** Whether `point` is on `box` (its right and bottom edges excluded). */
export function onBox(point: { readonly x: number; readonly y: number }, box: Box): boolean {
  return point.x >= box.x && point.y >= box.y && point.x < box.x + box.width && point.y < box.y + box.height
}
