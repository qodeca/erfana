// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The mouse router of one browser tab's page view (spec 025, 025-FR-047 to
 * 025-FR-049; ADR 0011 decision 16; solution design § 7).
 *
 * Runs on the page's `before-mouse-event`, before the page sees the event.
 * What a primary press means is decided by the shared reducer
 * (`pageClick` in `shared/browser/routingState.ts`); this module decides
 * whether the page receives the press:
 *
 * - **Browsing** (pick mode off, no menu or dialog): the press reaches the
 *   page unless the click guard drops it – a row above the page appeared or
 *   went in the last 500 ms while the pointer was over the page.
 * - **Select mode, menu, dialog**: no press, release or context-menu event
 *   reaches the page (pick blocking). The reducer turns the press into a
 *   confirm, a dropped click with its note, or the first-click rule: when
 *   keyboard focus came from outside the tab, the first click only gives the
 *   page focus. In Select mode a right press on what is selected – the
 *   element, the words or the "…" bubble – opens the Select menu for it (owner
 *   decision 2026-12-26). On macOS a Ctrl+click there is that right press: the
 *   engine reports a left press, and `macCtrlPress.ts` says whether Ctrl is
 *   held; it stays a left click anywhere else. A right press off what is
 *   selected and every middle press are only dropped, with the page's context
 *   menu.
 * - A dropped press gives the page focus itself (the press that would have
 *   done it never arrives), and the release of a dropped press is dropped.
 * - **Click or drag in Select mode** (#530 "Click and selection", plan T23):
 *   a left press that would confirm is held – kept from the page – until it
 *   is known. Released within {@link SELECT_DRAG_MIN_PX} of where it went
 *   down it is a click: the release is dropped too and the press point is
 *   checked against the page's selection – on it, the confirm is for the
 *   selection; off it, the selection is cleared and nothing opens; none, the
 *   usual confirm. Moved further, it is a drag: the press is replayed to the
 *   page once, at its own point and button, and the moves and the release go
 *   through, so the page selects text natively and no menu opens; the
 *   selection is read once the drag ends. A click never reaches the page, so
 *   it never follows a link.
 * - **A click only selects, the "…" bubble opens the menu** (owner decisions
 *   2026-12-16), where the tab can draw the bubble ({@link RouterSelected}):
 *   a click on the bubble opens the Select menu for what is selected
 *   (`openMenu`); any other click selects the element under it (`pageClick`
 *   with `select`) and clears selected words it is off; a click on the
 *   selected words changes nothing. Elsewhere (Wayland) a click confirms.
 * - **A click while that read runs** waits for it (and for one newer read),
 *   then is decided as it would have been at its release: at its own time,
 *   with its own click point handed to the pick, and dropped when the router
 *   was reset, the selection forgotten (Select mode off, a navigation) or the
 *   routing no longer takes a click as a confirm (a menu opened, focus left).
 *
 * The pointer's presence over the page (`mouseEnter`, `mouseMove`,
 * `mouseLeave`) feeds the click guard. Hit testing in pick mode joins in
 * commit 14.
 */
import type { BrowserKeyInput } from '../../../../shared/browser/browserKeys'
import { pressConfirms, type RoutingEffect, type RoutingEvent, type RoutingState } from '../../../../shared/browser/routingState'
import { SELECT_DRAG_MIN_PX } from '../../../../shared/comments/overlayCore/gesture'
import { logger } from '../../LoggingService'
import type { PreventableEvent } from './browserKeyRouter'
import { MacCtrlPress } from './macCtrlPress'

/** The fields of Electron's `MouseInputEvent` the router reads. */
export interface RoutedMouseInput {
  readonly type: string
  readonly button?: 'left' | 'middle' | 'right'
  /** The pointer in the page view (DIP); absent counts as 0. */
  readonly x?: number
  readonly y?: number
  /** The pointer on screen, as Electron reports it with the event. */
  readonly globalX?: number
  readonly globalY?: number
  /** The keys and buttons held, as Electron names them; Erfana's own engine leaves them out (`macCtrlPress.ts`). */
  readonly modifiers?: readonly string[]
}

/** A point in the page view (DIP). */
export interface RoutedPoint {
  readonly x: number
  readonly y: number
}

/** A click point as the pick records it: the page view point and the screen point of the press. */
export interface RoutedClickPoint extends RoutedPoint {
  readonly globalX?: number
  readonly globalY?: number
}

/**
 * The pick's click point (`pick/pickPointers.ts`). A click decided at its release leaves it to the pick's own
 * `before-mouse-event` listener; a click decided later arms it, as the selection is armed.
 */
