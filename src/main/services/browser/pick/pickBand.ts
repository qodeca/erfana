// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Select mode outline drawn by Erfana, outside the page (issue #507;
 * spec 025, 025-FR-026; ADR 0007 decision 6).
 *
 * The band is the still image's outline (`PickRow.css`,
 * `.erf-brw-still__outline`) in window DIP: a {@link BAND_LINE_PX} DIP line
 * just outside the element's border box, and a translucent fill over the
 * box. It is drawn as at most {@link BAND_STRIP_COUNT} plain strips on a
 * surface Erfana owns (`pickBandWindow.ts`): the fill first, so it sits
 * beneath, then the four line strips around it. The band is in DIP, so the
 * line stays 2 screen DIP at any page zoom or device scale. The surface
 * covers the visible page area, so each strip is clipped to it, and is placed
 * again whenever the page view or its window moves.
 *
 * The page cannot see the band: it is not in the page's document, the
 * page's process never draws it, and `capturePage` of the page view – which
 * copies only what the page's process drew – never contains it.
 *
 * Electron-free: the surface comes from {@link BandSurfaceFactory}, so the
 * unit tests drive a fake one.
 */
// deviates: docs/design-system/system/foundations/focus.html – the Select mode outline is a violet-active
// line with a muted fill, not the focus ring: it marks the element Select mode acts on (issue #507).
import { bubbleRects, BUBBLE_STRIP_COUNT, placeBubble } from './pickBubble'
import { intersect, subtract, type Box } from './pickGeometry'
import type { OutlineColours } from './pickOutlineColours'

/** The line's width, DIP, just outside the border box (`--border-width-thick`). */
export const BAND_LINE_PX = 2
/** One fill strip, then four line strips. */
export const BAND_STRIP_COUNT = 5
/** The strips of a {@link BandMark}: the selected element's four line strips, then the bubble's. */
export const BAND_MARK_STRIP_COUNT = 4 + BUBBLE_STRIP_COUNT
/** The most covering surfaces cut out at once ({@link OutlineBandDeps.covered}): the open menu and the find bar. */
export const BAND_COVER_COUNT = 2
/**
 * The most strips drawn once the covering surfaces are cut out ({@link OutlineBandDeps.covered}): a strip less one
 * hole leaves at most four pieces, and each further disjoint hole adds at most three more. The band's surface holds
 * this many views; a rarer split past it drops the last pieces.
 */
export const BAND_PIECE_COUNT = (BAND_STRIP_COUNT + BAND_MARK_STRIP_COUNT) * (1 + 3 * BAND_COVER_COUNT)

/** `fill`: the translucent rect over the border box; `line`: one side of the line around it. */
export type BandTone = 'line' | 'fill'

/** One strip of the band, in the surface's own coordinates (DIP). */
export interface BandStrip {
  readonly tone: BandTone
  readonly rect: Box
  /** The strip's own colour (`#rrggbb`), instead of its tone's: a mark's line, the bubble's body and dots. */
  readonly colour?: string
}

/**
 * What stays drawn beside the hover outline (owner decisions 2026-12-16): the selected element's line and the "…"
 * bubble that opens the Select menu (`pickBubble.ts`) – while the page cannot draw them itself (`pickPageMark.ts`).
 * Boxes are in the top-level viewport, CSS px.
 */
export interface BandMark {
  /** The selected element's box, outlined with the line only; null for selected words (the page shows those itself). */
  readonly outline: Box | null
  /** What the bubble sits beside: the element's box, or the selected words' last line. */
  readonly anchor: Box
  /** The anchor is a last line of words: the bubble goes just after its end, not outside a corner. */
  readonly after: boolean
  /** The outline's line colour, `#rrggbb`. */
  readonly line: string
  /** The bubble's body and dots, `#rrggbb`; null: the engine draws it now (`pickMovingBubble.ts`), and only its place is worked out here. */
  readonly bubble: { readonly body: string; readonly ink: string } | null
}

