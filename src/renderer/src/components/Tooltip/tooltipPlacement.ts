// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where the app tooltip goes (#530, plan slice 2 step 5; design § Tooltips and
 * button text; proposed Tooltip card).
 *
 * The rule, in order:
 * 1. **Above** the trigger, its start edge on the trigger's start edge.
 * 2. **Below** when above does not fit: it leaves the window (a trigger at the
 *    top edge), or it would sit over a live native view.
 * 3. **Never over a live page** (built-in browser, HTML preview): a native view
 *    paints over anything Erfana draws, so a bubble there is invisible and its
 *    pointer events go to the page.
 * 4. **Neither side free → not shown** (`null`). The trigger keeps its
 *    accessible description, so nothing is lost to assistive tech.
 *
 * Sideways, the bubble slides inward to stay inside the window, which is the
 * card's end-aligned variant for a trigger near the right edge.
 *
 * Pure and rect-based, so every case is a table entry: jsdom performs no
 * layout, so the hook that measures real rects hands them in here.
 */
import { rectsOverlap, type DOMRectLike } from '../../services/nativeViews/nativeViewGeometry'

/** Room between the trigger and the bubble – `--space-2` (4px), the Tooltip card's gap. */
export const TOOLTIP_GAP_PX = 4
/** Room kept between the bubble and the window edge. */
export const TOOLTIP_EDGE_MARGIN_PX = 4

/** What one placement decision reads. */
export interface TooltipPlacementInput {
  /** The trigger's rect, viewport-relative CSS pixels. */
  readonly trigger: DOMRectLike
  /** The bubble's measured size. */
  readonly bubble: { readonly width: number; readonly height: number }
  /** The window's size. */
  readonly viewport: { readonly width: number; readonly height: number }
  /** Rects the bubble must not overlap: every live native view. */
  readonly avoid: readonly DOMRectLike[]
}

/** Which side of the trigger the bubble opens on. */
export type TooltipSide = 'above' | 'below'

/** Where the bubble is drawn: fixed coordinates and the side it took. */
export interface TooltipPlacement {
  readonly side: TooltipSide
  readonly left: number
  readonly top: number
}

function clampLeft(input: TooltipPlacementInput): number {
  const max = input.viewport.width - input.bubble.width - TOOLTIP_EDGE_MARGIN_PX
  return Math.max(TOOLTIP_EDGE_MARGIN_PX, Math.min(input.trigger.left, max))
}

function fits(input: TooltipPlacementInput, left: number, top: number): boolean {
  const { bubble, viewport } = input
  if (top < 0 || top + bubble.height > viewport.height) return false
  const box: DOMRectLike = { left, top, width: bubble.width, height: bubble.height }
  return !input.avoid.some((rect) => rectsOverlap(box, rect))
}

/**
 * Places the app tooltip for one trigger.
 *
 * @param input - {@link TooltipPlacementInput}
 * @returns The placement, or `null` when neither side is free
 *
 * @example
 * ```ts
 * placeAppTooltip({ trigger, bubble: { width: 120, height: 24 }, viewport, avoid: [] })
 * // → { side: 'above', left: trigger.left, top: trigger.top - 4 - 24 }
 * ```
 */
export function placeAppTooltip(input: TooltipPlacementInput): TooltipPlacement | null {
  const left = clampLeft(input)
  const above = input.trigger.top - TOOLTIP_GAP_PX - input.bubble.height
  if (fits(input, left, above)) return { side: 'above', left, top: above }
  const below = input.trigger.top + input.trigger.height + TOOLTIP_GAP_PX
  if (fits(input, left, below)) return { side: 'below', left, top: below }
  return null
}