export interface RouterClickPoint {
  /** The confirm dispatched next is at `at`. */
  arm(at: RoutedClickPoint): void
  /** Drop an armed click point whose confirm did not start. */
  takeClick(): unknown
  /** The left press being handled is the platform's right click (Ctrl+click on macOS): the pick takes it, and its release, as one. */
  pressIsRight(): void
}

/** The page's text selection, as the router asks it where a click lands (`pick/pickSelection.ts`). */
export interface RouterSelection {
  at(point: RoutedPoint): 'none' | 'on' | 'off'
  /** The confirm dispatched next is for the selection. */
  arm(): void
  /** Drop an armed selection whose confirm did not start. */
  takeArmed(): string | null
  clear(): void
  /** Read the selection again: a drag ended. */
  read(): Promise<void>
  /** The read still running, or null: a click is decided once it has landed, never against the read before it. */
  pending(): Promise<void> | null
  /** Bumped when the selection is forgotten (Select mode off, a navigation): a click waiting on a read is dropped. */
  readonly epoch: number
  /** Cancel the click the page would fire as a drag's release ends on the element its press went to. */
  guardClicks(): void
}

/** What Select mode has selected and its "…" bubble, as the router asks the pick (`pick/pickSelected.ts`). */
export interface RouterSelected {
  /** Whether a click only selects (the tab can draw the bubble); false: a click confirms at once. */
  readonly enabled: boolean
  /** What a press at `point` lands on: the bubble of the selected element, of the selected words, or nothing. */
  bubbleAt(point: RoutedClickPoint): 'none' | 'element' | 'words'
  /** Whether `point` is on the selected element. */
  onElement(point: RoutedClickPoint): boolean
}

export interface BrowserMouseRouterDeps {
  readonly state: () => RoutingState
  /** Run the routing reducer and return the effects it asked for. */
  readonly dispatch: (event: RoutingEvent) => readonly RoutingEffect[]
  readonly now: () => number
  readonly doubleClickMs: number
  /** macOS: a Ctrl+click on what is selected is a right-click. */
  readonly mac?: boolean
  /** Give the page keyboard focus. */
  readonly focusPage: () => void
  /** Send the held press to the page, as a real press at `at` with the left button (a drag began). */
  readonly replayPress?: (at: RoutedPoint) => void
  /** The page's selection while the pick pipeline is attached, else null. */
  readonly selection?: () => RouterSelection | null
  /** The pick's click point while the pick pipeline is attached, else null. */
  readonly clickPoint?: () => RouterClickPoint | null
  /** What is selected and its bubble while the pick pipeline is attached, else null. */
  readonly selected?: () => RouterSelected | null
  /**
   * A press on the page while a menu-layer menu is open (#530 slice 12 step 4): `true` when the layer
   * closed its menu for it, so the press is dropped.
   */
  readonly layerMenuPress?: () => boolean
}

/** A left press held in Select mode until it is a click or a drag. */
interface HeldPress {
  readonly at: RoutedPoint
  /** The press as the pick records it: for a click decided after its release, and for the bubble's press test. */
  readonly click: RoutedClickPoint
  dragging: boolean
}

/** A click waiting for the selection read: what its release knew, so it is decided as it would have been then. */
interface WaitingClick {
  readonly at: RoutedPoint
  readonly click: RoutedClickPoint
  readonly now: number
  readonly generation: number
  readonly epoch: number
}

const pointOf = (mouse: RoutedMouseInput): RoutedPoint => ({ x: mouse.x ?? 0, y: mouse.y ?? 0 })

const clickPointOf = (mouse: RoutedMouseInput): RoutedClickPoint => ({
  ...pointOf(mouse),
  ...(mouse.globalX === undefined ? {} : { globalX: mouse.globalX }),
  ...(mouse.globalY === undefined ? {} : { globalY: mouse.globalY })
})

/** Wait for the selection read running now and, when another started meanwhile, that one too; each is bounded by its own timeout. */
async function readsLanded(selection: RouterSelection, reading: Promise<void>): Promise<void> {
  await reading
  const newer = selection.pending()
  if (newer !== null && newer !== reading) await newer
}

export class BrowserMouseRouter {
  private pointerOver = false
  private readonly droppedPresses = new Set<string>()
  private held: HeldPress | null = null
  /** The replayed press of a drag is on its way back through this router: it goes to the page. */
  private replaying = false
  /** Bumped by {@link reset}: a click waiting on a selection read from before it is dropped. */
  private generation = 0
  private readonly ctrl: MacCtrlPress

  constructor(private readonly deps: BrowserMouseRouterDeps) {
    this.ctrl = new MacCtrlPress(deps.now)
  }

  /** Whether the pointer is over the page area now (for the click guard). */
  isPointerOverPage(): boolean {
    return this.pointerOver
  }

