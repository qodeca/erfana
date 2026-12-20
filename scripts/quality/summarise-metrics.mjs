// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Collect memory/CPU run files (rows P9, P10) into one raw record with the
 * per-group medians and the comparisons to C0 (`metrics-summary.mjs`).
 *
 *   node scripts/quality/summarise-metrics.mjs --out docs/performance/engine-memory-macos.raw.json <result.json>…
 *
 * Every input must pass the result schema; the output keeps every run whole,
 * so a reader can re-score from it.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { validateResult } from './result-schema.mjs'
import { summariseRuns } from './metrics-summary.mjs'

/**
 * @param {string[]} argv
 * @returns {{ out: string, files: string[] }}
 */
export function parseArgs(argv) {
  const at = argv.indexOf('--out')
  if (at === -1 || at + 1 >= argv.length) throw new Error('usage: summarise-metrics.mjs --out <raw.json> <result.json>…')
  const files = argv.filter((_, i) => i !== at && i !== at + 1)
  if (files.length === 0) throw new Error('no result files given')
  return { out: argv[at + 1], files }
}

/**
 * @param {string[]} files
 * @returns {{ generatedAt: string, summary: unknown[], comparisons: unknown[], runs: unknown[] }}
 */
export function buildRecord(files) {
  const runs = files.map((file) => {
    const checked = validateResult(JSON.parse(readFileSync(file, 'utf8')))
    if (!checked.ok) throw new Error(`${file}:\n${checked.problems.join('\n')}`)
    if (checked.result.row !== 'P9' && checked.result.row !== 'P10') throw new Error(`${file}: row ${checked.result.row} is not a memory/CPU row`)
    return checked.result
  })
  return { generatedAt: new Date().toISOString(), ...summariseRuns(runs), runs }
}

/**
 * The record as text: the summary indented for reading, each run (every
 * per-second sample) on one line, so the file stays small.
 *
 * @param {{ generatedAt: string, summary: unknown[], comparisons: unknown[], runs: unknown[] }} record
 * @returns {string}
 */
export function formatRecord(record) {
  const head = JSON.stringify({ generatedAt: record.generatedAt, summary: record.summary, comparisons: record.comparisons }, null, 2)
  const runs = record.runs.map((run) => '    ' + JSON.stringify(run)).join(',\n')
  return `${head.slice(0, -2)},\n  "runs": [\n${runs}\n  ]\n}\n`
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  try {
    const { out, files } = parseArgs(process.argv.slice(2))
    const record = buildRecord(files)
    writeFileSync(out, formatRecord(record), 'utf8')
    console.log(JSON.stringify({ summary: record.summary, comparisons: record.comparisons }, null, 2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
