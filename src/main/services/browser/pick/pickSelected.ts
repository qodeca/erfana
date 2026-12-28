// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What Select mode has selected in a browser tab, and its "…" bubble (owner
 * decisions 2026-12-16), kept out of `BrowserTabPick.ts`.
 *
 * - **A click only selects.** The clicked element keeps its violet line and gets the bubble outside one of its corners
 *   (`pickBubble.ts`); no capture is taken and no menu opens. Hover goes on outlining others. The selection lasts until
 *   another element is clicked, Esc, a navigation or the end of Select mode; a click on the selected one changes nothing.
 * - **Selected words** (a drag, `pickSelection.ts`) take the element's place: the bubble sits after their last line.
 * - **The Select menu opens** on a press on the bubble ({@link PickSelected.bubbleAt}), a right press on what is
 *   selected ({@link PickSelected.onElement}), Enter on it, Shift+F10 or the Menu key ({@link PickSelected.keyConfirm}):
 *   the capture is taken ({@link PickSelected.captureTarget}), the menu sits at the bubble ({@link PickSelected.anchor}).
 * - **It moves with the page** (owner UAT 2026-12-16): the line and the bubble
 *   are drawn inside the page (`pickPageMark.ts`), where the compositor
 *   scrolls them with the content – drawn on the band they trailed every
 *   scroll and jumped. Main only reads where they are, for the press test and
 *   the menu's anchor: every {@link FOLLOW_MS} while idle, and every
 *   {@link TRACK_MS} from a wheel or a press until {@link STILL_READS} reads in
 *   a row find them still (or {@link MAX_TRACK_READS} reads have run).
 * - **On the band instead** (`pickBand.ts`) where the page cannot draw it – an
 *   element in a frame or a closed shadow root, a script that does not answer
 *   – following the same reads, as before; and while a capture is taken and
 *   its menu is open ({@link PickSelected.conceal}): the mark must not be in
 *   the picture, and a paused page draws nothing.
 * - **It waits on the band once the page runs again** (owner decision
 *   2026-12-18, "delay the mark"): a node put back into the document makes the
 *   engine work out the hover again, at a point that can be stale – a page's
 *   hover menu then closed under a cancelled pick. The mark goes back into the
 *   page with the next pointer move, press or wheel there, which brings the
 *   engine a real point – the wheel's own event, so it scrolls with the page.
 *
 * Where the outline's surface cannot be placed (Wayland) there is no bubble,
 * so {@link PickSelected.enabled} is false and a click confirms at once, as
 * before.
 */
import type { TimerHandle } from '../../../../shared/clock'
import { OUTLINE_COLOUR } from '../capture/accentColour'
import { onBox } from './pickBubble'
import { sameNode, type PickNode } from './pickCdp'
import { boxInView } from './pickElement'
import { centre, pointInView, type Box, type Point, type PointerReport } from './pickGeometry'
import { BUBBLE_INK, hexOf } from './pickOutlineColours'
import { pagePath, type PageMarkLook } from './pickPageMark'
import { PAGE_RETRY_READS, sameBox, sameSize, type PickSelectedDeps, type SelectedElement, type SelectedTarget } from './pickSelectedDeps'
import { SelectedLines } from './pickSelectedLines'

export type { PickSelectedDeps, SelectedTarget } from './pickSelectedDeps'

/** How often the selected element's box is read again while the page runs. */
export const FOLLOW_MS = 500

/** How often the selected element's box is read while it moves (about one frame at 60 Hz). */
export const TRACK_MS = 16

/** Reads in a row that find the box where it was before tracking stops. */
export const STILL_READS = 8

/** The most reads one run of tracking takes (an element that never stops moving falls back to {@link FOLLOW_MS}). */
export const MAX_TRACK_READS = 240

/** How often a mark taken out of the page for a capture asks whether the page is live again. */
export const REVEAL_MS = 50

/** The gap between the bubble and the menu it opens, DIP. */
const MENU_GAP_PX = 2

