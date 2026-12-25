// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick mode's one coordinate space (#499 plan § 3; 025-FR-026, 025-FR-033,
 * 025-FR-034): **layout-viewport CSS px of the top document**. The hit test,
 * the live outline, the element box and the capture's outline and crop all
 * convert through here, so they agree under the device fit scale, the page
 * zoom and the pinch (visual viewport) scale – a page without a viewport tag
 * is laid out 980 px wide and zoomed out to fit, and a double-tap zooms it in.
 *
 * What the engine does (probe P7, Electron 44.9.3, 2026-11-26):
 * - `getBoundingClientRect` is in layout-viewport CSS px, untouched by the
 *   pinch scale; so are the top session's `DOM.getBoxModel` quads, but less
 *   the pinch pan (relative to the visual viewport: measured at a double-tap
 *   zoom panned to (2, 40), Electron 44.9.3, 2026-12-07) – `PickFrames.toView`
 *   adds the pan back;
 * - `DOM.getNodeForLocation` takes document px: the layout viewport's scroll
 *   (`cssLayoutViewport.pageX`/`pageY`) is added;
 * - a view point `p` (view DIP) is the layout-viewport point
 *   `offset + p / (fit · zoom · pinch)`, with `offset` and `pinch` from
 *   `Page.getLayoutMetrics().cssVisualViewport` (`offsetX`/`offsetY`, `scale`);
 * - an out-of-process frame has no pinch of its own (scale 1, offset 0): it is
 *   drawn inside the top document's, so a frame is mapped through its owner's
 *   content quad as before (ADR 0007 decision 4) and only the top converts.
 *
 * **The cache** ({@link PageViewportCache}): one `Page.getLayoutMetrics` per
 * session per {@link VIEWPORT_CACHE_MS}, in-flight reads shared, dropped at
 * once on a scroll, a resize, a scale change or a new document – the hover
 * path reads it on every move, so it costs no more than the scroll read the
 * hit test made before (025-NFR-004).
 */
import type { Clock } from '../../../../shared/clock'
import { isRecord } from '../cdp/cdpTypes'
import { TOP_SESSION } from './pickCdp'
import type { Box, Point } from './pickGeometry'

/** How long one session's viewport read is reused: about one animation frame. */
export const VIEWPORT_CACHE_MS = 16

/** A session's viewport facts, CSS px. */
export interface PageViewport {
  /** The layout viewport's scroll offset in its document. */
  readonly scrollX: number
  readonly scrollY: number
  /** The visual viewport's offset inside the layout viewport (pinch pan); 0 for a frame. */
  readonly offsetX: number
  readonly offsetY: number
  /** The pinch scale (visual viewport scale); 1 for a frame. */
  readonly scale: number
}

/** No scroll, no pinch: what a page that cannot be read is taken to be. */
export const UNPINCHED: PageViewport = Object.freeze({ scrollX: 0, scrollY: 0, offsetX: 0, offsetY: 0, scale: 1 })

const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)

/**
 * The viewport facts of a `Page.getLayoutMetrics` answer. `pinch` false (a
 * frame's session) keeps only the scroll. Anything missing or odd falls back
 * to {@link UNPINCHED}'s value; a scale that is not positive is 1.
 */
export function parsePageViewport(metrics: unknown, pinch: boolean): PageViewport {
  const layout = isRecord(metrics) && isRecord(metrics.cssLayoutViewport) ? metrics.cssLayoutViewport : {}
  const visual = pinch && isRecord(metrics) && isRecord(metrics.cssVisualViewport) ? metrics.cssVisualViewport : {}
  const scale = finite(visual.scale, 1)
  return {
    scrollX: finite(layout.pageX, 0),
    scrollY: finite(layout.pageY, 0),
    offsetX: finite(visual.offsetX, 0),
    offsetY: finite(visual.offsetY, 0),
    scale: scale > 0 ? scale : 1
  }
}

/** View DIP per page CSS px before the pinch: the page's zoom, times the shrink-to-fit scale when `viewPerCssPx` knows it. */
export function drawnScale(page: { readonly contents: { getZoomFactor(): number }; readonly viewPerCssPx?: () => number }): number {
  const zoom = page.contents.getZoomFactor()
  const scale = page.viewPerCssPx?.() ?? zoom
  return scale > 0 ? scale : zoom
}

/** View DIP per layout CSS px: `drawn` (zoom × fit, 1 when not positive) times the pinch scale. */
export function viewPerCss(drawn: number, viewport: PageViewport): number {
  return (drawn > 0 ? drawn : 1) * viewport.scale
}

