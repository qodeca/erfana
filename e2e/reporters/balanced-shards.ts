// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Playwright reporter that replaces the built-in `--shard` split with a
 * round-robin one, so heavy tests spread over every shard.
 *
 * Why this exists. The built-in split gives each shard an equal count of
 * tests, cut into consecutive slices of the run order. That order is by
 * worker fixtures first and file name second, so the browser-* and
 * select-mode-* files sit together at the end, and so do the tests that take
 * the exclusive OS-focus lock (e2e/fixtures/osFocusLock.ts), which stop the
 * second worker while they run. On e2e-linux.yml's 4 shards that made
 * shards 3 and 4 take about 16–18 minutes of tests and shards 1 and 2 about
 * 7–9. Dealing the tests out in turn (unit 1 to shard 1, unit 2 to shard 2,
 * …) gives every shard an equal share of each file, heavy ones included,
 * with no timing data to keep up to date.
 *
 * A unit is what Playwright itself keeps on one worker: a single test in a
 * fully parallel file, a whole `serial` or `default` describe block, or a
 * whole file that is not parallel. Units with no runnable test (skipped at
 * declaration) are dealt out on their own counter, so they do not shift the
 * runnable ones.
 *
 * Without `--shard` this reporter does nothing. Order within a shard is
 * unchanged. Setup and dependency projects run in full in every shard, as
 * with the built-in split.
 */

import type { FullConfig, Reporter, Suite, TestCase, TestRun } from '@playwright/test/reporter'

type ParallelMode = 'none' | 'parallel' | 'serial' | 'default'
const PARALLEL_MODES: readonly unknown[] = ['none', 'parallel', 'serial', 'default']

/**
 * A suite's parallel mode. Playwright keeps it in the internal `_parallelMode`
 * field (its own sharding reads the same field); the public types do not
 * expose it. Throws when the field is missing or unknown, so a Playwright
 * upgrade that changes it fails the run instead of splitting a serial block.
 */
function parallelModeOf(suite: Suite): ParallelMode {
  const mode = (suite as Suite & { _parallelMode?: unknown })._parallelMode
  if (!PARALLEL_MODES.includes(mode)) {
    throw new Error(
      `[balanced-shards] unknown parallel mode ${String(mode)} on suite "${suite.title}": ` +
        'Playwright changed its internals; update e2e/reporters/balanced-shards.ts'
    )
  }
  return mode as ParallelMode
}

/** The object that identifies the unit a test belongs to (see the file comment). */
export function unitKeyOf(test: TestCase): Suite | TestCase {
  let insideParallel = false
  let outermostSequential: Suite | undefined
  let file: Suite | undefined
  for (let suite: Suite | undefined = test.parent; suite; suite = suite.parent) {
    const mode = parallelModeOf(suite)
    if (mode === 'serial' || mode === 'default') outermostSequential = suite
    if (mode === 'parallel') insideParallel = true
    if (suite.type === 'file') file = suite
  }
  if (!insideParallel) return file ?? test.parent
  return outermostSequential ?? test
}

/**
 * Splits the tests into units and deals them out over `total` shards in run
 * order. Returns, per unit, its tests and its 0-based shard.
 */
export function dealUnits(tests: readonly TestCase[], total: number): Array<{ tests: TestCase[]; shard: number }> {
  if (!Number.isInteger(total) || total < 1) throw new Error(`[balanced-shards] shard total must be a positive integer, got ${total}`)
  const units = new Map<Suite | TestCase, TestCase[]>()
  for (const test of tests) {
    const key = unitKeyOf(test)
    const unit = units.get(key)
    if (unit) unit.push(test)
    else units.set(key, [test])
  }
  let runnable = 0
  let skipped = 0
  return [...units.values()].map((unitTests) => {
    const isRunnable = unitTests.some((test) => test.expectedStatus !== 'skipped')
    const position = isRunnable ? runnable++ : skipped++
    return { tests: unitTests, shard: position % total }
  })
}

export default class BalancedShardsReporter implements Reporter {
  async preprocess({ config, suite, testRun }: { config: FullConfig; suite: Suite; testRun: TestRun }): Promise<void> {
    const shard = config.shard
    if (!shard) return
    testRun.skipSharding()

    let kept = 0
    let total = 0
    for (const projectSuite of suite.suites) {
      const units = dealUnits(projectSuite.allTests(), shard.total)
      const outside = units.filter((unit) => unit.shard !== shard.current - 1).flatMap((unit) => unit.tests)
      const projectTotal = units.reduce((sum, unit) => sum + unit.tests.length, 0)
      if (excludeFromProject(testRun, outside)) {
        kept += projectTotal - outside.length
      } else {
        kept += projectTotal
      }
      total += projectTotal
    }
    // Playwright itself fails a run that finds no test, but not a sharded one: every shard would pass with nothing checked.
    if (total === 0) throw new Error('[balanced-shards] no tests found: a sharded run must not pass without a test')
    console.log(`[balanced-shards] shard ${shard.current}/${shard.total}: ${kept} of ${total} tests`)
  }

  printsToStdio(): boolean {
    return false
  }
}

/**
 * Excludes `tests` from the run. Returns false when the project is a setup or
 * dependency project: Playwright makes those read-only (they always run in
 * full) and throws on the first change, before anything is excluded.
 */
function excludeFromProject(testRun: TestRun, tests: readonly TestCase[]): boolean {
  const [first, ...rest] = tests
  if (!first) return true
  try {
    testRun.exclude(first)
  } catch (error) {
    if (error instanceof Error && error.message.includes('setup or teardown project')) return false
    throw error
  }
  for (const test of rest) testRun.exclude(test)
  return true
}
