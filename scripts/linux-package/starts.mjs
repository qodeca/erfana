// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
/**
 * Starts a packaged Linux Erfana again and again and asks the desktop each time if it shows the window (#722).
 * Run it in the private GNOME session:
 *
 *   scripts/linux-package/gnome-session.sh --no-gpu --window-list node scripts/linux-package/starts.mjs \
 *     --app /opt/Erfana/erfana --out .local/linux-starts [--count 30] [--app-arg=--disable-gpu]
 *
 * Only the main window counts, and only on Wayland: over X11 the app would not go the way that failed.
 * The desktop is the judge, not the app: the app can believe that it has a window when nobody can see one. Each
 * start has a new HOME, and the app starts as from its menu entry. No start is repeated. One line per start goes to
 * the output and to `starts.log`.
 *
 * The fault of #722 depends on timing: a version that has it can pass 30 normal starts. With `--disable-gpu` that
 * version showed no window in any start, so the package test runs both.
 *
 * Exit code: 0 when every start showed a window, else 1.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { PackagedApp } from './packaged-app.mjs'
import { appWindow } from './shell-windows.mjs'

/** A good start needs about one second; a bad one never shows a window. */
const WINDOW_MS = 15_000

const { values: options } = parseArgs({
  options: {
    app: { type: 'string' },
    'app-arg': { type: 'string', multiple: true, default: [] },
    out: { type: 'string', default: '.local/linux-starts' },
    count: { type: 'string', default: '30' }
  }
})
const count = Number(options.count)
if (!options.app || !Number.isInteger(count) || count < 1) {
  console.error('Usage: starts.mjs --app <path to the erfana binary> [--app-arg=<arg>]… [--count <number>] [--out <folder>]')
  process.exit(2)
}

/** The windows of this desktop, as GNOME Shell itself lists them. */
function shellWindows() {
  const name = 'org.gnome.Shell.Introspect'
  const args = ['call', '--session', '--dest', name, '--object-path', '/org/gnome/Shell/Introspect', '--method', `${name}.GetWindows`]
  const run = spawnSync('gdbus', args, { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`the desktop does not say which windows it shows: ${(run.stderr || run.error?.message || '').trim()}`)
  return run.stdout
}

const out = resolve(options.out)
mkdirSync(out, { recursive: true })
if (appWindow(shellWindows()) !== null) throw new Error('an Erfana window is open before the first start')

async function startOnce(number) {
  const scratch = mkdtempSync(join(out, 'start-'))
  const app = new PackagedApp({ binary: options.app, args: options['app-arg'], home: scratch, userData: join(scratch, 'user-data'), log: join(out, `app-${number}.log`) })
  const begin = Date.now()
  const { ended } = app.launch()
  let window = null
  while (window === null && ended() === null && Date.now() - begin < WINDOW_MS) {
    window = appWindow(shellWindows())
    if (window === null) await delay(50)
  }
  const ms = Date.now() - begin
  const end = ended()
  await app.stop()
  const ok = window?.protocol === 'Wayland'
  if (!ok) app.saveLog()
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  // The next start must not count this window.
  for (const until = Date.now() + 5_000; appWindow(shellWindows()) !== null; await delay(50)) {
    if (Date.now() > until) throw new Error('the window stayed after the app ended')
  }
  if (window !== null) return { ok, line: `start ${number}: ${ok ? '' : 'NOT ON WAYLAND, '}window after ${ms} ms (${window.protocol})` }
  return { ok: false, line: `start ${number}: NO WINDOW ${end === null ? `in ${ms} ms, the app was running` : `– the app ended: ${end}`}` }
}

const lines = []
let shown = 0
for (let number = 1; number <= count; number += 1) {
  const { ok, line } = await startOnce(number)
  if (ok) shown += 1
  lines.push(line)
  console.log(line)
}
lines.push(`linux-starts: ${shown} of ${count} starts showed a window on Wayland${options['app-arg'].map((arg) => `, ${arg}`).join('')}`)
console.log(lines.at(-1))
writeFileSync(join(out, 'starts.log'), `${lines.join('\n')}\n`)
process.exit(shown === count ? 0 : 1)
