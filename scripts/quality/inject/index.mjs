// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Real OS key and pointer input, and the OS focus reader, for the engine-switch
 * quality runs (engine PLAN M4, task Q4 of `docs/engine/plan/05-quality-a11y-ime.md`).
 *
 * macOS: `macos-input.swift` (CGEvent, Accessibility API), compiled once with
 * `swiftc` into `<cacheDir>/macos-input-<hash>`. Windows: not here yet – it is
 * written and tested on the Windows host, against the helper contract below
 * (owner decision 2026-12-20: work goes to the machine whose environment fits
 * it). Linux rows are record-only (plan § 0 Q-X2) and have no helper.
 *
 * Helper contract (one command per process, argv `<command> --<option> <value>…`,
 * one JSON object on stdout, exit 1 with `{"error": "…"}` on failure):
 *   trust → {axTrusted, postEventAccess}; session → {screenLocked, frontApp, frontPid};
 *   activate, key, text, move, click, drag → {ok, …}; focused → {found, role?, title?, domId?, …}.
 *
 * Unlike Playwright's `sendInputEvent`, this input goes through the OS, so it
 * takes the path a person's keyboard takes.
 *
 * Safety: pass `pid` wherever you can. Keys then go to that process only
 * (`CGEventPostToPid`), never to the app someone has in front. Pointer input
 * cannot be sent that way (AppKit drops mouse events posted to a process –
 * measured), so it always moves the real pointer; with `pid` the helper
 * refuses unless that process is frontmost and owns the topmost window at the
 * point, and puts the pointer back afterwards. Without `pid` all input is
 * global – never use that on a desktop someone is working at.
 *
 * Kept free of `import.meta`: Playwright loads this file through its CommonJS
 * transform, so the helper's folder is passed in (`helperDir`).
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const SWIFT_FILE = 'macos-input.swift'
/** A helper call that takes longer is stuck (a drag is bounded separately by its own `ms`). */
const CALL_TIMEOUT_MS = 15_000
const COMPILE_TIMEOUT_MS = 180_000

/** macOS virtual key codes (`kVK_*`, Carbon `Events.h`; letters and digits at their ANSI positions). */
const MAC_KEYS = {
  Tab: 48,
  Enter: 36,
  Escape: 53,
  Space: 49,
  Backspace: 51,
  Delete: 117,
  ArrowLeft: 123,
  ArrowRight: 124,
  ArrowUp: 126,
  ArrowDown: 125,
  Home: 115,
  End: 119,
  PageUp: 116,
  PageDown: 121,
  a: 0, b: 11, c: 8, d: 2, e: 14, f: 3, g: 5, h: 4, i: 34, j: 38, k: 40, l: 37, m: 46,
  n: 45, o: 31, p: 35, q: 12, r: 15, s: 1, t: 17, u: 32, v: 9, w: 13, x: 7, y: 16, z: 6,
  0: 29, 1: 18, 2: 19, 3: 20, 4: 21, 5: 23, 6: 22, 7: 26, 8: 28, 9: 25
}

/** The key names every OS helper must support (the Windows helper maps the same names to `VK_*`). */
export const KEY_NAMES = Object.freeze(Object.keys(MAC_KEYS))
export const MODIFIER_NAMES = Object.freeze(['shift', 'ctrl', 'alt', 'meta', 'primary'])

/**
 * The macOS virtual key code of `name`.
 *
 * @param {string} name a {@link KEY_NAMES} entry
 * @returns {number}
 */
export function macKeyCode(name) {
  if (typeof name !== 'string' || !Object.hasOwn(MAC_KEYS, name)) {
    throw new Error(`unknown key ${JSON.stringify(name)} (known: ${KEY_NAMES.join(', ')})`)
  }
  return MAC_KEYS[name]
}

/**
 * Modifier names as the helpers take them; `primary` is Cmd on macOS and Ctrl elsewhere.
 *
 * @param {readonly string[]} mods
 * @param {NodeJS.Platform} platform
 * @returns {string[]}
 */
export function resolveModifiers(mods, platform) {
  const out = []
  for (const mod of mods) {
    if (!MODIFIER_NAMES.includes(mod)) throw new Error(`unknown modifier ${JSON.stringify(mod)}`)
    const resolved = mod === 'primary' ? (platform === 'darwin' ? 'meta' : 'ctrl') : mod
    if (!out.includes(resolved)) out.push(resolved)
  }
  return out
}

const OPTION_NAMES = { pid: 'pid', code: 'code', mods: 'mods', text: 'text', x: 'x', y: 'y', toX: 'to-x', toY: 'to-y', ms: 'ms', steps: 'steps' }
const INTEGER_OPTIONS = new Set(['pid', 'code', 'ms', 'steps'])

