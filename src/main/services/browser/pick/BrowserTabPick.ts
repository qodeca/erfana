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
 * - **Hover** (`pickHover.ts`): each move is hit-tested, the latest wins, and the element is outlined
 *   (`pickHighlight.ts`); a frame that goes ends the highlight (`pickFrameGone.ts`).
 * - **Select** (`pickSelected.ts`, owner decisions 2026-12-16): a click, or Enter on the outlined element, only
 *   selects – the element keeps its line and gets the "…" bubble; dragged words (`pickSelection.ts`) get the bubble
 *   after their end. **The arrows** move that selection (`pickWalk.ts`, owner decision 2026-12-17): Up to the
 *   parent, Down to the first child, Left and Right to a sibling. Without a surface for the bubble (Wayland) a click
 *   confirms at once.
 * - **Confirm** ({@link BrowserTabPick.startCapture}, `capture/` modules) – the bubble, Enter on the selected
 *   element, Shift+F10, the Menu key: hide the highlight, take the screenshot, snapshot the chain, hold the capture
 *   and send the still image (`captured`); then read the facts and the hints and freeze the page, behind the
 *   page-call gate (`pickFreezeGate.ts`, plan D10). A key with nothing outlined first outlines the keyboard start
 *   target (`pickStartTarget.ts`, D29).
 * - **Menu**: close (`pickMenu.ts`), and the page navigating underneath; a held capture is never refined (plan D34).
 *   A capture the routing cancelled while it was being taken is dropped: it is never held and opens no menu.
 *
 * Every exit releases the capture (except after a navigation, when only an open dialog may still send it) and
 * unfreezes the page. Select mode stays on after a send, and a menu closed without sending outlines its element
 * again (QG-4b M5); what is selected stays selected until another click, Esc, a navigation or the mode's end.
 */
