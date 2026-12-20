// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Engine-update check for the `<webview>` guest shield (engine plan S4, L6;
 * `src/main/services/browser/webview/attachGuard.ts` `shieldGuest`).
 *
 * The shield gives each guest an own `hostWebContents` that is always `null`.
 * It refuses every window call only while Electron's `lib/browser/guest-view-manager.ts`
 * keeps three facts, which this script checks on an Electron source tree:
 *
 * 1. Every `GUEST_VIEW_MANAGER_*` handler except `CREATE_AND_ATTACH_GUEST` calls
 *    `getGuestForFrame(` before it uses the guest.
 * 2. `getGuestForFrame` refuses unless `hostWebContents !== event.sender` is false.
 * 3. Nothing else in `lib/` reads `hostWebContents` (a second reader could need the real host).
 *
 * Run it on every engine update, before the build:
 *   node scripts/check-guest-view-choke.mjs <electron source root>
 * Exit 0 with "ok", or 1 naming each broken fact.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export const GUEST_VIEW_MANAGER = 'lib/browser/guest-view-manager.ts'
const CREATE = 'GUEST_VIEW_MANAGER_CREATE_AND_ATTACH_GUEST'

/** The body of `getGuestForFrame`, or `null`. */
function chokeBody(source) {
  const start = source.indexOf('const getGuestForFrame = function')
  if (start === -1) return null
  const end = source.indexOf('\n};', start)
  return end === -1 ? null : source.slice(start, end)
}

/** Problems in `guest-view-manager.ts` source text; empty when all facts hold. */
export function checkGuestViewManager(source) {
  const problems = []
  const handlers = [...source.matchAll(/handleMessage(?:Sync)?\(\s*IPC_MESSAGES\.(GUEST_VIEW_MANAGER_[A-Z_]+)/g)]
  if (handlers.length === 0) problems.push('no GUEST_VIEW_MANAGER_* handler found')
  handlers.forEach((match, i) => {
    const name = match[1]
    if (name === CREATE) return
    const next = handlers[i + 1]?.index ?? source.indexOf('const getGuestForFrame', match.index)
    const body = source.slice(match.index, next === -1 ? undefined : next)
    if (!body.includes('getGuestForFrame(')) problems.push(`${name} does not call getGuestForFrame`)
  })
  const choke = chokeBody(source)
  if (choke === null) problems.push('getGuestForFrame not found')
  else if (!/\.hostWebContents\s*!==\s*event\.sender/.test(choke)) problems.push('getGuestForFrame no longer compares hostWebContents with event.sender')
  const outside = choke === null ? source : source.replace(choke, '')
  if (outside.includes('hostWebContents')) problems.push(`${GUEST_VIEW_MANAGER} reads hostWebContents outside getGuestForFrame`)
  return problems
}

function* tsFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* tsFiles(path)
    else if (/\.tsx?$/.test(entry.name)) yield path
  }
}

/** Problems in the Electron source tree at `root`; empty when all facts hold. */
export function checkElectronSource(root) {
  const problems = checkGuestViewManager(readFileSync(join(root, GUEST_VIEW_MANAGER), 'utf8'))
  for (const file of tsFiles(join(root, 'lib'))) {
    const name = relative(root, file).split('\\').join('/')
    if (name !== GUEST_VIEW_MANAGER && readFileSync(file, 'utf8').includes('hostWebContents')) problems.push(`${name} reads hostWebContents`)
  }
  return problems
}

export function main(argv = process.argv.slice(2), out = console) {
  if (argv.length !== 1) {
    out.error('usage: node scripts/check-guest-view-choke.mjs <electron source root>')
    return 2
  }
  const problems = checkElectronSource(argv[0])
  if (problems.length === 0) {
    out.log('ok: every guest-view call goes through getGuestForFrame, the only hostWebContents reader')
    return 0
  }
  for (const problem of problems) out.error(`guest shield choke point broken: ${problem}`)
  return 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main()