/** Where the page is now, in screen DIP, and its zoom. */
export interface BandPlacement {
  /** The visible page area (the page view's clipping parent); the surface covers it. */
  readonly clip: Box
  /** The page view; the element box is relative to its top-left. */
  readonly view: Box
  /** DIP per page CSS px: the page's zoom factor times its shrink-to-fit scale (#497) times the pinch scale (#499). */
  readonly zoom: number
  /** Where the view's top-left is in the page's layout viewport (CSS px): the pinch pan (`pageGeometry.ts`); absent: 0, 0. */
  readonly offset?: { readonly x: number; readonly y: number }
}

/** The native surface the band is drawn on. */
export interface BandSurface {
  /**
   * Cover `bounds` (screen DIP), draw `strips` in their tones – every
   * strip slot not named is hidden – and show the surface without focus.
   */
  draw(bounds: Box, strips: readonly BandStrip[], colours: OutlineColours): void
  hide(): void
  destroy(): void
}

/** What the page's window does that moves or hides the band. */
export interface BandHostEvents {
  /** The window moved, or came back from hidden or minimised: draw again where the page is now. */
  readonly moved: () => void
  /** The window was hidden or minimised: hide the band, keep what it outlines. */
  readonly hidden: () => void
  /** The window closed: the surface is gone. */
  readonly closed: () => void
}

/** Opens the band's surface on the page's window; null when none can be placed (Wayland). */
export type BandSurfaceFactory = (events: BandHostEvents) => BandSurface | null

/** What the band shows now, for the test hook. */
export interface BandState {
  /** The surface's bounds, screen DIP. */
  readonly bounds: Box
  readonly strips: readonly BandStrip[]
  readonly colours: OutlineColours
}

const ring = (outer: Box, thickness: number, tone: BandTone): BandStrip[] => {
  const side = Math.max(0, outer.height - 2 * thickness)
  return [
    { tone, rect: { x: outer.x, y: outer.y, width: outer.width, height: Math.min(thickness, outer.height) } },
    { tone, rect: { x: outer.x, y: outer.y + outer.height - Math.min(thickness, outer.height), width: outer.width, height: Math.min(thickness, outer.height) } },
    { tone, rect: { x: outer.x, y: outer.y + thickness, width: Math.min(thickness, outer.width), height: side } },
    { tone, rect: { x: outer.x + outer.width - Math.min(thickness, outer.width), y: outer.y + thickness, width: Math.min(thickness, outer.width), height: side } }
  ]
}

/**
 * The band's strips for `box` (surface DIP), clipped to a surface of
 * `size`: the fill over the border box first, so it draws beneath, then the
 * four line strips just outside the box. Edges are rounded to whole DIP, as
 * native views take them; a strip with no area left is dropped (a box with no
 * area has no fill).
 */
export function bandStrips(box: Box, size: { readonly width: number; readonly height: number }): BandStrip[] {
  const left = Math.round(box.x)
  const top = Math.round(box.y)
  const element = { x: left, y: top, width: Math.max(0, Math.round(box.x + box.width) - left), height: Math.max(0, Math.round(box.y + box.height) - top) }
  const outer = {
    x: element.x - BAND_LINE_PX,
    y: element.y - BAND_LINE_PX,
    width: element.width + 2 * BAND_LINE_PX,
    height: element.height + 2 * BAND_LINE_PX
  }
  const surface = { x: 0, y: 0, width: size.width, height: size.height }
  const strips: BandStrip[] = []
  const fill: BandStrip = { tone: 'fill', rect: element }
  for (const strip of [fill, ...ring(outer, BAND_LINE_PX, 'line')]) {
    if (strip.rect.width <= 0 || strip.rect.height <= 0) continue
    const rect = intersect(strip.rect, surface)
    if (rect !== null) strips.push({ tone: strip.tone, rect })
  }
  return strips
}

export interface OutlineBandDeps {
  /** Opens the surface, once, at the first draw. */
  readonly open: BandSurfaceFactory
  /** The page now; null while its view is out of the window. */
  readonly placement: () => BandPlacement | null
  /** Subscribe to the page view being placed again (moved, resized, shown, hidden); returns the unsubscribe. */
  readonly watchPlacement?: (listener: () => void) => () => void
  /** Called when drawing failed; the band then reports itself unavailable. */
  readonly onError?: (error: unknown) => void
  /**
   * Called right after each draw placed the strips, with the box outlined
   * (top-level viewport, CSS px) and what is drawn. The seam the test hook
   * times the 025-AC-049 bench's end mark on; must not throw.
   */
  readonly onDrawn?: (box: Box, state: BandState) => void
  /**
   * The Erfana surfaces drawn over the page in the page's own window – the menu layer's open menu (UAT U12), the
   * find bar (UAT U15) – in screen DIP. The band's child window floats above the whole window, so they are cut out
   * of the strips instead, and the bubble moves to a spot they leave clear; the band never draws over them.
   */
  readonly covered?: () => readonly Box[]
  /** Subscribe to {@link covered} changing; returns the unsubscribe. */
  readonly watchCovered?: (listener: () => void) => () => void
}