  /** The page's `before-mouse-event` listener. */
  handle(event: PreventableEvent, mouse: RoutedMouseInput): void {
    switch (mouse.type) {
      case 'mouseEnter':
      case 'mouseMove':
        this.pointerOver = true
        this.moved(mouse)
        return
      case 'mouseLeave':
        this.pointerOver = false
        return
      case 'mouseDown':
        this.press(event, mouse)
        return
      case 'mouseUp':
        this.release(event, mouse)
        return
      case 'contextMenu':
        if (this.blocksPage(this.deps.state())) event.preventDefault()
        return
      default:
    }
  }

  /** A key event of the page (`before-input-event`): Ctrl held for the next press. */
  key(input: BrowserKeyInput): void {
    this.ctrl.key(input)
  }

  /** Focus left the page: a release that comes later belongs to no press here. */
  reset(): void {
    this.ctrl.forget()
    this.generation++
    this.droppedPresses.clear()
    this.held = null
    this.replaying = false
  }

  /** Pick mode, an open menu or an open dialog: the page receives no press. */
  private blocksPage(s: RoutingState): boolean {
    return s.pick || s.surface !== 'none'
  }

  private press(event: PreventableEvent, mouse: RoutedMouseInput): void {
    const button = mouse.button ?? 'left'
    if (button === 'left' && this.replaying) {
      // The drag's own press, replayed: the page selects from here.
      this.replaying = false
      return
    }
    const withCtrl = this.ctrl.take(mouse.modifiers)
    const before = this.deps.state()
    // The second press of the double-click that confirmed the pick (025-FR-049) is ignored, as the reducer ignores
    // it: it must not reach the menu layer below and close the menu that click opened (#530 D14).
    if (before.surface === 'menu' && this.deps.now() < before.ignoreClicksUntil) return this.drop(event, button)
    // A menu drawn over the page in the menu layer closes, and the press that closed it reaches nothing.
    if (this.deps.layerMenuPress?.() === true) return this.drop(event, button)
    this.pointerOver = true
    if (button === 'left' && this.deps.mac === true && withCtrl && this.openSelectedMenu(mouse, before)) {
      this.deps.clickPoint?.()?.pressIsRight()
      return this.drop(event, button)
    }
    if (button === 'left' && pressConfirms(before, this.deps.now())) {
      event.preventDefault()
      this.held = { at: pointOf(mouse), click: clickPointOf(mouse), dragging: false }
      this.deps.focusPage()
      return
    }
    // Only a left press is a page click for the reducer. In Select mode a right press on what is selected opens its
    // menu; any other, and a middle one, does nothing.
    if (button !== 'left') {
      if (button === 'right') this.openSelectedMenu(mouse, before)
      if (this.blocksPage(before)) this.drop(event, button)
      return
    }
    const effects = this.deps.dispatch({ type: 'pageClick', now: this.deps.now(), doubleClickMs: this.deps.doubleClickMs })
    const guarded = effects.some((effect) => effect.type === 'dropClick')
    if (!guarded && !this.blocksPage(before)) return
    this.drop(event, button)
    this.deps.focusPage()
  }

  /**
   * A right press in Select mode on what is selected – the element, the words or the "…" bubble – opens the Select
   * menu for it. False: the press is on none of them, and nothing was done.
   */
  private openSelectedMenu(mouse: RoutedMouseInput, state: RoutingState): boolean {
    if (!state.pick || state.surface !== 'none') return false
    const selected = this.deps.selected?.() ?? null
    if (selected?.enabled !== true) return false
    const at = clickPointOf(mouse)
    const selection = this.deps.selection?.() ?? null
    const bubble = selected.bubbleAt(at)
    const onWords = bubble === 'words' || (bubble === 'none' && selection?.at(at) === 'on')
    if (bubble === 'none' && !onWords && !selected.onElement(at)) return false
    const click = { now: this.deps.now(), doubleClickMs: this.deps.doubleClickMs }
    // From outside the tab, the press gives the page focus first, as a left press does, and the menu still opens.
    if (state.focus === 'out') this.deps.dispatch({ type: 'pageClick', ...click })
    this.deps.focusPage()
    if (onWords) selection?.arm()
    const started = this.deps.dispatch({ type: 'openMenu', ...click }).some((effect) => effect.type === 'startCapture')
    if (onWords && !started) selection?.takeArmed()
    return true
  }

  private release(event: PreventableEvent, mouse: RoutedMouseInput): void {
    const button = mouse.button ?? 'left'
    const held = this.held
    if (button === 'left' && held !== null) {
      this.held = null
      if (held.dragging) {
        // The release reaches the page and ends its selecting; then main reads what it selected.
        this.replaying = false
        void this.deps.selection?.()?.read()
        return
      }
      event.preventDefault()
      this.clickAt(held)
      return
    }
    if (!this.droppedPresses.delete(button)) return
    event.preventDefault()
  }

