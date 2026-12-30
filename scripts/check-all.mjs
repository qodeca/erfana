// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `npm run check` – every local check of SDLC.md § The checks, side by side instead of in a row.
 *
 * Phase 1 runs everything that does not measure time: all at once, but on Windows in three groups,
 * because the big test suites ran out of time there beside the build and lint (#700). Phase 2 runs the timing-budget suites
 * (`main-perf`) with nothing beside them, then merges main's coverage and checks its floors.
 * Every check runs even when another fails; the exit code is 1 when any failed, and each failed
 * check's full output is printed.
 */
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BLOBS = 'coverage/.blobs'
const npm = (script, ...args) => ({ command: 'npm', args: ['run', '--silent', script, ...(args.length ? ['--', ...args] : [])] })
/** `--coverage` comes first: after a `--coverage.<option>` it would reset that option. */
const vitest = (config, ...args) => ({
  command: process.execPath,
  args: ['node_modules/vitest/vitest.mjs', '--run', '--config', `vitest.${config}.config.ts`, '--coverage', ...args],
})
const MAIN_PARTS = ['main', 'main-perf']
/** A slice of the main pass: its coverage is partial, so the floors are checked on the merged report only. */
const mainPart = (name) => vitest('main', '--project', name, '--coverage.thresholds=false', '--reporter=dot', '--reporter=blob', `--outputFile.blob=${BLOBS}/${name}.json`, `--coverage.reportsDirectory=coverage/.part-${name}`)

/** Checks that may share the machine. The names are the package.json scripts they stand for. */
export const SIDE_BY_SIDE = {
  'lint:check': npm('lint:check'),
  'lint:css': npm('lint:css'),
  design: npm('design', '--check'),
  'check:claims': npm('check:claims'),
  'check:headers': npm('check:headers'),
  'check:links': npm('check:links'),
  'typecheck:node': npm('typecheck:node'),
  'typecheck:web': npm('typecheck:web'),
  'typecheck:test:node': npm('typecheck:test:node'),
  'typecheck:test:web': npm('typecheck:test:web'),
  'typecheck:test:e2e': npm('typecheck:test:e2e'),
  build: { command: process.execPath, args: ['node_modules/electron-vite/bin/electron-vite.js', 'build'] },
  'coverage main': mainPart('main'),
  'coverage preload': vitest('preload', '--project', 'preload'),
  'coverage renderer': vitest('renderer', '--project', 'renderer'),
}
/** The big test suites, in the groups Windows runs them in. */
const WINDOWS_SUITES = [['coverage main'], ['coverage preload', 'coverage renderer']]
/** Phase 1 as groups of check names: the groups run one after the other, the checks of a group together. */
export function phaseOneGroups(platform) {
  const names = Object.keys(SIDE_BY_SIDE)
  if (platform !== 'win32') return [names]
  return [names.filter((name) => !WINDOWS_SUITES.flat().includes(name)), ...WINDOWS_SUITES]
}
/** Run one after the other, once phase 1 has ended. */
export const ALONE = {
  'coverage main-perf (timing budgets)': mainPart('main-perf'),
  'coverage main floors': vitest('main', '--project', 'main', '--project', 'main-perf', `--merge-reports=${BLOBS}`),
}

function run(name, { command, args }) {
  const started = Date.now()
  return new Promise((resolve) => {
    const chunks = []
    const child = spawn(command, args, { cwd: root, shell: process.platform === 'win32' && command === 'npm', stdio: ['ignore', 'pipe', 'pipe'] })
    const done = (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1)
      console.log(`${code === 0 ? 'pass' : 'FAIL'}  ${seconds.padStart(6)} s  ${name}`)
      resolve({ name, code, output: Buffer.concat(chunks).toString() })
    }
    child.stdout.on('data', (chunk) => chunks.push(chunk))
    child.stderr.on('data', (chunk) => chunks.push(chunk))
    child.on('error', (error) => {
      chunks.push(Buffer.from(`could not start: ${error.message}\n`))
      done(1)
    })
    child.on('close', (code) => done(code ?? 1))
  })
}

async function main() {
  const started = Date.now()
  fs.rmSync(path.join(root, 'coverage'), { recursive: true, force: true })
  const results = []
  for (const group of phaseOneGroups(process.platform)) {
    results.push(...(await Promise.all(group.map((name) => run(name, SIDE_BY_SIDE[name])))))
  }
  for (const [name, step] of Object.entries(ALONE)) results.push(await run(name, step))
  // Vitest merges whatever reports it finds, so a missing one would leave its tests out of the floors unnoticed.
  const missing = MAIN_PARTS.filter((name) => !fs.existsSync(path.join(root, BLOBS, `${name}.json`)))
  if (missing.length > 0) results.push({ name: 'coverage main reports', code: 1, output: `no coverage report from: ${missing.join(', ')}` })
  const failed = results.filter((result) => result.code !== 0)
  for (const { name, output } of failed) console.error(`\n===== ${name} =====\n${output}`)
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.map((result) => result.name).join(', ')}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
