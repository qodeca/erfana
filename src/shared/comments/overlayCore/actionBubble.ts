// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where Select mode's "…" actions bubble sits (owner decisions 2026-12-16):
 * a click selects an element, and a small bubble just OUTSIDE one of its
 * corners opens the Select menu. Top-right by default; a corner whose bubble
 * would be clipped by the view gives way to the next, so the bubble is always
 * fully visible. Selected words put it just after the end of their last line.
 *
 * Shared overlay core – pure, no imports, no globals, no DOM (see
 * `pinLayout.ts` and docs/adrs/0006-overlay-core-in-the-sealed-preload.md):
 * the Markdown preview, the HTML preview's sealed preload and, later, the
 * browser tab place the bubble by this one rule.
 *
 * Every box is in one coordinate space (viewport CSS pixels in practice).
 */

/** A box: left/top corner and size. */
export interface BubbleBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** The corner of the target the bubble sits outside of. */
export type BubbleCorner = 'top-right' | 'bottom-right' | 'top-left' | 'bottom-left'

/** Where the bubble goes. */
export interface BubblePlacement {
  readonly left: number
  readonly top: number
  readonly corner: BubbleCorner
}

/** The bubble's accessible name and tooltip: the same word in every preview. */
export const ACTION_BUBBLE_LABEL = 'Actions'

/** The bubble's side, CSS px (`--btn-height-sm`, the pin's own target size). */
export const ACTION_BUBBLE_SIZE_PX = 24
/** The gap between the target's outline and the bubble, CSS px (`--space-2`); the outline itself is 2 px wide. */
export const ACTION_BUBBLE_GAP_PX = 4

/**
 * Corners tried in order: top-right first (owner decision 3). A function, not a module-level array: the overlay
 * core keeps no module state (024-AC-028), and its scan freezes only primitive records.
 */
function cornerOrder(): readonly BubbleCorner[] {
  return ['top-right', 'bottom-right', 'top-left', 'bottom-left']
}

function fits(left: number, top: number, size: number, view: BubbleBox): boolean {
  return left >= view.left && top >= view.top && left + size <= view.left + view.width && top + size <= view.top + view.height
}

/** Whether the bubble at `left`, `top` keeps off every box of `avoid` (a comment icon, a bar drawn over the view). */
function clear(left: number, top: number, size: number, avoid: readonly BubbleBox[]): boolean {
  return avoid.every((box) => !(left < box.left + box.width && box.left < left + size && top < box.top + box.height && box.top < top + size))
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high))
}

/** The bubble diagonally outside `corner`: it never covers the outline's corner. */
function diagonal(target: BubbleBox, corner: BubbleCorner, size: number, gap: number): { left: number; top: number } {
  const right = corner.endsWith('right')
  const top = corner.startsWith('top')
  return {
    left: right ? target.left + target.width + gap : target.left - gap - size,
    top: top ? target.top - gap - size : target.top + target.height + gap
  }
}

/** The bubble above (or below) `corner`, flush with the target's side: for a target as wide as the view. */
function beside(target: BubbleBox, corner: BubbleCorner, size: number, gap: number): { left: number; top: number } {
  const right = corner.endsWith('right')
  const top = corner.startsWith('top')
  return {
    left: right ? target.left + target.width - size : target.left,
    top: top ? target.top - gap - size : target.top + target.height + gap
  }
}

/**
 * Every spot outside `target` that {@link placeActionBubble} tries, in its order: each corner diagonally outside,
 * then each corner above or below the target flush with its side. A caller that must also keep the bubble off
 * something else (the browser's find bar, UAT U15) takes the first spot that suits it.
 */
export function actionBubbleSpots(target: BubbleBox, size: number = ACTION_BUBBLE_SIZE_PX, gap: number = ACTION_BUBBLE_GAP_PX): BubblePlacement[] {
  return [diagonal, beside].flatMap((place) => cornerOrder().map((corner) => ({ ...place(target, corner, size, gap), corner })))
}

/** The spots {@link placeActionBubbleAfter} tries, in its order: right of the last line's end, then below it. */
export function actionBubbleSpotsAfter(lastLine: BubbleBox, size: number = ACTION_BUBBLE_SIZE_PX, gap: number = ACTION_BUBBLE_GAP_PX): BubblePlacement[] {
  const end = lastLine.left + lastLine.width
  return [
    { left: end + gap, top: lastLine.top + (lastLine.height - size) / 2, corner: 'bottom-right' },
    { left: end - size, top: lastLine.top + lastLine.height + gap, corner: 'bottom-right' }
  ]
}

