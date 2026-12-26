// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Real OS keys and clicks on macOS, through HID-level `CGEvent`s (`macos-real-input.swift`) – the macOS
 * counterpart of `xdotool` and of `windowsRealInput.ts` in the real-key e2e specs. Input goes to the OS key
 * window, as a user's keys do, so a spec that uses it takes the exclusive OS-focus lock (`needsOsFocus`,
 * `e2e/fixtures/osFocusLock.ts`).
 *
 * The helper is built with `swiftc` once per source version into the temp folder (about 20 s the first time).
 * The process running the tests needs the PostEvent permission: in the Tart e2e VM the guest agent has it
 * (`osascript` System Events keys do not work there – no Automation grant, see docs/testing/e2e-testing.md).
 * Points are global display points (top-left origin), the same units as `getContentBounds`.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const SWIFT_SOURCE = path.join(__dirname, 'macos-real-input.swift')
const TYPE_DELAY_MS = '25'
const EXEC_TIMEOUT_MS = 30_000

/** The key names the real-key specs use, as xdotool spells them, in the helper's names (`ctrl` is Cmd on macOS). */
const KEYS: Record<string, string> = {
  'ctrl+a': 'cmd+a',
  'ctrl+c': 'cmd+c',
  'ctrl+f': 'cmd+f',
  'ctrl+r': 'cmd+r',
  'ctrl+shift+r': 'cmd+shift+r',
  F12: 'f12',
  Return: 'return',
  Escape: 'escape'
}

/** The built helper: compiled once per source version, published by an atomic rename. */
function helperBinary(): string {
  const hash = createHash('sha256').update(fs.readFileSync(SWIFT_SOURCE)).digest('hex').slice(0, 16)
  const binary = path.join(os.tmpdir(), `erfana-e2e-real-input-${hash}`)
  if (fs.existsSync(binary)) return binary
  const partial = `${binary}.${process.pid}.partial`
  execFileSync('swiftc', ['-O', SWIFT_SOURCE, '-o', partial], { timeout: 300_000, stdio: 'pipe' })
  fs.renameSync(partial, binary)
  return binary
}

export class MacosRealInput {
  private constructor(private readonly binary: string) {}

  /** Build the helper if needed. */
  static start(): MacosRealInput {
    return new MacosRealInput(helperBinary())
  }

  private run(...args: string[]): void {
    execFileSync(this.binary, args, { timeout: EXEC_TIMEOUT_MS, stdio: 'pipe' })
  }

  /** Type `text` with US-layout key presses, 25 ms apart. */
  type(text: string): void {
    this.run('type', text, TYPE_DELAY_MS)
  }

  /** Press one key or chord, named as xdotool names it (`ctrl+a` is Cmd+A here, `Return`, `Escape`). */
  key(name: string): void {
    const key = KEYS[name]
    if (key === undefined) throw new Error(`no macOS key for '${name}': add it to KEYS`)
    this.run('key', key)
  }

  /** A left click at global point (`x`, `y`). */
  click(x: number, y: number): void {
    this.run('click', String(x), String(y))
  }

  /** A right click at global point (`x`, `y`). */
  rightClick(x: number, y: number): void {
    this.run('rightclick', String(x), String(y))
  }

  /** Move the pointer to global point (`x`, `y`) without a click. */
  move(x: number, y: number): void {
    this.run('move', String(x), String(y))
  }

  /** Turn the wheel at global point (`x`, `y`): the page moves down by `px` (up when negative). */
  scroll(x: number, y: number, px: number): void {
    this.run('scroll', String(x), String(y), String(px))
  }

  /** A drag's start: move to global point (`x`, `y`) and press the left button there. */
  press(x: number, y: number): void {
    this.run('down', String(x), String(y))
  }

  /** A drag's step: move to global point (`x`, `y`) with the left button held. */
  dragTo(x: number, y: number): void {
    this.run('dragto', String(x), String(y))
  }

  /** A drag's end: release the left button at global point (`x`, `y`). */
  release(x: number, y: number): void {
    this.run('up', String(x), String(y))
  }

  /** The on-screen windows of process `pid`: window number, layer and bounds in global points. */
  windows(pid: number): Array<{ number: number; layer: number; x: number; y: number; width: number; height: number }> {
    const out = execFileSync(this.binary, ['windows', String(pid)], { timeout: EXEC_TIMEOUT_MS, stdio: 'pipe' }).toString()
    return out.split('\n').filter(Boolean).map((line) => {
      const [number, layer, x, y, width, height] = line.split(' ').map(Number) as [number, number, number, number, number, number]
      return { number, layer, x, y, width, height }
    })
  }
}
