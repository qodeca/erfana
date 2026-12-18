// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The live pick highlight (spec 025, 025-FR-026; ADR 0007 decisions 6 and 7,
 * accepted 2026-11-03; owner decisions Q1 and Q2, spec change S-1).
 *
 * The outline is drawn outside the page's document, so the page sees no
 * mutation and no layout change, with **no engine label** (owner decision
 * Q2, ADR 0007 decision 6):
 *
 * - **Erfana's band** (`pickBand.ts`; issue #507): a 2 DIP violet-active
 *   line just outside the element's top-level box with a muted violet fill
 *   over it, on a native surface over the page that takes no input and is
 *   never in the page's `capturePage`. In forced colours the line takes the
 *   system highlight colour and the fill goes (`forcedOutline`). While the
 *   page scrolls nothing is outlined: a wheel ends the hover, which comes
 *   back when the pointer really moves (`pickHover.ts`, owner UAT 2026-12-16).
 * - **The engine's outline**, where the band cannot be placed (Wayland) or
 *   failed: `Overlay.highlightQuad` on the session that owns the node, the
 *   element's border-box quad, in the violet-active line colour and with no
 *   fill – the allow-list pins `color` to `NO_FILL`, so this fallback has no
 *   fill (a recorded difference).
 *
 * The exact
 * 025-FR-026 label (`elementLabel.ts`) is computed here and lives in the pick
 * row's status slot only (Q1, ADR 0007 decision 7); what was last asked for –
 * the node, its top-level box and its label – is kept for the test hook
 * (§ 12, T3) and the bench. An element without a box (`display: contents`)
 * gets no outline; its label still shows.
 *
 * The highlight is hidden before every `capturePage` (commit-8 probe: the
 * engine's overlay is in the image; the band never is, but the still image
 * replaces it) – {@link PickHighlight.hide}.
 */
import { elementLabel } from '../../../../shared/browser/elementLabel'
import { pickOutlineParams } from '../cdp/cdpPinned'
import type { BandState, OutlineBand } from './pickBand'
import type { Box } from './pickGeometry'
import { argbOf, forcedOutline, hexOf, OUTLINE_COLOURS, type OutlineColours } from './pickOutlineColours'
import type { PickNode, PickReader } from './pickCdp'
import { boxInView, describeForLabel } from './pickElement'
import type { PickFrames } from './pickFrames'
import type { FaultPair } from './pickSupport'

/** How long the wheel must be still before a pointer move is hit-tested again (`pickHover.ts`). */
export const SCROLL_SETTLE_MS = 150

export interface PickHighlightOptions {
  /**
   * The live outline's colours when a test hook set them
   * (`PickFaults.highlightColours`); `null` draws the product colours.
   */
  readonly testColours?: () => FaultPair | null
  /**
   * The system highlight colour while forced colours are on (`#rrggbbaa`, as
   * `systemPreferences.getColor('highlight')` gives it), or `null` when they
   * are off; absent: never forced. Read at every draw, so a switch shows on
   * the next outline.
   */
  readonly forcedHighlight?: () => string | null
  /** Erfana's band; without one (or where it cannot be placed) the engine draws the outline. */
  readonly band?: OutlineBand | null
  /**
   * Read the page's pan and pinch again before the band is drawn, so its synchronous placement maps the box
   * with fresh facts (`pageGeometry.ts`); without it the band uses the last ones read.
   */
  readonly refreshViewport?: () => Promise<unknown>
}

/** What the highlight shows now, for the status-slot echo and the test hook. */
export interface HighlightRecord {
  readonly node: PickNode
  /** The node's border box in the top-level viewport (CSS px), or null when it has none. */
  readonly box: Box | null
  readonly label: string
}

export class PickHighlight {
  private shownOn: string | null = null
  private current: HighlightRecord | null = null
  /** Generation of the latest request; an older one that finishes later is dropped. */
  private generation = 0

  constructor(
    private readonly reader: PickReader,
    private readonly frames: PickFrames,
    private readonly options: PickHighlightOptions = {}
  ) {}

  /** What the highlight shows now, or null. */
  get record(): HighlightRecord | null {
    return this.current
  }

  /** What Erfana's band draws now (the test hook), or null: nothing shows, or the engine draws the outline. */
  get band(): BandState | null {
    return this.options.band?.state ?? null
  }