/**
 * The band of one tab. {@link OutlineBand.show} outlines a box (top-level
 * viewport, CSS px); the band is drawn again at every placement change and
 * window move, hidden while the page is not placed or its window is hidden,
 * and keeps what it outlines until {@link OutlineBand.hide}.
 */
export class OutlineBand {
  /** `undefined` until the first draw opens it; `null` when it could not be opened or is gone. */
  private surface: BandSurface | null | undefined
  private wanted: { readonly box: Box; readonly colours: OutlineColours } | null = null
  private marked: BandMark | null = null
  private drawn: BandState | null = null
  /** Where the mark's bubble is drawn now, in page view DIP (as the pointer reports it), or null. */
  private bubbleInView: Box | null = null
  private readonly unwatch: Array<() => void>

  constructor(private readonly deps: OutlineBandDeps) {
    const redraw = (): void => this.redraw()
    this.unwatch = [deps.watchPlacement?.(redraw), deps.watchCovered?.(redraw)].filter((off) => off !== undefined)
  }

  /** Whether the band can draw: its surface opens (or is open). False on a platform that cannot place it. */
  get available(): boolean {
    return this.open() !== null
  }

  /** What is drawn now, or null when nothing shows. */
  get state(): BandState | null {
    return this.drawn
  }

  /** Where the "…" bubble is drawn now, in page view DIP – what a press is tested against – or null while none shows. */
  get bubble(): Box | null {
    return this.bubbleInView
  }

  /** Keep `mark` drawn beside whatever is outlined, until `null` takes it away. */
  mark(mark: BandMark | null): void {
    if (mark === null && this.marked === null) return
    this.marked = mark
    if (mark === null && this.wanted === null) return this.suspend()
    this.redraw()
  }

  /** Outline `box` (top-level viewport, CSS px) in `colours`. */
  show(box: Box, colours: OutlineColours): void {
    this.wanted = { box, colours }
    this.redraw()
  }

  /** Draw what is outlined again, where the page is now (placement change, window move). Never throws. */
  redraw(): void {
    // Nothing outlined: a placement change must not open the native window (round-3 architecture review).
    const wanted = this.wanted
    const marked = this.marked
    if (wanted === null && marked === null) return
    const surface = this.open()
    if (surface === null) return
    const placement = this.deps.placement()
    const bounds = placement === null ? null : roundBox(placement.clip)
    if (placement === null || bounds === null) return this.suspend()
    const holes = this.holes(bounds)
    const mark = marked === null ? null : markStrips(marked, placement, holes)
    const hover = wanted === null ? [] : bandStrips(inSurface(wanted.box, placement), placement.clip)
    // The selected element's line beneath the hover outline, the bubble above both.
    const strips = uncovered([...(mark?.outline ?? []), ...hover, ...(mark?.bubble ?? [])], holes)
    // A bubble the engine draws has a place and no strips: the window stays, empty, for its return.
    if (strips.length === 0 && (marked?.bubble !== null || mark?.bubbleInView == null)) return this.suspend()
    const colours = wanted?.colours ?? { line: marked?.line ?? '', fill: null }
    const drawn: BandState = { bounds, strips, colours }
    try {
      surface.draw(drawn.bounds, strips, colours)
      this.drawn = drawn
      this.bubbleInView = mark?.bubbleInView ?? null
    } catch (error) {
      return this.fail(error)
    }
    if (wanted !== null) this.deps.onDrawn?.(wanted.box, drawn)
  }

  /** Hide the band but keep what it outlines (the page scrolls, the window is hidden). */
  suspend(): void {
    this.bubbleInView = null
    if (this.drawn === null) return
    this.drawn = null
    try {
      this.surface?.hide()
    } catch (error) {
      this.fail(error)
    }
  }

