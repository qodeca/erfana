// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The browser dialog's picture (#530 slice 6, QG M9): cropped from the pick
 * capture's own still image, never a fresh one – box to bitmap px, the crop
 * clamped to the image, fitted into the 168 × 96 frame, never enlarged.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PICTURE_FRAME, contextPicture, cropRgba, fitInto, outlineIn, pictureCrop, type PictureCanvas } from './contextPicture'

const BOX = { x: 100, y: 50, width: 40, height: 20 }

describe('pictureCrop', () => {
  it('maps the box and its margin from page CSS px to bitmap px', () => {
    // 2 px per CSS px (a 2× screen at 100 %), margin 8.
    expect(pictureCrop(BOX, { width: 1000, height: 1000 }, 2)).toEqual({ x: 184, y: 84, width: 112, height: 72 })
    expect(pictureCrop(BOX, { width: 1000, height: 1000 }, 1, 0)).toEqual({ x: 100, y: 50, width: 40, height: 20 })
  })

  it('clamps to the image, and gives nothing for a box off it, an empty box or a bad scale', () => {
    expect(pictureCrop({ x: 0, y: 0, width: 40, height: 20 }, { width: 30, height: 10 }, 1)).toEqual({ x: 0, y: 0, width: 30, height: 10 })
    expect(pictureCrop({ x: 500, y: 500, width: 10, height: 10 }, { width: 100, height: 100 }, 1)).toBeNull()
    expect(pictureCrop({ ...BOX, width: 0 }, { width: 1000, height: 1000 }, 1)).toBeNull()
    expect(pictureCrop(BOX, { width: 1000, height: 1000 }, 0)).toBeNull()
    expect(pictureCrop(BOX, { width: 1000, height: 1000 }, Number.NaN)).toBeNull()
  })
})

describe('fitInto', () => {
  it('shrinks to the frame keeping the shape, never enlarges, and keeps at least 1 × 1', () => {
    expect(fitInto({ width: 336, height: 96 }, PICTURE_FRAME)).toEqual({ width: 168, height: 48 })
    expect(fitInto({ width: 40, height: 20 }, PICTURE_FRAME)).toEqual({ width: 40, height: 20 })
    expect(fitInto({ width: 10000, height: 1 }, PICTURE_FRAME)).toEqual({ width: 168, height: 1 })
  })
})

describe('outlineIn', () => {
  it('places the element in the crop as fractions, clamped to it', () => {
    const crop = { x: 92, y: 42, width: 56, height: 36 }
    const outline = outlineIn(BOX, crop, 1)
    expect(outline.x).toBeCloseTo(8 / 56)
    expect(outline.y).toBeCloseTo(8 / 36)
    expect(outline.width).toBeCloseTo(40 / 56)
    expect(outline.height).toBeCloseTo(20 / 36)
    expect(outlineIn({ x: 0, y: 0, width: 400, height: 400 }, { x: 0, y: 0, width: 100, height: 100 }, 1)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })
})

describe('cropRgba', () => {
  it('copies the rows of the crop and turns BGRA into RGBA', () => {
    // A 3 × 2 BGRA image: pixel (x, y) is [x, y, 9, 255] in BGRA order.
    const data = new Uint8Array(3 * 2 * 4)
    for (let y = 0; y < 2; y++) for (let x = 0; x < 3; x++) data.set([x, y, 9, 255], (y * 3 + x) * 4)
    const out = cropRgba({ data, width: 3, height: 2 }, { x: 1, y: 0, width: 2, height: 2 })
    // In RGBA order: R (BGRA's third byte, 9), G = y, B = x, A.
    expect([...out]).toEqual([9, 0, 1, 255, 9, 0, 2, 255, 9, 1, 1, 255, 9, 1, 2, 255])
  })
})

describe('contextPicture', () => {
  afterEach(() => vi.unstubAllGlobals())

  function fakeCanvas(): { canvas: PictureCanvas; drawn: { width: number; height: number }[]; put: ImageData[] } {
    const drawn: { width: number; height: number }[] = []
    const put: ImageData[] = []
    const canvas: PictureCanvas = {
      createCanvas: () => {
        const element = { width: 0, height: 0 } as HTMLCanvasElement
        const context = {
          putImageData: (image: ImageData) => put.push(image),
          drawImage: (_source: unknown, _x: number, _y: number, width: number, height: number) => drawn.push({ width, height }),
          imageSmoothingQuality: 'low'
        }
        Object.assign(element, { getContext: () => context, toDataURL: () => 'data:image/png;base64,AAAA' })
        return element
      }
    }
    return { canvas, drawn, put }
  }

  it('crops the held still, fits it into the frame at the screen ratio, and outlines the element', () => {
    vi.stubGlobal('ImageData', class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number
      ) {}
    })
    const still = { data: new Uint8Array(1000 * 500 * 4), width: 1000, height: 500 }
    const { canvas, drawn, put } = fakeCanvas()
    const picture = contextPicture(still, BOX, 2, 2, canvas)
    expect(picture).toMatchObject({ kind: 'image', src: 'data:image/png;base64,AAAA' })
    expect(put[0]).toMatchObject({ width: 112, height: 72 })
    // 112 × 72 fits the 336 × 192 frame at 2× as it is.
    expect(drawn[0]).toEqual({ width: 112, height: 72 })
    expect(picture?.kind === 'image' ? picture.outline?.width : null).toBeCloseTo(80 / 112)
  })

  it('gives no picture without a 2d context or with the element off the image', () => {
    const none: PictureCanvas = { createCanvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement }
    const still = { data: new Uint8Array(16), width: 2, height: 2 }
    expect(contextPicture(still, BOX, 1, 1, none)).toBeNull()
    expect(contextPicture(still, { x: 500, y: 500, width: 1, height: 1 }, 1, 1, fakeCanvas().canvas)).toBeNull()
  })
})
