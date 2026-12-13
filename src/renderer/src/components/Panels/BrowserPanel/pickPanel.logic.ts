// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Where the browser's Select menu opens for a key confirm (spec 025,
 * 025-FR-030; #509, plan D12). Pure geometry, in the page area's CSS px:
 * the selected element's box on the still image ({@link anchorOnStill}).
 */
import type { BrowserRect } from '../../../../../shared/ipc/browser-tab-schema'

export interface Size {
  readonly width: number
  readonly height: number
}

/**
 * The picked element's box in the page area, from its page CSS px box.
 *
 * @param box - The element's border box in the page (CSS px)
 * @param zoomPercent - The tab's zoom
 * @param pageWidth - The page's width in the area's CSS px, before the area clamps it
 * @param area - The page area's size
 * @returns The box in the area's CSS px (the still image is centred and scaled down to fit)
 */
export function anchorOnStill(box: BrowserRect, zoomPercent: number, pageWidth: number, area: Size): BrowserRect {
  const shown = Math.min(pageWidth, area.width)
  const fit = pageWidth > 0 ? shown / pageWidth : 1
  const k = (zoomPercent / 100) * fit
  const offset = (area.width - shown) / 2
  return { x: offset + box.x * k, y: box.y * k, width: box.width * k, height: box.height * k }
}
