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
 * - **The engine's persistent outline** (engine plan A6, `pickEngineOutline.ts`), where the own engine has the
 *   outline patch (fix 4): the `hover` outline, a line only, painted by Chromium with the node's own scroll – so
 *   nothing is drawn on the band. It is hidden around every capture ({@link PickHighlight.hideForCapture}).
 * - **Erfana's band** (`pickBand.ts`; issue #507), on an engine without it: a 2 DIP violet-active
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
import type { Clock } from '../../../../shared/clock'
import { elementLabel } from '../../../../shared/browser/elementLabel'
import { pickOutlineParams } from '../cdp/cdpPinned'
import type { BandState, OutlineBand } from './pickBand'
import type { Box } from './pickGeometry'
import { PickEngineOutline, type EngineOutlineBubble } from './pickEngineOutline'
import { argbOf, forcedOutline, hexOf, OUTLINE_COLOURS, type OutlineColours } from './pickOutlineColours'
import type { PickNode, PickReader } from './pickCdp'
import { boxInView, describeForLabel } from './pickElement'
import type { PickFrames } from './pickFrames'
import { pagePainted, type PaintContents } from './pickPainted'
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
  /**
   * The engine's own outlines (`pickEngineOutline.ts`, engine plan A6): where the engine has the outline patch,
   * the hover is drawn there – nothing on the band, nothing in the page. Absent or `missing`: the band, then
   * `Overlay.highlightQuad`, as before. Off unless asked for.
   */
  readonly engineOutline?: boolean
  /**
   * Whether the engine's outlines may be painted again (no capture taken and no capture held); absent: always.
   * {@link PickHighlight.show} and {@link PickHighlight.hide} lift a capture's hiding only then.
   */
  readonly revealable?: () => boolean
  /**
   * Whether the page stays on screen and live under a Select menu opened now, and the menu is drawn above it – in the
   * window's own document (the `<webview>` engine) or in its menu layer (a native view): the held element's line is
   * then the engine's too ({@link PickHighlight.showHeld}). Asked at each menu; absent: never.
   */
  readonly heldInPage?: () => boolean
  /** The "…" bubble to paint with the held element's line, so it stays visible under its menu (`pickHeldBubble.ts`); absent or null: none. */
  readonly heldBubble?: (node: PickNode) => Promise<EngineOutlineBubble | null>
  /** The page and the clock {@link PickHighlight.heldDrawn} waits for the page's paint with (`pickPainted.ts`); absent: no wait. */
  readonly paint?: { readonly contents: PaintContents; readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'> }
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
  /** The latest {@link showHeld}, until its line is on screen. */
  private holding: Promise<boolean> = Promise.resolve(false)
  /** The engine's own outlines (`pickEngineOutline.ts`), when asked for: the selected element's line uses them too. */
  readonly engine: PickEngineOutline | undefined

  constructor(
    private readonly reader: PickReader,
    private readonly frames: PickFrames,
    private readonly options: PickHighlightOptions = {}
  ) {
    this.engine = options.engineOutline === true ? new PickEngineOutline(reader) : undefined
  }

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
    const engine = this.engine
    if (engine !== undefined && (await engine.available())) return generation === this.generation ? this.showByEngine(engine, node, label, generation) : null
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
   * Draw the line again around a confirmed element while its Select menu is open (UAT U5): the capture hid it for
   * the screenshot. Line only, as the owner saw it.
   *
   * Where the page stays live under the menu ({@link PickHighlightOptions.heldInPage}) and the engine has its own
   * outlines, the engine draws it: it moves with the page when the user scrolls, and the menu, in the window's
   * document or its menu layer, paints over it. The band is a window above both, so there it would cross the menu and stay behind.
   *
   * Else the band draws it. The band's window sits above the menu layer, so the band cuts the
   * open menu out of its strips (`OutlineBandDeps.covered`, UAT U12) and never crosses it. The
   * record stays empty, so hover and the frame-gone watch do not act on it; {@link hide} (menu
   * close, pick end) or the next {@link show} takes it down. The band is Erfana's own surface, so a frozen page
   * (ADR 0008) does not block it; the box is read before the freeze. Engine fallback (Wayland): nothing redrawn.
   */
  async showHeld(node: PickNode): Promise<void> {
    this.holding = this.drawHeld(node)
    await this.holding
  }

  /**
   * Resolves once {@link showHeld} is done: a page paused before that would never paint the line. True: the page
   * draws it, and the bubble with it. Never rejects.
   */
  heldDrawn(): Promise<boolean> {
    return this.holding
  }

  private async drawHeld(node: PickNode): Promise<boolean> {
    const asked = this.generation
    const engine = this.options.heldInPage?.() === true ? this.engine : undefined
    const byEngine = engine !== undefined && (await engine.available())
    if (asked !== this.generation) return false
    if (byEngine) return this.holdByEngine(engine, node)
    await this.holdOnBand(node)
    return false
  }

  /** The held element's line and bubble painted by the page itself; resolves once they are on screen. */
  private async holdByEngine(engine: PickEngineOutline, node: PickNode): Promise<boolean> {
    const asked = this.generation
    const bubble = (await this.options.heldBubble?.(node)) ?? null
    if (asked !== this.generation) return false
    const drawn = engine.show('hover', node, this.colours().line, bubble)
    engine.reveal()
    const paint = this.options.paint
    if (!(await drawn)) return false
    if (paint !== undefined) await pagePainted(paint.contents, paint.clock)
    return true
  }

  /** The held element's line on Erfana's band; nothing where the band cannot be placed. */
  private async holdOnBand(node: PickNode): Promise<void> {
    const band = this.usableBand()
    if (band === null) return
    const generation = ++this.generation
    const box = await Promise.all([boxInView(this.reader, this.frames, node), this.options.refreshViewport?.()])
      .then(([read]) => read)
      .catch(() => null)
    if (generation !== this.generation || box === null) return
    band.show(box, { ...this.colours(), fill: null })
  }

  /** Hide the outline (at pick end, when the node went, after a menu). Never rejects. */
  async hide(): Promise<void> {
    this.revealEngine()
    this.engine?.clear('hover')
    await this.hideOutline()
  }

  /**
   * Before a capture's picture: hide the outline, and stop the engine painting its outlines – the selected one too –
   * until the capture and its menu are over (`pickEngineOutline.ts`). Never rejects.
   */
  async hideForCapture(): Promise<void> {
    this.engine?.clear('hover')
    await Promise.all([this.engine?.conceal(), this.hideOutline()])
  }

  /** Select mode ends: the engine's outlines go too, while pick mode still lets the commands through. Never rejects. */
  async end(): Promise<void> {
    await Promise.all([this.engine?.end(), this.hideOutline()])
  }

  private async hideOutline(): Promise<void> {
    this.generation++
    this.current = null
    this.options.band?.hide()
    const on = this.shownOn
    this.shownOn = null
    if (on !== null) await this.reader.call('Overlay.hideHighlight', undefined, on).catch(() => undefined)
  }

  /** Forget what is shown without a command (the session's pick domains are already off); the band goes too. */
  forget(): void {
    this.engine?.forget()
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

  /** The hover drawn by the engine: nothing on the band, the earlier `highlightQuad` taken down. */
  private async showByEngine(
    engine: PickEngineOutline,
    node: PickNode,
    label: NonNullable<Awaited<ReturnType<typeof describeForLabel>>>,
    generation: number
  ): Promise<HighlightRecord | null> {
    this.revealEngine()
    this.options.band?.hide()
    if (this.shownOn !== null) this.hideOn(this.shownOn)
    this.shownOn = null
    const drawn = label.border === null ? (engine.clear('hover'), true) : engine.show('hover', node, this.colours().line)
    const [box] = await Promise.all([boxInView(this.reader, this.frames, node), drawn])
    if (generation !== this.generation) return null
    this.current = { node, box, label: elementLabel({ ...label.name, width: label.width, height: label.height }) }
    return this.current
  }

  /** Lift a capture's hiding of the engine's outlines, unless a capture is still taken or held. */
  private revealEngine(): void {
    if (this.options.revealable?.() ?? true) this.engine?.reveal()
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
