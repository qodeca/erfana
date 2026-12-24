// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Records the device parity golden (#499 plan § 6):
 * `e2e/fixtures/browser/device-parity.golden.json`, the values Chrome DevTools'
 * own device mode gives a page for iPhone 12 Pro and iPad Mini, each vertical
 * and horizontal, in this repository's Electron (same Chromium as the app),
 * with no Erfana code. A record whose rows show the wrong orientation or a
 * non-zero safe-area inset is refused and nothing is written.
 *
 *   npm run record:device-parity
 *
 * Bundles the fixture servers (`e2e/fixtures/browser/server/fixtureServers.ts`,
 * no Playwright) into `temp/device-parity/`, then runs plain Electron on
 * `main.cjs`, which starts them, drives DevTools and writes the golden. Run it
 * again after an Electron bump; `deviceProfiles.test.ts` fails while the
 * golden names another Electron. Needs a display (it opens a window and
 * DevTools); it never trusts anything but the fixture test CA.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { clearTimeout, setTimeout } from 'node:timers'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SERVER_DIR = path.join(ROOT, 'e2e', 'fixtures', 'browser', 'server')
const OUT_DIR = path.join(ROOT, 'temp', 'device-parity')
const BUNDLE = path.join(OUT_DIR, 'fixture-servers.cjs')
const GOLDEN = path.join(ROOT, 'e2e', 'fixtures', 'browser', 'device-parity.golden.json')
/** Where Electron writes the record; it reaches GOLDEN only once every row passed {@link rowProblems}. */
const RECORD = path.join(OUT_DIR, 'device-parity.record.json')
/** Generous: it opens DevTools once and loads twelve pages. */
const RUN_TIMEOUT_MS = 330_000

/**
 * The readings of one device row that report the emulated screen: the page's, at the first script and after
 * load. Not the cross-site frame's: before Chromium 160 it reports the host's screen, in its own process.
 */
function screenReadings(device) {
  return [
    ['probe.first', device.probe.first],
    ['probe.load', device.probe.load]
  ]
}

/**
 * What is wrong with the record's rows (#499 addition, finding 34): a landscape row (id ending in
 * `Landscape`) must report a screen wider than tall, `landscape-primary` at 90°; a portrait row the reverse at
 * 0°; every row every safe-area inset 0 px (Erfana sends no insets – a non-zero one is an owner decision).
 */
function rowProblems(golden) {
  const problems = []
  for (const [id, device] of Object.entries(golden.devices)) {
    const landscape = id.endsWith('Landscape')
    for (const [where, reading] of screenReadings(device)) {
      const wide = reading.screenWidth > reading.screenHeight
      if (wide !== landscape) problems.push(`${id} ${where}: screen ${reading.screenWidth} × ${reading.screenHeight}`)
      const orientation = landscape ? 'landscape-primary' : 'portrait-primary'
      if (reading.orientation !== orientation) problems.push(`${id} ${where}: orientation ${reading.orientation}`)
      const angle = landscape ? 90 : 0
      if (reading.orientationAngle !== angle) problems.push(`${id} ${where}: angle ${reading.orientationAngle}`)
    }
    for (const [where, insets] of [['safeArea', device.safeArea], ['probe.load.safeArea', device.probe.load.safeArea]]) {
      for (const [side, value] of Object.entries(insets)) {
        if (value !== '0px') problems.push(`${id} ${where}: ${side} inset ${value}`)
      }
    }
  }
  return problems
}

mkdirSync(OUT_DIR, { recursive: true })
rmSync(RECORD, { force: true })
await build({
  entryPoints: [path.join(SERVER_DIR, 'fixtureServers.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: BUNDLE,
  logLevel: 'warning',
  // Every module in the bundle that reads __dirname sits in server/; the bundle does not.
  define: { __dirname: JSON.stringify(SERVER_DIR) }
})

const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, [path.join(ROOT, 'scripts', 'device-parity', 'main.cjs')], {
  stdio: 'inherit',
  env: { ...process.env, DEVICE_PARITY_SERVERS: BUNDLE, DEVICE_PARITY_OUT: RECORD }
})
const timer = setTimeout(() => {
  console.error(`device parity: no result after ${RUN_TIMEOUT_MS / 1000} s, stopping Electron`)
  child.kill('SIGKILL')
}, RUN_TIMEOUT_MS)
child.on('exit', (code, signal) => {
  clearTimeout(timer)
  if (code !== 0) {
    console.error(`device parity: Electron ended with ${signal ?? `exit code ${code}`}`)
    process.exitCode = 1
    return
  }
  const text = readFileSync(RECORD, 'utf8')
  const problems = rowProblems(JSON.parse(text))
  if (problems.length > 0) {
    console.error(`device parity: refused the record, nothing written:\n  ${problems.join('\n  ')}`)
    process.exitCode = 1
    return
  }
  writeFileSync(GOLDEN, text)
  console.log(`device parity: wrote ${path.relative(ROOT, GOLDEN)}`)
})
