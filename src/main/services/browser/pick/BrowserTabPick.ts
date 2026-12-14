// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick mode of one browser tab, main side (spec 025, 025-FR-025 to 025-FR-029, 025-FR-053; solution design
 * § 4, § 6.1; ADR 0007, ADR 0008).
 *
 * The routing reducer (`input/BrowserTabInput.ts`) decides *when*: pick mode on and off, a confirm, a close. This
 * module does the engine work:
 *
 * - **On and off**: the engine side is `pickModeSwitch.ts`.
 * - **Hover** and **Up and Down before a confirm** (`pickHover.ts`): each move is hit-tested, the latest wins, and
 *   the element is outlined (`pickHighlight.ts`: Erfana's band, or the engine where it cannot be placed); its chain
 *   is read only for an Up or Down or once the pointer rests on it; a frame that goes ends the highlight
 *   (`pickFrameGone.ts`).
 * - **Confirm** ({@link BrowserTabPick.startCapture}, `capture/` modules): re-hit-test at the click, hide the
 *   highlight, take the screenshot (one retry when the first comes back empty), snapshot the chain, hold the capture
 *   and send the still image (`captured`); then read the facts and the hints and freeze the page – every confirm,
 *   behind the page-call gate (`pickFreezeGate.ts`, plan D10). A key confirm with nothing outlined first outlines the
 *   keyboard start target (`pickStartTarget.ts`, D29).
 * - **Menu**: close (`pickMenu.ts`), and the page navigating underneath. Up and Down move between the Select menu's
 *   items in the renderer: a held capture is never refined (plan D34). The capture reads themselves are
 *   `pickCaptureReads.ts`. A capture the routing cancelled while it was being taken (focus left the tab, Select mode
 *   ended) is dropped: it is never held and opens no menu.
 *
 * Every exit releases the capture (except after a navigation, when only an open dialog may still send it) and
 * unfreezes the page. Select mode stays on after a send, and a menu closed without sending outlines its element
 * again, so the next Enter confirms it (QG-4b M5). Nothing is flashed after a send (plan D24).
 */
import type { RoutingEffect, RoutingEvent } from '../../../../shared/browser/routingState'
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { ClosePickReason } from '../../../../shared/ipc/browser-tab-pick-schema'
import { logger } from '../../LoggingService'
import type { BrowserCapture } from '../capture/BrowserCapture'
import { downscaleBitmap } from '../capture/captureImage'
import { PickReader, type PickCdp, type PickNode } from './pickCdp'
import { CaptureFailure, PickCaptureReads } from './pickCaptureReads'
import { takeCapture } from './pickCaptureTake'
import { PickFrames } from './pickFrames'
import { watchFrameGone } from './pickFrameGone'
import { PickFreeze } from './pickFreeze'
import { centre, type Point, type PointerReport } from './pickGeometry'
import { PickHighlight, type HighlightRecord } from './pickHighlight'
import { PickHitTest } from './pickHitTest'
import { layoutBoxToView, PageViewportCache } from './pageGeometry'
import { PickHover } from './pickHover'
import { closeEvent, navigationKind } from './pickMenu'
import { freezeAfterReads } from './pickFreezeGate'
import { PickModeSwitch } from './pickModeSwitch'
import { findStartTarget } from './pickStartTarget'
import { pagePainted } from './pickPainted'
import type { BrowserTabPickDeps, Listener } from './browserTabPickDeps'

/** The still image's longest side; 4096² × 4 bytes is the event's 64 MiB cap. */
export const STILL_MAX_EDGE_PX = 4096

export type { BrowserTabPickDeps, PickContents, PickRouting } from './browserTabPickDeps'
export { CAPTURE_READS_DEADLINE_MS, FREEZE_DRAIN_MS } from './pickFreezeGate'

export class BrowserTabPick {
  readonly reader: PickReader
  readonly frames: PickFrames
  readonly highlight: PickHighlight
  /** The top document's scroll, pan and pinch, shared by the hit test, the outline and the capture (`pageGeometry.ts`). */
  readonly viewport: PageViewportCache
  private readonly hovering: PickHover
  private readonly freeze: PickFreeze
  private readonly reads: PickCaptureReads
  private readonly modeSwitch: PickModeSwitch
  private readonly offs: Array<() => void> = []
  private readonly listeners: Array<[string, Listener]> = []
  private active = false
  private lastPointer: PointerReport | null = null
  private clickPointer: PointerReport | null = null
  /** The element **Pick this element** hit, for the confirm the reducer queues next (025-FR-057). */
  private menuTarget: { node: PickNode; viewPoint: Point } | null = null
  private held: BrowserCapture | null = null
  /** Aborts when the held capture is released: the device-size image lets the view back in (#499). */
  private menuClosed: AbortController | null = null
  /** Taken by every confirm, bumped by every `discardCapture`: a capture whose turn is gone was cancelled. */
  private captureTurn = 0
  private navigating = false
  private disposed = false

  constructor(private readonly deps: BrowserTabPickDeps) {
    this.reader = new PickReader(deps.cdp)
    this.viewport = new PageViewportCache(this.reader, deps.clock)
    this.frames = new PickFrames(deps.cdp, this.reader, () => this.viewport.get())
    this.highlight = new PickHighlight(this.reader, this.frames, {
      testColours: () => deps.faults?.highlightColours() ?? null,
      band: deps.band, forcedHighlight: deps.forcedHighlight, clock: deps.clock,
      refreshViewport: () => this.viewport.get()
    })
    this.hovering = new PickHover({
      reader: this.reader,
      frames: this.frames,
      highlight: this.highlight,
      hitTest: new PickHitTest(this.reader, this.frames, 'click', this.viewport),
      clock: deps.clock,
      bench: deps.bench,
      viewOrigin: deps.viewOrigin,
      zoom: () => (deps.contents.isDestroyed() ? 1 : this.pageScale()),
      canHover: () => this.active && this.held === null,
      routing: (event) => this.routing(event),
      emit: (event) => this.emit(event),
      startTarget: () =>
        findStartTarget({ reader: this.reader, atViewDip: (point) => this.hovering.atViewDip(point), viewSize: () => deps.viewSize?.() ?? null, serialise: this.reads.serialise })
    })
    this.freeze = new PickFreeze(deps.cdp, this.reader, deps.contents, () => this.externalResume())
    this.modeSwitch = new PickModeSwitch(deps.cdp, this.reader, this.frames, deps.contents, deps.suspendTouch)
    this.reads = new PickCaptureReads({
      reader: this.reader,
      frames: this.frames,
      // The image is copied from the last frame drawn: the frame without the live outline must be drawn first.
      capturePage: async () => {
        await pagePainted(deps.contents, deps.clock)
        return deps.contents.capturePage()
      },
      // Closed gate: the page is about to freeze, or a call is stuck – the snapshot answers (plan D10).
      isFrozen: () => this.freeze.isFrozen || this.reader.gate.isClosed,
      projectRoot: deps.projectRoot,
      clock: deps.clock,
      faults: deps.faults,
      fetchFromPage: deps.fetchFromPage,
      isGitIgnored: deps.isGitIgnored
    })
    this.offs.push(
      deps.cdp.on('protocolEvent', (event) => {
        if (event.method === 'CSS.styleSheetAdded') this.reads.recordStyleSheet(event.params)
      }),
      deps.cdp.on('targetAttached', (target) => {
        if (this.active && target.type === 'iframe') this.modeSwitch.focusEmulation(target.sessionKey, true)
      }),
      deps.cdp.on('targetDetached', (target) => this.reader.forgetSession(target.sessionKey)),
      watchFrameGone(deps.cdp, this.frames, () => (this.active && this.held === null ? this.highlight.record : null), () => this.hovering.end()),
      deps.cdp.on('detached', () => this.routing({ type: 'endSilently' })),
      deps.watchPlacement?.(() => this.viewport.invalidate()) ?? (() => undefined)
    )
    this.listen('before-mouse-event', (_event: unknown, mouse: PointerReport & { type: string; button?: string }) => this.onMouse(mouse))
    this.listen('did-navigate', (_event: unknown, url?: string) => this.onNavigated(url))
    this.listen('did-frame-navigate', () => this.reader.reset())
  }

  /** Whether pick mode is on. */
  get isActive(): boolean {
    return this.active
  }

  /** The capture held now, or null. */
  get capture(): BrowserCapture | null {
    return this.held
  }

  get isFrozen(): boolean {
    return this.freeze.isFrozen
  }

  /** Every target the tab's CDP session holds (the test hook, T14). */
  attachedTargets(): ReturnType<PickCdp['attachedTargets']> {
    return this.deps.cdp.attachedTargets()
  }

  /** The tab's routing turned pick mode on or off. */
  setMode(on: boolean): void {
    if (on) void this.start()
    else void this.stop()
  }

  /** A routing effect this module performs (`BrowserTabInput`'s `onEffect`). */
  onEffect(effect: RoutingEffect): void {
    switch (effect.type) {
      case 'startCapture':
        // Deferred one microtask: the click's own `before-mouse-event` listener below records the point first.
        queueMicrotask(() => void this.startCapture())
        return
      case 'seedThenConfirm':
        void this.seedThenConfirm()
        return
      case 'discardCapture':
        this.captureTurn++
        // A navigation marked the capture already (`onNavigated`): an open dialog may still need it.
        if (!(this.navigating && this.held !== null)) this.release()
        return
      case 'unfreeze':
        void this.unfreeze()
        return
      default:
    }
  }

  /**
   * Up or Down (and their Alt aliases) in Select mode, before a confirm
   * (025-FR-027). With a capture held the menu or the dialog has the keys,
   * and a held capture is never refined (plan D34): nothing happens.
   */
  refine(move: 'parent' | 'child'): void {
    if (this.held !== null) return
    void (this.active ? this.modeSwitch.ready().then(() => this.hovering.refine(move)) : this.note('moveTheMouse'))
  }

  /**
   * **Pick this element** from the page's context menu at `at` (page view
   * px, zoom included): hit-test there, then let the routing pick at once
   * (`contextMenuPick`, 025-FR-057). Pick mode goes on first (the session refuses DOM while it is off); over
   * nothing it goes back off. The routing may refuse (a menu or dialog open).
   */
  async pickAt(at: Point): Promise<void> {
    if (this.disposed || !this.deps.cdp.attached || this.deps.contents.isDestroyed()) return
    const wasActive = this.active
    await this.start()
    const hit = await this.hovering.atViewDip(at)
    if (hit === null || this.disposed) return void (wasActive || (await this.stop()))
    this.menuTarget = { node: hit.node, viewPoint: hit.viewPoint }
    this.routing({ type: 'contextMenuPick' })
    // Only the confirm this dispatch queued (one microtask, `onEffect`) may use it.
    queueMicrotask(() => {
      this.menuTarget = null
    })
  }

  /**
   * A layout-viewport point (CSS px, as the capture records it) in page view DIP, where the renderer opens the menu:
   * at a zoom or a shrink-to-fit scale (Phone) the two differ (plan D12).
   */
  private async inViewDip(point: Point): Promise<Point> {
    const view = layoutBoxToView({ x: point.x, y: point.y, width: 0, height: 0 }, this.pageScale(), await this.viewport.get())
    return { x: view.x, y: view.y }
  }

  /** View DIP per page CSS px before the pinch: the page's zoom times the shrink-to-fit scale. */
  private pageScale(): number {
    const zoom = this.deps.contents.getZoomFactor()
    const scale = this.deps.viewPerCssPx?.() ?? zoom
    return scale > 0 ? scale : zoom
  }

  /**
   * Teardown stage `endPick` (ADR 0009 decision 14): pick mode ends without
   * sending, and the held capture goes – even one an open dialog kept across
   * a navigation – so a capture write still running deletes its files.
   */
  async end(): Promise<void> {
    if (this.disposed) return
    this.routing({ type: 'endSilently' })
    this.release()
    await this.unfreeze()
  }

  /** Remove every listener, release the capture, unfreeze. The tab is closing. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const off of this.offs.splice(0)) off()
    for (const [event, listener] of this.listeners.splice(0)) {
      if (!this.deps.contents.isDestroyed()) this.deps.contents.removeListener(event, listener)
    }
    this.held = null
    this.highlight.dispose()
    void this.thaw()
    this.freeze.dispose()
    this.frames.dispose()
  }

  // ── Pick mode on and off ───────────────────────────────────────────────

  private async start(): Promise<void> {
    if (this.active || this.disposed || !this.deps.cdp.attached) return this.modeSwitch.ready()
    this.active = true
    this.reads.clearStyleSheets()
    await this.modeSwitch.on(() => this.active, () => this.hovering.replayLatest(() => (this.active && this.held === null ? this.lastPointer : null))) // F-02: a seed waits for it
  }

  private async stop(): Promise<void> {
    if (!this.active) return
    this.active = false
    this.hovering.reset()
    this.reads.forgetSourceMaps()
    if (this.held !== null && this.held.afterNavigation === null) this.release()
    await this.unfreeze()
    // Touch returns as Select mode ends – after Esc, a navigation, or a frozen-pick cancel (#499).
    await this.deps.suspendTouch?.(false)
    this.deps.pickEnded?.()
    await this.highlight.hide()
    await this.modeSwitch.ready() // an on still running ends first, so it cannot undo the off (delta review F-03)
    // Back on meanwhile: the pick domains stay on for the new session.
    if (!this.active) await this.modeSwitch.off()
  }

  // ── Hover ───────────────────────────────────────────────────────────────

  private onMouse(mouse: PointerReport & { type: string; button?: string }): void {
    if (mouse.type === 'mouseLeave') return void (this.lastPointer = null) // nothing to replay at a start (delta review F-02)
    if (mouse.type === 'mouseMove' || mouse.type === 'mouseEnter') {
      this.lastPointer = mouse
      if (this.active && this.held === null && !this.modeSwitch.starting && this.deps.routing.state().surface === 'none') void this.hovering.move(mouse)
      return
    }
    if (mouse.type === 'mouseWheel') {
      this.viewport.invalidate()
      return this.highlight.scrolled()
    }
    // A right press confirms like a left one in Select mode (plan D11): both record the point.
    const button = mouse.button ?? 'left'
    if (mouse.type === 'mouseDown' && (button === 'left' || button === 'right')) {
      this.lastPointer = mouse
      this.clickPointer = mouse
      // Only the confirm the reducer queued in this same event may use it.
      queueMicrotask(() => {
        this.clickPointer = null
      })
    }
  }

  // ── Confirm and the held capture ──────────────────────────────────────

  /** A key confirm with nothing outlined: outline the keyboard start target, then confirm it (plan D29). */
  private async seedThenConfirm(): Promise<void> {
    await this.modeSwitch.ready()
    if (!this.active || this.held !== null) return
    const seeded = await this.hovering.seed()
    // Select mode may have ended, or another confirm taken a capture, while the seed ran (QG-8 F8).
    if (!this.active || this.held !== null) return
    if (seeded) this.routing({ type: 'enter', now: this.deps.clock.now() })
    else this.note('moveTheMouse')
  }

  /** Confirm the pick: the capture of 025-FR-053, the still image, then the facts, the hints and the freeze. */
  async startCapture(): Promise<void> {
    const turn = ++this.captureTurn
    const startedAt = this.deps.clock.now()
    const click = this.clickPointer
    const fromMenu = this.menuTarget
    this.clickPointer = null
    this.menuTarget = null
    this.emit({ kind: 'capturing' })
    try {
      await this.modeSwitch.ready()
      const target = fromMenu ?? (await this.confirmTarget(click))
      if (target === null) throw new CaptureFailure('The element under the pointer could not be read')
      const capture = await takeCapture(
        { deps: this.deps, reads: this.reads, reader: this.reader, frames: this.frames, viewport: this.viewport, highlight: this.highlight, pageScale: () => this.pageScale(), isFrozen: () => this.freeze.isFrozen },
        target
      )
      // A pointer confirm (a click, a right press, Select this element) opens the menu at its point; a key confirm at the outline (plan D12).
      const pointer = click !== null || fromMenu !== null
      const at = pointer ? { pickPoint: await this.inViewDip(capture.moment.pickPoint) } : {}
      // Still this very capture's turn, or a held capture would open a menu main does not track (025-AC-063).
      if (turn !== this.captureTurn || !this.deps.routing.state().capturing) return this.dropCancelled()
      this.held = capture
      const still = downscaleBitmap(capture.moment.image, STILL_MAX_EDGE_PX, STILL_MAX_EDGE_PX)
      this.emit({ kind: 'captured', captureId: capture.id, still: still.data, stillWidth: still.width, stillHeight: still.height, summary: capture.summary(), ...at })
      this.routing({ type: 'captureReady' })
      this.deps.bench?.record('confirmToMenu', this.deps.clock.now() - startedAt)
      // After the still image is sent: it covers the page area while the device-size image is taken.
      if (this.deps.deviceImage !== undefined) {
        this.menuClosed = new AbortController()
        capture.setDeviceImage(this.deps.deviceImage(this.menuClosed.signal))
      }
      void this.afterMenu(capture)
    } catch (error) {
      // A cancelled capture's failure is no one's: its `captureFailed` would end a newer confirm's capture.
      if (turn !== this.captureTurn) return this.dropCancelled()
      const reason = error instanceof CaptureFailure ? error.message : 'The capture could not be taken'
      logger.warn('Browser pick: capture failed', { error: error instanceof CaptureFailure ? 'capture' : String(error) })
      this.emit({ kind: 'captureFailed', reason })
      this.routing({ type: 'captureFailed' })
    }
  }

  /** A cancelled capture: nothing held, no menu; the renderer hears the pick ended unless a newer confirm settles it. */
  private dropCancelled(): void {
    if (!this.deps.routing.state().capturing) this.emit({ kind: 'ended', reason: 'user' })
  }

  /** The reads after the menu shows, then the freeze every confirm takes, behind the page-call gate (`pickFreezeGate.ts`). */
  private afterMenu(capture: BrowserCapture): Promise<void> {
    return freezeAfterReads(capture, {
      clock: this.deps.clock,
      gate: this.reader.gate,
      holds: () => this.held === capture && this.deps.routing.state().surface !== 'none',
      // The panel gets the element's text and confirmed source once read; the same element, so no "changed" mark.
      readsDone: () => (this.held === capture ? this.emit({ kind: 'refined', captureId: capture.id, summary: capture.summary() }) : undefined),
      freeze: async () => {
        await this.freeze.freeze()
        this.deps.deviceFrozen?.(true)
        if (this.held !== capture) return this.unfreeze()
        capture.frozen = true
        this.emit({ kind: 'frozen', captureId: capture.id })
        this.routing({ type: 'frozen' })
      }
    })
  }

  /** The node to capture: re-hit-tested at a click, else the highlighted (or refined) element. */
  private async confirmTarget(click: PointerReport | null): Promise<{ node: PickNode; viewPoint: Point } | null> {
    if (click !== null) return this.hovering.hit(click)
    const record: HighlightRecord | null = this.highlight.record
    if (record === null) return null
    const point = this.hovering.lastViewPoint ?? centre(record.box)
    return { node: record.node, viewPoint: point }
  }

  private onNavigated(url: string | undefined): void {
    this.reader.reset()
    this.viewport.reset()
    this.highlight.forget()
    this.hovering.forget()
    const state = this.deps.routing.state()
    if (!state.pick && this.held === null) return
    // A reload keeps the capture for an open dialog; another address marks it, so a send is refused (plan D32).
    // Either way pick mode's end must not release it.
    if (this.held !== null) this.held.afterNavigation = navigationKind(this.held.moment.url, url ?? this.deps.contents.getURL())
    this.navigating = true
    try {
      this.routing({ type: 'pageNavigated' })
    } finally {
      this.navigating = false
    }
    const navigation = this.held?.afterNavigation ?? null
    this.emit(navigation !== null ? { kind: 'ended', reason: 'pageChanged', navigation } : { kind: 'ended', reason: 'navigated' })
  }

  private externalResume(): void {
    const capture = this.held
    if (capture === null) return
    capture.frozen = false
    void this.thaw().then(() => {
      this.routing({ type: 'menuClose', reason: 'esc' })
      if (this.held === capture) this.release()
      this.emit({ kind: 'ended', reason: 'user' })
    })
  }

  private async unfreeze(): Promise<void> {
    const thawed = this.held
    if (thawed !== null) thawed.frozen = false
    await this.thaw()
    // The page runs again: page functions may go out (plan D10) – unless a
    // newer capture took hold meanwhile, whose own gate this is (QG-8 F3).
    if (this.held === null || this.held === thawed) this.reader.gate.open()
  }

  /** Resume the page, then tell the device mode (its queued scale goes out, #499). */
  private async thaw(): Promise<void> {
    await this.freeze.unfreeze()
    this.deps.deviceFrozen?.(false)
  }

  /** Release the held capture (and its handles); a device-size image still being taken lets the view back in. */
  release(): void {
    this.menuClosed?.abort()
    this.menuClosed = null
    this.held = null
    // A skipped freeze kept the gate closed; a frozen page opens it only once resumed (`unfreeze`).
    if (!this.freeze.isFrozen) this.reader.gate.open()
  }

  /** Close the menu or dialog without sending, or after a send (`closePick`). */
  close(id: string, reason: ClosePickReason): boolean {
    const held = this.held
    if (held === null || held.id !== id) return false
    const event = closeEvent(reason, this.deps.routing.state().surface)
    const again = reason === 'sent' || held.afterNavigation !== null ? null : held.entry.node // read before the release (QG-4b M5)
    if (reason === 'sent') this.hovering.forget() // a send outlines nothing (the routing clears `highlighted`): the next Enter seeds (plan D29)
    this.routing(event)
    // A capture the reducer no longer tracks (after a navigation, or a `sent`) is released here.
    if (this.held?.id === id && (reason === 'sent' || held.afterNavigation !== null || this.deps.routing.state().surface === 'none')) {
      this.release()
      void this.unfreeze()
    }
    if (again !== null && this.held === null) void this.outlineAgain(again, held.moment.pickPoint)
    return true
  }

  /** Outline the closed menu's element on the live page once it runs again, while Select mode is still on. */
  private async outlineAgain(node: PickNode, viewPoint: Point): Promise<void> {
    await this.unfreeze()
    const state = this.deps.routing.state()
    if (this.active && state.pick && state.surface === 'none') await this.hovering.outlineAgain(node, viewPoint)
  }

  private routing(event: RoutingEvent): void {
    if (!this.disposed) this.deps.routing.dispatch(event)
  }

  private note(note: Extract<PickEvent, { kind: 'note' }>['note']): void {
    this.emit({ kind: 'note', note })
  }

  private emit(event: DistributiveOmit<PickEvent, 'tabId'>): void {
    if (!this.disposed) this.deps.events.pick({ tabId: this.deps.tabId, ...event } as PickEvent)
  }

  private listen<A extends unknown[]>(event: string, typed: (...args: A) => void): void {
    const listener = typed as unknown as Listener
    this.deps.contents.on(event, listener)
    this.listeners.push([event, listener])
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
