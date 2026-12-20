// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where Select mode's "…" bubble is on a built-in browser page (owner
 * decisions 2026-12-16), kept out of `browser-pick-ui.page.ts`.
 *
 * Main draws the bubble inside the page where it can (`pickPageMark.ts`),
 * placed by the shared rule (`overlayCore/actionBubble.ts`) – so it is looked
 * for there, in the page's own painted pixels – and on its outline surface
 * for an element the page cannot draw it for (a frame, a closed shadow root),
 * read through the `pick` hook's band.
 *
 * A selection holds the page (owner decision D9), and a held page answers no
 * script: every read here goes through main (`capturePage`, the protocol's
 * layout metrics), and the page's own viewport is read while it still runs
 * and remembered ({@link PickBubble.pageView}).
 *
 * Page CSS px become view DIP the way the pick maps them
 * (`pageGeometry.ts` `viewPerCss`): the view's zoom and fit, times the visual
 * viewport's scale – a pinch, or the zoom-out of a page wider than an
 * emulated device – less the visual viewport's pan.
 */
import { expect, type ElectronApplication } from '@playwright/test'
import type { BrowserPanelUi } from './browser-tab-ui.page'
import { ACTION_BUBBLE_GAP_PX, ACTION_BUBBLE_SIZE_PX, placeActionBubble, placeActionBubbleAfter } from '../../src/shared/comments/overlayCore/actionBubble'
import { mainHook, PICK_WAIT_MS, type Box } from './browser-pick.page'
import { browserHook } from './browser-page.page'

/** A point in the page view's DIP, as `webContents.sendInputEvent` takes it. */
export interface ViewPoint {
  readonly x: number
  readonly y: number
}

/** The page's viewport in CSS px: without its scrollbars (`w`, `h`) and with them (`innerW`, `innerH`). */
export interface PageView {
  readonly w: number
  readonly h: number
  readonly innerW: number
  readonly innerH: number
}

/** What the `pick` hook's `band` gives: Erfana's outline surface (screen DIP) and its strips (surface DIP). */
interface HookBand {
  readonly bounds: Box
  readonly strips: ReadonlyArray<{ readonly tone: 'line' | 'fill'; readonly rect: Box }>
  readonly colours: { readonly line: string; readonly fill: string | null }
}

/** What the `pick` hook's `layoutView` gives: the layout viewport and the visual viewport's scale and pan (CSS px). */
interface HookLayoutView {
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly offsetX: number
  readonly offsetY: number
}

/** How page CSS px map to the page view's DIP: `view = (css - pan) × k`. */
interface PageMap {
  readonly k: number
  readonly panX: number
  readonly panY: number
}

/** How far a painted channel may be from the colour main drew it in (anti-aliasing, colour conversion). */
const PAINT_TOLERANCE = 24

const rgbOf = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

export class PickBubble {
  /** What {@link pageView} last read while the page ran. */
  private viewRead: PageView | null = null

  constructor(
    private readonly panel: BrowserPanelUi,
    private readonly app: ElectronApplication
  ) {}

  /**
   * Wait until the bubble of the element selected at `selected` (its top-level box, page CSS px) – or, with `words`,
   * of the selected words whose last line it is – is drawn, and return the bubble's centre in the page view's DIP.
   */
  async wait(selected: Box, words = false): Promise<ViewPoint> {
    let found: ViewPoint | null = null
    await expect
      .poll(async () => (found = await this.read(selected, words)) !== null, { timeout: PICK_WAIT_MS, message: 'the selected element\'s "…" bubble is drawn' })
      .toBe(true)
    return found!
  }

  /** Wait until no bubble is drawn for `selected`: no bubble strip on the band, and the page no longer painted in the line colour where it was. */
  async waitForNone(selected: Box): Promise<void> {
    await expect.poll(async () => (await this.read(selected)) === null, { timeout: PICK_WAIT_MS, message: 'the "…" bubble is gone' }).toBe(true)
  }

