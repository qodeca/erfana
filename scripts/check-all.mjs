// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `npm run check` – the full local check before a push (SDLC.md § The checks), side by side instead of in a row.
 *
 * Phase 1 runs everything that does not measure time: all at once, but on Windows in three groups,
 * because the big test suites ran out of time there beside the build and lint (#700). Phase 2 runs the
 * speed-budget suites (`main-perf`) that cover a changed file, with nothing beside them.
 * Every check runs even when another fails; the exit code is 1 when any failed, and each failed
 * check's full output is printed.
 *
 *   npm run check                 every unit test; speed budgets when a file they cover changed
 *   npm run check -- --coverage   also the coverage floors and every speed budget, as CI does
 *   npm run check -- --force      run again although this exact code has passed before
 *
 * A branch that changes only documents gets the document checks, lint and the tests that read documents. Code that passed is remembered by its
 * content (scripts/lib/check-record.mjs), so a second run on the same code answers at once.
 */
import console from 'node:console'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { contentHash, hasPassed, recordPass } from './lib/check-record.mjs'
import { npm, report, run, vitest, vitestFiles } from './lib/check-steps.mjs'
import { changedFiles, documentTests, perfTestsFor, projectFiles, readersOf } from './lib/test-selection.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = 'origin/develop'
const BLOBS = 'coverage/.blobs'
const MAIN_PARTS = ['main', 'main-perf']
/** A slice of the main pass: its coverage is partial, so the floors are checked on the merged report only. */
const mainPart = (name) => vitest('main', '--coverage', '--project', name, '--coverage.thresholds=false', '--reporter=dot', '--reporter=blob', `--outputFile.blob=${BLOBS}/${name}.json`, `--coverage.reportsDirectory=coverage/.part-${name}`)

/** The checks of the documents. The tests of `scripts/` read many documents, so they belong here too. */
export const DOCUMENTS = {
  'lint:css': npm('lint:css'),
  design: npm('design', '--check'),
  'check:claims': npm('check:claims'),
  'check:headers': npm('check:headers'),
  'check:links': npm('check:links'),
  'lint:docs:prose': npm('lint:docs:prose'),
  'lint:docs:markdown': npm('lint:docs:markdown'),
}
const SCRIPT_TESTS = { 'tests of scripts': vitest('main', '--project', 'main', '--reporter=dot', 'scripts/') }

/** Checks that may share the machine. The names are the package.json scripts they stand for. */
export const SIDE_BY_SIDE = {
  'lint:check': npm('lint:check'),
  ...DOCUMENTS,
  'typecheck:node': npm('typecheck:node'),
  'typecheck:web': npm('typecheck:web'),
  'typecheck:test:node': npm('typecheck:test:node'),
  'typecheck:test:web': npm('typecheck:test:web'),
  'typecheck:test:e2e': npm('typecheck:test:e2e'),
  build: { command: process.execPath, args: ['node_modules/electron-vite/bin/electron-vite.js', 'build'] },
}
const suites = (coverage) => ({
  'tests main': coverage ? mainPart('main') : vitest('main', '--project', 'main', '--reporter=dot'),
  'tests preload': vitest('preload', ...(coverage ? ['--coverage'] : []), '--project', 'preload', '--reporter=dot'),
  'tests renderer': vitest('renderer', ...(coverage ? ['--coverage'] : []), '--project', 'renderer', '--reporter=dot'),
})
/** The big test suites, in the groups Windows runs them in. */
const WINDOWS_SUITES = [['tests main'], ['tests preload', 'tests renderer']]

/**
 * What to run. `readingTests` are the tests under `src/` that read documents; `perf` is 'all' or the speed-budget files that cover the change.
 * @returns {{ groups: Record<string, object>[], alone: Record<string, object> }} groups run one after the other, the checks of a group together
 */
export function plan({ documentsOnly = false, readingTests = [], coverage = false, perf = 'all', platform = process.platform } = {}) {
  if (documentsOnly && !coverage) {
    const reading = readingTests.length > 0 ? { 'tests that read documents': vitestFiles(readingTests) } : {}
    return { groups: [{ 'lint:check': SIDE_BY_SIDE['lint:check'], ...DOCUMENTS, ...SCRIPT_TESTS, ...reading }], alone: {} }
  }
  const tests = suites(coverage)
  const pick = (names) => Object.fromEntries(names.map((name) => [name, tests[name]]))
  const groups = platform === 'win32' ? [SIDE_BY_SIDE, ...WINDOWS_SUITES.map(pick)] : [{ ...SIDE_BY_SIDE, ...tests }]
  if (coverage) {
    return { groups, alone: { 'speed budgets': mainPart('main-perf'), 'coverage main floors': vitest('main', '--coverage', '--project', 'main', '--project', 'main-perf', `--merge-reports=${BLOBS}`) } }
  }
  if (perf === 'all') return { groups, alone: { 'speed budgets': vitest('main', '--project', 'main-perf', '--reporter=dot') } }
  return { groups, alone: perf.length > 0 ? { 'speed budgets': vitestFiles(perf) } : {} }
}

const RULES = /^(?:src|e2e|\.claude|docs\/claude-code)\/|^(?:AGENTS|CLAUDE|SDLC|CODE_REVIEW|BACKWARD_COMPATIBILITY)\.md$/
/** Only documents: Markdown, `docs/` and `specs/`, but never the rules agents follow or a file the app bundles. */
export const isDocument = (file) => !RULES.test(file) && (/^(?:docs|specs)\//.test(file) || file.endsWith('.md'))

/** The change this branch makes, or null when the base is unknown: then everything runs. */
function readChange() {
  try {
    return changedFiles(root, BASE)
  } catch {
    console.log(`${BASE} is not in this clone, so everything runs.`)
    return null
  }
}

async function main() {
  const { values } = parseArgs({ options: { coverage: { type: 'boolean', default: false }, force: { type: 'boolean', default: false } } })
  const started = Date.now()
  const content = contentHash(root)
  if (!values.force && !values.coverage && hasPassed(root, content)) return console.log('This exact code has passed npm run check before. Run it again with -- --force.')
  const changed = readChange()
  const documentsOnly = changed !== null && changed.length > 0 && changed.every(isDocument)
  const files = projectFiles(root)
  const readers = readersOf(root, files)
  const perf = values.coverage || changed === null ? 'all' : perfTestsFor(changed, readers)
  const readingTests = documentsOnly ? documentTests(root, files, readers) : []
  const { groups, alone } = plan({ documentsOnly, readingTests, coverage: values.coverage, perf })
  if (documentsOnly) console.log('Only documents changed: the document checks, lint and the tests that read documents run.')
  else if (Object.keys(alone).length === 0) console.log('No speed budget covers this change: those tests run on GitHub.')

  if (values.coverage) fs.rmSync(path.join(root, 'coverage'), { recursive: true, force: true })
  const results = []
  for (const group of groups) results.push(...(await Promise.all(Object.entries(group).map(([name, step]) => run(name, step, root)))))
  for (const [name, step] of Object.entries(alone)) results.push(await run(name, step, root))
  if (values.coverage) {
    // Vitest merges whatever reports it finds, so a missing one would leave its tests out of the floors unnoticed.
    const missing = MAIN_PARTS.filter((name) => !fs.existsSync(path.join(root, BLOBS, `${name}.json`)))
    if (missing.length > 0) results.push({ name: 'coverage main reports', code: 1, output: `no coverage report from: ${missing.join(', ')}` })
  }
  if (report(results, started).length > 0) process.exitCode = 1
  // Files edited while the checks ran were not checked, so only unchanged content is remembered.
  else if (contentHash(root) === content) recordPass(root, content)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
