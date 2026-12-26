// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { BAND_LINE_PX, BAND_PIECE_COUNT, BAND_STRIP_COUNT, bandStrips, OutlineBand, type BandHostEvents, type BandPlacement, type BandStrip, type BandSurface } from './pickBand'
import type { Box } from './pickGeometry'

const PAIR = { line: '#7680ff', fill: '#33a0a8ff' }

/** Whether two rects share any area. */
function intersectsBox(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** The tone of the pixel at (x, y) once the strips are drawn in order (later over earlier), or null. */
function toneAt(strips: readonly BandStrip[], x: number, y: number): string | null {
  let tone: string | null = null
  for (const s of strips) if (x >= s.rect.x && x < s.rect.x + s.rect.width && y >= s.rect.y && y < s.rect.y + s.rect.height) tone = s.tone
  return tone
}

describe('bandStrips', () => {
  it('#507 draws one fill rect over the border box, then four 2 DIP line strips just outside it', () => {
    const strips = bandStrips({ x: 10, y: 20, width: 40, height: 30 }, { width: 200, height: 200 })
    expect(strips).toHaveLength(BAND_STRIP_COUNT)
    expect(BAND_LINE_PX).toBe(2)
    expect(strips[0]).toEqual({ tone: 'fill', rect: { x: 10, y: 20, width: 40, height: 30 } })
    expect(strips.slice(1).every((s) => s.tone === 'line')).toBe(true)
    // Walking right from outside the left edge, at the middle row: page, line, line, then the filled box.
    const row = 35
    expect([7, 8, 9, 10, 11].map((x) => toneAt(strips, x, row))).toEqual([null, 'line', 'line', 'fill', 'fill'])
    // The right edge (box ends at x = 50): fill inside, the line on the two DIP outside.
    expect([48, 49, 50, 51, 52].map((x) => toneAt(strips, x, row))).toEqual(['fill', 'fill', 'line', 'line', null])
    // Top and bottom, at the middle column.
    expect([17, 18, 19, 20, 21].map((y) => toneAt(strips, 30, y))).toEqual([null, 'line', 'line', 'fill', 'fill'])
    expect([48, 49, 50, 51, 52].map((y) => toneAt(strips, 30, y))).toEqual(['fill', 'fill', 'line', 'line', null])
    // The corner keeps the line unbroken, and the line never overlaps the fill.
    expect(toneAt(strips, 8, 18)).toBe('line')
    expect(toneAt(strips, 9, 19)).toBe('line')
    expect(toneAt(strips, 51, 51)).toBe('line')
    expect(toneAt(strips, 10, 20)).toBe('fill')
    for (const line of strips.slice(1)) expect(intersectsBox(line.rect, strips[0].rect)).toBe(false)
  })

  it('rounds fractional edges to whole DIP, keeping the far edge where it falls', () => {
    const strips = bandStrips({ x: 10.4, y: 20.6, width: 40.2, height: 29.8 }, { width: 200, height: 200 })
    expect(strips[0].rect).toEqual({ x: 10, y: 21, width: 41, height: 29 })
    expect(strips[1].rect).toEqual({ x: 8, y: 19, width: 45, height: 2 })
  })

  it('clips every strip to the surface and drops the ones wholly outside it', () => {
    // The element runs off the surface's left and top: the fill, and the right and bottom lines remain, cut at the edge.
    const strips = bandStrips({ x: -100, y: -100, width: 120, height: 130 }, { width: 50, height: 50 })
    for (const s of strips) {
      expect(s.rect.x).toBeGreaterThanOrEqual(0)
      expect(s.rect.y).toBeGreaterThanOrEqual(0)
      expect(s.rect.x + s.rect.width).toBeLessThanOrEqual(50)
      expect(s.rect.y + s.rect.height).toBeLessThanOrEqual(50)
    }
    expect(strips).toEqual([
      { tone: 'fill', rect: { x: 0, y: 0, width: 20, height: 30 } },
      { tone: 'line', rect: { x: 0, y: 30, width: 22, height: 2 } },
      { tone: 'line', rect: { x: 20, y: 0, width: 2, height: 30 } }
    ])
    expect(bandStrips({ x: 300, y: 300, width: 10, height: 10 }, { width: 50, height: 50 })).toEqual([])
  })

  it('outlines a tiny element, never a strip of negative size (0, 1 and 2 DIP); a box with no area has no fill', () => {
    for (const size of [0, 1, 2]) {
      const strips = bandStrips({ x: 20, y: 20, width: size, height: size }, { width: 100, height: 100 })
      for (const s of strips) {
        expect(s.rect.width).toBeGreaterThan(0)
        expect(s.rect.height).toBeGreaterThan(0)
      }
      expect(toneAt(strips, 19, 19)).toBe('line')
      expect(strips.length).toBeLessThanOrEqual(BAND_STRIP_COUNT)
    }
    expect(bandStrips({ x: 20, y: 20, width: 0, height: 0 }, { width: 100, height: 100 }).every((s) => s.tone === 'line')).toBe(true)
    expect(bandStrips({ x: 20, y: 20, width: 1, height: 1 }, { width: 100, height: 100 })[0]).toEqual({ tone: 'fill', rect: { x: 20, y: 20, width: 1, height: 1 } })
  })
})

class FakeSurface implements BandSurface {
  readonly draws: Array<{ bounds: Box; strips: readonly BandStrip[]; colours: typeof PAIR }> = []
  hides = 0
  destroyed = 0
  failDraw = false
  draw(bounds: Box, strips: readonly BandStrip[], colours: typeof PAIR): void {
    if (this.failDraw) throw new Error('window gone')
    this.draws.push({ bounds, strips, colours })
  }
  hide(): void {
    this.hides++
  }
  destroy(): void {
    this.destroyed++
  }
}

function setup(options: { placement?: BandPlacement | null; open?: 'ok' | 'null' | 'throws' } = {}) {
  const surface = new FakeSurface()
  let events: BandHostEvents | undefined
  let placement: BandPlacement | null =
    options.placement === undefined ? { clip: { x: 100, y: 200, width: 400, height: 300 }, view: { x: 100, y: 150, width: 400, height: 350 }, zoom: 2 } : options.placement
  const watchers = new Set<() => void>()
  const onError = vi.fn()
  const open = vi.fn((e: BandHostEvents) => {
    events = e
    if (options.open === 'throws') throw new Error('no window')
    return options.open === 'null' ? null : surface
  })
  const band = new OutlineBand({
    open,
    placement: () => placement,
    watchPlacement: (listener) => {
      watchers.add(listener)
      return () => watchers.delete(listener)
    },
    onError
  })
  return {
    band,
    surface,
    open,
    onError,
    watchers,
    events: () => events!,
    place: (next: BandPlacement | null) => {
      placement = next
      for (const w of watchers) w()
    }
  }
}

describe('OutlineBand', () => {
  it('maps the box through the pinch pan before the zoom (#499, pageGeometry)', () => {
    const { band, surface } = setup({
      placement: { clip: { x: 100, y: 200, width: 400, height: 300 }, view: { x: 100, y: 150, width: 400, height: 350 }, zoom: 2, offset: { x: 5, y: 20 } }
    })
    band.show({ x: 10, y: 50, width: 20, height: 10 }, PAIR)
    // x 0 + (10 − 5) × 2 = 10; y 150 − 200 + (50 − 20) × 2 = 10; the line starts 2 DIP outside.
    expect(surface.draws[0].strips[0].rect).toEqual({ x: 10, y: 10, width: 40, height: 20 })
    expect(surface.draws[0].strips[1].rect).toEqual({ x: 8, y: 8, width: 44, height: 2 })
  })

  it('opens its surface once, over the visible page area, and outlines the box at the page’s zoom and offset', () => {
    const { band, surface, open } = setup()
    expect(band.available).toBe(true)
    band.show({ x: 10, y: 50, width: 20, height: 10 }, PAIR)
    band.show({ x: 10, y: 50, width: 20, height: 10 }, PAIR)
    expect(open).toHaveBeenCalledTimes(1)
    const [first] = surface.draws
    expect(first.bounds).toEqual({ x: 100, y: 200, width: 400, height: 300 })
    // view y 150 − clip y 200 + 50 × 2 = 50; x 0 + 10 × 2 = 20; size 40 × 20 – the line stays 2 DIP at zoom 2.
    expect(first.strips[0].rect).toEqual({ x: 20, y: 50, width: 40, height: 20 })
    expect(first.strips[1].rect).toEqual({ x: 18, y: 48, width: 44, height: BAND_LINE_PX })
    expect(first.colours).toEqual(PAIR)
    expect(band.state).toEqual({ bounds: first.bounds, strips: first.strips, colours: PAIR })
  })

  it('draws again when the page is placed again, and hides – keeping the box – while it is out of the window', () => {
    const { band, surface, place } = setup()
    band.show({ x: 10, y: 50, width: 20, height: 10 }, PAIR)
    place({ clip: { x: 0, y: 0, width: 400, height: 300 }, view: { x: 0, y: 0, width: 400, height: 300 }, zoom: 1 })
    expect(surface.draws.at(-1)?.strips[0].rect).toEqual({ x: 10, y: 50, width: 20, height: 10 })
    place(null)
    expect(surface.hides).toBe(1)
    expect(band.state).toBeNull()
    place({ clip: { x: 0, y: 0, width: 400, height: 300 }, view: { x: 0, y: 0, width: 400, height: 300 }, zoom: 1 })
    expect(surface.draws).toHaveLength(3)
  })

  it('follows its window: drawn again when it moves or comes back, hidden while it is hidden', () => {
    const { band, surface, events } = setup()
    band.show({ x: 0, y: 25, width: 10, height: 10 }, PAIR)
    events().hidden()
    expect(surface.hides).toBe(1)
    events().hidden()
    expect(surface.hides).toBe(1)
    events().moved()
    expect(surface.draws).toHaveLength(2)
  })

  it('hides an element scrolled out of the page area, and draws nothing before a show', () => {
    const { band, surface, place } = setup()
    place({ clip: { x: 0, y: 0, width: 100, height: 100 }, view: { x: 0, y: 0, width: 100, height: 100 }, zoom: 1 })
    expect(surface.draws).toEqual([])
    band.show({ x: 10, y: 10, width: 10, height: 10 }, PAIR)
    band.show({ x: 500, y: 500, width: 10, height: 10 }, PAIR)
    expect(surface.hides).toBe(1)
    expect(band.state).toBeNull()
  })

  it('hide forgets the box, suspend keeps it', () => {
    const { band, surface, events } = setup()
    band.show({ x: 0, y: 25, width: 10, height: 10 }, PAIR)
    band.suspend()
    events().moved()
    expect(surface.draws).toHaveLength(2)
    band.hide()
    events().moved()
    expect(surface.draws).toHaveLength(2)
    expect(surface.hides).toBe(2)
  })

  it('does not open its window for a placement change while nothing is outlined', () => {
    const { band, open } = setup()
    band.redraw()
    expect(open).not.toHaveBeenCalled()
    expect(band.state).toBeNull()
  })

  it('is unavailable where no surface can be placed, or when opening it throws (reported once)', () => {
    expect(setup({ open: 'null' }).band.available).toBe(false)
    const failing = setup({ open: 'throws' })
    expect(failing.band.available).toBe(false)
    expect(failing.band.available).toBe(false)
    expect(failing.open).toHaveBeenCalledTimes(1)
    expect(failing.onError).toHaveBeenCalledTimes(1)
    failing.band.show({ x: 0, y: 0, width: 1, height: 1 }, PAIR)
    expect(failing.band.state).toBeNull()
  })

  it('a draw that throws reports the error and closes the band for good, so the engine takes over', () => {
    const { band, surface, onError } = setup()
    surface.failDraw = true
    band.show({ x: 0, y: 25, width: 10, height: 10 }, PAIR)
    expect(onError).toHaveBeenCalledWith(expect.any(Error))
    expect(surface.destroyed).toBe(1)
    expect(band.available).toBe(false)
    expect(band.state).toBeNull()
  })

  it('a hide that throws is reported and closes the band', () => {
    const { band, surface, onError } = setup()
    band.show({ x: 0, y: 25, width: 10, height: 10 }, PAIR)
    surface.hide = () => {
      throw new Error('gone')
    }
    band.hide()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(band.available).toBe(false)
  })

  it('stops when its window closes, and dispose closes the surface and stops watching the page', () => {
    const closed = setup()
    closed.band.show({ x: 0, y: 25, width: 10, height: 10 }, PAIR)
    closed.events().closed()
    expect(closed.band.state).toBeNull()
    expect(closed.band.available).toBe(false)

    const { band, surface, watchers } = setup()
    band.show({ x: 0, y: 25, width: 10, height: 10 }, PAIR)
    band.dispose()
    expect(surface.destroyed).toBe(1)
    expect(watchers.size).toBe(0)
    surface.destroy = () => {
      throw new Error('already destroyed')
    }
    expect(() => band.dispose()).not.toThrow()
  })

  it('tells onDrawn after every draw that placed the strips – the box asked for and what is drawn – and never on a hide or a failed draw', () => {
    const surface = new FakeSurface()
    // Called once the surface has the strips.
    const drawsAtCall: number[] = []
    const onDrawn = vi.fn((_box: Box, _state: unknown) => void drawsAtCall.push(surface.draws.length))
    let placement: BandPlacement | null = { clip: { x: 0, y: 0, width: 100, height: 100 }, view: { x: 0, y: 0, width: 100, height: 100 }, zoom: 1 }
    const band = new OutlineBand({ open: () => surface, placement: () => placement, onDrawn, onError: () => undefined })
    const box = { x: 10, y: 10, width: 10, height: 10 }
    band.show(box, PAIR)
    expect(onDrawn).toHaveBeenCalledTimes(1)
    expect(onDrawn).toHaveBeenLastCalledWith(box, band.state)
    band.redraw()
    expect(onDrawn).toHaveBeenCalledTimes(2)
    expect(drawsAtCall).toEqual([1, 2])
    // Nothing placed: no element on the surface, or no page.
    band.show({ x: 500, y: 500, width: 10, height: 10 }, PAIR)
    placement = null
    band.show(box, PAIR)
    band.hide()
    expect(onDrawn).toHaveBeenCalledTimes(2)
    placement = { clip: { x: 0, y: 0, width: 100, height: 100 }, view: { x: 0, y: 0, width: 100, height: 100 }, zoom: 1 }
    surface.failDraw = true
    band.show(box, PAIR)
    expect(onDrawn).toHaveBeenCalledTimes(2)
  })

  it('treats a zero or missing zoom as 100 %', () => {
    const { band, surface } = setup({ placement: { clip: { x: 0, y: 0, width: 100, height: 100 }, view: { x: 0, y: 0, width: 100, height: 100 }, zoom: 0 } })
    band.show({ x: 10, y: 10, width: 10, height: 10 }, PAIR)
    expect(surface.draws[0].strips[0].rect).toEqual({ x: 10, y: 10, width: 10, height: 10 })
  })

  it('works without a placement watcher', () => {
    const surface = new FakeSurface()
    const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: { x: 0, y: 0, width: 50, height: 50 }, view: { x: 0, y: 0, width: 50, height: 50 }, zoom: 1 }) })
    band.show({ x: 5, y: 5, width: 5, height: 5 }, PAIR)
    band.dispose()
    expect(surface.destroyed).toBe(1)
  })

  it('UAT U12 cuts an open layer menu out of the strips and draws again when it opens, moves or closes', () => {
    const surface = new FakeSurface()
    let cover: Box[] = []
    const listeners = new Set<() => void>()
    const band = new OutlineBand({
      open: () => surface,
      // The surface sits at screen (100, 200); the menu comes in screen DIP.
      placement: () => ({ clip: { x: 100, y: 200, width: 200, height: 200 }, view: { x: 100, y: 200, width: 200, height: 200 }, zoom: 1 }),
      covered: () => cover,
      watchCovered: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
    })
    const lineOnly = { ...PAIR, fill: null }
    band.show({ x: 10, y: 10, width: 100, height: 40 }, lineOnly)
    expect(surface.draws.at(-1)!.strips).toHaveLength(BAND_STRIP_COUNT)
    // A menu over the box's lower right, crossing its bottom and right lines.
    cover = [{ x: 100 + 60, y: 200 + 30, width: 80, height: 60 }]
    for (const listener of listeners) listener()
    const cut = surface.draws.at(-1)!.strips
    const hole = { x: 60, y: 30, width: 80, height: 60 }
    for (const strip of cut) expect(intersectsBox(strip.rect, hole)).toBe(false)
    // Elsewhere the line stays: the top line and the left line are whole, the bottom line keeps its left part.
    expect(toneAt(cut, 50, 9)).toBe('line')
    expect(toneAt(cut, 9, 30)).toBe('line')
    expect(toneAt(cut, 30, 50)).toBe('line')
    expect(toneAt(cut, 80, 50)).toBeNull()
    expect(cut.length).toBeLessThanOrEqual(BAND_PIECE_COUNT)
    cover = []
    for (const listener of listeners) listener()
    expect(surface.draws.at(-1)!.strips).toHaveLength(BAND_STRIP_COUNT)
    band.dispose()
    expect(listeners.size).toBe(0)
  })

  it('UAT U12 hides the band when the menu covers all of it', () => {
    const surface = new FakeSurface()
    const band = new OutlineBand({
      open: () => surface,
      placement: () => ({ clip: { x: 0, y: 0, width: 200, height: 200 }, view: { x: 0, y: 0, width: 200, height: 200 }, zoom: 1 }),
      covered: () => [{ x: 0, y: 0, width: 200, height: 200 }]
    })
    band.show({ x: 10, y: 10, width: 20, height: 20 }, PAIR)
    expect(surface.draws).toHaveLength(0)
    expect(band.state).toBeNull()
  })
  it('a mark whose bubble the engine draws has no strips, and still says where the bubble is', () => {
    const surface = new FakeSurface()
    const view = { x: 0, y: 0, width: 400, height: 400 }
    const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: view, view, zoom: 1 }) })
    const box = { x: 100, y: 200, width: 80, height: 40 }
    band.mark({ outline: box, anchor: box, after: false, line: '#112233', bubble: { body: '#445566', ink: '#ffffff' } })
    const drawn = band.bubble
    expect(drawn).not.toBeNull()
    band.mark({ outline: box, anchor: box, after: false, line: '#112233', bubble: null })
    expect(band.bubble).toEqual(drawn)
  })

  it('draws a mark’s line but no bubble while the page view lies wholly outside the visible page area', () => {
    const surface = new FakeSurface()
    // The page view starts right of the clip (scrolled away sideways): nothing of the view is visible for a bubble.
    const band = new OutlineBand({ open: () => surface, placement: () => ({ clip: { x: 0, y: 0, width: 200, height: 200 }, view: { x: 300, y: 0, width: 200, height: 200 }, zoom: 1 }) })
    band.mark({ outline: { x: -290, y: 10, width: 20, height: 10 }, anchor: { x: -290, y: 10, width: 20, height: 10 }, after: false, line: '#112233', bubble: { body: '#445566', ink: '#ffffff' } })
    const drawn = surface.draws.at(-1)!
    expect(drawn.strips.length).toBeGreaterThan(0)
    expect(drawn.strips.every((s) => s.tone === 'line' && (s as BandStrip & { colour?: string }).colour === '#112233')).toBe(true)
    expect(drawn.colours).toEqual({ line: '#112233', fill: null })
    expect(band.bubble).toBeNull()
  })
})