  /** A held press that moved past the drag distance becomes a drag: the page gets its press. */
  private moved(mouse: RoutedMouseInput): void {
    const held = this.held
    if (held === null || held.dragging) return
    const at = pointOf(mouse)
    if (!(Math.hypot(at.x - held.at.x, at.y - held.at.y) >= SELECT_DRAG_MIN_PX)) return
    // Held in Select mode, which may have ended since (Esc, a navigation): no drag of Select mode's, no replayed press
    // and no click guard – the press is dropped. A row shift's click guard is no reason: it is about clicks.
    if (!pressConfirms({ ...this.deps.state(), clickGuardUntil: Number.NEGATIVE_INFINITY }, this.deps.now())) {
      this.held = null
      return
    }
    held.dragging = true
    if (this.deps.replayPress === undefined) return
    // Before the press reaches the page: its release goes through, and a click on a page control must not follow.
    this.deps.selection?.()?.guardClicks()
    this.replaying = true
    this.deps.replayPress(held.at)
  }

  /**
   * A held press released where it went down: a click, decided against the page's selection. While the read a drag
   * started is still running, the click waits for it (#530): decided against the read before it, a click on the
   * words just selected opened the menu for the element under them.
   */
  private clickAt(held: HeldPress): void {
    // Held while it was a confirm; by the release it may be none (Enter opened a menu, a capture started): a late
    // click would close that menu or clear the selection under the capture.
    if (!this.stillConfirms(this.deps.now())) return
    const selection = this.deps.selection?.() ?? null
    const reading = selection?.pending() ?? null
    if (selection === null || reading === null) return this.decideClick(held, selection, this.deps.now(), false)
    const waiting: WaitingClick = { at: held.at, click: held.click, now: this.deps.now(), generation: this.generation, epoch: selection.epoch }
    readsLanded(selection, reading)
      .then(() => this.decideWaiting(waiting, selection))
      .catch((error: unknown) => {
        logger.warn('Browser pick: a click after a selection read could not be decided', { error: error instanceof Error ? error.message : String(error) })
      })
  }

  /** The read a waiting click held for landed: decide it, unless what it was a click on has gone. */
  private decideWaiting(waiting: WaitingClick, selection: RouterSelection): void {
    if (waiting.generation !== this.generation || selection.epoch !== waiting.epoch || this.deps.selection?.() !== selection) return
    if (!this.stillConfirms(waiting.now)) return
    this.decideClick(waiting, selection, waiting.now, true)
  }

  /**
   * Whether a held click is still a confirm at `now`. When the click guard alone is in the way – the page moved while
   * the press was held – the reducer still hears the click, so it says "The page moved – click again" (025-FR-048);
   * any other change (a menu opened, a capture started, focus left, Select mode ended) drops it silently.
   */
  private stillConfirms(now: number): boolean {
    const s = this.deps.state()
    if (pressConfirms(s, now)) return true
    if (pressConfirms({ ...s, clickGuardUntil: Number.NEGATIVE_INFINITY }, now)) {
      this.deps.dispatch({ type: 'pageClick', now, doubleClickMs: this.deps.doubleClickMs })
    }
    return false
  }

  /**
   * Decide a click: on the "…" bubble it opens the menu for what is selected; else against the selection. `late`: the
   * click was decided after its release, so its click point is armed for the pick – the pick's own record of it lasted
   * one event (`pickPointers.ts`).
   */
  private decideClick(press: Pick<HeldPress, 'at' | 'click'>, selection: RouterSelection | null, now: number, late: boolean): void {
    const selected = this.deps.selected?.() ?? null
    const bubble = selected?.bubbleAt(press.click) ?? 'none'
    const selects = selected?.enabled === true
    const hit = bubble !== 'none' ? 'none' : (selection?.at(press.at) ?? 'none')
    if (selection !== null && hit === 'off') {
      selection.clear()
      if (!selects) return
    }
    // The selected words stay as they are: their bubble opens the menu.
    if (selects && hit === 'on') return
    const forWords = selection !== null && (bubble === 'words' || hit === 'on')
    if (forWords) selection.arm()
    const points = late ? (this.deps.clickPoint?.() ?? null) : null
    points?.arm(press.click)
    const { doubleClickMs } = this.deps
    const effects = this.deps.dispatch(bubble !== 'none' ? { type: 'openMenu', now, doubleClickMs } : { type: 'pageClick', now, doubleClickMs, ...(selects ? { select: true } : {}) })
    if (effects.some((effect) => effect.type === 'startCapture' || effect.type === 'select')) return
    if (forWords) selection.takeArmed()
    points?.takeClick()
  }

  private drop(event: PreventableEvent, button: string): void {
    event.preventDefault()
    this.droppedPresses.add(button)
  }
}
