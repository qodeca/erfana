// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What the pick does with one `before-mouse-event` of its page (spec 025;
 * #530; owner decision D9), kept out of `BrowserTabPick.ts`: hover, the
 * wheel, the click point of a confirm (`pickPointers.ts`), and the pointer
 * hold of a selected element (`pickSelectHold.ts`).
 *
 * The mouse router (`input/browserMouseRouter.ts`) hears the same event and
 * decides what a press does; this only reads it – but for the hold, which
 * keeps pointer moves from the page.
 */
import type { PageViewportCache } from './pageGeometry'
import type { PickHover } from './pickHover'
import type { PickMouse, PickPointers } from './pickPointers'
import type { PickSelected } from './pickSelected'
import type { PickSelectHold } from './pickSelectHold'
import type { PickSelection } from './pickSelection'

/** The part of the event the hold uses. */
export interface PickMouseEvent {
  preventDefault(): void
}

export interface PickMouseContext {
  readonly pointers: PickPointers
  readonly selected: PickSelected
  readonly selection: PickSelection
  readonly hovering: PickHover
  readonly viewport: PageViewportCache
  readonly hold: PickSelectHold
  /** Whether a move may outline what is under it: Select mode on and started, no capture held, no menu or dialog. */
  readonly hovers: () => boolean
}

/** Handle one mouse event of the page. */
export function routePickMouse(ctx: PickMouseContext, event: PickMouseEvent | undefined, mouse: PickMouse): void {
  const { pointers, selected, hold } = ctx
  if (mouse.type === 'mouseLeave') {
    // Nothing to replay at a start (delta review F-02).
    pointers.last = null
    selected.pointer(null)
    return
  }
  if (mouse.type === 'mouseMove' || mouse.type === 'mouseEnter') {
    // D9: the page keeps showing what it showed at the click – it never learns the pointer went to the bubble.
    if (hold.holdsPointer) event?.preventDefault()
    pointers.last = mouse
    // Over the "…" bubble nothing is hit-tested: the element under it must not take the outline.
    if (ctx.hovers() && !selected.pointer(mouse)) void ctx.hovering.move(mouse)
    return
  }
  if (mouse.type === 'mouseWheel') {
    ctx.viewport.invalidate()
    if (ctx.selection.text !== null) void ctx.selection.read() // the lines moved with the page
    // The user scrolls a page frozen for its selection (D9): it runs again, so main can read where the mark went –
    // the pointer stays held, and the next click freezes it again.
    if (hold.isOn) void hold.pause().then(() => selected.scrolled())
    else selected.scrolled()
    return ctx.hovering.scrolled() // the hover outline goes until the pointer really moves (owner UAT 2026-12-16)
  }
  pointers.record(mouse) // a press or a held press's release: the click point (`pickPointers.ts`)
  const left = (mouse.button ?? 'left') === 'left'
  // D9: a left press off the bubble may select something else, or drag over words – both need the live page. Its
  // release holds the page for what is selected then: a click on the element already selected is a select too. Not
  // the release of the press that closed the menu: that press ended the hold, and the page runs on.
  if (left && mouse.type === 'mouseDown') hold.pressed()
  if (left && mouse.type === 'mouseDown' && selected.bubbleAt(mouse) === 'none') void hold.lift()
  else if (left && mouse.type === 'mouseUp') {
    // A drag just ended: the page must run until its words are read.
    const reading = ctx.selection.pending()
    void (reading === null ? hold.letGo() : reading.then(() => hold.letGo()))
  }
  selected.scrolled() // the bubble's place is read again before the release is tested against it
}
