// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML preview Select menu's thumbnail of the picked element (#530 slice
 * 6, QG SEC-12): the picture in the prompt dialog's context box. It rides on
 * the existing `preview:commentDraftOpened` menu event – there is no
 * renderer-invoked capture channel – and it is image data from an untrusted
 * page's pixels, so every step is bounded:
 *
 * 1. The element's box (its frame's CSS px, plus the frame's offset, times the
 *    page zoom: view DIP), with room for the outline the preload painted, is
 *    **clamped to the view's bounds**; nothing left after clamping, no picture.
 * 2. The view's own `webContents.capturePage(rect)`, **time-boxed to 300 ms**;
 *    late, failed or empty, no picture.
 * 3. **Resized to at most 336 × 192 device px** (the 168 × 96 frame at 2×),
 *    never enlarged.
 * 4. Encoded as PNG; **over 256 KiB, dropped**.
 *
 * Never throws; a missing thumbnail only leaves the context box without a
 * picture.
 */
import { withTimeout } from '../../../utils/withTimeout'
import { COMMENT_THUMBNAIL_MAX_BYTES, COMMENT_THUMBNAIL_PREFIX, type CommentBox } from '../../../../shared/ipc/preview-comment-schema'
import type { PreviewCaptureContents } from '../PreviewStillFrameCache'
import type { FrameOffset } from './commentScripts'

/** How long the capture may take before the menu goes without a picture. */
export const THUMBNAIL_TIMEOUT_MS = 300

/** The largest thumbnail, in device px: the context box's 168 × 96 frame at 2×. */
export const THUMBNAIL_MAX_SIZE = Object.freeze({ width: 336, height: 192 })

/** Room around the element, in DIP, so the outline the preload painted just outside it is in the picture. */
export const THUMBNAIL_MARGIN_DIP = 4

/** A rectangle in view DIP. */
export interface DipRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Where the element is. */
export interface ThumbnailGeometry {
  /** The picked element's box in its own frame's CSS px. */
  readonly box: CommentBox
  /** Where that frame's content box sits in the top frame. */
  readonly offset: FrameOffset
  /** The page's own zoom factor. */
  readonly pageZoom: number
  /** The view's size in DIP. */
  readonly viewSize: { readonly width: number; readonly height: number }
}

/**
 * The capture rectangle: the box with its margin, in view DIP, clamped to the view.
 *
 * @param geometry - {@link ThumbnailGeometry}
 * @returns Whole DIP inside the view, or `null` when nothing of the box is on it
 */
export function thumbnailRect(geometry: ThumbnailGeometry): DipRect | null {
  const { box, offset, pageZoom, viewSize } = geometry
  if (!(pageZoom > 0) || box.w <= 0 || box.h <= 0) return null
  const left = Math.max(0, Math.floor((box.x + offset.x) * pageZoom - THUMBNAIL_MARGIN_DIP))
  const top = Math.max(0, Math.floor((box.y + offset.y) * pageZoom - THUMBNAIL_MARGIN_DIP))
  const right = Math.min(viewSize.width, Math.ceil((box.x + offset.x + box.w) * pageZoom + THUMBNAIL_MARGIN_DIP))
  const bottom = Math.min(viewSize.height, Math.ceil((box.y + offset.y + box.h) * pageZoom + THUMBNAIL_MARGIN_DIP))
  if (right - left < 1 || bottom - top < 1) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * The size an image is resized to: inside {@link THUMBNAIL_MAX_SIZE}, its shape kept, never enlarged.
 *
 * @param size - The captured image's size in px
 * @returns Whole px, at least 1 × 1
 */
export function thumbnailSize(size: { readonly width: number; readonly height: number }): { width: number; height: number } {
  const scale = Math.min(1, THUMBNAIL_MAX_SIZE.width / size.width, THUMBNAIL_MAX_SIZE.height / size.height)
  return { width: Math.max(1, Math.floor(size.width * scale)), height: Math.max(1, Math.floor(size.height * scale)) }
}

/** The decoded size of a base64 payload, in bytes. */
export function base64Bytes(payload: string): number {
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  return Math.floor((payload.length * 3) / 4) - padding
}

/**
 * Capture the element's thumbnail.
 *
 * @param contents - The preview view's own `webContents`
 * @param geometry - {@link ThumbnailGeometry}
 * @param timeoutMs - The capture's time box; {@link THUMBNAIL_TIMEOUT_MS} by default
 * @returns A `data:image/png;base64,` URL of at most 256 KiB of PNG, or `undefined`
 */
export async function captureThumbnail(contents: PreviewCaptureContents, geometry: ThumbnailGeometry, timeoutMs: number = THUMBNAIL_TIMEOUT_MS): Promise<string | undefined> {
  const rect = thumbnailRect(geometry)
  if (rect === null) return undefined
  try {
    const image = await withTimeout(contents.capturePage(rect, { stayHidden: true }), timeoutMs, 'Preview comments: thumbnail')
    if (image.isEmpty()) return undefined
    const size = image.getSize()
    if (size.width <= 0 || size.height <= 0) return undefined
    const fitted = thumbnailSize(size)
    const resized = fitted.width === size.width && fitted.height === size.height ? image : image.resize({ ...fitted, quality: 'good' })
    const url = resized.toDataURL()
    if (!url.startsWith(COMMENT_THUMBNAIL_PREFIX)) return undefined
    if (base64Bytes(url.slice(COMMENT_THUMBNAIL_PREFIX.length)) > COMMENT_THUMBNAIL_MAX_BYTES) return undefined
    return url
  } catch {
    // Late, failed or the view went: the dialog shows its text without a picture.
    return undefined
  }
}