/** A view point (DIP from the page view's top-left) as a layout-viewport point (CSS px). */
export function viewToLayout(point: Point, drawn: number, viewport: PageViewport): Point {
  const k = viewPerCss(drawn, viewport)
  return { x: viewport.offsetX + point.x / k, y: viewport.offsetY + point.y / k }
}

/** A length or a frame-local offset in view DIP as CSS px (no pan: it is relative). */
export function viewDeltaToCss(delta: Point, drawn: number, viewport: PageViewport): Point {
  const k = viewPerCss(drawn, viewport)
  return { x: delta.x / k, y: delta.y / k }
}

/** A layout-viewport box (CSS px) in view DIP. */
export function layoutBoxToView(box: Box, drawn: number, viewport: PageViewport): Box {
  const k = viewPerCss(drawn, viewport)
  return { x: (box.x - viewport.offsetX) * k, y: (box.y - viewport.offsetY) * k, width: box.width * k, height: box.height * k }
}

/** A layout-viewport point as the document point `DOM.getNodeForLocation` takes. */
export function layoutToDocument(point: Point, viewport: PageViewport): Point {
  return { x: point.x + viewport.scrollX, y: point.y + viewport.scrollY }
}

/**
 * What the page view shows, in layout-viewport CSS px: the visual viewport's
 * offset, and the view's size (DIP) over view DIP per CSS px – a classic
 * scrollbar included, which the layout viewport leaves out (025-FR-034).
 */
export function visibleLayoutBox(view: { readonly width: number; readonly height: number }, drawn: number, viewport: PageViewport): Box {
  const k = viewPerCss(drawn, viewport)
  return { x: viewport.offsetX, y: viewport.offsetY, width: view.width / k, height: view.height / k }
}

/** What the cache needs of the pick reader and the clock. */
export interface ViewportReader {
  call(method: string, params: unknown, sessionKey: string): Promise<unknown>
}

interface Entry {
  readonly at: number
  readonly read: Promise<PageViewport>
}

/**
 * Each session's {@link PageViewport}, read at most once per
 * {@link VIEWPORT_CACHE_MS} and dropped by {@link invalidate}. Without a clock
 * nothing is kept past the read in flight. Never rejects: a session that
 * cannot answer is {@link UNPINCHED}.
 */
export class PageViewportCache {
  private readonly entries = new Map<string, Entry>()
  private top: PageViewport = UNPINCHED
  /** Numbers each top read, so an older read that answers after a newer one is not kept as the latest. */
  private seq = 0
  private topSeq = 0
  /** Raised by {@link reset}: a read of the old document is never kept as the latest. */
  private epoch = 0

  constructor(
    private readonly reader: ViewportReader,
    private readonly clock?: Pick<Clock, 'now'>
  ) {}

  /** The top document's facts from the last read (no read waits): for the live outline's synchronous placement. */
  latest(): PageViewport {
    return this.top
  }

  /** `sessionKey`'s viewport facts, read again when older than {@link VIEWPORT_CACHE_MS}. */
  get(sessionKey: string = TOP_SESSION): Promise<PageViewport> {
    const now = this.clock?.now() ?? 0
    const cached = this.entries.get(sessionKey)
    if (cached !== undefined && this.clock !== undefined && now - cached.at < VIEWPORT_CACHE_MS) return cached.read
    const epoch = this.epoch
    const seq = ++this.seq
    const read = this.reader
      .call('Page.getLayoutMetrics', undefined, sessionKey)
      .then((metrics) => parsePageViewport(metrics, sessionKey === TOP_SESSION))
      .catch(() => UNPINCHED)
      .then((viewport) => {
        if (sessionKey === TOP_SESSION && epoch === this.epoch && seq > this.topSeq) {
          this.top = viewport
          this.topSeq = seq
        }
        if (this.clock === undefined && this.entries.get(sessionKey)?.read === read) this.entries.delete(sessionKey)
        return viewport
      })
    this.entries.set(sessionKey, { at: now, read })
    return read
  }

  /** Drop every read: the page scrolled, resized or rescaled. The latest top facts stay until a newer read answers. */
  invalidate(): void {
    this.entries.clear()
  }

  /** A new document: nothing read before it holds, the latest included. */
  reset(): void {
    this.epoch++
    this.entries.clear()
    this.top = UNPINCHED
  }
}