export class PickSelected {
  private element: SelectedElement | null = null
  /** The selected words' last line (layout viewport, CSS px), or null. */
  private line: Box | null = null
  /** The pointer is over the bubble. */
  private hovered = false
  /** The box is read every {@link TRACK_MS} (the page scrolls), not every {@link FOLLOW_MS}. */
  private tracking = false
  /** Reads in a row, while tracking, that found the box still. */
  private still = 0
  /** Reads taken in this run of tracking. */
  private trackReads = 0
  /** Bumped by every change of what is selected: an older read is dropped. */
  private turn = 0
  /** The selection was just made: its first read draws it even when the box is the one already known. */
  private fresh = false
  private follow: TimerHandle | undefined
  /** The mark is drawn in the page (`pickPageMark.ts`), not on the band. */
  private paged = false
  /** Where the page drew the bubble (layout viewport, CSS px), while {@link paged}. */
  private pageBubble: Box | null = null
  /** The in-page mark is out of the page for a capture; the band draws it until the page is live again. */
  private concealed = false
  /** Marks on their way into the page ({@link toPage}): a capture started meanwhile takes that mark out too. */
  private showing = 0
  /** A follow tick found the page not live: a mark the band took meanwhile goes into the page once it is. */
  private away = false
  /** Idle follow ticks since the band took the mark. */
  private onBand = 0
  /** The band keeps the mark until the pointer moves or the page scrolls ({@link wake}); the page is asked nothing meanwhile. */
  private waiting = false
  /** Bumped by every {@link conceal}: a {@link reveal} overtaken by a newer capture's conceal changes nothing. */
  private hides = 0
  /** A {@link reveal} is out: a follow tick or a wake meanwhile starts no second one, and a capture's {@link conceal} overtakes it. */
  private revealing = false
  /** The selected element's boxes, line by line. */
  private readonly lines = new SelectedLines()

  constructor(private readonly deps: PickSelectedDeps) {}

  /** Whether a click only selects: the bubble can be drawn. False: a click confirms at once (no surface, Wayland). */
  get enabled(): boolean {
    const band = this.deps.band
    return band !== undefined && band !== null && band.available
  }

  /** The selected element, or null (nothing, or words). */
  get target(): SelectedElement | null {
    return this.element
  }

  /** Select `node`; the element already selected stays as it is. Resolves once its line and bubble are drawn. */
  async select(node: PickNode, viewPoint: Point): Promise<void> {
    if (!this.enabled) return
    if (this.element === null || !sameNode(this.element.node, node)) {
      this.turn++
      this.element = { node, viewPoint, box: null }
      // The mark of what was selected stays on the page until this element's replaces it, or the band draws it.
      this.paged = false
    }
    this.line = null
    this.fresh = true
    await this.read()
    // A select holds the page once its mark is drawn – a click on the element already selected too (D9).
    if (this.element !== null) this.deps.drawn?.()
  }

  /** The page's selected words changed: `lastLine` is their last line (layout viewport, CSS px), or null for none. */
  words(lastLine: Box | null): void {
    if (lastLine === null) {
      // Asked first: with no words there is nothing to draw, and `enabled` would open the surface for nothing.
      if (this.line === null) return
      this.line = null
      this.turn++
      this.stopFollow()
      this.dropPage()
      return this.draw()
    }
    if (!this.enabled) return
    const turn = ++this.turn
    if (this.element !== null) this.deps.released?.()
    this.element = null
    this.stopFollow()
    this.line = lastLine
    // Already in the page: the mark goes to the words as they are now, and the band never shows where they were read.
    if (!this.paged || this.concealed) this.draw()
    void this.placeWords(turn)
  }

  /** Draw the selected words' bubble in the page; on the band where it cannot be. */
  private async placeWords(turn: number): Promise<void> {
    // The line was read just now; the pan and pinch it is mapped with may be older.
    await this.deps.refreshViewport().catch(() => undefined)
    if (turn !== this.turn) return
    if (await this.toPage(turn, null, null)) {
      // The page may still be scrolling under the words: read at frame pace until the bubble is still.
      this.fresh = false
      this.tracking = true
      this.still = 0
      this.trackReads = 0
      return this.schedule(TRACK_MS)
    }
    if (turn !== this.turn) return
    this.dropPage()
    this.draw()
  }

  /** Forget what is selected (Select mode off, a navigation); whether anything was. */
  clear(): boolean {
    const had = this.element !== null || this.line !== null
    this.turn++
    this.element = null
    this.line = null
    this.hovered = false
    this.stopFollow()
    this.dropPage()
    this.deps.band?.mark(null)
    if (had) this.deps.released?.()
    return had
  }

  /** Esc: take the selection away – selected words on the page too. Whether there was one (else Esc ends Select mode). */
  dismiss(): boolean {
    if (this.line !== null) this.deps.selection.clear()
    return this.clear()
  }

