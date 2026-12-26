// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The "…" bubble of a selected element while the page moves under it, on an engine that draws the outlines
 * (`pickEngineOutline.ts`).
 *
 * The band is a window: it can move only after main has read where the element went, so on a scroll it is always at
 * least one read behind – further the faster the page goes. The engine's own badge is painted with the element's
 * line, in the same frame as the page. So:
 *
 * - **The first move hands the bubble to the engine**, at the very place beside the element the band had it. The
 *   band's goes once the page has painted the engine's.
 * - **{@link MOVING_SETTLE_MS} after the last move the band has it back**, and the engine's goes.
 * - **The band keeps working out the place** meanwhile: a press on the bubble is tested against it. Where that is no
 *   longer the same place beside the element – another corner, because this one leaves the view, or a bubble that
 *   stays in view inside a tall element – the band draws it, and the next move may hand it over again.
 *
 * Selected words have no element for the engine to draw on: their bubble stays on the band. So does any bubble the
 * engine refuses.
 */
import type { Clock, TimerHandle } from '../../../../shared/clock'
import { ACTION_BUBBLE_SIZE_PX } from '../../../../shared/comments/overlayCore/actionBubble'
import type { BandMark, OutlineBand } from './pickBand'
import { sameNode, type PickNode } from './pickCdp'
import type { EngineOutlineBubble, PickEngineOutline } from './pickEngineOutline'
import { boundsOf, type Box, type Point } from './pickGeometry'
import { sameBox, sameSize } from './pickSelectedDeps'

/** How long the element must rest before the band draws its bubble again: longer than the gap between two wheel notches. */
export const MOVING_SETTLE_MS = 200

/** The band rounds the bubble to whole DIP and the element's box is not rounded: how far apart one place may read. */
const SAME_PLACE_PX = 1

export interface MovingBubbleDeps {
  readonly band: Pick<OutlineBand, 'bubble' | 'mark'>
  readonly engine: Pick<PickEngineOutline, 'show'>
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
  /** The element's boxes, line by line (`pickElement.ts`); empty when it has none. Never rejects. */
  readonly boxes: (node: PickNode) => Promise<readonly Box[]>
  /** A layout-viewport box (CSS px) in page view DIP. */
  readonly toView: (box: Box) => Box
  /** Whether the page has painted what was just given to the engine. Never rejects. */
  readonly painted: () => Promise<boolean>
}

/** One drawing of the selected element: its mark, and where the band put the bubble from the element's corner (DIP). */
interface Drawn {
  readonly node: PickNode
  readonly mark: BandMark
  readonly place: Point | null
}

const samePlace = (a: Point | null, b: Point | null): boolean =>
  a !== null && b !== null && Math.abs(a.x - b.x) <= SAME_PLACE_PX && Math.abs(a.y - b.y) <= SAME_PLACE_PX

export class MovingBubble {
  private last: Drawn | null = null
  /** The badge the engine was given, and the place it stands for; null while the band has the bubble alone. */
  private badge: { readonly at: EngineOutlineBubble; readonly place: Point } | null = null
  /** The page painted {@link badge}: the band draws no bubble. */
  private inPage = false
  /** A hand-over is out. */
  private asking = false
  /** The element whose badge the engine refused: not asked again. */
  private refused: PickNode | null = null
  /** Bumped by every {@link stop}: a hand-over from before it changes nothing. */
  private turn = 0
  private timer: TimerHandle | undefined

  constructor(private readonly deps: MovingBubbleDeps) {}

  /** Draw `mark` for the selected element `node`: the engine its line, and the bubble whoever has it now. */
  draw(mark: BandMark, node: PickNode): void {
    const last = this.last
    const moved = last !== null && sameNode(last.node, node) && sameSize(last.mark.anchor, mark.anchor) && !sameBox(last.mark.anchor, mark.anchor)
    if (!moved || last.mark.bubble?.body !== mark.bubble?.body) this.stop()
    this.onBand(mark)
    const place = this.place(mark)
    if (this.badge !== null && !samePlace(place, this.badge.place)) {
      this.stop()
      this.onBand(mark)
    }
    this.last = { node, mark, place }
    void this.onEngine(this.last)
    if (!moved) return
    this.rest()
    if (this.badge === null && !this.asking && samePlace(place, last.place) && (this.refused === null || !sameNode(this.refused, node))) void this.handOver()
  }

  /**
   * The engine's badge goes, and the band has the bubble from the next drawing on: nothing is selected, it does not
   * move, or a menu opens – which has a badge of its own (`pickHeldBubble.ts`).
   */
  stop(): void {
    if (this.badge !== null && this.last !== null) void this.deps.engine.show('selected', this.last.node, this.last.mark.line, null)
    this.turn++
    this.asking = false
    this.inPage = false
    this.badge = null
    this.last = null
    this.deps.clock.clearTimeout(this.timer)
    this.timer = undefined
  }

  private onBand(mark: BandMark): void {
    this.deps.band.mark({ ...mark, outline: null, bubble: this.inPage ? null : mark.bubble })
  }

  private onEngine({ node, mark }: Drawn): Promise<boolean> {
    return this.deps.engine.show('selected', node, mark.line, this.badge?.at ?? null)
  }

  /** Where the band puts the bubble of `mark`, from the element's corner; null while it has no room for one. */
  private place(mark: BandMark): Point | null {
    const bubble = this.deps.band.bubble
    if (bubble === null) return null
    const element = this.deps.toView(mark.anchor)
    return { x: bubble.x - element.x, y: bubble.y - element.y }
  }

  /** Give the bubble to the engine, where the band has it. */
  private async handOver(): Promise<void> {
    const turn = this.turn
    this.asking = true
    const badge = await this.badgeNow()
    if (turn !== this.turn || this.last === null) return
    if (badge === null) return void (this.asking = false)
    this.badge = badge
    const taken = await this.onEngine(this.last)
    const painted = taken && (await this.deps.painted())
    if (turn !== this.turn) return
    this.asking = false
    if (!taken) this.refused = this.last.node
    this.inPage = painted
    if (painted) return this.onBand(this.last.mark)
    // Not on the screen: the band goes on drawing it, and no badge may turn up beside that later.
    this.badge = null
    void this.onEngine(this.last)
  }

  /** The band's bubble as the engine places one: from the corner of the element's first box, not of the box around all its lines. */
  private async badgeNow(): Promise<{ at: EngineOutlineBubble; place: Point } | null> {
    if (this.last === null) return null
    const { node, mark, place } = this.last
    const boxes = await this.deps.boxes(node)
    const around = boundsOf(boxes)
    if (around === null || place === null || mark.bubble === null) return null
    const [element, first] = [this.deps.toView(around), this.deps.toView(boxes[0])]
    const at = { offsetX: place.x + element.x - first.x, offsetY: place.y + element.y - first.y, size: ACTION_BUBBLE_SIZE_PX, body: mark.bubble.body, ink: mark.bubble.ink }
    return { at, place }
  }

  /** The element moved: the band has its bubble back once it rests. */
  private rest(): void {
    this.deps.clock.clearTimeout(this.timer)
    this.timer = this.deps.clock.setTimeout(() => {
      const last = this.last
      if (last === null) return
      this.stop()
      this.draw(last.mark, last.node)
    }, MOVING_SETTLE_MS)
  }
}
