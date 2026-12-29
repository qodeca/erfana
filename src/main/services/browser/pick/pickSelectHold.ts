// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Holding the page for the selected element (owner decision D9, 2026-12-17:
 * "Freeze the page on the click"), kept out of `BrowserTabPick.ts`.
 *
 * In Select mode a click – or a key – only selects; the Select menu opens
 * from the "…" bubble. On the way to the bubble the pointer leaves the
 * element, and a menu the page shows only on hover would close before the
 * capture is taken. So the selection **holds the page**:
 *
 * - **The pointer stays where the page last saw it.** While held, pointer
 *   moves are not delivered to the page ({@link PickSelectHold.holdsPointer},
 *   asked by the pick's `before-mouse-event` listener), so neither a CSS
 *   `:hover` rule nor a `mouseleave` listener learns that the pointer left.
 *   Main still hears every move: hover goes on outlining other elements, from
 *   CDP's DOM reads alone.
 * - **The page is frozen** with the existing freeze (`pickFreeze.ts`: the
 *   debugger pause on every frame, sound muted, the hang probe suspended), so
 *   a timer or an animation cannot change what was selected either. The
 *   page-call gate closes first and the freeze waits for page functions in
 *   flight, as a capture's freeze does (`pickFreezeGate.ts`): a pause pending
 *   on an idle page turns the next page function into one that never answers
 *   (ADR 0008 decision 3).
 * - **Only a page that drew the mark is frozen.** A paused page paints
 *   nothing new, so one frozen before it drew the selected line and the "…"
 *   bubble would be held without them. A page draws no frame while its view
 *   is out of the window – a toast or another surface covers it and its still
 *   picture shows – or while it is busy: the freeze then waits
 *   ({@link PickSelectHoldDeps.painted}), asked again every
 *   {@link HOLD_RETRY_MS}; the pointer is held meanwhile. The same while the
 *   element's place is not known – a read that failed: a frozen page is not
 *   read again, so its bubble would never come (issue #720). A freeze skipped
 *   because a page function is still running is tried again the same way,
 *   {@link HOLD_DRAIN_TRIES} times in all; then the pointer goes back to the
 *   running page.
 * - **A capture needs the page running** – its reads are page functions. The
 *   bubble's press (or Enter) therefore lets the page run again for the
 *   capture ({@link PickSelectHold.pause}) but keeps the pointer held, so the
 *   page still shows what it showed at the click; the capture then freezes it
 *   under the menu as before.
 * - **When the menu closes the page runs again and sees the pointer again**,
 *   as it always did (spec 025, ADR 0008: every close and every send resumes
 *   the page) – the capture's unfreeze ends this hold too
 *   ({@link PickSelectHold.forget}), also when a press on the page closed it
 *   ({@link PickSelectHold.letGo}). What is selected stays selected; the
 *   next select – a click on that element too – holds the page again.
 * - **The hold ends** ({@link PickSelectHold.release}) when nothing is
 *   selected any more (Esc, a navigation, the end of Select mode). It is
 *   **lifted** for the moment something else may be selected – a left press
 *   off the bubble ({@link PickSelectHold.lift}), an arrow
 *   ({@link PickSelectHold.walkStart}): each reads the live page. A new
 *   selection holds the page once it is drawn ({@link PickSelectHold.drawn});
 *   a press or an arrow that changed nothing puts the hold back
 *   ({@link PickSelectHold.restore}). The wheel, or a zoom step, on a frozen page lets it run
 *   (`pickMouse.ts`): it has to be drawn and read.
 *
 * Every step runs after the one before it, so a release asked while a hold is
 * still freezing resumes the page only once that freeze has answered.
 */
import type { Clock, TimerHandle } from '../../../../shared/clock'
import { logger } from '../../LoggingService'
import type { PageCallGate } from './pickCdp'
import { FREEZE_DRAIN_MS } from './pickFreezeGate'

export interface PickSelectHoldDeps {
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
  readonly gate: PageCallGate
  /**
   * Whether the selection may hold the page now: Select mode on, an element selected, and no capture being taken or
   * held – its menu or dialog freezes the page itself.
   */
  readonly wanted: () => boolean
  /**
   * Whether the selected element's place is known: a frozen page is not read again, so its bubble would never come.
   * Asked a few times, then the page gets the pointer back. Left out: always known.
   */
  readonly placed?: () => boolean
  /**
   * Whether the page has drawn the selected mark: a frame with it is on the screen (`PickPageMark.painted`). False
   * while the page draws no frame. Never rejects. Left out: nothing is waited for.
   */
  readonly painted?: () => Promise<boolean>
  /** Pause the page (the existing freeze). */
  readonly freeze: () => Promise<void>
  /** The freeze answered and this hold still stands: the page is held (device mode is told, #499). */
  readonly frozen?: () => void
  /** Resume the page. Never rejects. */
  readonly thaw: () => Promise<void>
}

/** How long until a hold whose mark the page has not drawn yet asks again. */
export const HOLD_RETRY_MS = 250

/**
 * How many times a hold whose freeze was skipped – a page function still running, or an element whose place is not
 * known – is tried again before the
 * pointer is given back: a page that cannot be frozen must not go on missing the pointer's moves.
 */
export const HOLD_DRAIN_TRIES = 3

export class PickSelectHold {
  private pointer = false
  /** This hold froze the page (a capture's own freeze is not this one's). */
  private frozen = false
  /** Bumped by every step: a hold overtaken by a later step freezes nothing. */
  private turn = 0
  private last: Promise<void> = Promise.resolve()
  /** The hold was lifted for a press or an arrow, and goes back when that changed nothing. */
  private lifted = false
  /** The hold was ended for a menu that closed in this very event: the press that closed it is about to be heard of. */
  private justEnded = false
  /** The left button is down, or was let go last, for a press that ended the hold: its release holds nothing. */
  private pressEnded = false
  /** Arrow moves in flight: the page is held again only after the last of them. */
  private walks = 0
  /** An arrow move in flight drew a new selection. */
  private walkDrew = false
  /** The hold asked again after {@link HOLD_RETRY_MS}, while that wait is pending. */
  private retry: TimerHandle | undefined
  /** Freezes of this hold skipped so far ({@link HOLD_DRAIN_TRIES}). */
  private drainMisses = 0

  constructor(private readonly deps: PickSelectHoldDeps) {}

  /** Pointer moves are kept from the page. */
  get holdsPointer(): boolean {
    return this.pointer
  }

  /** The page is frozen for the selection – or is about to be: no page function may go out. */
  get isOn(): boolean {
    return this.frozen
  }

  /** A new selection is drawn: hold the page for it – after the arrow moves in flight, when one drew it. */
  drawn(): void {
    if (this.walks > 0) this.walkDrew = true
    else void this.hold()
  }

  /** A press or an arrow may select something else: the page runs for it. {@link restore} puts the hold back. */
  lift(): Promise<void> {
    const was = this.pointer || this.lifted
    const released = this.release()
    this.lifted = was
    return released
  }

  /** The press or the arrow changed nothing: the page is held again, when it was. */
  restore(): Promise<void> {
    if (!this.lifted) return this.last
    return this.hold()
  }

  /** An arrow is about to move the selection: the walk reads the live page. */
  walkStart(): Promise<void> {
    this.walks++
    return this.lift()
  }

  /** An arrow move ended: after the last one in flight the page is held for what it selected, or as it was. */
  walkEnd(): void {
    if (--this.walks > 0) return
    const drew = this.walkDrew
    this.walkDrew = false
    void (drew ? this.hold() : this.restore())
  }

  /** The left button went down in the page. The router heard it first: it may have closed the menu with it. */
  pressed(): void {
    this.pressEnded = this.justEnded
  }

  /** The left button was let go: hold the page for what is selected, unless its press closed the menu. */
  letGo(): Promise<void> {
    return this.pressEnded ? this.last : this.hold()
  }

  /** Hold the page for what is selected, when it may be held. Never rejects. */
  hold(): Promise<void> {
    this.drainMisses = 0
    return this.tryHold()
  }

  private tryHold(): Promise<void> {
    this.cancelRetry()
    if (!this.deps.wanted()) return this.last
    this.lifted = false
    const turn = ++this.turn
    this.pointer = true
    return this.step(async () => {
      if (turn !== this.turn || this.frozen || !this.deps.wanted()) return
      if (this.deps.placed?.() === false) return this.drainMissed(turn, 'the place of the element is not known')
      // Asked before the gate closes: the page runs, and is read, until it has drawn the mark.
      if (this.deps.painted !== undefined && !(await this.deps.painted())) return this.holdLater(turn)
      if (turn !== this.turn || !this.deps.wanted()) return
      this.frozen = true
      this.deps.gate.close()
      if (!(await this.deps.gate.drained(FREEZE_DRAIN_MS, this.deps.clock))) {
        // The page's main thread is busy with a page function: a pause now could leave it without an answer.
        logger.info('Browser pick: select freeze skipped – a page call is still running', { pending: this.deps.gate.pending })
        this.reopen()
        return this.drainMissed(turn, 'the page stays busy')
      }
      if (turn !== this.turn || !this.deps.wanted()) return this.reopen()
      await this.deps.freeze()
      await this.frozenNow(turn)
    })
  }

  /**
   * The freeze answered. A later step that took over meanwhile – a {@link forget} (the page resumed by a navigation
   * or a capture's unfreeze) – leaves the page running: it is resumed again, as the resume may have gone out before
   * this pause, and device mode is not told it is frozen. A queued {@link pause} or {@link release} resumes it itself.
   */
  private async frozenNow(turn: number): Promise<void> {
    if (turn === this.turn) this.deps.frozen?.()
    else if (!this.frozen) await this.deps.thaw()
  }

  /** The freeze was skipped: try again, a few times; then the page gets the pointer back, as it runs. */
  private drainMissed(turn: number, reason: string): void {
    if (turn !== this.turn) return
    if (++this.drainMisses < HOLD_DRAIN_TRIES) return this.holdLater(turn)
    logger.info(`Browser pick: select hold given up – ${reason}`, { tries: this.drainMisses })
    this.pointer = false
  }

  /** Let the page run for a capture of what is selected; the pointer stays held. Never rejects. */
  pause(): Promise<void> {
    this.turn++
    this.cancelRetry()
    return this.step(() => this.resume())
  }

  /** Let the page go: it runs, and the pointer is its own again. Never rejects. */
  release(): Promise<void> {
    this.pointer = false
    this.lifted = false
    return this.pause()
  }

  /** The page was resumed by someone else (a capture's unfreeze, the end of Select mode): this hold is over. */
  forget(): void {
    this.pressEnded = true
    this.justEnded = true
    queueMicrotask(() => (this.justEnded = false))
    this.turn++
    this.cancelRetry()
    this.frozen = false
    this.pointer = false
    this.lifted = false
  }

  /** The page has not drawn the mark: it is not frozen yet. The hold of `turn` is asked again, unless a later step took over. */
  private holdLater(turn: number): void {
    if (turn !== this.turn) return
    this.cancelRetry()
    this.retry = this.deps.clock.setTimeout(() => {
      this.retry = undefined
      if (turn === this.turn) void this.tryHold()
    }, HOLD_RETRY_MS)
  }

  private cancelRetry(): void {
    this.deps.clock.clearTimeout(this.retry)
    this.retry = undefined
  }

  private async resume(): Promise<void> {
    if (!this.frozen) return
    await this.deps.thaw()
    this.reopen()
  }

  private reopen(): void {
    this.frozen = false
    this.deps.gate.open()
  }

  private step(work: () => Promise<void>): Promise<void> {
    this.last = this.last.then(work).catch((error: unknown) => {
      logger.warn('Browser pick: holding the page for the selection failed', { error: error instanceof Error ? error.message : String(error) })
    })
    return this.last
  }
}
