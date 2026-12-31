// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The steps of `npm run check` and `npm run check:fast`, and how they run side by side. */
import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import console from 'node:console'
import process from 'node:process'

export const npm = (script, ...args) => ({ command: 'npm', args: ['run', '--silent', script, ...(args.length ? ['--', ...args] : [])] })
/** One vitest pass over the projects of one config. `--coverage` comes first: after a `--coverage.<option>` it would reset that option. */
export const vitest = (config, ...args) => ({
  command: process.execPath,
  args: ['node_modules/vitest/vitest.mjs', '--run', '--config', `vitest.${config}.config.ts`, ...args],
})
/** The named test files, each in the project it belongs to. */
export const vitestFiles = (files) => ({ command: process.execPath, args: ['node_modules/vitest/vitest.mjs', '--run', '--reporter=dot', ...files] })

/** Run one step; its output is kept and shown only when it fails. */
export function run(name, { command, args }, cwd) {
  const started = Date.now()
  return new Promise((resolve) => {
    const chunks = []
    const child = spawn(command, args, { cwd, shell: process.platform === 'win32' && command === 'npm', stdio: ['ignore', 'pipe', 'pipe'] })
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

/** Print the output of every failed step and the total. Returns the failed results. */
export function report(results, started) {
  const failed = results.filter((result) => result.code !== 0)
  for (const { name, output } of failed) console.error(`\n===== ${name} =====\n${output}`)
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  if (failed.length > 0) console.error(`FAILED: ${failed.map((result) => result.name).join(', ')}`)
  return failed
}

/** Run every step at the same time and report. Returns the failed results. */
export async function runAll(steps, cwd) {
  const started = Date.now()
  return report(await Promise.all(Object.entries(steps).map(([name, step]) => run(name, step, cwd))), started)
}
