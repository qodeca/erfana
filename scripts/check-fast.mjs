// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `npm run check:fast` – checks only what the changed files can break, for use while you work.
 *
 * Changed = everything that differs from the merge base with the integration branch, committed or not.
 * It is not the check before a push: that is `npm run check`, which runs every unit test.
 *
 *   npm run check:fast                     against origin/develop
 *   npm run check:fast -- --base graph     against another branch
 *   npm run check:fast -- --list           only print what it would run
 *   npm run check:fast -- src/main/a.ts    as if only these files had changed
 */
import console from 'node:console'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { npm, report, run, vitestFiles } from './lib/check-steps.mjs'
import { PERF_FILE, changedFiles, projectFiles, readersOf, selectTests } from './lib/test-selection.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/
const STYLED = /^(?:src\/.*\.css|docs\/designs?(?:-system)?\/.*\.(?:css|html))$/

/** The type checks a file belongs to. The test configs include the files of the plain ones. */
export const typechecksFor = (file) => {
  if (/^src\/shared\//.test(file)) return ['node', 'web']
  if (/^src\/preload\/.*\.d\.ts$/.test(file)) return ['node', 'web', 'e2e']
  // The preload bridge gives the window its API types.
  if (/^src\/preload\//.test(file)) return ['node', 'web']
  if (/^src\/main\//.test(file) || /^(?:electron\.vite|vitest)\..*ts$/.test(file)) return ['node']
  if (/^src\/renderer\//.test(file)) return ['web']
  if (/^(?:e2e\/|playwright\.config\.ts$)/.test(file)) return ['e2e']
  if (/^(?:tests\/setup\/|tsconfig|package(?:-lock)?\.json$)/.test(file)) return ['node', 'web', 'e2e']
  return []
}
const TSCONFIG = { node: 'tsconfig.node.test.json', web: 'tsconfig.web.test.json', e2e: 'tsconfig.e2e.json' }

const node = (...args) => ({ command: process.execPath, args })

/** What to run for these changed files, side by side: name -> step. `tests` comes from the test selection. */
export function planSteps(changed, tests, exists = (file) => fs.existsSync(path.join(root, file))) {
  const present = changed.filter(exists)
  const steps = { 'check:headers': npm('check:headers'), 'check:claims': npm('check:claims'), 'check:links': npm('check:links') }
  const code = present.filter((file) => SCRIPT.test(file))
  if (code.length > 0) {
    steps.eslint = node('node_modules/eslint/bin/eslint.js', '--no-warn-ignored', '--cache', '--cache-location', 'node_modules/.cache/check-fast/eslint', ...code)
    steps['lint:max-lines'] = npm('lint:max-lines')
    steps['lint:shebang'] = npm('lint:shebang')
  }
  const styled = present.filter((file) => STYLED.test(file))
  if (styled.length > 0) steps.stylelint = node('node_modules/stylelint/bin/stylelint.mjs', ...styled)
  if (changed.some((file) => STYLED.test(file) || /^(?:docs\/designs?(?:-system)?\/|scripts\/(?:design|lib\/design))/.test(file))) steps.design = npm('design', '--check')
  for (const name of new Set(changed.flatMap(typechecksFor))) {
    steps[`typecheck ${name}`] = node('node_modules/typescript/bin/tsc', '--noEmit', '-p', TSCONFIG[name], '--incremental', '--tsBuildInfoFile', `node_modules/.cache/check-fast/${name}.tsbuildinfo`)
  }
  const unit = tests.filter((file) => !PERF_FILE.test(file))
  if (unit.length > 0) steps[`tests (${unit.length} files)`] = vitestFiles(unit)
  return steps
}

/** The speed budgets among the picked tests. They run last, alone: they fail when anything runs beside them. */
export const budgetsOf = (tests) => tests.filter((file) => PERF_FILE.test(file))

async function main() {
  const started = Date.now()
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string', default: 'origin/develop' }, list: { type: 'boolean', default: false } } })
  const changed = positionals.length > 0 ? positionals : changedFiles(root, values.base)
  const known = new Set([...projectFiles(root), ...changedFiles(root, values.base)])
  const unknown = positionals.filter((file) => !known.has(file))
  if (unknown.length > 0) {
    console.error(`Not a file of this project: ${unknown.join(', ')}`)
    process.exitCode = 1
    return
  }
  if (changed.length === 0) return console.log(`Nothing differs from ${values.base}.`)
  const { selected, left } = selectTests(changed, readersOf(root, projectFiles(root)))
  const tests = selected.filter((file) => fs.existsSync(path.join(root, file)))
  console.log(`${changed.length} changed file(s), ${tests.length} test file(s) picked${left > 0 ? `, ${left} further away left for npm run check` : ''}`)
  const steps = planSteps(changed, tests)
  if (values.list) return console.log([...Object.keys(steps), ...tests.map((file) => `  ${file}`)].join('\n'))
  const results = await Promise.all(Object.entries(steps).map(([name, step]) => run(name, step, root)))
  const budgets = budgetsOf(tests)
  if (budgets.length > 0) results.push(await run(`speed budgets (${budgets.length} files)`, vitestFiles(budgets), root))
  const failed = report(results, started)
  if (failed.length > 0) process.exitCode = 1
  else console.log('Before you push: npm run check')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