function checkOption(key, value) {
  if (key === 'text' || key === 'mods') {
    if (typeof value !== 'string') throw new Error(`${key} must be a string`)
    return value
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a finite number`)
  if (INTEGER_OPTIONS.has(key) && !Number.isInteger(value)) throw new Error(`${key} must be an integer`)
  return String(value)
}

/**
 * The helper's argument list for one call. No shell is involved: the list
 * goes to `execFile` as is. Undefined options are left out.
 *
 * @param {string} command
 * @param {Record<string, string | number | undefined>} options
 * @returns {string[]}
 */
export function helperArgs(command, options = {}) {
  const args = [command]
  for (const [key, value] of Object.entries(options)) {
    if (value === undefined) continue
    if (!Object.hasOwn(OPTION_NAMES, key)) throw new Error(`unknown option ${key}`)
    args.push(`--${OPTION_NAMES[key]}`, checkOption(key, value))
  }
  return args
}

/**
 * The helper's one JSON line. A helper error becomes a thrown Error with its message.
 *
 * @param {string} stdout
 * @returns {Record<string, unknown>}
 */
export function parseHelperOutput(stdout) {
  const line = stdout.trim().split(/\r?\n/).pop() ?? ''
  let value
  try {
    value = JSON.parse(line)
  } catch {
    throw new Error(`input helper printed no JSON: ${JSON.stringify(stdout.slice(0, 200))}`)
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('input helper printed a non-object')
  if (typeof value.error === 'string') throw new Error(`input helper: ${value.error}`)
  return value
}

/**
 * Compile the macOS helper once per source version.
 *
 * @param {string} helperDir the folder holding `macos-input.swift`
 * @param {string} cacheDir
 * @returns {Promise<string>} the binary's path
 */
export async function ensureMacHelper(helperDir, cacheDir) {
  const source = join(helperDir, SWIFT_FILE)
  const hash = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12)
  const binary = join(cacheDir, `macos-input-${hash}`)
  if (existsSync(binary)) return binary
  mkdirSync(cacheDir, { recursive: true })
  try {
    await run('swiftc', ['-O', source, '-o', binary], { timeout: COMPILE_TIMEOUT_MS })
  } catch (error) {
    const detail = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr).slice(0, 500) : String(error)
    throw new Error(`swiftc could not build the input helper (Xcode command-line tools installed?): ${detail}`)
  }
  return binary
}

async function callMacHelper(helperDir, cacheDir, args, timeout) {
  const file = await ensureMacHelper(helperDir, cacheDir)
  try {
    const { stdout } = await run(file, args, { timeout })
    return parseHelperOutput(stdout)
  } catch (error) {
    // A helper failure exits 1 with its JSON error on stdout.
    if (error && typeof error === 'object' && 'stdout' in error && String(error.stdout).trim() !== '') {
      return parseHelperOutput(String(error.stdout))
    }
    throw error
  }
}

/**
 * @param {{ platform?: NodeJS.Platform, helperDir: string, cacheDir: string }} options
 */
export function createInjector({ platform = process.platform, helperDir, cacheDir }) {
  const call = async (command, options, timeout = CALL_TIMEOUT_MS) => {
    const args = helperArgs(command, options)
    if (platform !== 'darwin') throw new Error(`no OS input helper for ${platform} in this module yet (macOS only)`)
    return callMacHelper(helperDir, cacheDir, args, timeout)
  }
  return {
    platform,
    /** Whether the OS lets this process post input and read other apps' focus. */
    trust: () => call('trust'),
    /** `{ screenLocked, frontApp, frontPid }` – plan § 3.3 rule 2. */
    session: () => call('session'),
    activate: (pid) => call('activate', { pid }),
    key: async (name, { mods = [], pid } = {}) => {
      const resolved = resolveModifiers(mods, platform)
      return call('key', { code: macKeyCode(name), mods: resolved.length > 0 ? resolved.join(',') : undefined, pid })
    },
    text: (text, { pid } = {}) => call('text', { text, pid }),
    move: (x, y, { pid } = {}) => call('move', { x, y, pid }),
    click: (x, y, { pid } = {}) => call('click', { x, y, pid }),
    drag: (from, to, { ms, steps, pid }) =>
      call('drag', { x: from.x, y: from.y, toX: to.x, toY: to.y, ms, steps, pid }, CALL_TIMEOUT_MS + ms),
    /** The OS's focused element of process `pid` (Accessibility API on macOS). */
    focused: (pid) => call('focused', { pid })
  }
}
