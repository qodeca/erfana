// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What Select mode has selected on an HTML page, and where its "…" actions
 * bubble goes (owner decisions 2026-12-16; the Markdown preview's
 * `useSelectChoice.ts` is the same behaviour):
 *
 * - a click (or Enter on the outlined element) SELECTS – nothing opens; the
 *   element keeps its outline and the bubble sits outside one of its corners;
 * - a drag selects words: the bubble sits at their end;
 * - the bubble's click, Enter on the selected element, Shift+F10 or the Menu
 *   key opens the Select menu (main's, through a `menu` pick);
 * - a right-click on what is selected opens the same menu at the pointer, as in
 *   the browser tab; anywhere else it does nothing;
 * - an arrow (or Tab) moves the selection one element – outline and bubble
 *   go with it; with nothing selected the first one selects what is outlined
 *   (owner decision 2026-12-17, `controller.ts` `moveSelection`);
 * - Esc clears the selection before it leaves the mode.
 *
 * Placement is the overlay core's (`overlayCore/actionBubble`), so the
 * browser tab can take the same rule.
 */
import { placeActionBubble, placeActionBubbleAfter } from '../../shared/comments/overlayCore/actionBubble'
import { boxOf, isRendered, outlineBox, type Box, type Point, type Viewport } from './geometry'
import { lastSelectionLine, type SelectionHold } from './selectionHold'
import type { PageWords } from './words'

/** What is selected: an element (commented words name their mark, M33), or the held words. */
export type PageChoice = { readonly kind: 'element'; readonly element: Element; readonly markKey?: string } | { readonly kind: 'words' }

/** What a menu opened from the selection is about. */
export interface ChoiceSubject {
  readonly element: Element
  readonly words: PageWords | null
  readonly markKey?: string
}

function overlaps(box: Box, viewport: Viewport): boolean {
  return box.left < viewport.width && box.left + box.width > 0 && box.top < viewport.height && box.top + box.height > 0
}

/** One frame's Select-mode selection. */
/** What one render draws of the selection. */
export interface ChoiceDrawing {
  /** The selected element's own outline, when hover outlines another. */
  readonly choiceOutline: Box | null
  /** The bubble; `tipBelow` puts its tooltip under it. */
  readonly bubble: { readonly box: Box; readonly tipBelow: boolean } | null
}

const NOTHING_DRAWN: ChoiceDrawing = Object.freeze({ choiceOutline: null, bubble: null })

/** What the selection asks of its frame's controller. */
export interface PageChoiceDeps {
  readonly win: Window
  readonly held: SelectionHold
  /** Put the picker's outline on `element`, unheld: a click selects what is under the pointer, so the next one may select a child (#530). */
  readonly outline: (element: Element) => void
  /** Send the Select menu pick for `subject`: a pointer pick with `event`, else a keyboard one at `point`. */
  readonly openMenu: (subject: ChoiceSubject, event: MouseEvent | undefined, point: Point | null) => void
  /** Draw again: `now` before a pick, so main's still shows the bubble's selection. */
  readonly redraw: (now: boolean) => void
}

export class PageChoiceState {
  private choice: PageChoice | null = null
  /** The bubble as last drawn: what a click is hit-tested against. */
  private drawn: Box | null = null

  private readonly win: Window
  private readonly held: SelectionHold

  constructor(private readonly deps: PageChoiceDeps) {
    this.win = deps.win
    this.held = deps.held
  }

  /** A primary release: a drag that selected words selects them (Chromium may send no click after it). */
  released(at: Point, words: PageWords | null): void {
    if (!this.held.released(at, words)) return
    this.chooseWords()
    this.deps.redraw(false)
  }

  /**
   * A Select-mode click (`selectionHold.ts`): it only selects – a drag its words, a click the element; a click on
   * the selected words changes nothing.
   */
  click(element: Element, at: Point, words: PageWords | null): void {
    const click = this.held.release(at, words)
    if (click === 'selection-menu') return
    if (click !== 'select') return this.select(element)
    if (this.held.current !== null) this.chooseWords()
    this.deps.outline(this.held.current?.target ?? element)
    this.deps.redraw(false)
  }

  /** A right-click on `element` (`onWords`: on the selected words): the Select menu there when it is on what is selected. */
  rightClick(element: Element, onWords: boolean, event: MouseEvent): void {
    if (this.words ? onWords : this.element?.contains(element) === true) this.open(event)
  }

  /** Select `element` (a page, mark or shield click) – outline and bubble stay until another is selected or Esc. */
  select(element: Element, markKey?: string): void {
    this.chooseElement(element, markKey)
    this.deps.outline(element)
    this.deps.redraw(false)
  }

  /** The Select menu for what is selected: from the bubble's click (`event`), or from a key, under the bubble. */
  open(event?: MouseEvent): void {
    const subject = this.subject()
    if (subject !== null) this.deps.openMenu(subject, event, this.menuPoint())
  }

  /** Enter or Shift+F10 / the Menu key ({@link key}): selects, draws, and opens the menu when it should. */
  keyed(menuKey: boolean, element: Element, started: boolean, words: PageWords | null): void {
    const open = this.key(menuKey, element, started, words)
    this.deps.redraw(true)
    if (open) this.open()
  }

  /** The selected element, while it is in the page. */
  get element(): Element | null {
    const choice = this.choice
    return choice?.kind === 'element' && choice.element.isConnected ? choice.element : null
  }

  /** Where a move key starts from: the selected element, or the element holding the selected words; `null` with nothing selected. */
  get anchor(): Element | null {
    const words = this.words ? (this.held.current?.target ?? null) : null
    return words?.isConnected === true ? words : this.element
  }

  /** Whether the held words are what is selected. */
  get words(): boolean {
    return this.choice?.kind === 'words' && this.held.current !== null
  }

  /** Whether anything is selected. */
  get any(): boolean {
    return this.element !== null || this.words
  }

  /** Select `element`; the one already selected stays as it is (owner decision 6). */
  chooseElement(element: Element, markKey?: string): void {
    if (this.element === element) return
    this.choice = { kind: 'element', element, ...(markKey === undefined ? {} : { markKey }) }
  }

  /** Select the held words. */
  chooseWords(): void {
    this.choice = { kind: 'words' }
  }

  /** Esc: the selection goes (words leave the page's selection too); `false` when nothing was selected. */
  clear(): boolean {
    if (!this.any) {
      this.choice = null
      return false
    }
    if (this.choice?.kind === 'words') {
      this.win.getSelection()?.removeAllRanges()
      this.held.drop()
    }
    this.choice = null
    return true
  }

  /** The mode ended: nothing is selected, the page's selection is left alone. */
  reset(): void {
    this.choice = null
  }

  /**
   * Enter (`menuKey` false) or Shift+F10 / the Menu key on the outlined `element`, with `words` held in view:
   * selects, and says whether the menu opens now (owner decision 7). `started`: the picker was on `element`.
   */
  key(menuKey: boolean, element: Element, started: boolean, words: PageWords | null): boolean {
    const chosen = this.element
    const again = words !== null ? this.words : chosen === element
    if (words !== null) this.chooseWords()
    else if (!menuKey || chosen === null || !started) this.chooseElement(element)
    return menuKey || again
  }

  /** The bubble's hit box and the element it stands for, while drawn. */
  hit(): { readonly box: Box; readonly element: Element } | null {
    const element = this.subject()?.element
    return this.drawn === null || element === undefined ? null : { box: this.drawn, element }
  }

  /** Where a keyboard-opened menu goes: under the bubble, or `null` with none drawn. */
  menuPoint(): Point | null {
    const box = this.drawn
    return box === null ? null : { x: Math.round(box.left), y: Math.round(box.top + box.height) }
  }

  /** One render's outline and bubble; `on` is Select mode, `current` what the picker outlines. */
  draw(on: boolean, current: Element | null, viewport: Viewport, dpr: number, size: number, gap: number, avoid: readonly Box[] = []): ChoiceDrawing {
    this.drawn = on ? this.bubble(viewport, size, gap, avoid) : null
    if (!on) return NOTHING_DRAWN
    const chosen = this.element
    const choiceOutline = chosen === null || chosen === current ? null : outlineBox(boxOf(chosen), viewport, dpr)
    return { choiceOutline, bubble: this.drawn === null ? null : { box: this.drawn, tipBelow: this.drawn.top < viewport.height / 2 } }
  }

  /** What the bubble's menu is about, or `null` with nothing selected. */
  subject(): ChoiceSubject | null {
    const words = this.words ? this.held.current : null
    if (words !== null) return { element: words.target, words }
    const element = this.element
    const choice = this.choice
    if (element === null || choice?.kind !== 'element') return null
    return { element, words: null, ...(choice.markKey === undefined ? {} : { markKey: choice.markKey }) }
  }

  /**
   * The bubble's box in `viewport`, or `null` when nothing selected is in view. `avoid` are the comment pins' boxes:
   * a pin takes its own clicks, so the bubble never covers one (#530 M33).
   */
  bubble(viewport: Viewport, size: number, gap: number, avoid: readonly Box[] = []): Box | null {
    const view = { left: 0, top: 0, width: viewport.width, height: viewport.height }
    if (this.words) {
      const line = lastSelectionLine(this.win, viewport)
      if (line === null) return null
      const at = placeActionBubbleAfter(line, view, size, gap, avoid)
      return { left: at.left, top: at.top, width: size, height: size }
    }
    const element = this.element
    if (element === null || !isRendered(element)) return null
    const box = boxOf(element)
    if (!overlaps(box, viewport)) return null
    const at = placeActionBubble(box, view, size, gap, avoid)
    return { left: at.left, top: at.top, width: size, height: size }
  }
}
