// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Counts read from a test runner's own JSON report, for the raw-results
 * bundle (scripts/proof/raw-results.mjs).
 *
 * The report was written by PR code, so it is read as possibly hostile: the
 * walk is iterative (a deeply nested report cannot overflow the stack), only
 * own properties are read, and anything the runner never writes – an unknown
 * status, a missing list – is an error, not a guess. Each reader also compares
 * the runner's own summary with the tests it lists, so a report whose summary
 * was edited to hide a failure does not read as clean.
 *
 * Counts: `total` tests listed; `passed`, `failed`, `flaky` (passed only on a
 * retry), `skipped` (skipped, pending or todo); `errors` = run-level errors that
 * belong to no test (Playwright's top-level `errors`, a Vitest file that failed
 * with no failed test – for example one that did not load).
 */

/** The count keys, in the order they are written. */
export const COUNT_KEYS = ['total', 'passed', 'failed', 'flaky', 'skipped', 'errors']

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const own = (o, k) => (isObject(o) && Object.hasOwn(o, k) ? o[k] : undefined)
const listOf = (o, k) => {
  const v = own(o, k)
  return Array.isArray(v) ? v : null
}

const zero = () => Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]))

class ReportError extends Error {}

/** Playwright `JSONReportTest.status` → count key. */
const PLAYWRIGHT_STATUS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' }
/** Playwright `stats` key → count key. */
const PLAYWRIGHT_STATS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' }

/**
 * Counts from a Playwright JSON report (`--reporter=json`, or
 * `playwright merge-reports --reporter=json`).
 * @throws {Error} when the report is not one Playwright writes, or its `stats` disagree with its tests.
 */
export function countPlaywright(report) {
  const suites = listOf(report, 'suites')
  const errors = listOf(report, 'errors')
  const stats = own(report, 'stats')
  if (!suites || !errors || !isObject(stats)) throw new ReportError('not a Playwright JSON report (suites, errors, stats)')
  const counts = zero()
  const stack = [...suites]
  while (stack.length) {
    const suite = stack.pop()
    if (!isObject(suite)) throw new ReportError('a suite is not an object')
    for (const child of listOf(suite, 'suites') ?? []) stack.push(child)
    for (const spec of listOf(suite, 'specs') ?? []) {
      const tests = listOf(spec, 'tests')
      if (!tests) throw new ReportError('a spec has no tests list')
      for (const test of tests) {
        const key = PLAYWRIGHT_STATUS[own(test, 'status')]
        if (!key) throw new ReportError(`unknown Playwright test status ${JSON.stringify(own(test, 'status'))}`)
        counts.total++
        counts[key]++
      }
    }
  }
  counts.errors = errors.length
  for (const [stat, key] of Object.entries(PLAYWRIGHT_STATS)) {
    if (own(stats, stat) !== counts[key]) {
      throw new ReportError(`stats.${stat} is ${JSON.stringify(own(stats, stat))} but the report lists ${counts[key]} such test(s)`)
    }
  }
  return counts
}

/** Vitest `assertionResults[].status` → count key. */
const VITEST_STATUS = { passed: 'passed', failed: 'failed', skipped: 'skipped', pending: 'skipped', todo: 'skipped' }

/**
 * Counts from a Vitest JSON report (`--reporter=json`).
 * @throws {Error} when the report is not one Vitest writes, or its totals disagree with its tests.
 */
export function countVitest(report) {
  const files = listOf(report, 'testResults')
  if (!files) throw new ReportError('not a Vitest JSON report (testResults)')
  const counts = zero()
  for (const file of files) {
    const tests = listOf(file, 'assertionResults')
    if (!tests) throw new ReportError('a test file has no assertionResults list')
    let failedHere = 0
    for (const test of tests) {
      const key = VITEST_STATUS[own(test, 'status')]
      if (!key) throw new ReportError(`unknown Vitest test status ${JSON.stringify(own(test, 'status'))}`)
      counts.total++
      counts[key]++
      if (key === 'failed') failedHere++
    }
    if (own(file, 'status') === 'failed' && failedHere === 0) counts.errors++
  }
  const claimed = { numTotalTests: counts.total, numPassedTests: counts.passed, numFailedTests: counts.failed }
  for (const [field, value] of Object.entries(claimed)) {
    if (own(report, field) !== value) {
      throw new ReportError(`${field} is ${JSON.stringify(own(report, field))} but the report lists ${value}`)
    }
  }
  return counts
}

/** The reader for each runner a bundle may name. */
export const COUNTERS = { playwright: countPlaywright, vitest: countVitest }