  /**
   * The wheel turned, or a press went down: read where the mark is at frame pace until it is still, so the press test and the band's
   * drawing are never far behind. Selected words on the band are read again by the caller (`PickSelection.read`), through {@link words}.
   */
  scrolled(): void {
    this.wake()
    if (this.element === null && !this.paged) return
    this.still = 0
    this.trackReads = 0
    if (this.tracking) return
    this.tracking = true
    // A read in flight schedules the next at the tracking pace itself; an idle wait is cut short.
    if (this.follow !== undefined) this.schedule(TRACK_MS)
  }

  /** What a press at `report` lands on: the bubble of the selected element, of the selected words, or nothing. */
  bubbleAt(report: PointerReport): 'none' | 'element' | 'words' {
    const bubble = this.bubble()
    if (bubble === null || !onBox(pointInView(report, this.deps.viewOrigin()), bubble)) return 'none'
    return this.element !== null ? 'element' : 'words'
  }

  /** Whether `report` is on the selected element – on one of its lines – as last read (selected words: `PickSelection.at`). */
  onElement(report: PointerReport): boolean {
    const box = this.element?.box ?? null
    return box !== null && this.lines.at(pointInView(report, this.deps.viewOrigin()), box, this.deps.toView)
  }

  /** The pointer moved to `report`, or left the page (null): the bubble shows its hover colour. Whether it is on the bubble. */
  pointer(report: PointerReport | null): boolean {
    if (report !== null) this.wake()
    const over = report !== null && this.bubbleAt(report) !== 'none'
    if (over !== this.hovered) {
      this.hovered = over
      this.draw()
    }
    return over
  }

  /** Where the Select menu opens: just below the bubble, at its left edge (page view DIP); null while no bubble shows. */
  anchor(): Point | null {
    const bubble = this.bubble()
    return bubble === null ? null : { x: Math.max(0, bubble.x), y: Math.max(0, bubble.y + bubble.height + MENU_GAP_PX) }
  }

  /**
   * What a confirm key does now: `select` the outlined element (Enter on one not yet selected – with nothing
   * outlined the routing seeds the keyboard start target first), or `open` the menu (Enter on the selected element,
   * or with nothing else outlined; Shift+F10 and the Menu key always). An open for selected words arms them, as a
   * press on their bubble does. Null: no bubble here, the key confirms as before.
   */
  keyConfirm(menuKey: boolean): 'select' | 'open' | null {
    if (!this.enabled) return null
    const outlined = this.deps.outlined()
    if (this.line !== null && (menuKey || outlined === null)) {
      this.deps.selection.arm()
      return 'open'
    }
    if (outlined === null) return this.element !== null ? 'open' : 'select'
    const onSelected = this.element !== null && sameNode(this.element.node, outlined.node)
    return menuKey || onSelected ? 'open' : 'select'
  }

  /**
   * The element the menu opens for. `words`: the one under the selected words' last line. `byPointer` (the bubble):
   * the selected element. A key: the outlined element, which becomes the selected one – else the selected element.
   */
  async captureTarget(byPointer: boolean, words: boolean): Promise<SelectedTarget | null> {
    if (words) return this.line === null ? null : this.deps.hitAt(centre(this.deps.toView(this.line)))
    const outlined = this.deps.outlined()
    if (byPointer || outlined === null) return this.element ?? outlined
    if (this.element === null || !sameNode(this.element.node, outlined.node)) await this.select(outlined.node, outlined.viewPoint)
    return this.element ?? outlined
  }

  /** Before a capture's picture: the in-page mark leaves the page and the band draws it – under the menu too – until the page is live again ({@link reveal}). Never rejects. */
  async conceal(): Promise<void> {
    const mark = this.deps.pageMark
    if (mark === undefined || (!this.paged && this.showing === 0) || (this.concealed && !this.revealing)) return
    const turn = this.turn
    this.hides++
    this.concealed = true
    this.waiting = true
    this.stopFollow()
    const read = await mark.conceal(true)
    if (turn !== this.turn) return
    // No answer (a busy page): the band draws it where it was last read.
    if (read !== null && read.box !== null) this.place(read.box)
    this.draw()
    this.schedule(REVEAL_MS)
  }

  /** Where the "…" bubble is drawn now, in page view DIP – what a press is tested against – or null while none shows. */
  private bubble(): Box | null {
    if (this.paged && !this.concealed) return this.pageBubble === null ? null : this.deps.toView(this.pageBubble)
    return this.deps.band?.bubble ?? null
  }