/**
 * The spots inside the visible part of `target`, one per corner in the shared order, each clamped into `view`: for
 * a target that fills the view.
 */
function insideSpots(target: BubbleBox, view: BubbleBox, size: number, gap: number): BubblePlacement[] {
  const left = Math.max(target.left, view.left)
  const right = Math.min(target.left + target.width, view.left + view.width)
  const top = Math.max(target.top, view.top)
  const bottom = Math.min(target.top + target.height, view.top + view.height)
  return cornerOrder().map((corner) => ({
    left: clamp(corner.endsWith('right') ? right - gap - size : left + gap, view.left, view.left + view.width - size),
    top: clamp(corner.startsWith('top') ? top + gap : bottom - gap - size, view.top, view.top + view.height - size),
    corner
  }))
}

/**
 * The bubble's place outside one of `target`'s corners, fully inside `view`.
 *
 * Tried in order: each corner diagonally outside (top-right, bottom-right,
 * top-left, bottom-left), then each corner above or below the target flush
 * with its side (a target as wide as the view), and last – a target that
 * fills the view – inside a corner of its visible part, top-right first,
 * clamped. A spot that would cover a box of `avoid` – the target's comment
 * icon sits at its top-right corner – gives way to the next, so the bubble
 * and the icon never take each other's clicks; only when every spot is
 * covered does the bubble go where it would with nothing in the way.
 *
 * @param target - The selected element's box.
 * @param view - The visible area the bubble must stay in.
 * @param size - The bubble's side ({@link ACTION_BUBBLE_SIZE_PX}).
 * @param gap - The gap to the target ({@link ACTION_BUBBLE_GAP_PX}).
 * @param avoid - Boxes the bubble must not cover (comment icons), in the same coordinates.
 * @returns Where the bubble's top-left goes, and which corner it took.
 */
export function placeActionBubble(
  target: BubbleBox,
  view: BubbleBox,
  size: number = ACTION_BUBBLE_SIZE_PX,
  gap: number = ACTION_BUBBLE_GAP_PX,
  avoid: readonly BubbleBox[] = []
): BubblePlacement {
  const outside = actionBubbleSpots(target, size, gap).filter((at) => fits(at.left, at.top, size, view))
  // The target fills the view: inside a corner of its visible part.
  const inside = insideSpots(target, view, size, gap)
  for (const at of [...outside, ...inside]) {
    if (clear(at.left, at.top, size, avoid)) return at
  }
  const [firstOutside] = outside
  const [firstInside] = inside
  return firstOutside ?? firstInside
}

/**
 * The bubble's place just after selected words: right of their last line,
 * centred on it; else below its end; a spot that would cover a box of `avoid`
 * gives way to the next, and last to the one above the line's end; always
 * clamped inside `view`.
 *
 * @param lastLine - The selection's last line box that shows in the view.
 * @param view - The visible area the bubble must stay in.
 * @param avoid - Boxes the bubble must not cover (comment icons), in the same coordinates.
 * @returns Where the bubble's top-left goes (`corner` is the line end's side).
 */
export function placeActionBubbleAfter(
  lastLine: BubbleBox,
  view: BubbleBox,
  size: number = ACTION_BUBBLE_SIZE_PX,
  gap: number = ACTION_BUBBLE_GAP_PX,
  avoid: readonly BubbleBox[] = []
): BubblePlacement {
  const end = lastLine.left + lastLine.width
  const after = { left: end + gap, top: lastLine.top + (lastLine.height - size) / 2 }
  const below = { left: end - size, top: lastLine.top + lastLine.height + gap }
  const above = { left: end - size, top: lastLine.top - gap - size }
  const fitting = [after, below].filter((at) => fits(at.left, at.top, size, view))
  for (const at of fitting) {
    if (clear(at.left, at.top, size, avoid)) return { ...at, corner: 'bottom-right' }
  }
  // Only when something is in the way of a spot that fits: with nothing to avoid the bubble never goes above.
  if (fitting.length > 0 && fits(above.left, above.top, size, view) && clear(above.left, above.top, size, avoid)) return { ...above, corner: 'bottom-right' }
  const pick = fits(after.left, after.top, size, view) || !fits(below.left, below.top, size, view) ? after : below
  return {
    left: clamp(pick.left, view.left, view.left + view.width - size),
    top: clamp(pick.top, view.top, view.top + view.height - size),
    corner: 'bottom-right'
  }
}
