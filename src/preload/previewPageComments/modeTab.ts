// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * What the mode tab – Select mode's one violet label in the page – says, and
 * when it is not drawn (#530 "The violet label", QG F14, N1).
 *
 * - **Its words**: the window's forms when it sends them, for a place only
 *   the window knows (focus in another panel; a dialog, which has none); else
 *   this page's own for what it outlines (`modeTabForms`). The view draws the
 *   first that fits, measured with the page's own fonts (`overlayView.ts`).
 * - **Not drawn after a pick**: a menu or window pick puts the page behind
 *   main's still picture, which main captures after the pick paints, and the
 *   window draws the one label over that picture. So the pick paints without
 *   the tab and the picture never holds a second, overlapping label (N1); and
 *   a dialog's picture holds none at all (QG M7: a dialog has no label). The
 *   tab is back as soon as the page shows again, or after
 *   {@link PICK_TAB_HOLD_MS} if nothing came to cover it (main refused the pick).
 */
import { modeTabForms } from './overlayView'

/** How long a pick keeps the tab undrawn when nothing comes to cover the page. */
export const PICK_TAB_HOLD_MS = 1_500

/** One frame's mode tab state. */
export class ModeTab {
  private heldUntil = Number.NEGATIVE_INFINITY
  private timer: ReturnType<typeof setTimeout> | null = null

  /**
   * @param now - The clock the hold is read on.
   * @param redraw - Ask for a render: the hold ran out.
   */
  constructor(
    private readonly now: () => number,
    private readonly redraw: () => void
  ) {}

  /** A pick is about to paint for main's still: the tab goes until the page shows again. */
  hold(): void {
    this.heldUntil = this.now() + PICK_TAB_HOLD_MS
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.redraw()
    }, PICK_TAB_HOLD_MS)
  }

  /** The page shows again, or the mode ended: the tab is drawn whenever the mode is on. */
  release(): void {
    this.heldUntil = Number.NEGATIVE_INFINITY
  }

  /**
   * The tab's forms now, longest first.
   *
   * @param fromWindow - The forms the window sent (`commentState.labelShortenings`), if any.
   * @param target - The outlined element's words, or `null`.
   */
  forms(fromWindow: readonly string[] | undefined, target: string | null): readonly string[] {
    if (this.now() < this.heldUntil) return []
    return fromWindow ?? modeTabForms(target)
  }

  /** Stop the timer (tests, and the document's end). */
  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