  /** Read where what is selected is and draw it; then keep following it – at frame pace while it moves. */
  private async read(): Promise<void> {
    const element = this.element
    if (element === null && !this.paged) return
    const turn = this.turn
    this.cancelFollow()
    const moved = element === null || (this.paged && !this.waiting) ? await this.readPage(turn) : await this.readBand(element, turn)
    if (moved === null || turn !== this.turn) return
    this.pace(moved && !this.fresh)
    this.fresh = false
    if (this.element !== null || this.paged) this.schedule(this.tracking ? TRACK_MS : FOLLOW_MS)
  }

  /** Read the element's box from the engine. A fresh selection goes into the page; else the band draws it. Null: a newer read owns the drawing. */
  private async readBand(element: SelectedElement, turn: number): Promise<boolean | null> {
    const box = await Promise.all([boxInView(this.deps.reader, this.deps.frames, element.node), this.fresh ? this.lines.read(this.deps, element.node) : null, this.deps.refreshViewport()])
      .then(([read]) => read)
      .catch(() => null)
    if (turn !== this.turn || this.element !== element) return null
    const moved = !sameBox(element.box, box)
    element.box = box
    if (!this.fresh) {
      this.lines.follow(this.deps, element.node, box)
      if (moved) this.draw()
      return moved
    }
    if (box !== null && (await this.toPage(turn, element, box))) return false
    if (turn !== this.turn) return null
    this.dropPage()
    this.draw()
    return moved
  }

  /** Ask the page where its mark is. Without one any more (a new document, or it removed itself) it is placed again. */
  private async readPage(turn: number): Promise<boolean | null> {
    const [read] = await Promise.all([this.deps.pageMark?.read(this.deps.scale?.() ?? 1) ?? null, this.deps.refreshViewport().catch(() => undefined)])
    if (turn !== this.turn) return null
    if (read === null) return this.again(turn)
    const moved = !sameBox(this.element !== null ? this.element.box : this.line, read.box) || !sameBox(this.pageBubble, read.bubble)
    this.place(read.box)
    if (this.element !== null) this.lines.follow(this.deps, this.element.node, read.box)
    this.pageBubble = read.bubble
    return moved
  }

  /** The page lost its mark: draw what is selected again, in the page or on the band. */
  private async again(turn: number): Promise<boolean | null> {
    this.dropPage()
    this.fresh = true
    if (this.element !== null) return this.readBand(this.element, turn)
    if (await this.toPage(turn, null, null)) return false
    if (turn !== this.turn) return null
    this.dropPage()
    this.draw()
    return false
  }

  /** What is selected is at `box` (layout viewport, CSS px); words keep their last read line when the page has none. */
  private place(box: Box | null): void {
    if (this.element !== null) this.element.box = box
    else if (box !== null && this.line !== null) this.line = box
  }

  /**
   * Draw what is selected inside the page: `element`, or the selected words (null). False when it cannot be – the
   * caller draws on the band – or a newer selection took over. `expected` is the engine's box of the element: a
   * page answer about a box of another size is not about this element (the document changed under the read).
   */
  private async toPage(turn: number, element: SelectedElement | null, expected: Box | null): Promise<boolean> {
    const mark = this.deps.pageMark
    if (mark === undefined || !this.deps.live()) return false
    const path = element === null ? null : await pagePath(this.deps.reader, this.deps.frames, element.node)
    // Checked right before the script goes out: scripts run in the order sent, so the newest selection's is the last.
    if (turn !== this.turn || (element !== null && path === null)) return false
    // Live again, after the path read: a capture that started during it found nothing in the page to conceal, so a
    // show sent now would put the mark in the page under the menu – where the capture's element reads see it.
    if (!this.deps.live()) return false
    // Scripts run in the order sent: a capture's conceal sent while this one is out takes this mark out of the page.
    this.concealed = false
    this.waiting = false
    this.showing++
    const read = await mark.show(path === null ? { words: true } : { path }, this.look()).finally(() => this.showing--)
    if (turn !== this.turn) return false
    if (read === null || read.box === null || (expected !== null && !sameSize(read.box, expected))) return false
    this.paged = true
    this.pageBubble = read.bubble
    this.place(read.box)
    if (this.concealed) return true
    this.deps.band?.mark(null)
    if (this.hovered) mark.hover(true)
    return true
  }

