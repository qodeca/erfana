// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What of Erfana's overlay is under a point (docs/designs/comments/
 * html-preview-comments.md §7.1, §10.5; spec 024 C-16, C-17).
 *
 * The overlay's boxes are hit-tested here, not through the DOM: its host sits
 * in the page's top layer, and a trusted event's target is the host, never
 * the shadow root's node. Topmost first: pins (the
 * last drawn on top), then – in comment mode only – comment marks, then the
 * click-shields over frames.
 */
import { isRightClick } from '../../shared/comments/overlayCore/rightClick'
import type { FrameElement, Shield } from './frames'
import { contains, type Box, type Point } from './geometry'
import type { MarkPlacement } from './marks'
import type { PinPlacement } from './pins'
import type { PageWords } from './words'

/** What one overlay click or context menu does (`routeOverlayEvent`). */
export interface OverlayActions {
  /** A pin or mark: open its threads. A stack pin names every pin merged into it (C-17); a mark's key names its words (I-13). */
  icon(key: string, element: Element, event: MouseEvent, members?: PinPlacement['members']): void
  /**
   * Pick `element`, with selected words if any; `markKey` names the commented
   * words a Select-mode click landed on (#509 M33).
   */
  element(kind: 'open' | 'menu', element: Element, event: MouseEvent, words?: PageWords, markKey?: string): void
  /** Select mode's "…" bubble: the Select menu for what is selected (owner decisions 2026-12-16). */
  bubble(event: MouseEvent): void
  /** A right-click on a mark or a shield, which cover `element`: the Select menu, when `element` is what is selected. */
  menu(element: Element, event: MouseEvent): void
}

/** What the pointer lights up across pins and marks (C-17 linked hover, I-13). */
export interface LinkedHover {
  /** The pin in its hover look: the one a hovered mark belongs to. */
  readonly pin: string | null
  /** The marks raised to the active look. */
  readonly marks: ReadonlySet<MarkPlacement>
}

/** Nothing lit. */
export const NO_HOVER: LinkedHover = Object.freeze({ pin: null, marks: new Set<MarkPlacement>() })

/** A pin, a comment mark or a shield under the pointer (no Comment chip, #530). */
export type OverlayHit =
  | { readonly kind: 'bubble'; readonly element: Element }
  | { readonly kind: 'pin'; readonly pin: PinPlacement }
  | { readonly kind: 'mark'; readonly mark: MarkPlacement }
  | { readonly kind: 'shield'; readonly iframe: FrameElement }

/** The overlay's boxes as last drawn. */
export interface OverlayBoxes {
  readonly pins: readonly PinPlacement[]
  /** Marks that take clicks: none outside comment mode. */
  readonly marks: readonly MarkPlacement[]
  readonly shields: readonly Shield[]
  /** Select mode's "…" bubble, on top of everything, and the element it stands for. */
  readonly bubble?: { readonly box: Box; readonly element: Element } | null
}

/** The topmost overlay part at `point`. */
export function hitAt(boxes: OverlayBoxes, point: Point): OverlayHit | null {
  if (boxes.bubble != null && contains(boxes.bubble.box, point)) return { kind: 'bubble', element: boxes.bubble.element }
  for (let i = boxes.pins.length - 1; i >= 0; i -= 1) {
    if (contains(boxes.pins[i].box, point)) return { kind: 'pin', pin: boxes.pins[i] }
  }
  const mark = boxes.marks.find(m => contains(m.box, point))
  if (mark !== undefined) return { kind: 'mark', mark }
  const shield = boxes.shields.find(s => contains(s.box, point))
  return shield === undefined ? null : { kind: 'shield', iframe: shield.frame }
}

/** A hovered mark lights its pin and every box of its words; a hovered pin lights all its marks, a stack pin's too. */
export function linkedHover(hit: OverlayHit | null, marks: readonly MarkPlacement[]): LinkedHover {
  if (hit?.kind === 'mark') {
    const { key, markKey } = hit.mark
    return { pin: key, marks: new Set(marks.filter(mark => mark.markKey === markKey)) }
  }
  if (hit?.kind !== 'pin') return NO_HOVER
  const keys = new Set([hit.pin.key, ...(hit.pin.members ?? []).map(member => member.key)])
  return { pin: null, marks: new Set(marks.filter(mark => keys.has(mark.key))) }
}

/**
 * One trusted primary click or right-click on what `hit` is (a right-click counts on marks and shields only). Marks and shields take clicks only
 * in Select mode, where a left click selects their element (owner decisions 2026-12-16): on commented words it
 * names their mark, so the bubble's menu offers "Open thread" first (M33). The bubble opens the Select menu; a pin
 * opens its threads.
 */
export function routeOverlayEvent(hit: OverlayHit, event: MouseEvent, act: OverlayActions): void {
  const primaryClick = event.type === 'click' && event.button === 0 && event.detail > 0
  if (hit.kind === 'bubble' && primaryClick) act.bubble(event)
  if (hit.kind === 'pin' && primaryClick) act.icon(hit.pin.key, hit.pin.element, event, hit.pin.members)
  if (hit.kind === 'mark' && primaryClick) act.element('menu', hit.mark.element, event, undefined, hit.mark.markKey)
  // A shield exists only in Select mode (`shieldsOf`).
  if (hit.kind === 'shield' && primaryClick) act.element('menu', hit.iframe, event)
  if ((hit.kind === 'mark' || hit.kind === 'shield') && isRightClick(event)) act.menu(elementOfHit(hit), event)
}

/** The page element an overlay hit stands for. */
export function elementOfHit(hit: OverlayHit): Element {
  if (hit.kind === 'bubble') return hit.element
  if (hit.kind === 'pin') return hit.pin.element
  if (hit.kind === 'mark') return hit.mark.element
  return hit.iframe
}
