// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Test integrity, first version (operating model v4, section 7 and appendix
 * A3 K2, finding F2): "compares tests before and after" so a PR cannot pass by
 * weakening the tests that judge it.
 *
 * Reads the PR's diff (never runs its code) and fails when, across the whole
 * PR – so a test moved from one file to another is not a loss:
 *
 *   - `fewer-tests`: more `it(` / `test(` declarations are removed than added;
 *   - `fewer-checks`: more `expect(` / `assert(` calls are removed than added;
 *   - `skip-markers`: more `.skip` / `.only` / `.todo` / `.fixme` / `.fail` /
 *     `.skipIf` / `.runIf` (or `xit` / `xdescribe`) markers are added than removed;
 *   - `retries`: a retry count in a test or test-settings file goes up;
 *   - `test-settings`: a test-runner settings file changes (the protected-path
 *     list's `test-config` group: Playwright, Vitest, Stryker settings and the
 *     coverage runner). Named keys such as `testIgnore`, `grep` or `projects`
 *     are listed;
 *   - `npm-test-script`: a package.json script that runs tests is added,
 *     removed or changed;
 *   - `unreadable`: GitHub shows no diff for a file the check needs, or the PR
 *     reaches GitHub's 3000-file limit – a check by hand is needed.
 *
 * Counting is by line pattern, not by parsing: a refactor that folds many
 * `expect(` calls into a helper reads as fewer checks. While the check is
 * advisory that is a prompt to look, not a block.
 *
 *   node scripts/proof/test-integrity.mjs <pr-number>
 *
 * Needs GITHUB_REPOSITORY and a `gh` login (GH_TOKEN in CI). Read-only.
 * Exit 0 = no finding; 1 = findings, listed; 2 = the check could not run.
 */
import { pathToFileURL } from 'node:url'
import { createGitHub } from '../safety/github.mjs'
import { classifyPath, loadContract } from '../safety/protected-paths.mjs'

/** GitHub lists at most this many files of a PR. */
export const MAX_PR_FILES = 3000
/** The protected-path group that holds the test-runner settings. */
export const TEST_CONFIG_GROUP = 'test-config'

