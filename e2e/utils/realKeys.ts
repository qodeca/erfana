// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Real OS key presses on any platform: `xdotool` on the app's own X display on Linux, `SendInput` on Windows,
 * HID-level `CGEvent`s on macOS. Unlike `page.keyboard` and `sendInputEvent`, such a key passes everything a user's
 * key passes, the application menu included.
 *
 * The keys go to the OS key window, so a spec that uses this sets `needsOsFocus`. Keys are named as xdotool names
 * them; `ctrl` is Cmd on macOS. A new key needs an entry in `KEYS` of `macosRealInput.ts` and `windowsRealInput.ts`.
 */
import { execFileSync } from 'node:child_process'
import type { ElectronApplication } from '@playwright/test'

import { MacosRealInput } from './macosRealInput'
import { WindowsRealInput } from './windowsRealInput'

const XDOTOOL_TIMEOUT_MS = 30_000

export interface RealKeys {
  press(name: string): Promise<void>
  /** End the input helper, if the platform has a running one. */
  stop(): void
}

/** Real keys for the running app. */
export async function realKeys(app: ElectronApplication): Promise<RealKeys> {
  if (process.platform === 'darwin') {
    const input = MacosRealInput.start()
    return { press: async (name) => input.key(name), stop: () => undefined }
  }
  if (process.platform === 'win32') {
    const input = await WindowsRealInput.start()
    return { press: (name) => input.key(name), stop: () => input.stop() }
  }
  const display = await app.evaluate(() => process.env.DISPLAY ?? '')
  return {
    press: async (name) => {
      execFileSync('xdotool', ['key', name], { env: { ...process.env, DISPLAY: display }, timeout: XDOTOOL_TIMEOUT_MS })
    },
    stop: () => undefined
  }
}
