// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The selected words in Select mode, and what a click does with them (spec 024
 * 024-FR-004; #530 "Click and selection", the same in all three tabs).
 *
 * There is no Comment chip over a selection any more (#530 UAT 8, 10): the
 * Select menu is the one way to comment on words. This holds the words a drag
 * selected (or that were selected when the mode came on), so Enter and the
 * menu keys act on them, and classifies a press-and-release by the overlay
 * core's one rule (`overlayCore/gesture` `selectModeClick`):
 *
 * - a drag selects and opens nothing; the "…" bubble goes after the last word;
 * - a click on the selected words changes nothing – the guards keep that
 *   press's default, so the words stay selected (`input.ts`); the bubble, or
 *   Enter, opens the menu for them (#530 D4, 2026-12-17);
 * - a click off them clears them and selects the element, nothing opens;
 * - a click with nothing selected selects the element (outline and bubble);
 *   nothing opens until the bubble or Enter asks for the menu.
 *
 * It never changes the page's selection itself.
 */
import { selectModeClick, type SelectModeClick } from '../../shared/comments/overlayCore/gesture'
import { lastLineInView, pointerOnLines, type LineBox } from '../../shared/comments/overlayCore/selectionRules'
import type { Point, Viewport } from './geometry'
import { rectsOf, type PageWords } from './words'

/** Where a keyboard menu on selected words opens: at the selection's last line (menu matrix § 4), or `null` with no box. */
export function selectionEnd(win: Window): Point | null {
  const last = linesOf(win).at(-1)
  return last === undefined ? null : { x: Math.round(last.left), y: Math.round(last.bottom) }
}

/**
 * The selection's last line box that shows in `viewport`, or `null` with nothing selected in view: Select mode's
 * bubble sits after it, so words that run past the view keep a bubble the pointer can reach (#530).
 */
export function lastSelectionLine(win: Window, viewport: Viewport): DOMRect | null {
  return lastLineInView(linesOf(win), viewOf(viewport))
}

/** The selection's line boxes now. */
function linesOf(win: Window): DOMRect[] {
  const selection = win.getSelection()
  return selection === null || selection.isCollapsed || selection.rangeCount === 0 ? [] : rectsOf(selection.getRangeAt(0))
}

/** The viewport as a line box. */
function viewOf({ width, height }: Viewport): LineBox {
  return { left: 0, top: 0, right: width, bottom: height }
}

/** Whether the pointer at `point` is on the selection: only then is a menu about the words (I-22). */
export function onSelection(win: Window, point: Point): boolean {
  return pointerOnLines(linesOf(win), point)
}

/** Whether some text – not only spaces – is selected and, with a `point`, the pointer is on it: there is something to copy. */
export function textSelected(win: Window, point?: Point): boolean {
  if ((win.getSelection()?.toString() ?? '').trim() === '') return false
  return point === undefined || onSelection(win, point)
}

/** Whether the selection shows in `viewport`: words out of view are ignored (C-16, I-12). */
export function selectionInView(win: Window, viewport: Viewport): boolean {
  return lastLineInView(linesOf(win), viewOf(viewport)) !== null
}

/** The press that started a gesture. */
interface Press {
  readonly at: Point
  readonly selectedAtPress: boolean
  readonly pressedOnSelection: boolean
}

/** One frame's selected words in Select mode. */
export class SelectionHold {
  private words: PageWords | null = null
  private pressed: Press | null = null

  constructor(private readonly win: Window) {}

  /** The words Enter and the menu keys act on, while held. */
  get current(): PageWords | null {
    return this.words
  }

  /** Hold `words` (the mode came on with them selected); `null` lets go. */
  hold(words: PageWords | null): void {
    this.words = words
  }

  /** Let go of the words: a key moved the outline, a menu opened, or the mode ended. */
  drop(): void {
    this.words = null
  }

  /** Whether a primary press at `at` is on the selected words – its default must not clear them. */
  pressIsOnSelection(at: Point): boolean {
    return onSelection(this.win, at)
  }

  /** The primary button went down at `at`: a gesture starts. */
  press(at: Point): void {
    const selectedAtPress = linesOf(this.win).length > 0
    this.pressed = { at, selectedAtPress, pressedOnSelection: selectedAtPress && onSelection(this.win, at) }
  }

  /**
   * The primary button came up at `at` with `words` selected: a drag that
   * selected holds its words now, so Enter and the menu keys act on them even
   * when no click follows (Chromium sends none when the drag ends on another
   * element than it began on). True when it holds them.
   */
  released(at: Point, words: PageWords | null): boolean {
    if (this.pressed === null || words === null) return false
    const click = selectModeClick({ ...this.pressed, down: this.pressed.at, up: at, selectionCollapsed: false })
    if (click === 'select') this.words = words
    return click === 'select'
  }

  /**
   * The click that ends the gesture, at `at`, with `words` selected now: what
   * it does ({@link SelectModeClick}). A drag that selected holds its words.
   */
  release(at: Point, words: PageWords | null): SelectModeClick {
    const pressed = this.pressed ?? { at, selectedAtPress: false, pressedOnSelection: false }
    this.pressed = null
    const click = selectModeClick({ ...pressed, down: pressed.at, up: at, selectionCollapsed: words === null })
    if (click === 'select') this.words = words
    else if (click !== 'selection-menu') this.words = null
    return click
  }

  /** Where a keyboard menu on the words opens: at the selection's last line (menu matrix § 4), or `null` with no box. */
  menuPoint(): Point | null {
    return this.words === null ? null : selectionEnd(this.win)
  }

  /** The words, while the selection shows in `viewport`: Enter and the menu act on nothing out of view. */
  wordsInView(viewport: Viewport): PageWords | null {
    return this.words !== null && selectionInView(this.win, viewport) ? this.words : null
  }
}