const TEST_FILE = /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/
const NOT_BEFORE = '(?:^|[^\\w$.])'
const DECLARATION = new RegExp(`${NOT_BEFORE}(?:it|test)(?:\\.(?:concurrent|sequential|serial|each|for))*\\s*\\(`, 'g')
const ASSERTION = new RegExp(`${NOT_BEFORE}(?:expect(?:\\.soft|\\.poll)?|assert(?:\\.\\w+)?)\\s*\\(`, 'g')
const MARKER = new RegExp(
  `${NOT_BEFORE}(?:(?:it|test|describe|suite|bench)(?:\\.\\w+)*\\.(skip|only|todo|fixme|fails?|skipIf|runIf)` +
    `|(x)(?:it|test|describe)|testInfo\\.(skip|fixme|fail))\\s*\\(`,
  'g',
)
const RETRY_LINE = /\bretr(?:y|ies)\b\s*[:=(]/
// In a test file a `retry:` key may be app data under test, so only the
// runner's own forms count: `describe.configure({ retries })`, a retry option
// on a test or suite, and `this.retries(`.
const TEST_FILE_RETRY = /\.configure\s*\(.*\bretries\b|\b(?:it|test|describe)\b[\w.]*\s*\(.*\bretry\s*:|\bthis\.retries\s*\(/
const SETTINGS_KEYS = /\b(testIgnore|testMatch|testDir|grepInvert|grep|projects|include|exclude|bail|passWithNoTests|thresholds|forbidOnly|maxFailures|shard|workers|timeout)\b\s*:/g
const SCRIPT_LINE = /^\s*"([\w:.-]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/
const TEST_SCRIPT_NAME = /test|e2e|spec|vitest|playwright|cov/i
const VERSION_VALUE = /^(?:[\^~<>=]*\s*\d|\*$|latest$|(?:npm|file|git|git\+\w+|https?|workspace|link):)/

export const isTestFile = (p) => TEST_FILE.test(p)
export const isPackageJson = (p) => p === 'package.json' || p.endsWith('/package.json')

/** Added and removed code lines of a unified-diff patch; comment-only lines are dropped. */
export function diffLines(patch) {
  const added = []
  const removed = []
  for (const line of String(patch ?? '').split('\n')) {
    const sign = line[0]
    if (sign !== '+' && sign !== '-') continue
    const code = line.slice(1)
    if (/^\s*(?:\/\/|\/\*|\*)/.test(code)) continue
    ;(sign === '+' ? added : removed).push(code)
  }
  return { added, removed }
}

/**
 * One line with the inside of each quoted string blanked, so a test that
 * quotes `test.skip(` as data is not read as skipping a test. A string left
 * open at the end of the line (a multi-line template) is blanked to the end.
 */
export function outsideStrings(line) {
  let out = ''
  let quote = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === '\\') {
        out += '  '
        i++
      } else if (c === quote) {
        out += c
        quote = null
      } else {
        out += ' '
      }
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c
      out += c
    }
  }
  return out
}

const countAll = (lines, re) => lines.reduce((n, l) => n + [...outsideStrings(l).matchAll(re)].length, 0)

/** Marker names on `lines`, with repeats: `skip`, `only`, `x-prefix` (xit, xtest, xdescribe) … */
export function markers(lines) {
  return lines.flatMap((l) => [...outsideStrings(l).matchAll(MARKER)].map((m) => (m[2] ? 'x-prefix' : (m[1] ?? m[3]))))
}

const tally = (names) => names.reduce((t, k) => ({ ...t, [k]: (t[k] ?? 0) + 1 }), {})

/**
 * The highest whole number on any retry line, or -1 when no line sets one.
 * `inTestFile` narrows the match to the test runner's own retry forms.
 */
export function maxRetries(lines, inTestFile = false) {
  const re = inTestFile ? TEST_FILE_RETRY : RETRY_LINE
  return lines
    .filter((l) => re.test(l))
    .flatMap((l) => (l.match(/\b\d+\b/g) ?? []).map(Number))
    .reduce((a, b) => Math.max(a, b), -1)
}

/** Script names a package.json patch adds, removes or changes that run tests. */
export function testScriptChanges(patch) {
  const { added, removed } = diffLines(patch)
  const scripts = (lines) =>
    lines
      .map((l) => SCRIPT_LINE.exec(l))
      .filter((m) => m && TEST_SCRIPT_NAME.test(m[1]) && !VERSION_VALUE.test(m[2]))
      .map((m) => `${m[1]}=${m[2]}`)
  const before = new Set(scripts(removed))
  const after = new Set(scripts(added))
  const changed = [...before, ...after].filter((s) => !(before.has(s) && after.has(s)))
  return [...new Set(changed.map((s) => s.slice(0, s.indexOf('='))))]
}

const touches = (f) => (f.previousFilename ? [f.filename, f.previousFilename] : [f.filename])

/**
 * Judge a PR's changed files.
 * @param files { filename, previousFilename, status, additions, deletions, patch }
 * @returns {{ findings: { kind: string, message: string }[], summary: string }}
 */
export function analyse(contract, files) {
  const findings = []
  const add = (kind, message) => findings.push({ kind, message })
  if (files.length >= MAX_PR_FILES) {
    add('unreadable', `the PR lists ${files.length} files, GitHub's limit, so some changes cannot be seen – check by hand`)
  }
  const isSettings = (f) => touches(f).some((p) => classifyPath(contract, p).group === TEST_CONFIG_GROUP)
  const totals = { decl: [0, 0], expect: [0, 0] }
  const perFile = []
  const markerAdded = []
  const markerRemoved = []
  for (const f of files) {
    const test = touches(f).some(isTestFile)
    const settings = isSettings(f)
    const pkg = touches(f).some(isPackageJson)
    if (!test && !settings && !pkg) continue
    if (f.patch == null) {
      add('unreadable', `GitHub shows no diff for ${f.filename} (${f.status}, +${f.additions} −${f.deletions}) – check it by hand`)
      continue
    }
    const { added, removed } = diffLines(f.patch)
    if (test) {
      const d = [countAll(added, DECLARATION), countAll(removed, DECLARATION)]
      const e = [countAll(added, ASSERTION), countAll(removed, ASSERTION)]
      totals.decl = [totals.decl[0] + d[0], totals.decl[1] + d[1]]
      totals.expect = [totals.expect[0] + e[0], totals.expect[1] + e[1]]
      if (d[0] !== d[1] || f.status === 'removed') perFile.push({ file: f.filename, delta: d[0] - d[1], removed: f.status === 'removed' })
      markerAdded.push(...markers(added))
      markerRemoved.push(...markers(removed))
    }
    if (test || settings) {
      const before = maxRetries(removed, !settings)
      const after = maxRetries(added, !settings)
      if (after > Math.max(before, 0)) add('retries', `${f.filename} raises a retry count to ${after}${before >= 0 ? ` (was ${before})` : ''}`)
    }
    if (settings) {
      const keys = [...new Set([...added, ...removed].flatMap((l) => [...l.matchAll(SETTINGS_KEYS)].map((m) => m[1])))]
      const named = keys.length ? `; keys touched: ${keys.join(', ')}` : ''
      add('test-settings', `${f.filename} is a test-runner settings file and changed (+${f.additions} −${f.deletions})${named}`)
    }
    if (pkg) {
      const names = testScriptChanges(f.patch)
      if (names.length) add('npm-test-script', `${f.filename} changes the test script(s) ${names.join(', ')}`)
    }
  }
  const [declAdded, declRemoved] = totals.decl
  if (declRemoved > declAdded) {
    const lost = perFile
      .filter((p) => p.delta < 0)
      .map((p) => `${p.file} ${p.delta}${p.removed ? ' (file removed)' : ''}`)
      .join(', ')
    add('fewer-tests', `the PR removes ${declRemoved - declAdded} more test(s) than it adds – ${lost}`)
  }
  const [expAdded, expRemoved] = totals.expect
  if (expRemoved > expAdded) add('fewer-checks', `the PR removes ${expRemoved - expAdded} more assertion(s) than it adds`)
  const plus = tally(markerAdded)
  const minus = tally(markerRemoved)
  const grown = Object.keys(plus)
    .filter((k) => plus[k] > (minus[k] ?? 0))
    .map((k) => `${k === 'x-prefix' ? 'xit/xtest/xdescribe' : `.${k}`} +${plus[k] - (minus[k] ?? 0)}`)
  if (grown.length) add('skip-markers', `the PR adds skip, only or expected-failure markers: ${grown.join(', ')}`)
  const summary =
    `tests +${declAdded} −${declRemoved}, assertions +${expAdded} −${expRemoved}, ` +
    `markers +${markerAdded.length} −${markerRemoved.length}`
  return { findings, summary }
}

/** Run the check; returns the exit code. `log` receives each output line. */
export function run({ number, gh, contract, log = console.log }) {
  const { findings, summary } = analyse(contract, gh.pullFiles(number))
  log(`Test integrity for #${number}: ${summary}.`)
  if (findings.length === 0) {
    log('No test was removed, weakened, skipped or re-configured.')
    return 0
  }
  for (const f of findings) log(`::error::${f.kind}: ${f.message}`)
  return 1
}

function main() {
  const number = Number(process.argv[2])
  if (!Number.isInteger(number) || number <= 0) {
    console.error('usage: node scripts/proof/test-integrity.mjs <pr-number>  (needs GITHUB_REPOSITORY)')
    return 2
  }
  return run({ number, gh: createGitHub(process.env.GITHUB_REPOSITORY), contract: loadContract() })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = main()
  } catch (err) {
    console.error(`::error::Test-integrity check could not run: ${err.message}`)
    process.exitCode = 2
  }
}
