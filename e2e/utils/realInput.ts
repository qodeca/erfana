// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Real OS keys and clicks for the e2e suite – input the operating system delivers as it would
 * a keyboard's and a mouse's, so it takes the same route through the window and focus as a
 * person's typing does (unlike Playwright's `keyboard`, which writes into one `webContents`).
 *
 * - Linux: `xdotool` on the worker's own X display (`e2e/fixtures/workerDisplay.ts`).
 * - macOS: `macos-real-input.swift`, which posts HID-level events (`CGEventPost`). It is built
 *   with `swiftc` once per source version into the temp folder. The process running the tests
 *   needs the PostEvent permission – the Tart e2e VM's guest agent has it. Events go to the OS
 *   key window, so a test that types must hold the exclusive OS-focus lease (`needsOsFocus`).
 *
 * Key combos are written with `mod` for the platform's command key (Cmd on macOS, Ctrl on Linux),
 * e.g. `mod+a`, `mod+f`, `Return`, `Escape`.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

export interface RealInput {
  /** Press a key for each character of `text`, 25 ms apart. */
  type(text: string): void
  /** One key press with modifiers, e.g. `mod+a`, `Return`, `Escape`. */
  key(combo: string): void
  /** A left click at a screen point (X pixels on Linux, global points on macOS). */
  click(x: number, y: number): void
  /** Move the pointer to a screen point without a click. */
  move(x: number, y: number): void
}

const TYPE_DELAY_MS = '25'
const EXEC_TIMEOUT_MS = 30_000

/** Whether this platform has a real-input driver. */
export const REAL_INPUT_PLATFORMS: readonly NodeJS.Platform[] = ['linux', 'darwin']

/** Real input through `xdotool` on X display `display` (e.g. `:12`). */
export function xdotoolInput(display: string): RealInput {
  const run = (...args: string[]): void => {
    execFileSync('xdotool', args, { env: { ...process.env, DISPLAY: display }, timeout: EXEC_TIMEOUT_MS })
  }
  return {
    type: (text) => run('type', '--delay', TYPE_DELAY_MS, text),
    key: (combo) => run('key', combo.replace(/^mod\+/i, 'ctrl+')),
    click: (x, y) => run('mousemove', String(x), String(y), 'click', '1'),
    move: (x, y) => run('mousemove', String(x), String(y))
  }
}

const SWIFT_SOURCE = path.join(__dirname, 'macos-real-input.swift')

/** The built macOS helper: compiled once per source version, published by an atomic rename. */
function macosHelper(): string {
  const source = fs.readFileSync(SWIFT_SOURCE)
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16)
  const binary = path.join(os.tmpdir(), `erfana-e2e-real-input-${hash}`)
  if (fs.existsSync(binary)) return binary
  const partial = `${binary}.${process.pid}.partial`
  execFileSync('swiftc', ['-O', SWIFT_SOURCE, '-o', partial], { timeout: 300_000, stdio: 'pipe' })
  fs.renameSync(partial, binary)
  return binary
}

/** Real input through HID-level `CGEvent`s on macOS. */
export function macosInput(): RealInput {
  const binary = macosHelper()
  const run = (...args: string[]): void => {
    execFileSync(binary, args, { timeout: EXEC_TIMEOUT_MS, stdio: 'pipe' })
  }
  return {
    type: (text) => run('type', text, TYPE_DELAY_MS),
    key: (combo) => run('key', combo.replace(/^mod\+/i, 'cmd+')),
    click: (x, y) => run('click', String(x), String(y)),
    move: (x, y) => run('move', String(x), String(y))
  }
}
