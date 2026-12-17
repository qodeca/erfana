// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview Select menu's thumbnail (#530 slice 6, QG SEC-12): clamped
 * to the view, time-boxed to 300 ms, resized to at most 336 × 192, and dropped
 * over 256 KiB – never a throw.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMMENT_THUMBNAIL_MAX_BYTES, CommentThumbnailSchema } from '../../../../shared/ipc/preview-comment-schema'
import type { PreviewCaptureContents, PreviewNativeImage } from '../PreviewStillFrameCache'
import { THUMBNAIL_TIMEOUT_MS, base64Bytes, captureThumbnail, thumbnailRect, thumbnailSize, type ThumbnailGeometry } from './commentThumbnail'

const GEOMETRY: ThumbnailGeometry = {
  box: { x: 100, y: 50, w: 40, h: 20 },
  offset: { x: 0, y: 0 },
  pageZoom: 1,
  viewSize: { width: 800, height: 600 }
}

/** A base64 payload of `bytes` decoded bytes. */
const payloadOf = (bytes: number): string => Buffer.alloc(bytes, 7).toString('base64')

function image(size: { width: number; height: number }, url = `data:image/png;base64,${payloadOf(30)}`): PreviewNativeImage & { resize: ReturnType<typeof vi.fn> } {
  const self: PreviewNativeImage & { resize: ReturnType<typeof vi.fn> } = {
    isEmpty: () => size.width === 0,
    getSize: () => size,
    resize: vi.fn((options: { width?: number; height?: number }) => image({ width: options.width ?? 0, height: options.height ?? 0 }, url)),
    toDataURL: () => url
  }
  return self
}

function contents(result: Promise<PreviewNativeImage>): PreviewCaptureContents & { capturePage: ReturnType<typeof vi.fn> } {
  return { capturePage: vi.fn(() => result) }
}

describe('thumbnailRect', () => {
  it('takes the box with a 4 DIP margin, moved by the frame offset and scaled by the page zoom', () => {
    expect(thumbnailRect(GEOMETRY)).toEqual({ x: 96, y: 46, width: 48, height: 28 })
    expect(thumbnailRect({ ...GEOMETRY, offset: { x: 10, y: 20 }, pageZoom: 2 })).toEqual({ x: 216, y: 136, width: 88, height: 48 })
  })

  it('clamps to the view, and gives nothing for a box off it, an empty box or a bad zoom', () => {
    expect(thumbnailRect({ ...GEOMETRY, box: { x: -50, y: -50, w: 2000, h: 2000 } })).toEqual({ x: 0, y: 0, width: 800, height: 600 })
    expect(thumbnailRect({ ...GEOMETRY, box: { x: 900, y: 50, w: 40, h: 20 } })).toBeNull()
    expect(thumbnailRect({ ...GEOMETRY, box: { x: 100, y: 50, w: 0, h: 20 } })).toBeNull()
    expect(thumbnailRect({ ...GEOMETRY, pageZoom: 0 })).toBeNull()
    expect(thumbnailRect({ ...GEOMETRY, pageZoom: Number.NaN })).toBeNull()
  })
})

describe('thumbnailSize', () => {
  it('fits 336 × 192 keeping the shape, never enlarges, and keeps at least 1 × 1', () => {
    expect(thumbnailSize({ width: 672, height: 192 })).toEqual({ width: 336, height: 96 })
    expect(thumbnailSize({ width: 100, height: 50 })).toEqual({ width: 100, height: 50 })
    expect(thumbnailSize({ width: 100000, height: 2 })).toEqual({ width: 336, height: 1 })
  })
})

describe('base64Bytes', () => {
  it('counts the decoded bytes, padding included', () => {
    for (const bytes of [0, 1, 2, 3, 256]) expect(base64Bytes(payloadOf(bytes))).toBe(bytes)
  })
})

describe('captureThumbnail', () => {
  afterEach(() => vi.useRealTimers())

  it('captures the clamped rectangle of the view itself, hidden, and answers a PNG data URL the schema takes', async () => {
    const view = contents(Promise.resolve(image({ width: 96, height: 56 })))
    const url = await captureThumbnail(view, GEOMETRY)
    expect(view.capturePage).toHaveBeenCalledWith({ x: 96, y: 46, width: 48, height: 28 }, { stayHidden: true })
    expect(url).toMatch(/^data:image\/png;base64,/)
    expect(CommentThumbnailSchema.safeParse(url).success).toBe(true)
  })

  it('resizes a large capture into 336 × 192 and leaves a small one as it is', async () => {
    const large = image({ width: 1600, height: 400 })
    await captureThumbnail(contents(Promise.resolve(large)), GEOMETRY)
    expect(large.resize).toHaveBeenCalledWith({ width: 336, height: 84, quality: 'good' })
    const small = image({ width: 96, height: 56 })
    await captureThumbnail(contents(Promise.resolve(small)), GEOMETRY)
    expect(small.resize).not.toHaveBeenCalled()
  })

  it('drops a PNG over 256 KiB, keeps one at exactly 256 KiB', async () => {
    const at = `data:image/png;base64,${payloadOf(COMMENT_THUMBNAIL_MAX_BYTES)}`
    const over = `data:image/png;base64,${payloadOf(COMMENT_THUMBNAIL_MAX_BYTES + 1)}`
    expect(await captureThumbnail(contents(Promise.resolve(image({ width: 10, height: 10 }, at))), GEOMETRY)).toBe(at)
    expect(CommentThumbnailSchema.safeParse(at).success).toBe(true)
    expect(await captureThumbnail(contents(Promise.resolve(image({ width: 10, height: 10 }, over))), GEOMETRY)).toBeUndefined()
  })

  it('gives nothing for an empty capture, a non-PNG URL, a failed capture or a box off the view – never a throw', async () => {
    expect(await captureThumbnail(contents(Promise.resolve(image({ width: 0, height: 0 }))), GEOMETRY)).toBeUndefined()
    expect(await captureThumbnail(contents(Promise.resolve(image({ width: 10, height: 10 }, 'data:image/jpeg;base64,AAAA'))), GEOMETRY)).toBeUndefined()
    expect(await captureThumbnail(contents(Promise.reject(new Error('view gone'))), GEOMETRY)).toBeUndefined()
    const view = contents(Promise.resolve(image({ width: 10, height: 10 })))
    expect(await captureThumbnail(view, { ...GEOMETRY, box: { x: 5000, y: 0, w: 1, h: 1 } })).toBeUndefined()
    expect(view.capturePage).not.toHaveBeenCalled()
  })

  it('gives up after 300 ms: the menu opens without a picture', async () => {
    vi.useFakeTimers()
    const pending = captureThumbnail(contents(new Promise<PreviewNativeImage>(() => undefined)), GEOMETRY)
    await vi.advanceTimersByTimeAsync(THUMBNAIL_TIMEOUT_MS)
    await expect(pending).resolves.toBeUndefined()
    expect(THUMBNAIL_TIMEOUT_MS).toBe(300)
  })
})
