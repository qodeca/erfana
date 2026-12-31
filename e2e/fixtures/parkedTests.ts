// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The list of parked tests, `e2e/parked-tests.json`: tests that fail at random and do not block a merge for at most
 * 14 days. Only the owner parks a test. They leave the `electron` project, run each night in the `parked` project
 * (playwright.config.ts), and come back by themselves on their end date.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

/** The longest time a test may stay parked. */
export const MAX_PARKED_DAYS = 14

export interface ParkedTest {
  /** The test's full title: describe titles and test title, with one space between them. */
  readonly title: string
  /** `file.e2e.ts:line`; the line is for the reader, the file is a part of the match. */
  readonly file: string
  /** The issue that repairs it. */
  readonly issue: string
  /** First parked day, `YYYY-MM-DD`. */
  readonly since: string
  /** The day it blocks again, `YYYY-MM-DD`; at most {@link MAX_PARKED_DAYS} after `since`. */
  readonly until: string
}

const DAY_MS = 86_400_000
/** The tests with hostile pages guard the way out of a web page: they always block. */
const NEVER_PARKED = /^browser-(?:tab-isolation|hostile-pages|hostile-terminal|local-files)\.e2e\.ts/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** What is wrong with the list, one line for each fault. */
export function parkedFaults(tests: readonly ParkedTest[]): string[] {
  return tests.flatMap((test) => {
    const name = test.title || test.file || 'an entry'
    if ([test.title, test.file, test.issue].some((field) => typeof field !== 'string' || field.trim() === '')) return [`${name}: title, file and issue are needed`]
    if (NEVER_PARKED.test(test.file)) return [`${name}: a test with hostile pages is never parked; repair it`]
    if (!DATE.test(test.since) || !DATE.test(test.until)) return [`${name}: since and until must be YYYY-MM-DD`]
    const days = (Date.parse(test.until) - Date.parse(test.since)) / DAY_MS
    return days > 0 && days <= MAX_PARKED_DAYS ? [] : [`${name}: parked for ${days} days; allowed are 1 to ${MAX_PARKED_DAYS}`]
  })
}

/** The tests that are parked on `today` (UTC): an entry past its end date no longer counts. */
export function parkedOn(tests: readonly ParkedTest[], today: Date): ParkedTest[] {
  const day = today.toISOString().slice(0, 10)
  return tests.filter((test) => test.since <= day && day < test.until)
}

/** Matches exactly the parked tests in Playwright's `grep`; matches nothing when none is parked. */
export function patternOf(tests: readonly ParkedTest[]): RegExp {
  if (tests.length === 0) return /(?!)/
  const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Playwright greps "<project> <file> <titles> <tags>". The file and the whole title count, so that an entry cannot
  // park a test with the same title in another file, or one whose title only ends the same.
  return new RegExp(tests.map((test) => ` ${literal(test.file.replace(/:\d+$/, ''))} ${literal(test.title)}(?= @|$)`).join('|'))
}

/**
 * The pattern of the tests parked today; a list with a fault stops the run. CI sets ERFANA_PARKED_DAY once for a run:
 * its shards deal out one list, so all of them must see the same day, also around midnight and when one runs again.
 */
export function parkedPattern(): RegExp {
  const tests = JSON.parse(readFileSync(path.join(__dirname, '..', 'parked-tests.json'), 'utf8')) as ParkedTest[]
  const faults = parkedFaults(tests)
  if (faults.length > 0) throw new Error(`e2e/parked-tests.json:\n${faults.join('\n')}`)
  return patternOf(parkedOn(tests, new Date(process.env.ERFANA_PARKED_DAY || Date.now())))
}