  /** Hide the outline and forget what it outlined; a {@link mark} stays drawn. */
  hide(): void {
    this.wanted = null
    if (this.marked !== null) this.redraw()
    else this.suspend()
  }

  /** Close the surface for good (the tab is closing). */
  dispose(): void {
    for (const off of this.unwatch.splice(0)) off()
    this.wanted = null
    this.marked = null
    this.bubbleInView = null
    this.drawn = null
    const surface = this.surface
    this.surface = null
    try {
      surface?.destroy()
    } catch {
      // The window is already gone.
    }
  }

  /** The covering surfaces in the coordinates of a surface at `bounds` on screen (DIP). */
  private holes(bounds: Box): Box[] {
    const covers = this.deps.covered?.() ?? []
    return covers.map((cover) => ({ x: cover.x - bounds.x, y: cover.y - bounds.y, width: cover.width, height: cover.height }))
  }

  private open(): BandSurface | null {
    if (this.surface === undefined) {
      try {
        this.surface = this.deps.open({ moved: () => this.redraw(), hidden: () => this.suspend(), closed: () => this.gone() })
      } catch (error) {
        this.surface = null
        this.deps.onError?.(error)
      }
    }
    return this.surface
  }

  private gone(): void {
    this.surface = null
    this.drawn = null
    this.bubbleInView = null
  }

  private fail(error: unknown): void {
    this.deps.onError?.(error)
    this.dispose()
  }
}

/** `strips` (surface DIP) with every hole cut out, in order. */
function uncovered(strips: BandStrip[], holes: readonly Box[]): BandStrip[] {
  return holes.reduce(
    (pieces, hole) => pieces.flatMap((strip) => subtract(strip.rect, hole).map((rect) => ({ ...strip, rect }))),
    strips
  )
}

/** `box` (top-level viewport, CSS px) in the surface's coordinates (DIP). */
function inSurface(box: Box, placement: BandPlacement): Box {
  const zoom = placement.zoom > 0 ? placement.zoom : 1
  const offset = placement.offset ?? { x: 0, y: 0 }
  return {
    x: placement.view.x - placement.clip.x + (box.x - offset.x) * zoom,
    y: placement.view.y - placement.clip.y + (box.y - offset.y) * zoom,
    width: box.width * zoom,
    height: box.height * zoom
  }
}

/**
 * A mark's strips on a surface placed at `placement` (surface DIP): the selected element's line, and the bubble
 * inside the visible part of the page view and off the `holes` – with where that bubble is in page view DIP, for
 * the press test.
 */
function markStrips(mark: BandMark, placement: BandPlacement, holes: readonly Box[]): { outline: BandStrip[]; bubble: BandStrip[]; bubbleInView: Box | null } {
  const size = { width: placement.clip.width, height: placement.clip.height }
  const outline =
    mark.outline === null
      ? []
      : bandStrips(inSurface(mark.outline, placement), size)
          .filter((strip) => strip.tone === 'line')
          .map((strip) => ({ ...strip, colour: mark.line }))
  const origin = { x: placement.view.x - placement.clip.x, y: placement.view.y - placement.clip.y }
  const visible = intersect({ ...origin, width: placement.view.width, height: placement.view.height }, { x: 0, y: 0, ...size })
  const box = visible === null ? null : placeBubble(inSurface(mark.anchor, placement), visible, mark.after, holes)
  if (box === null) return { outline, bubble: [], bubbleInView: null }
  const bubbleInView = { ...box, x: box.x - origin.x, y: box.y - origin.y }
  if (mark.bubble === null) return { outline, bubble: [], bubbleInView }
  const rects = bubbleRects(box)
  const { body, ink } = mark.bubble
  const bubble: BandStrip[] = [
    { tone: 'line', rect: rects.body, colour: body },
    ...rects.dots.map((rect): BandStrip => ({ tone: 'line', rect, colour: ink }))
  ]
  return { outline, bubble, bubbleInView }
}

function roundBox(box: Box): Box {
  const x = Math.round(box.x)
  const y = Math.round(box.y)
  return { x, y, width: Math.round(box.x + box.width) - x, height: Math.round(box.y + box.height) - y }
}
