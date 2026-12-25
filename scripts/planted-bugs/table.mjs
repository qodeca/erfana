// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One row per planted bug: which check catches it, and the tests that do.
 *
 *   node scripts/planted-bugs/table.mjs <bugs.json> <results dir>... > table.tsv
 *
 * Each results directory comes from run.mjs. A test that also fails in that directory's CLEAN run
 * is not a catch, and neither is one of the {@link NOISE} tests, which fail at random on a loaded machine.
 */
import fs from 'node:fs'
import path from 'node:path'

const NOISE = [
  /CommentParseWorkerAdapter\.test\.ts > .*starts a real worker with both limits/,
  /FileWatcherService\.keepsFollowing\.test\.ts > .*many writes that leave the file briefly missing/,
]
const [bugsFile, ...dirs] = process.argv.slice(2)
const bugs = JSON.parse(fs.readFileSync(bugsFile, 'utf8'))
const read = (dir, id) => {
  const file = path.join(dir, `${id}.json`)
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
}

console.log(['id', 'area', 'file', 'caught by', 'tests'].join('\t'))
let caught = 0
for (const bug of bugs) {
  const by = new Set()
  const tests = new Set()
  for (const dir of dirs) {
    const result = read(dir, bug.id)
    const clean = read(dir, 'CLEAN')
    if (!result) continue
    if (!clean) throw new Error(`${dir} has no CLEAN run, so its failures prove nothing`)
    for (const [run, id] of [[clean, 'CLEAN'], [result, bug.id]]) {
      if (run.checks.unit && !run.unitFailures) throw new Error(`${dir}: the unit tests of ${id} gave no report, so they prove nothing`)
      if (run.checks.e2e && !run.e2eRan && !run.e2eFailures?.length) throw new Error(`${dir}: the e2e run of ${id} ran no test, so it proves nothing`)
    }
    for (const [check, outcome] of Object.entries(result.checks)) {
      if (!['unit', 'e2e'].includes(check) && outcome === 'fail' && clean.checks[check] === 'pass') by.add(check)
    }
    for (const [check, key] of [['unit', 'unitFailures'], ['e2e', 'e2eFailures']]) {
      const known = new Set(clean[key] ?? [])
      const fresh = (result[key] ?? []).filter((test) => !known.has(test) && !NOISE.some((noise) => noise.test(test)))
      if (fresh.length > 0) by.add(check)
      for (const test of fresh) tests.add(test)
    }
  }
  if (by.size > 0) caught += 1
  console.log([bug.id, bug.area, bug.file, [...by].sort().join('+') || 'NOTHING', [...tests].sort().join(' | ')].join('\t'))
}
console.error(`${caught} of ${bugs.length} caught`)
