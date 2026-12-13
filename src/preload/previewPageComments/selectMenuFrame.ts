// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which frame takes the second Cmd/Ctrl+E (#507 "Keys", plan D16, QG-4b M24).
 *
 * Main sends a one-shot `selectMenu` to every live frame of the view; the
 * frame the pointer is in opens the Select menu of the element under it, and
 * with the pointer in no frame the top frame opens it for the outlined
 * element (or the keys' start). A frame knows the pointer left it only from a
 * `pointerout` with no related target, which also fires when the pointer
 * goes into a child frame – so the frame remembers whether the last point
 * was over an `<iframe>` (or its click-shield). At most one frame asks, so
 * one menu opens.
 */

/** One frame's part in the choice. */
export class SelectMenuFrame {
  private inChild = false

  constructor(private readonly isTop: boolean) {}

  /** The pointer moved inside this frame. */
  moved(): void {
    this.inChild = false
  }

  /** The pointer left this frame; `last` is the element under its last point here. */
  left(last: Element | null): void {
    this.inChild = last !== null && (last.localName === 'iframe' || last.localName === 'frame')
  }

  /**
   * Whether this frame opens the menu.
   *
   * @param mode - Select mode is on.
   * @param pointerHere - The pointer is in this frame now.
   */
  takes(mode: boolean, pointerHere: boolean): boolean {
    return mode && (pointerHere || (this.isTop && !this.inChild))
  }
}
