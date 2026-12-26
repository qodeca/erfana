// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where the pointer is for pick mode (spec 025; #530 "Click and selection"),
 * kept out of `BrowserTabPick.ts`: the last report (replayed as a hover when
 * Select mode starts), and the click point of the confirm the routing queues
 * in the same `before-mouse-event`.
 *
 * A right press is a click point at its press (plan D11). A left press is held
 * by the mouse router until it knows whether it is a click or a drag that
 * selects text, and confirms at its release – at the press point, which is
 * where the user aimed. The click point lasts one event: only the confirm the
 * reducer queued in that event (one microtask later) may use it.
 *
 * A Ctrl+click on macOS that the router took as a right click is one here
 * too, press and release ({@link PickPointers.buttonOf}).
 */
import type { PointerReport } from './pickGeometry'

/** The `before-mouse-event` fields read here. */
export type PickMouse = PointerReport & { readonly type: string; readonly button?: string }

/** A click point, and the button when it was recorded at a press or release. */
export type PickClick = PointerReport & { readonly button?: string }

export class PickPointers {
  /** The last pointer report over the page, or null after it left. */
  last: PointerReport | null = null
  private click: PickClick | null = null
  private press: PointerReport | null = null
  /** Which recorded click the pending expiry belongs to. */
  private clickTurn = 0
  /** The router took the left press it just heard as a right one. */
  private asRight = false
  /** The left button is down, or was let go last, for a press taken as a right one. */
  private leftIsRight = false

  /** The left press of this very event is a right click ({@link buttonOf} hears it next). */
  pressIsRight(): void {
    this.asRight = true
  }

  /** The button `mouse` counts as; asked once per press and release, after the router heard it. */
  buttonOf(mouse: PickMouse): string {
    const button = mouse.button ?? 'left'
    if (button !== 'left') return button
    if (mouse.type === 'mouseDown') {
      this.leftIsRight = this.asRight
      this.asRight = false
    }
    return this.leftIsRight ? 'right' : button
  }

  /** Record a press, or a left release's click point; other events are not clicks. */
  record(mouse: PickMouse): void {
    const button = mouse.button ?? 'left'
    const press = mouse.type === 'mouseDown' && (button === 'left' || button === 'right')
    if (press && button === 'left') this.press = mouse
    const click = press ? mouse : mouse.type === 'mouseUp' && button === 'left' ? this.press : null
    if (click === null) return
    this.last = mouse
    this.click = click
    // Only this event's own expiry clears it: `sendInputEvent` delivers a press and its release in one task, so the
    // press's expiry runs after the release recorded its click point, ahead of the confirm the release queued.
    const turn = ++this.clickTurn
    queueMicrotask(() => {
      if (this.clickTurn === turn) this.click = null
    })
  }

  /**
   * A click decided after its release (it waited for the selection read, `browserMouseRouter.ts`): its point, kept
   * for the confirm dispatched next. Not expired by a microtask – the router takes it back when no confirm started.
   */
  arm(at: PointerReport): void {
    this.clickTurn++
    this.click = at
  }

  /** The click point of the confirm running now, once; null for a key confirm. */
  takeClick(): PickClick | null {
    const click = this.click
    this.click = null
    return click
  }
}
