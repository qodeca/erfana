// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The "…" bubble while its Select menu is open over a page that stays live (the `<webview>` engine).
 *
 * The band that draws the bubble otherwise is a window above everything, so under a menu it would cross it and stay
 * behind a scrolled page. The engine paints the bubble with the held element's line instead
 * (`Overlay.setPersistentOutline`'s badge, `pickEngineOutline.ts`): it scrolls with the element, under the menu.
 *
 * The engine places the badge from the top left corner of the node's **first** box – the first line of an inline
 * element that wraps, not the box around all its lines – so the place where the band draws it is given from there.
 */
import { ACTION_BUBBLE_SIZE_PX } from '../../../../shared/comments/overlayCore/actionBubble'
import { PERSISTENT_OUTLINE_BUBBLE_OFFSET_MAX } from '../cdp/cdpPinned'
import { isRecord } from '../cdp/cdpTypes'
import type { PickNode, PickReader } from './pickCdp'
import type { EngineOutlineBubble } from './pickEngineOutline'
import type { PickFrames } from './pickFrames'
import { mapBox, quadBounds, quadFrom, type Box } from './pickGeometry'
import { BUBBLE_INK } from './pickOutlineColours'

export interface HeldBubbleDeps {
  readonly reader: PickReader
  readonly frames: PickFrames
  /** Where the bubble is drawn now, page view DIP; null while none shows. */
  readonly bubble: () => Box | null
  /** Read the page's pan and pinch again: {@link toView} maps with the last ones read. */
  readonly refreshViewport: () => Promise<unknown>
  /** A layout-viewport box (CSS px) in page view DIP. */
  readonly toView: (box: Box) => Box
  /** The bubble's body, `#rrggbb`. */
  readonly body: () => string
}

/** The badge that keeps the bubble where it is, for the engine to paint with `node`'s line; null: no bubble shows, or `node` has no box. Never rejects. */
export async function heldBubble(deps: HeldBubbleDeps, node: PickNode): Promise<EngineOutlineBubble | null> {
  // Before any wait: the band's bubble goes once the page draws this one.
  const bubble = deps.bubble()
  if (bubble === null) return null
  const [first] = await Promise.all([firstBox(deps, node), deps.refreshViewport().catch(() => undefined)])
  if (first === null) return null
  const from = deps.toView(first)
  const at = { offsetX: bubble.x - from.x, offsetY: bubble.y - from.y }
  if (Math.max(Math.abs(at.offsetX), Math.abs(at.offsetY)) > PERSISTENT_OUTLINE_BUBBLE_OFFSET_MAX) return null
  return { ...at, size: ACTION_BUBBLE_SIZE_PX, body: deps.body(), ink: BUBBLE_INK }
}

/** The node's first border box in the top-level viewport (CSS px), or null when it has none or its frame went. */
async function firstBox({ reader, frames }: HeldBubbleDeps, node: PickNode): Promise<Box | null> {
  try {
    const [answer, toView] = await Promise.all([
      reader.call('DOM.getContentQuads', { backendNodeId: node.backendNodeId }, node.sessionKey),
      frames.toView(node.sessionKey)
    ])
    const quad = quadFrom(isRecord(answer) && Array.isArray(answer.quads) ? answer.quads[0] : undefined)
    return quad === null ? null : mapBox(toView, quadBounds(quad))
  } catch {
    return null
  }
}
