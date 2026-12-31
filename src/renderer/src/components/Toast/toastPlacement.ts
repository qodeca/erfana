// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where the toast stack is DRAWN – never where it sits (#530 plan slice 12
 * step 9; QG M2; owner, 2026-12-13: "every toast in the app shows in the
 * bottom-left corner of the Erfana window").
 *
 * The stack always sits in its one place, bottom left. A live page (a native
 * view – browser tab or HTML preview) is composited ABOVE Erfana's DOM, so
 * where the stack crosses one:
 *
 * - `layer` – the toast layer is ready: the stack is drawn in it, above the
 *   page, at the same window coordinates; the page stays live.
 * - `occluded` – no layer: the stack registers a `toast` occluder with its
 *   rect, so only the view under it shows its still picture (slice 3). Never
 *   moved, never left under a live page – the consent-prompt fail-safe
 *   (docs/html-preview/panel-internals.md § Toasts stay put) is "occluded, never
 *   under a page".
 * - `dom` – it crosses no page: drawn in the DOM as always.
 *
 * The old path that moved the stack away from a page is gone.
 *
 * Pure and rect-based, so every case is a table entry.
 */

/** The subset of a `DOMRect` this module reads. */
export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** Where the stack is drawn. */
export type ToastRoute = 'dom' | 'layer' | 'occluded'

/**
 * How close the stack may sit to a native view before it counts as crossing
 * it, in CSS px: a focus ring at 2 px offset and a DIP of rounding in main's
 * zoom conversion are part of the stack too.
 */
export const TOAST_MIN_GAP_PX = 6

function crosses(a: Box, b: Box, pad: number): boolean {
  return a.left < b.left + b.width + pad && a.left + a.width > b.left - pad && a.top < b.top + b.height + pad && a.top + a.height > b.top - pad
}

/**
 * Where to draw the stack.
 *
 * @param stack - The stack's rect as measured (bottom-left); a box with no area is an empty stack
 * @param views - The rects of every native view on screen
 * @param layerReady - The toast layer can draw now
 * @returns {@link ToastRoute}
 */
export function toastRoute(stack: Box, views: readonly Box[], layerReady: boolean): ToastRoute {
  if (stack.width <= 0 || stack.height <= 0) return 'dom'
  const crossing = views.some((view) => view.width > 0 && view.height > 0 && crosses(stack, view, TOAST_MIN_GAP_PX))
  if (!crossing) return 'dom'
  return layerReady ? 'layer' : 'occluded'
}
