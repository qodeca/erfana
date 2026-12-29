// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * macOS: park the real pointer off Erfana's window, for the specs that send real OS input (`macosRealInput.ts`).
 *
 * The move is sent again for as long as the pointer is still over the window. A `CGEvent` post has no answer, so one
 * that is lost, or undone by something else that moves the pointer, stays unnoticed; sent once, the pointer then
 * rested over the window for the whole wait (seen in full macOS VM runs, `docs/testing/flake-ledger.md`).
 */
import { expect, type ElectronApplication } from '@playwright/test'
import type { MacosRealInput } from './macosRealInput'

const PARK_TIMEOUT_MS = 15_000

/** `''` when the pointer is off the window, else where both are. */
const pointerOverWindow = (app: ElectronApplication): Promise<string> =>
  app.evaluate(({ BrowserWindow, screen }) => {
    const b = BrowserWindow.getAllWindows()[0]!.getBounds()
    const c = screen.getCursorScreenPoint()
    const over = c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height
    return over ? `pointer at ${c.x},${c.y} over the window at ${b.x},${b.y} ${b.width}x${b.height}` : ''
  })

/** Move the real pointer to the screen's bottom-right corner and wait until it rests off the window at the work area's top left. */
export async function parkPointerOffWindow(app: ElectronApplication, input: Pick<MacosRealInput, 'move'>): Promise<void> {
  const corner = await app.evaluate(({ screen }) => {
    const { bounds } = screen.getPrimaryDisplay()
    return { x: bounds.x + bounds.width - 1, y: bounds.y + bounds.height - 1 }
  })
  let moves = 0
  await expect
    .poll(
      async () => {
        input.move(corner.x, corner.y)
        moves += 1
        const over = await pointerOverWindow(app)
        // Named in the log, so a run shows whether a move was lost or undone.
        if (over !== '') console.log(`[park pointer] after move ${moves} to ${corner.x},${corner.y}: ${over}`)
        return over
      },
      { timeout: PARK_TIMEOUT_MS, message: 'the pointer must rest off the window' }
    )
    .toBe('')
}