  /** One read of {@link wait}: the bubble's centre (page view DIP) when it is drawn now, else null. */
  async read(selected: Box, words = false): Promise<ViewPoint | null> {
    const tabId = await this.panel.tabId()
    const band = await mainHook<HookBand | null>(this.app, 'pick', 'band', tabId)
    if (band === null || band === undefined) return null
    const onBand = band.strips.find((s) => s.tone === 'line' && s.rect.width === ACTION_BUBBLE_SIZE_PX && s.rect.height === ACTION_BUBBLE_SIZE_PX)
    if (onBand !== undefined) {
      const at = await this.viewOnScreen()
      return {
        x: Math.round(band.bounds.x + onBand.rect.x + ACTION_BUBBLE_SIZE_PX / 2 - at.x),
        y: Math.round(band.bounds.y + onBand.rect.y + ACTION_BUBBLE_SIZE_PX / 2 - at.y)
      }
    }
    const map = await this.map()
    const view = await this.pageView()
    // The shared rule at the page's scale – the bubble keeps its DIP size at any zoom, fit or pinch – inside the
    // layout viewport, as `pickPageMarkScript.ts` places it. Selected words: just after the end of their last line.
    const size = ACTION_BUBBLE_SIZE_PX / map.k
    const spot = (words ? placeActionBubbleAfter : placeActionBubble)(
      { left: selected.x, top: selected.y, width: selected.width, height: selected.height },
      { left: 0, top: 0, width: view.w, height: view.h },
      size,
      ACTION_BUBBLE_GAP_PX / map.k
    )
    // The bubble's body, clear of its dots (they sit across its middle).
    const painted = await this.pixel(toView(map, spot.left + size * 0.15, spot.top + size * 0.15))
    const line = rgbOf(band.colours.line)
    if (!painted.every((c, i) => Math.abs(c - line[i]) <= PAINT_TOLERANCE)) return null
    const centre = toView(map, spot.left + size / 2, spot.top + size / 2)
    return { x: Math.round(centre.x), y: Math.round(centre.y) }
  }

  /**
   * The page's viewport in CSS px. Read from the page while it runs. A page held for its selection (owner decision
   * D9) answers no script, so then it is what was last read – or, never read, what the protocol and the view's size
   * give.
   */
  async pageView(): Promise<PageView> {
    const tabId = await this.panel.tabId()
    if (!(await mainHook<{ held: boolean }>(this.app, 'pick', 'state', tabId)).held) {
      const page = await this.panel.page()
      const read = await page
        .eval<PageView>(
          '(() => { const se = document.scrollingElement || document.documentElement; return { w: se.clientWidth, h: se.clientHeight, innerW: innerWidth, innerH: innerHeight } })()'
        )
        // The hold began under the read: the page will not answer it.
        .catch(() => null)
      if (read !== null) return (this.viewRead = read)
    }
    if (this.viewRead !== null) return this.viewRead
    const layout = await this.layoutView()
    const [{ k }, view] = await Promise.all([this.map(), this.viewSize()])
    // With its scrollbars: the view's own size (DIP) over the view's DIP per page CSS px.
    return { w: layout.width, h: layout.height, innerW: view.width / k, innerH: view.height / k }
  }

  /** The page's selected words' last line (page CSS px, top document), where their bubble goes; null with nothing selected. */
  async wordsLastLine(): Promise<Box | null> {
    const page = await this.panel.page()
    return page.eval<Box | null>(
      `(() => { const s = getSelection(); if (!s || s.rangeCount === 0 || s.isCollapsed) return null;
        const rects = Array.from(s.getRangeAt(0).getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        const r = rects[rects.length - 1]; return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null })()`
    )
  }

  private async layoutView(): Promise<HookLayoutView> {
    const layout = await mainHook<HookLayoutView | null>(this.app, 'pick', 'layoutView', await this.panel.tabId())
    expect(layout, 'the page has a layout viewport').not.toBeNull()
    return layout!
  }

