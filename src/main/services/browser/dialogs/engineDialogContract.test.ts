// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * G-08: Erfana answers Electron's INTERNAL `-run-dialog` event. A new engine may
 * rename it without notice; then every page message box would lock all of Erfana
 * again, or hold its page for ever, and no other unit test would fail.
 *
 * So this reads the engine that is installed (the one `electron-engine.lock.json`
 * pins) and looks for the names `pageDialogQueue.ts` relies on. It proves the
 * names, not the order of the arguments: that is checked per request, with the
 * native box as the fallback, and by `e2e/browser-webview-shield.e2e.ts`.
 *
 * When it fails after an engine update: read `lib/browser/api/web-contents.ts`
 * of that engine and adapt `readRequest` and the event names together.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const electronDir = dirname(createRequire(import.meta.url).resolve('electron/package.json'))
const MAC_FRAMEWORK = 'Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework'

/** The file that holds the engine's own code and names, on this platform. */
function engineBinary(): string {
  const dist = join(electronDir, 'dist')
  if (process.platform === 'darwin') return join(dist, MAC_FRAMEWORK)
  return join(dist, process.platform === 'win32' ? 'electron.exe' : 'electron')
}

describe('the pinned engine still asks as Erfana expects (G-08)', () => {
  it('is installed, so the names below are really read', () => {
    expect(existsSync(engineBinary()), `no engine at ${engineBinary()}: run npm ci`).toBe(true)
  })

  it('has the internal events and the fields of a request', () => {
    const engine = readFileSync(engineBinary())
    const missing = ['-run-dialog', '-cancel-dialogs', 'dialogType', 'messageText'].filter(
      // Up to the end of the C string. Not from its start: a linker may store a name as the tail of a longer one.
      (name) => !engine.includes(Buffer.from(`${name}\0`, 'latin1'))
    )
    expect(missing).toEqual([])
  })
})