  /**
   * Outline `node` and resolve its record; null when a newer request
   * replaced this one or the node went before it could be read.
   */
  async show(node: PickNode): Promise<HighlightRecord | null> {
    const generation = ++this.generation
    const label = await describeForLabel(this.reader, node)
    if (generation !== this.generation) return null
    if (label === null) return null
    const band = this.usableBand()
    if (band !== null) return this.showOnBand(band, node, label, generation)
    if (this.shownOn !== null && this.shownOn !== node.sessionKey) this.hideOn(this.shownOn)
    this.shownOn = node.sessionKey
    if (label.border !== null) {
      const params = pickOutlineParams(label.border, this.options.testColours?.()?.line ?? undefined)
      await this.reader.call('Overlay.highlightQuad', params, node.sessionKey).catch(() => undefined)
    } else {
      // No box to outline: what was outlined before must not stay up beside the new label.
      await this.reader.call('Overlay.hideHighlight', undefined, node.sessionKey).catch(() => undefined)
    }
    const box = await boxInView(this.reader, this.frames, node)
    if (generation !== this.generation) return null
    this.current = { node, box, label: elementLabel({ ...label.name, width: label.width, height: label.height }) }
    return this.current
  }

  /**
   * Draw the band again around a confirmed element while its Select menu is open (UAT U5): the capture hid it for
   * the screenshot. Line only, as the owner saw it. The band's window sits above the menu layer, so the band cuts the
   * open menu out of its strips (`OutlineBandDeps.covered`, UAT U12) and never crosses it. The
   * record stays empty, so hover and the frame-gone watch do not act on it; {@link hide} (menu
   * close, pick end) or the next {@link show} takes it down. The band is Erfana's own surface, so a frozen page
   * (ADR 0008) does not block it; the box is read before the freeze. Engine fallback (Wayland): nothing redrawn.
   */
  async showHeld(node: PickNode): Promise<void> {
    const band = this.usableBand()
    if (band === null) return
    const generation = ++this.generation
    const box = await Promise.all([boxInView(this.reader, this.frames, node), this.options.refreshViewport?.()])
      .then(([read]) => read)
      .catch(() => null)
    if (generation !== this.generation || box === null) return
    band.show(box, { ...this.colours(), fill: null })
  }

  /** Hide the outline (before a capture, at pick end, when the node went). Never rejects. */
  async hide(): Promise<void> {
    this.generation++
    this.current = null
    this.options.band?.hide()
    const on = this.shownOn
    this.shownOn = null
    if (on !== null) await this.reader.call('Overlay.hideHighlight', undefined, on).catch(() => undefined)
  }

  /** Forget what is shown without a command (the session's pick domains are already off); the band goes too. */
  forget(): void {
    this.generation++
    this.current = null
    this.shownOn = null
    this.options.band?.hide()
  }

  /** The outline's line colour now (`#rrggbb`): the selected element's line and its bubble take it (`pickSelected.ts`). */
  lineColour(): string {
    return this.colours().line
  }

  /** Close the band's surface (the tab is closing). */
  dispose(): void {
    this.forget()
    this.options.band?.dispose()
  }

  private usableBand(): OutlineBand | null {
    const band = this.options.band
    return band !== undefined && band !== null && band.available ? band : null
  }

  private colours(): OutlineColours {
    const test = this.options.testColours?.() ?? null
    if (test !== null) return { line: hexOf(test.line), fill: argbOf(test.fill) }
    const highlight = this.options.forcedHighlight?.() ?? null
    return highlight === null ? OUTLINE_COLOURS : forcedOutline(highlight)
  }

  private async showOnBand(
    band: OutlineBand,
    node: PickNode,
    label: NonNullable<Awaited<ReturnType<typeof describeForLabel>>>,
    generation: number
  ): Promise<HighlightRecord | null> {
    // The engine's outline of an earlier fallback must not stay beside the band.
    if (this.shownOn !== null) this.hideOn(this.shownOn)
    this.shownOn = null
    const [box] = await Promise.all([label.border === null ? null : boxInView(this.reader, this.frames, node), this.options.refreshViewport?.()])
    if (generation !== this.generation) return null
    if (box === null) band.hide()
    else band.show(box, this.colours())
    this.current = { node, box, label: elementLabel({ ...label.name, width: label.width, height: label.height }) }
    return this.current
  }

  private hideOn(sessionKey: string): void {
    this.reader.call('Overlay.hideHighlight', undefined, sessionKey).catch(() => undefined)
  }
}