  /** The map from page CSS px to view DIP now. No page script runs: the protocol answers on a held page too. */
  private async map(): Promise<PageMap> {
    const tabId = await this.panel.tabId()
    // The view's zoom and fit, from 1000 CSS px so the hook's rounding to whole DIP does not show.
    const far = await browserHook<ViewPoint>(this.app, 'toView', tabId, 1000, 1000)
    const layout = await this.layoutView()
    return { k: (far.x / 1000) * layout.scale, panX: layout.offsetX, panY: layout.offsetY }
  }

  /** The page's pixel at the view point `at` (DIP) as painted now – `capturePage`, so the in-page mark is in it – as `[r, g, b]`. */
  private async pixel(at: ViewPoint): Promise<[number, number, number]> {
    const contentsId = (await this.panel.hookTab()).webContentsId
    const view = await this.viewSize()
    return this.app.evaluate(
      async ({ webContents }, { id, px, py, width }) => {
        await new Promise<void>((resolve) => setImmediate(resolve))
        const contents = webContents.fromId(id)
        if (contents === undefined || contents === null) throw new Error('The page is gone')
        const image = await contents.capturePage()
        const bitmap = image.toBitmap()
        // The bitmap's own size: Electron 46 gives getSize() in DIP, not bitmap px (electron-46-breaking-changes.md
        // 46-6), so the bitmap's width is the DIP width times its scale – the representation's, or the measured one.
        const size = image.getSize()
        const pixels = Math.floor(bitmap.length / 4)
        const measured = Math.sqrt(pixels / (size.width * size.height))
        const known = Math.max(0, ...image.getScaleFactors().filter((f) => Number.isFinite(f) && f > 0))
        const imageScale = known > 0 && Math.abs(known - measured) < 0.5 ? known : measured
        const bitmapWidth = Math.round(size.width * imageScale)
        const bitmapHeight = Math.floor(pixels / bitmapWidth)
        // Bitmap px per view DIP.
        const scale = bitmapWidth / width
        const x = Math.min(bitmapWidth - 1, Math.max(0, Math.round(px * scale)))
        const y = Math.min(bitmapHeight - 1, Math.max(0, Math.round(py * scale)))
        const i = (y * bitmapWidth + x) * 4
        // Skia's native order: BGRA.
        return [bitmap[i + 2], bitmap[i + 1], bitmap[i]] as [number, number, number]
      },
      { id: contentsId, px: at.x, py: at.y, width: view.width }
    )
  }

  /** The page view's box in its window (DIP), its offsets inside the views it sits in added up. */
  private async viewBox(): Promise<{ x: number; y: number; width: number; height: number; windowX: number; windowY: number }> {
    const contentsId = (await this.panel.hookTab()).webContentsId
    return this.app.evaluate(({ BaseWindow, WebContentsView }, id) => {
      type Found = { x: number; y: number; width: number; height: number }
      const find = (view: Electron.View, ox: number, oy: number): Found | null => {
        const b = view.getBounds()
        const x = ox + b.x
        const y = oy + b.y
        if (view instanceof WebContentsView && view.webContents.id === id) return { x, y, width: b.width, height: b.height }
        for (const child of view.children) {
          const found = find(child, x, y)
          if (found !== null) return found
        }
        return null
      }
      for (const host of BaseWindow.getAllWindows()) {
        if (host.isDestroyed()) continue
        const content = host.getContentBounds()
        const at = find(host.contentView, 0, 0)
        if (at !== null) return { ...at, windowX: content.x, windowY: content.y }
      }
      throw new Error(`No window holds the page view of web contents ${id}`)
    }, contentsId)
  }

  private async viewSize(): Promise<{ width: number; height: number }> {
    const { width, height } = await this.viewBox()
    return { width, height }
  }

  /** The page view's top-left on the screen (DIP): the window's content origin plus the view's place in the window. */
  private async viewOnScreen(): Promise<ViewPoint> {
    const box = await this.viewBox()
    return { x: box.windowX + box.x, y: box.windowY + box.y }
  }
}

function toView(map: PageMap, x: number, y: number): ViewPoint {
  return { x: (x - map.panX) * map.k, y: (y - map.panY) * map.k }
}