  /** The pointer or a scroll ended the wait after a capture: the mark goes back into the page, and off the band once the page drew it. */
  private async reveal(): Promise<void> {
    if (this.revealing) return
    this.revealing = true
    const turn = this.turn
    const hides = this.hides
    const read = await Promise.resolve(this.deps.pageMark?.conceal(false) ?? null).finally(() => (this.revealing = false))
    // A capture that started meanwhile took the mark out of the page again: its answer says nothing about the mark now.
    if (turn !== this.turn || hides !== this.hides) return
    if (read === null) {
      // The band keeps drawing it until it is placed again.
      if ((await this.again(turn)) === null) return
    } else {
      this.concealed = false
      this.place(read.box)
      this.pageBubble = read.bubble
      this.deps.band?.mark(null)
      this.deps.pageMark?.hover(this.hovered) // the page kept the colour it had at the conceal; moves since went to the band
    }
    if (this.element !== null || this.paged) this.schedule(this.tracking ? TRACK_MS : FOLLOW_MS)
  }

  private look(): PageMarkLook {
    const line = this.deps.line()
    return { scale: this.deps.scale?.() ?? 1, line, body: line, hover: hexOf(OUTLINE_COLOUR), ink: BUBBLE_INK }
  }

  /** The mark is not in the page any more, or must not be: take it off, when one may be there. */
  private dropPage(): void {
    this.paged = false
    this.concealed = false
    this.waiting = false
    this.pageBubble = null
    this.deps.pageMark?.remove()
  }

  /** After a read: keep tracking while the box moves, stop once it is still; a move seen while idle starts tracking. */
  private pace(moved: boolean): void {
    if (!this.tracking) {
      if (!moved) return
      this.tracking = true
      this.still = 0
      this.trackReads = 0
      return
    }
    this.still = moved ? 0 : this.still + 1
    this.trackReads++
    if (this.still >= STILL_READS || this.trackReads >= MAX_TRACK_READS) this.tracking = false
  }

  /** The next read in `ms`; one timer at most, so overlapping reads cannot start a second chain. */
  private schedule(ms: number): void {
    this.cancelFollow()
    this.follow = this.deps.clock.setTimeout(() => {
      this.follow = undefined
      this.followOn()
    }, ms)
  }

  /** One follow tick: read again when the page may be read, else wait for the next. */
  private followOn(): void {
    if (this.element === null && !this.paged) return
    if (!this.deps.live()) {
      // A capture is taken or held, the page may be paused under it, or Select mode is going: nothing moves until it is live again.
      this.tracking = false
      this.away = true
      return this.schedule(this.concealed ? REVEAL_MS : FOLLOW_MS)
    }
    // On the band when the page went live again: it waits there for the pointer or a scroll ({@link wake}).
    if (this.away && !this.paged) this.waiting = true
    this.away = false
    // On the band for another reason (a page that could not draw it): try the page again now and then while it idles.
    this.onBand = this.paged || this.tracking || this.waiting ? 0 : this.onBand + 1
    if (!this.paged && this.onBand >= PAGE_RETRY_READS) {
      this.onBand = 0
      this.fresh = true
    }
    // Waiting words stay where the band has them: they move only with a scroll, which ends the wait.
    if (this.waiting && this.element === null) return this.schedule(FOLLOW_MS)
    void (this.concealed && !this.waiting ? this.reveal() : this.read())
  }

  /** The pointer moved, a press went down or the wheel turned on a live page: a mark waiting on the band goes into the page now. */
  private wake(): void {
    if (!this.waiting || !this.deps.live()) return
    this.waiting = false
    this.cancelFollow()
    if (!this.concealed) this.fresh = true
    void (this.concealed ? this.reveal() : this.read())
  }

  /** Nothing is selected to follow any more: no next read, and no tracking. */
  private stopFollow(): void {
    this.cancelFollow()
    this.tracking = false
  }

  private cancelFollow(): void {
    this.deps.clock.clearTimeout(this.follow)
    this.follow = undefined
  }

  /** Draw the mark as it is now: in the page only the bubble's colour can have changed; on the band, all of it. */
  private draw(): void {
    // Not on a page held for the selection (D9): a script sent to a paused page is never answered.
    if (this.paged && !this.concealed) return void (this.deps.live() && this.deps.pageMark?.hover(this.hovered))
    const band = this.deps.band
    if (band === undefined || band === null) return
    const outline = this.element?.box ?? null
    const anchor = this.element !== null ? outline : this.line
    if (anchor === null) return band.mark(null)
    const line = this.deps.line()
    band.mark({ outline, anchor, after: this.element === null, line, bubble: { body: this.hovered ? hexOf(OUTLINE_COLOUR) : line, ink: BUBBLE_INK } })
  }
}
