// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Validate engine-switch quality result files against `result-schema.mjs`.
 *
 *   node scripts/quality/validate-results.mjs <result.json>…
 *
 * Prints one line per valid file; exits 1 naming each problem, 2 without files.
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { validateResult } from './result-schema.mjs'

/**
 * @param {string[]} files
 * @param {{ log: (line: string) => void, error: (line: string) => void }} out
 * @returns {number} the exit code
 */
export function validateFiles(files, out = console) {
  if (files.length === 0) {
    out.error('usage: node scripts/quality/validate-results.mjs <result.json>…')
    return 2
  }
  let failed = 0
  for (const file of files) {
    let value
    try {
      value = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      out.error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
      failed += 1
      continue
    }
    const checked = validateResult(value)
    if (checked.ok) {
      out.log(`${basename(file)}: valid (${checked.result.row}, ${checked.result.identity.config}, ${checked.result.verdict.status})`)
    } else {
      failed += 1
      for (const problem of checked.problems) out.error(`${file}: ${problem}`)
    }
  }
  return failed === 0 ? 0 : 1
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  process.exitCode = validateFiles(process.argv.slice(2))
}
