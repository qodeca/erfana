// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Whether a left press on macOS is a Ctrl+click, the platform's right click (spec 025, 025-FR-030).
 *
 * The engine says it with the press when the press carries `modifiers`. Erfana's own engine sends none on
 * `before-mouse-event` (measured in the macOS VM, Electron 46), so the Control key's own press, heard on
 * `before-input-event`, stands in for it.
 *
 * Its release cannot be relied on: in Select mode the page receives no key (025-FR-048), and the release of a key-down
 * kept from the page is never reported to main (measured as well). So a Control press counts for the one press of the
 * mouse that follows it, and only while nothing says otherwise: any later key event – its release where it is
 * reported, the C of Ctrl+C –, focus leaving the page ({@link forget}), or {@link CTRL_PRESS_MAX_MS}. What is left:
 * Control tapped alone and a plain click on the selected element within that time opens its menu.
 */
import { isKeyPress, type BrowserKeyInput } from '../../../../shared/browser/browserKeys'

/** How long after the Control key went down a press may still be its Ctrl+click: time to aim, and a bound on a release never heard. */
export const CTRL_PRESS_MAX_MS = 5000

export class MacCtrlPress {
  /** When Control went down, with no key and no mouse press since; null otherwise. */
  private downAt: number | null = null

  constructor(private readonly now: () => number) {}

  /** A key event of the page. */
  key(input: BrowserKeyInput): void {
    this.downAt = isKeyPress(input) && input.key === 'Control' ? this.now() : null
  }

  /** Whether Ctrl is held for the mouse press heard now; asked once per press. `modifiers`: the press's own, when the engine sends them. */
  take(modifiers: readonly string[] | undefined): boolean {
    const downAt = this.downAt
    this.downAt = null
    if (modifiers !== undefined) return modifiers.some((key) => key === 'control' || key === 'ctrl')
    return downAt !== null && this.now() - downAt <= CTRL_PRESS_MAX_MS
  }

  /** The key's release goes elsewhere: focus left the page. */
  forget(): void {
    this.downAt = null
  }
}
