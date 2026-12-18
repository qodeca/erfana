// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick mode's hover before a confirm (spec 025, 025-FR-026, 025-FR-027,
 * 025-FR-029; solution design § 4), moved out of `BrowserTabPick.ts`.
 *
 * - **Hover**: each move is hit-tested (`pickHitTest.ts`), one in flight and
 *   the latest kept; the engine outlines the element and its label goes out.
 *   Hover never moves the selection (`pickSelected.ts`).
 * - **While the page scrolls** (owner UAT 2026-12-16) nothing is outlined: a
 *   wheel ends the highlight at once – it would stay where the element was –
 *   and it comes back only when the pointer really moves. A move seen before
 *   the wheel has been still for {@link SCROLL_SETTLE_MS} is kept and
 *   hit-tested then: tested against a page still moving, its outline would
 *   be left behind too.
 * - **The arrows** (`pickWalk.ts`, owner decision 2026-12-17) move the
 *   selection – Up to the parent, Down to the first child, Left and Right to
 *   a sibling – and the outline goes with it: the element they reach becomes
 *   the hovered one here ({@link PickHover.refine}).
 * - **The keyboard start** (plan D29): with nothing hovered, the first arrow
 *   – or a key confirm (`seedThenConfirm`) – outlines the start target
 *   (`pickStartTarget.ts`) instead of asking for a mouse move. Outlines a key
 *   put there say so (`byKey`, plan D30), so the tab speaks them; pointer
 *   hover stays silent.
 */
