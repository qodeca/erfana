// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** Times the shorter full check of the plan: no speed tests, no coverage. Run: node docs/claude-code/faster-sdlc/tools/short-check.mjs */
import { spawn } from 'node:child_process'
import console from 'node:console'
import process from 'node:process'
import { SIDE_BY_SIDE } from '../../../../scripts/check-all.mjs'

const started = Date.now()
const seconds = () => ((Date.now() - started) / 1000).toFixed(1)
const vitest = (project) => ({
  command: process.execPath,
  args: ['node_modules/vitest/vitest.mjs', '--run', '--config', `vitest.${project}.config.ts`, '--project', project, '--reporter=dot'],
})
const jobs = Object.entries({
  ...Object.fromEntries(Object.entries(SIDE_BY_SIDE).filter(([name]) => !name.startsWith('coverage'))),
  main: vitest('main'),
  preload: vitest('preload'),
  renderer: vitest('renderer'),
})
const run = ([name, { command, args }]) =>
  new Promise((resolve) => {
    let output = ''
    const child = spawn(command, args, { shell: process.platform === 'win32' && command === 'npm', stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('error', (error) => (output += error.message))
    child.on('close', (code) => resolve({ name, code, time: seconds(), output }))
  })
const results = await Promise.all(jobs.map(run))
for (const { name, code, time, output } of results) {
  console.log(`${code === 0 ? 'pass' : 'FAIL'} ${time} s ${name}`)
  if (code !== 0) console.log(output.slice(-1200))
}
const failed = results.filter(({ code }) => code !== 0).length
console.log(`${results.length - failed} of ${results.length} passed in ${seconds()} s`)
process.exitCode = failed === 0 ? 0 : 1
