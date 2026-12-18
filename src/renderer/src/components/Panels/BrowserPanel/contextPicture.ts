// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The browser prompt dialog's context picture (#530 slice 6, QG M9; design
 * frame #dialog-ask): the picked element cropped from **the pick capture's own
 * image** – the `captured` event's still, held with the capture – never the
 * still the page area shows (on the menu-layer path none is shown).
 *
 * - The crop is the element's box plus a margin, in the bitmap's pixels: page
 *   CSS px times how large the page is drawn times the device pixel ratio – the
 *   same mapping the page area's outline uses (`StillImage`) – clamped to the
 *   image. An element wholly off the image has no picture.
 * - It is scaled down (never up) to fit the context box's 168 × 96 frame at
 *   the device pixel ratio, encoded once as a PNG data URL (the renderer's CSP
 *   allows `data:` images, not `blob:`), and drawn as a decorative `<img>`.
 * - The violet outline is kept: the element's box inside the crop, as
 *   fractions of it, which the context box draws over the picture.
 */
import type { BrowserRect } from '../../../../../shared/ipc/browser-tab-schema'
import type { StillBitmap } from '../../../stores/useBrowserStillStore'
import type { ContextPicture } from '../../Dialog/ContextBox'
import { bgraToRgba } from './StillImage'

/** The context box's picture frame, in CSS px (design: 168 × 96). */
export const PICTURE_FRAME = Object.freeze({ width: 168, height: 96 })

/** Room around the element in the crop, in page CSS px, so its outline shows. */
export const PICTURE_MARGIN_CSS = 8

/** A rectangle in the bitmap's pixels. */
export interface PixelRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A box as fractions (0–1) of the picture. */
export interface FractionRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * The crop of `box` in a `size` bitmap.
 *
 * @param box - The element's box in page CSS px
 * @param size - The bitmap's size in px
 * @param pxPerCss - Bitmap px per page CSS px (drawn percent / 100 × device pixel ratio)
 * @param marginCss - Room around the box, in page CSS px
 * @returns The crop, whole pixels inside the bitmap, or `null` when nothing of it is on the image
 */
export function pictureCrop(box: BrowserRect, size: { readonly width: number; readonly height: number }, pxPerCss: number, marginCss: number = PICTURE_MARGIN_CSS): PixelRect | null {
  if (!(pxPerCss > 0) || box.width <= 0 || box.height <= 0) return null
  const left = Math.max(0, Math.floor((box.x - marginCss) * pxPerCss))
  const top = Math.max(0, Math.floor((box.y - marginCss) * pxPerCss))
  const right = Math.min(size.width, Math.ceil((box.x + box.width + marginCss) * pxPerCss))
  const bottom = Math.min(size.height, Math.ceil((box.y + box.height + marginCss) * pxPerCss))
  if (right - left < 1 || bottom - top < 1) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The size `crop` is drawn at to fit `frame`, keeping its shape and never enlarged.
 *
 * @param crop - The crop's size in px
 * @param frame - The largest size allowed, in px
 * @returns Whole pixels, at least 1 × 1
 */
export function fitInto(crop: { readonly width: number; readonly height: number }, frame: { readonly width: number; readonly height: number }): { width: number; height: number } {
  const scale = Math.min(1, frame.width / crop.width, frame.height / crop.height)
  return { width: Math.max(1, Math.round(crop.width * scale)), height: Math.max(1, Math.round(crop.height * scale)) }
}

/**
 * The element's box inside the crop, as fractions of the crop, clipped to it.
 *
 * @param box - The element's box in page CSS px
 * @param crop - The crop in bitmap px
 * @param pxPerCss - Bitmap px per page CSS px
 */
export function outlineIn(box: BrowserRect, crop: PixelRect, pxPerCss: number): FractionRect {
  const clamp = (value: number): number => Math.min(1, Math.max(0, value))
  const x0 = clamp((box.x * pxPerCss - crop.x) / crop.width)
  const y0 = clamp((box.y * pxPerCss - crop.y) / crop.height)
  const x1 = clamp(((box.x + box.width) * pxPerCss - crop.x) / crop.width)
  const y1 = clamp(((box.y + box.height) * pxPerCss - crop.y) / crop.height)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/**
 * The crop's pixels from a BGRA bitmap, as RGBA rows.
 *
 * @param image - Main's still (BGRA)
 * @param rect - The crop, inside the image
 * @returns `rect.width × rect.height × 4` bytes
 */
export function cropRgba(image: StillBitmap, rect: PixelRect): Uint8ClampedArray<ArrayBuffer> {
  const rowBytes = rect.width * 4
  const out = new Uint8Array(rowBytes * rect.height)
  for (let row = 0; row < rect.height; row++) {
    const from = ((rect.y + row) * image.width + rect.x) * 4
    out.set(image.data.subarray(from, from + rowBytes), row * rowBytes)
  }
  return bgraToRgba(out)
}

/** What drawing needs from the document; the real one by default (tests inject). */
export interface PictureCanvas {
  readonly createCanvas: () => HTMLCanvasElement
}

const DOCUMENT_CANVAS: PictureCanvas = { createCanvas: () => document.createElement('canvas') }

/**
 * The context box's picture of the held capture.
 *
 * @param image - The capture's own still image
 * @param box - The element's box in page CSS px
 * @param pxPerCss - Bitmap px per page CSS px
 * @param ratio - The device pixel ratio (the frame is drawn this many px per CSS px)
 * @param canvas - Where to draw; the document's by default
 * @returns The picture, or `null` when there is nothing to show or no canvas to draw on
 */
export function contextPicture(image: StillBitmap, box: BrowserRect, pxPerCss: number, ratio: number, canvas: PictureCanvas = DOCUMENT_CANVAS): ContextPicture | null {
  const crop = pictureCrop(box, image, pxPerCss)
  if (crop === null) return null
  const source = canvas.createCanvas()
  const sourceContext = source.getContext('2d')
  if (sourceContext === null) return null
  source.width = crop.width
  source.height = crop.height
  sourceContext.putImageData(new ImageData(cropRgba(image, crop), crop.width, crop.height), 0, 0)
  const scale = ratio > 0 ? ratio : 1
  const size = fitInto(crop, { width: PICTURE_FRAME.width * scale, height: PICTURE_FRAME.height * scale })
  const target = canvas.createCanvas()
  const targetContext = target.getContext('2d')
  if (targetContext === null) return null
  target.width = size.width
  target.height = size.height
  targetContext.imageSmoothingQuality = 'high'
  targetContext.drawImage(source, 0, 0, size.width, size.height)
  return { kind: 'image', src: target.toDataURL('image/png'), outline: outlineIn(box, crop, pxPerCss) }
}