import type { Clock, TimerHandle } from '../../../../shared/clock'
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { RoutingEvent } from '../../../../shared/browser/routingState'
import type { PickRefineMove } from '../../../../shared/browser/browserKeys'
import { sameNode, type PickNode, type PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'
import { centre, type Point, type PointerReport } from './pickGeometry'
import { SCROLL_SETTLE_MS, type PickHighlight } from './pickHighlight'
import type { PickHitTest } from './pickHitTest'
import type { StartTarget } from './pickStartTarget'
import type { PickBench } from './pickSupport'
import { PickWalk, type PickWalkDeps } from './pickWalk'

/** One arrow before a confirm: Up and Down change level, Left and Right move along it (#530 "Keys"). */
export type RefineMove = PickRefineMove

type Note = Extract<PickEvent, { kind: 'note' }>['note']
type Emit = (event: { kind: 'highlight'; label: string | null; byKey?: true } | { kind: 'note'; note: Note }) => void

export interface PickHoverDeps {
  readonly reader: PickReader
  readonly frames: PickFrames
  readonly highlight: PickHighlight
  readonly hitTest: PickHitTest
  readonly clock: Clock
  readonly bench?: PickBench
  /** The page view's top-left on the screen (DIP), or null while hidden. */
  readonly viewOrigin: () => Point | null
  /** View DIP per page CSS px before the pinch: the zoom times the fit scale (1 for a closed page). */
  readonly zoom: () => number
  /** Whether a hover may outline now: pick mode on and no capture held. */
  readonly canHover: () => boolean
  readonly routing: (event: RoutingEvent) => void
  readonly emit: Emit
  /** The keyboard start target (`pickStartTarget.ts`), or null; never rejects. */
  readonly startTarget: () => Promise<StartTarget | null>
  /** What Select mode has selected: the arrows move it (`pickWalk.ts`). */
  readonly selected: PickWalkDeps['selected']
  /** The page's selected words stop being selected. */
  readonly wordsOff: () => void
  /** More arrows are pressed behind the one moving now (`PickWalkQueue.more`). */
  readonly moreWalks?: () => boolean
}

/** The hovered element. */
interface Hovered {
  readonly node: PickNode
}

export class PickHover {
  private busy = false
  private queued: PointerReport | null = null
  private hovered: Hovered | null = null
  /**
   * Where the pointer last hit the element the highlight shows, in page view
   * px. Written only once that element's outline is the highlight record, so a
   * confirm by key never pairs one element with the point of the next one,
   * whose outline is still being drawn.
   */
  private viewPoint: Point | null = null
  /** The keyboard start target being found and outlined now, or null. */
  private seeding: Promise<boolean> | null = null
  /** The last pointer report hit-tested or parked. */
  private lastReport: PointerReport | null = null
  /** Set by a wheel: where the pointer was (null: nowhere known). Hover is off until it moves from there. */
  private parkedAt: PointerReport | null | undefined
  /** Runs while the wheel has not been still for {@link SCROLL_SETTLE_MS}. */
  private settle: TimerHandle | undefined
  /** A real move seen while the page scrolled, hit-tested once the wheel is still. */
  private waiting: PointerReport | null = null
  /** Bumped by every wheel: a hit test from before it outlines nothing. */
  private scrolls = 0

  private readonly walk: PickWalk

  constructor(private readonly deps: PickHoverDeps) {
    this.walk = new PickWalk({
      reader: deps.reader, frames: deps.frames, selected: deps.selected, wordsOff: deps.wordsOff, canHover: deps.canHover, more: deps.moreWalks,
      outlined: () => this.outlined(),
      hovering: () => this.hovered !== null,
      seed: () => this.seed(),
      outline: (node) => this.outlineByKey(node).catch(() => null),
      note: (note) => deps.emit({ kind: 'note', note })
    })
  }

  /** The outlined element and where the pointer last hit it (its box's centre for one a key outlined), or null. */
  outlined(): { node: PickNode; viewPoint: Point } | null {
    const record = this.deps.highlight.record
    return record === null ? null : { node: record.node, viewPoint: this.viewPoint ?? centre(record.box) }
  }

  /**
   * Hit-test `report` and outline what is under it; one at a time, the latest wins. Resolves when this move's
   * own hover has ended – at once for a move queued behind another.
   */
  move(report: PointerReport): Promise<void> {
    this.lastReport = report
    if (this.parkedAt !== undefined) {
      // Not a real move: the engine reports the pointer again where it already was as the page moves under it.
      if (this.parkedAt !== null && sameSpot(report, this.parkedAt)) return Promise.resolve()
      if (this.settle !== undefined) {
        this.waiting = report
        return Promise.resolve()
      }
      this.parkedAt = undefined
    }
    if (this.busy) {
      this.queued = report
      return Promise.resolve()
    }
    this.busy = true
    const startedAt = this.deps.clock.now()
    return this.once(report, startedAt).finally(() => {
      this.busy = false
      const next = this.queued
      this.queued = null
      if (next !== null && this.deps.canHover()) void this.move(next)
    })
  }

  /**
   * The hover where the pointer already is, as the last step of a start (F-02): `latest` is the newest pointer, or
   * null when there is none or a hover may not outline. A move that arrives meanwhile is not hovered by its
   * caller (the start is still running), so the replay goes on until the pointer it outlined is the latest one –
   * otherwise that move was lost and the outline stayed where the pointer was before it, until the next move
   * (seen in CI as a pick outlining `html` after one move onto `h1`).
   */
  async replayLatest(latest: () => PointerReport | null): Promise<void> {
    let replayed: PointerReport | null = null
    for (let next = latest(); next !== null && next !== replayed; next = latest()) {
      replayed = next
      await this.move(next)
    }
  }

  /** The element under `report`, or null. Never rejects. */
  async hit(report: PointerReport): Promise<{ node: PickNode; viewPoint: Point } | null> {
    return this.deps.hitTest.atPointer(report, this.deps.viewOrigin() ?? { x: 0, y: 0 }, this.deps.zoom() || 1).catch(() => null)
  }

  /** The element at `point` (page view DIP), or null. Never rejects. */
  async atViewDip(point: Point): Promise<{ node: PickNode; viewPoint: Point } | null> {
    return this.deps.hitTest.atViewDip(point, this.deps.zoom() || 1).catch(() => null)
  }

  /**
   * The wheel turned: the highlight ends at once, and hover stays off until the pointer really moves – hit-tested
   * once the wheel has been still for {@link SCROLL_SETTLE_MS}.
   */
  scrolled(): void {
    // Select mode off, or a menu open over a held capture: no hover to end, and the menu's outline is not hover's.
    if (!this.deps.canHover()) return
    this.scrolls++
    // A move already waiting was a real one: it stays, to be hit-tested once this scroll is over too.
    if (this.parkedAt === undefined) this.parkedAt = this.lastReport
    this.queued = null
    this.deps.clock.clearTimeout(this.settle)
    this.settle = this.deps.clock.setTimeout(() => {
      this.settle = undefined
      const next = this.waiting
      this.waiting = null
      if (next === null) return
      this.parkedAt = undefined
      if (this.deps.canHover()) void this.move(next)
    }, SCROLL_SETTLE_MS)
    if (this.hovered !== null || this.deps.highlight.record !== null) void this.end()
  }

  /** The highlight ends: nothing under the pointer, or its frame went (025-FR-029, `pickFrameGone.ts`). */
  async end(): Promise<void> {
    if (this.deps.highlight.record !== null) await this.deps.highlight.hide()
    this.forget()
    this.deps.routing({ type: 'hover', element: false })
    this.deps.emit({ kind: 'highlight', label: null })
  }

  /**
   * Outline the keyboard start target as the hovered element (plan D29).
   * Resolves whether one was outlined; the caller shows `moveTheMouse` when not.
   * A seed already running is joined, not raced: two outlines at once would
   * each cancel the other's (`PickHighlight.show` keeps only the newest), and
   * the cancelled one would answer "move the mouse" for a page that has a
   * start target – an Up and a Down pressed in quick succession.
   *
   * With an element already hovered – the pointer's hover landed first – that element stays and the seed answers
   * `true` without reading the start target, at the start or once it was read (delta review F-02). The routing
   * hears about that element again: a send's close that lands after the hover clears its flag (#530), and a key
   * confirm the routing answers with a seed would otherwise never capture. A hovered element whose outline a capture
   * hid (a send keeps Select mode on with nothing drawn) is outlined again first: a confirm takes the outlined
   * element, and with none it could not be read; one that went seeds the start target instead.
   */
  seed(): Promise<boolean> {
    if (this.hovered !== null && this.deps.highlight.record !== null) return Promise.resolve(this.stillHovered())
    if (this.seeding !== null) return this.seeding
    const run = this.seedOnce().finally(() => {
      if (this.seeding === run) this.seeding = null
    })
    this.seeding = run
    return run
  }

  private async seedOnce(): Promise<boolean> {
    const hidden = this.hovered
    if (hidden !== null && this.deps.canHover() && (await this.outline(hidden.node, this.viewPoint, true))) return true
    const target = await this.deps.startTarget()
    if (this.hovered !== null && this.deps.highlight.record !== null) return this.deps.canHover() && this.stillHovered()
    if (target === null || !this.deps.canHover()) return false
    return this.outline(target.node, target.viewPoint, true)
  }

  /**
   * Outline `node` again as the hovered element – the element of a menu
   * that closed with Select mode still on, so the next Enter confirms it
   * (QG-4b M5). Never rejects.
   */
  async outlineAgain(node: PickNode, viewPoint: Point): Promise<void> {
    if (this.deps.canHover()) await this.outline(node, viewPoint, false).catch(() => false)
  }

  /** An arrow on the live page: it moves the selection, and the outline with it (`pickWalk.ts`). Never rejects. */
  refine(move: RefineMove, started?: () => void): Promise<void> {
    return this.walk.step(move, started)
  }

  /** Outline `node` and make it the hovered element; `viewPoint` null takes its box's centre. */
  private async outline(node: PickNode, viewPoint: Point | null, byKey: boolean): Promise<boolean> {
    this.forget()
    const record = await this.deps.highlight.show(node)
    if (record === null || !this.deps.canHover()) return false
    this.viewPoint = viewPoint ?? centre(record.box)
    this.hovered = { node }
    this.deps.routing({ type: 'hover', element: true })
    this.deps.emit(byKey ? { kind: 'highlight', label: record.label, byKey: true } : { kind: 'highlight', label: record.label })
    return true
  }

  /**
   * Outline `node`, the element an arrow reached, as the hovered one: the element and its box's centre, or null
   * when it has no box. A pointer move that outlined another element while this one was drawn keeps the outline –
   * hover follows the pointer – and the arrow's element is still answered: the selection moves to it all the same.
   */
  private async outlineByKey(node: PickNode): Promise<{ node: PickNode; viewPoint: Point } | null> {
    this.forget()
    const record = await this.deps.highlight.show(node)
    if (record === null || !this.deps.canHover()) return null
    const target = { node, viewPoint: centre(record.box) }
    const moved = this.hovered
    if (moved !== null) {
      const again = await this.deps.highlight.show(moved.node)
      if (again !== null && this.hovered === moved) this.deps.emit({ kind: 'highlight', label: again.label })
      return target
    }
    this.viewPoint = target.viewPoint
    this.hovered = { node }
    this.deps.routing({ type: 'hover', element: true })
    this.deps.emit({ kind: 'highlight', label: record.label, byKey: true })
    return target
  }

  /** Tell the routing an element is hovered (it may have cleared its flag since): `true`. */
  private stillHovered(): true {
    this.deps.routing({ type: 'hover', element: true })
    return true
  }

  /** Forget the hovered element (pick mode off, a navigation). */
  forget(): void {
    this.hovered = null
  }

  /** Forget where the pointer last hit, too (pick mode off). */
  reset(): void {
    this.forget()
    this.viewPoint = null
    this.deps.clock.clearTimeout(this.settle)
    this.settle = undefined
    this.parkedAt = undefined
    this.waiting = null
  }

  private async once(report: PointerReport, startedAt: number): Promise<void> {
    const scrolls = this.scrolls
    const hit = await this.hit(report)
    // The page scrolled under the test: what it found is not under the pointer any more.
    if (!this.deps.canHover() || scrolls !== this.scrolls) return
    if (hit === null) return this.end()
    // Skipped only while it shows: after a capture hid it, the same element is outlined again.
    const hovered = this.hovered
    if (this.deps.highlight.record !== null && hovered !== null && sameNode(hovered.node, hit.node)) {
      this.viewPoint = hit.viewPoint
      return
    }
    this.forget()
    const record = await this.deps.highlight.show(hit.node)
    if (record === null) return
    this.viewPoint = hit.viewPoint
    if (!this.deps.canHover()) return
    this.hovered = { node: hit.node }
    this.deps.routing({ type: 'hover', element: true })
    this.deps.emit({ kind: 'highlight', label: record.label })
    this.deps.bench?.record('highlight', this.deps.clock.now() - startedAt)
  }
}

/** Whether two reports name one pointer position: in the view and on the screen. */
function sameSpot(a: PointerReport, b: PointerReport): boolean {
  return a.x === b.x && a.y === b.y && a.globalX === b.globalX && a.globalY === b.globalY
}
