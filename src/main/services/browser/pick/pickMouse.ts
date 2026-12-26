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
 *
 * The wheel is heard on `input-event` too: a `<webview>` page of Erfana's own engine never reports it on
 * `before-mouse-event` (measured, Electron 46), and a scroll goes on after the wheel (`gestureScrollUpdate`). A
 * scroll heard twice reads the page once: the reads are one chain (`PickSelected.scrolled`). A zoom step moves what is
 * selected as a scroll does, and is handled the same.
 */
import type { PageViewportCache } from './pageGeometry'
import { pointInView, type Point } from './pickGeometry'
import type { PickHover } from './pickHover'
import type { PickClick, PickMouse, PickPointers } from './pickPointers'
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

/** The `input-event` types that mean the page scrolls under the pointer. */
const SCROLLS: ReadonlySet<string> = new Set(['mouseWheel', 'gestureScrollUpdate', 'gestureScrollEnd'])

/** Where a right press opens the Select menu: at the pointer (page view DIP), as every context menu; null for any other confirm. */
export function rightClickPoint(click: PickClick | null, origin: Point | null): Point | null {
  return click?.button === 'right' ? pointInView(click, origin) : null
}

/** Listens on the page for one of its events. */
export type PickListen = (event: 'before-mouse-event' | 'input-event', listener: (event: PickMouseEvent, mouse: PickMouse) => void) => void

/**
 * Hear the page's mouse, its scrolling and its zoom. `active`: Select mode is on and reads the page, so a page that
 * moves matters. Returns the unsubscribe of the zoom; the page's own events end with `listen`'s owner.
 */
export function listenPickMouse(listen: PickListen, active: () => boolean, ctx: PickMouseContext, watchZoom?: (listener: () => void) => () => void): () => void {
  const moved = (): void => {
    if (active()) pageMoved(ctx)
  }
  listen('before-mouse-event', (event, mouse) => routePickMouse(ctx, event, mouse))
  listen('input-event', (_event, input) => {
    if (SCROLLS.has(input.type)) moved()
  })
  return watchZoom?.(moved) ?? (() => undefined)
}

/** The page scrolls or has another zoom: what is selected is read where it went, and the hover outline goes. */
function pageMoved({ viewport, selection, hold, selected, hovering }: PickMouseContext): void {
  viewport.invalidate()
  if (selection.text !== null) void selection.read() // the lines moved with the page
  // The user scrolls or zooms a page frozen for its selection (D9): it runs again, so it draws what the user asked
  // for – a frozen page keeps its old picture – and main can read where the mark went;
  // the pointer stays held, and the next click freezes it again. The same between the click and its freeze, which
  // comes later: a freeze left to land then stops the page under the read, and the bubble stays where it was.
  if (hold.holdsPointer) void hold.pause().then(() => selected.scrolled())
  else selected.scrolled()
  hovering.scrolled() // the hover outline goes until the pointer really moves (owner UAT 2026-12-16)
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
  if (mouse.type === 'mouseWheel') return pageMoved(ctx)
  const button = pointers.buttonOf(mouse)
  pointers.record({ ...mouse, button }) // a press or a held press's release: the click point (`pickPointers.ts`)
  const left = button === 'left'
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