import type { RoutingEffect, RoutingEvent } from '../../../../shared/browser/routingState'
import type { PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import type { ClosePickReason } from '../../../../shared/ipc/browser-tab-pick-schema'
import { logger } from '../../LoggingService'
import type { BrowserCapture } from '../capture/BrowserCapture'
import { downscaleBitmap } from '../capture/captureImage'
import { PickReader, type PickCdp, type PickNode } from './pickCdp'
import { CaptureFailure, type PickCaptureReads } from './pickCaptureReads'
import { captureReads, menuPoint, takeCapture, type CaptureTakeContext } from './pickCaptureTake'
import { PickFrames } from './pickFrames'
import { watchFrameGone } from './pickFrameGone'
import { PickFreeze } from './pickFreeze'
import type { Box, Point, PointerReport } from './pickGeometry'
import { PickHighlight } from './pickHighlight'
import { PickHitTest } from './pickHitTest'
import { drawnScale, layoutBoxToView, PageViewportCache, viewPerCss } from './pageGeometry'
import { PickHover, type RefineMove } from './pickHover'
import { PickWalkQueue } from './pickWalk'
import { PickSelection } from './pickSelection'
import { PickSelected, type SelectedTarget } from './pickSelected'
import { selectedMarks, type SelectedMarks } from './pickSelectedMarks'
import { PickPointers } from './pickPointers'
import { heldBubble } from './pickHeldBubble'
import { keepSelected, reportSelected } from './pickKeep'
import { listenPickMouse, rightClickPoint } from './pickMouse'
import { PickSelectHold } from './pickSelectHold'
import { closeEvent, navigationKind } from './pickMenu'
import { freezeAfterReads } from './pickFreezeGate'
import { PickModeSwitch } from './pickModeSwitch'
import { findStartTarget } from './pickStartTarget'
import type { BrowserTabPickDeps, DistributiveOmit, Listener } from './browserTabPickDeps'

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
  /** The page's text selection in Select mode (#530); the mouse router asks it where a click lands. */
  readonly selection: PickSelection
  /** What Select mode has selected, and its "…" bubble; the routers ask it what a press or a confirm key does. */
  readonly selected: PickSelected
  private readonly hovering: PickHover
  readonly freeze: PickFreeze
  /** The selected element holds the page: frozen, the pointer where the page last saw it (D9, `pickSelectHold.ts`). */
  readonly hold: PickSelectHold
  private readonly reads: PickCaptureReads
  private readonly modeSwitch: PickModeSwitch
  private readonly offs: Array<() => void> = []
  private readonly listeners: Array<[string, Listener]> = []
  private active = false
  readonly pointers = new PickPointers()
  /** The element **Select this element** hit, for the confirm the reducer queues next (025-FR-057). */
  private menuTarget: SelectedTarget | null = null
  private held: BrowserCapture | null = null
  /** Aborts when the held capture is released: the device-size image lets the view back in (#499). */
  private menuClosed: AbortController | null = null
  /** Taken by every confirm, bumped by every `discardCapture`: a capture whose turn is gone was cancelled. */
  private captureTurn = 0
  private navigating = false
  private disposed = false
  private readonly walks = new PickWalkQueue()
  private readonly marks: SelectedMarks
  /** The arrow moves pressed so far while one still runs, else null: a confirm key waits for them (`BrowserTabInput`). */
  readonly walking = (): Promise<void> | null => this.walks.pending()

  constructor(private readonly deps: BrowserTabPickDeps) {
    this.reader = new PickReader(deps.cdp)
    this.viewport = new PageViewportCache(this.reader, deps.clock)
    this.frames = new PickFrames(deps.cdp, this.reader, () => this.viewport.get())
    const toView = (box: Box): Box => layoutBoxToView(box, this.pageScale(), this.viewport.latest())
    this.highlight = new PickHighlight(this.reader, this.frames, {
      testColours: () => deps.faults?.highlightColours() ?? null,
      band: deps.band, forcedHighlight: deps.forcedHighlight, engineOutline: true, heldInPage: deps.heldInPage, paint: deps,
      heldBubble: (node) => heldBubble({ reader: this.reader, frames: this.frames, bubble: () => deps.band?.bubble ?? null, refreshViewport: () => this.viewport.get(), toView, body: () => this.highlight.lineColour() }, node),
      refreshViewport: () => this.viewport.get(), revealable: () => this.held === null && !deps.routing.state().capturing
    })
    this.hovering = new PickHover({
      reader: this.reader, frames: this.frames, highlight: this.highlight,
      hitTest: new PickHitTest(this.reader, this.frames, 'click', this.viewport),
      clock: deps.clock, bench: deps.bench, viewOrigin: deps.viewOrigin,
      zoom: () => (deps.contents.isDestroyed() ? 1 : this.pageScale()),
      canHover: () => this.active && this.held === null, moreWalks: () => this.walks.more(),
      routing: (event) => this.routing(event), emit: (event) => this.emit(event),
      selected: () => this.selected, wordsOff: () => (this.selection.text !== null ? this.selection.clear() : undefined),
      startTarget: () =>
        // `stillWanted`: Select mode ending stops the search between points.
        findStartTarget({ reader: this.reader, atViewDip: (point) => this.hovering.atViewDip(point), viewSize: () => deps.viewSize?.() ?? null, serialise: this.reads.serialise, stillWanted: () => this.active })
    })
    this.freeze = new PickFreeze(deps.cdp, this.reader, deps.contents, () => this.externalResume())
    this.modeSwitch = new PickModeSwitch(deps.cdp, this.reader, this.frames, deps.contents, deps.suspendTouch)
    // Closed gate: the page is about to freeze, or a call is stuck – the snapshot answers (plan D10).
    this.reads = captureReads(deps, this.reader, this.frames, () => this.freeze.isFrozen || this.reader.gate.isClosed)
    this.selection = new PickSelection({ contents: deps.contents, active: () => this.active, toView, changed: () => this.selected.words(this.selection.lastLine(deps.viewSize?.() ?? null)) })
    const marks = (this.marks = selectedMarks(deps.contents, (call) => this.reader.gate.track(call), deps.band, this.highlight.engine, () => this.selected.target, { reader: this.reader, frames: this.frames, clock: deps.clock, toView }))
    this.selected = new PickSelected({
      reader: this.reader, frames: this.frames, band: marks.band, clock: deps.clock, toView, viewOrigin: deps.viewOrigin, selection: this.selection,
      refreshViewport: () => this.viewport.get(), line: () => this.highlight.lineColour(), live: () => this.active && this.held === null && !deps.routing.state().capturing && !this.hold.isOn,
      outlined: () => this.outlined(), hitAt: (point) => this.hovering.atViewDip(point), pageMark: marks.pageMark, scale: () => viewPerCss(this.pageScale(), this.viewport.latest()),
      drawn: () => { reportSelected(this.selected); this.hold.drawn() }, released: () => void this.hold.release()
    })
    const holds = (): boolean => { const s = deps.routing.state(); return this.active && this.held === null && s.pick && s.surface === 'none' && !s.capturing && this.selected.target !== null } // prettier-ignore
    this.hold = new PickSelectHold({ clock: deps.clock, gate: this.reader.gate, wanted: holds, placed: () => this.selected.target?.box != null, painted: () => marks.painted(), freeze: () => this.freeze.freeze(), frozen: () => deps.deviceFrozen?.(true), thaw: () => this.thaw() })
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
    const hovers = (): boolean => this.active && this.held === null && !this.modeSwitch.starting && deps.routing.state().surface === 'none'
    this.offs.push(listenPickMouse((event, listener) => this.listen(event, listener), () => this.active && this.held === null, { pointers: this.pointers, selected: this.selected, selection: this.selection, hovering: this.hovering, viewport: this.viewport, hold: this.hold, hovers }, deps.watchZoom))
    // A navigation starts under a page held for its selection (D9): it must run to leave.
    this.listen('did-start-navigation', (details: { isMainFrame?: boolean; isSameDocument?: boolean }) => void (details.isMainFrame === true && details.isSameDocument !== true && this.hold.release()))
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
    return this.freeze.isPaused
  }

  /** Every target the tab's CDP session holds (the test hook, T14). */
  attachedTargets = (): ReturnType<PickCdp['attachedTargets']> => this.deps.cdp.attachedTargets()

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
        queueMicrotask(() => void this.startCapture(effect.forSelected === true))
        return
      case 'select':
        queueMicrotask(() => void this.select())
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

  /** An arrow in Select mode before a confirm (025-FR-027, `pickWalk.ts`). With a capture held the menu or the dialog has the keys (plan D34): nothing happens. */
  refine(move: RefineMove): void {
    if (this.held !== null) return
    // D9: the walk reads the live page; the page is held again once the moved selection is drawn – or at once at an end of the tree.
    if (!this.active) return void this.note('moveTheMouse')
    const walked = (): void => this.hold.walkEnd()
    this.walks.add((started) => this.modeSwitch.ready().then(() => this.hold.walkStart()).then(() => this.hovering.refine(move, started)).then(walked, walked))
  }

  /**
   * **Select this element** from the page's context menu at `at` (page view
   * px, zoom included): hit-test there, then let the routing pick at once (`contextMenuPick`, 025-FR-057):
   * the element is selected and its menu opens. Pick mode goes on first (the session refuses DOM while it is off); over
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
    // Refused (a menu or dialog open): pick mode went on only for this pick, so it ends – its click guard with it.
    if (!wasActive && !this.deps.routing.state().pick) await this.stop()
  }

  /** View DIP per page CSS px before the pinch: the page's zoom times the shrink-to-fit scale. */
  private pageScale(): number {
    return drawnScale(this.deps)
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
    this.selected.clear()
    void this.hold.release()
    this.highlight.dispose()
    void this.thaw()
    this.freeze.dispose()
    this.frames.dispose()
  }

  // ── Pick mode on and off ───────────────────────────────────────────────

  private async start(): Promise<void> {
    if (this.active || this.disposed || !this.deps.cdp.attached) return this.modeSwitch.ready()
    this.active = true
    this.selection.guardClicks() // until `stop` forgets the selection: no click that ends a drag reaches the page (#530)
    this.reads.clearStyleSheets()
    await this.modeSwitch.on(() => this.active, () => this.hovering.replayLatest(() => (this.active && this.held === null ? this.pointers.last : null))) // F-02: a seed waits for it
  }

  private async stop(): Promise<void> {
    if (!this.active) return
    this.active = false
    this.hovering.reset()
    this.selection.forget()
    this.selected.clear()
    void this.hold.release()
    this.reads.forgetSourceMaps()
    if (this.held !== null && this.held.afterNavigation === null) this.release()
    await this.unfreeze()
    // Touch returns as Select mode ends – after Esc, a navigation, or a frozen-pick cancel (#499).
    await this.deps.suspendTouch?.(false)
    this.deps.pickEnded?.()
    await this.highlight.end()
    await this.modeSwitch.ready() // an on still running ends first, so it cannot undo the off (delta review F-03)
    // Back on meanwhile: the pick domains stay on for the new session.
    if (!this.active) await this.modeSwitch.off()
  }

  // ── Confirm and the held capture ──────────────────────────────────────

  /** A key confirm with nothing outlined: outline the keyboard start target, then confirm it (plan D29). */
  private async seedThenConfirm(): Promise<void> {
    await this.modeSwitch.ready()
    if (!this.active || this.held !== null) return
    const seeded = await this.hovering.seed()
    if (!this.active || this.held !== null) return // ended, or another confirm took a capture, while the seed ran (QG-8 F8)
    if (!seeded) return this.note('moveTheMouse')
    // Only while the routing sees the element: an `enter` it answers with another seed would loop without end (#530).
    if (this.deps.routing.state().highlighted) this.routing({ type: 'enter', now: this.deps.clock.now(), ...(this.selected.enabled ? { select: true } : {}) })
  }

  /** A click, or Enter on the outlined element, selects it: its line stays and the "…" bubble shows; no capture. */
  private async select(): Promise<void> {
    const click = this.pointers.takeClick()
    await this.modeSwitch.ready()
    await this.hold.lift() // D9: selecting reads the live page; a new selection holds it again once drawn
    const target = await this.confirmTarget(click)
    if (!this.active || this.held !== null) return
    // A key with the outline gone meanwhile: outline the keyboard start target, as a key confirm with none does.
    if (target === null) return click === null ? this.seedThenConfirm() : void this.hold.restore()
    await keepSelected(this.selection, this.selected, target)
  }

  /** Confirm the pick: the capture of 025-FR-053, the still image, then the facts, the hints and the freeze. `forSelected`: for what is selected. */
  async startCapture(forSelected = false): Promise<void> {
    const turn = ++this.captureTurn
    const startedAt = this.deps.clock.now()
    const click = this.pointers.takeClick()
    const fromMenu = this.menuTarget
    const selected = this.selection.takeArmed()
    this.menuTarget = null
    this.emit({ kind: 'capturing' })
    try {
      await this.modeSwitch.ready()
      await this.hold.pause() // D9: the capture's reads need the page running; the pointer stays held, so it shows what it showed
      const target = await (fromMenu !== null ? keepSelected(this.selection, this.selected, fromMenu) : forSelected ? this.selected.captureTarget(click !== null, selected !== null) : this.confirmTarget(click))
      if (target === null) throw new CaptureFailure('The element under the pointer could not be read')
      const ctx: CaptureTakeContext = { deps: this.deps, reads: this.reads, reader: this.reader, frames: this.frames, viewport: this.viewport, highlight: this.highlight, mark: this.selected, pageScale: () => this.pageScale(), isFrozen: () => this.freeze.isFrozen }
      const capture = await takeCapture(ctx, target, selected)
      // The menu opens at the bubble; without one a pointer confirm opens it at its point, a key confirm at the outline (plan D12).
      const at = await menuPoint(ctx, capture, forSelected ? (rightClickPoint(click, this.deps.viewOrigin()) ?? this.selected.anchor()) : null, click !== null || fromMenu !== null)
      // Still this very capture's turn, or a held capture would open a menu main does not track (025-AC-063).
      if (turn !== this.captureTurn || !this.deps.routing.state().capturing) return this.dropCancelled()
      this.held = capture
      // The page draws the bubble under the menu from here on; until it does, the band's stays.
      void this.highlight.heldDrawn().then((inPage) => void (inPage && this.held === capture && this.marks.menu(true)))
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
      gate: this.reader.gate, drawn: () => this.highlight.heldDrawn(),
      holds: () => this.held === capture && this.deps.routing.state().surface !== 'none',
      readsDone: () => (this.held === capture ? this.emit({ kind: 'refined', captureId: capture.id, summary: capture.summary() }) : undefined), // the same element: no "changed" mark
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
  private async confirmTarget(click: PointerReport | null): Promise<SelectedTarget | null> {
    return click !== null ? this.hovering.hit(click) : this.outlined()
  }

  /** The highlighted (or refined) element and where the pointer last hit it, or null. */
  private outlined(): SelectedTarget | null {
    return this.hovering.outlined()
  }

  private onNavigated(url: string | undefined): void {
    this.reader.reset()
    this.viewport.reset()
    this.highlight.forget()
    this.hovering.forget()
    this.selection.forget()
    this.selected.clear()
    const state = this.deps.routing.state()
    if (!state.pick && this.held === null) return
    // A reload keeps the capture for an open dialog; another address marks it, so a send is refused (plan D32). Pick mode's end must not release it either way.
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
    this.hold.forget() // the page runs again whoever froze it, and sees the pointer again
    await this.thaw()
    // The page runs again: page functions may go out (plan D10) – unless a newer capture took hold meanwhile, whose own gate this is (QG-8 F3).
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
    this.marks.menu(false)
    // A skipped freeze kept the gate closed; a frozen page opens it only once resumed (`unfreeze`).
    if (!this.freeze.isFrozen) this.reader.gate.open()
  }

  /** Close the menu or dialog without sending, or after a send (`closePick`). */
  close(id: string, reason: ClosePickReason): boolean {
    const held = this.held
    if (held === null || held.id !== id) return false
    const event = closeEvent(reason, this.deps.routing.state().surface, this.deps.clock.now())
    const again = reason === 'sent' || held.afterNavigation !== null ? null : held.entry.node // read before the release (QG-4b M5)
    this.routing(event)
    // A capture the reducer no longer tracks (after a navigation, or a `sent`) is released here.
    if (this.held?.id === id && (reason === 'sent' || held.afterNavigation !== null || this.deps.routing.state().surface === 'none')) {
      this.release()
      void this.unfreeze()
    }
    void (again !== null && this.held === null ? this.outlineAgain(again, held.moment.pickPoint) : this.highlight.hide()) // U5: menu's outline goes
    return true
  }

  /** Outline the closed menu's element on the live page once it runs again, while Select mode is still on. */
  private async outlineAgain(node: PickNode, viewPoint: Point): Promise<void> {
    await this.unfreeze()
    const state = this.deps.routing.state()
    this.selected.scrolled() // the page may have scrolled under the menu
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
