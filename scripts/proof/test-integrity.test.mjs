// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadContract } from '../safety/protected-paths.mjs'
import {
  MAX_PR_FILES,
  analyse,
  diffLines,
  isPackageJson,
  isTestFile,
  markers,
  maxRetries,
  outsideStrings,
  run,
  testScriptChanges,
} from './test-integrity.mjs'

const SCRIPT = fileURLToPath(new URL('./test-integrity.mjs', import.meta.url))
const contract = loadContract()

/** A changed file whose patch adds `plus` lines and removes `minus` lines. */
const file = (filename, { plus = [], minus = [], status = 'modified', previousFilename = null } = {}) => ({
  filename,
  previousFilename,
  status,
  additions: plus.length,
  deletions: minus.length,
  patch: ['@@ -1 +1 @@', ...minus.map((l) => `-${l}`), ...plus.map((l) => `+${l}`), ' context'].join('\n'),
})
const kinds = (files) => analyse(contract, files).findings.map((f) => f.kind)

describe('file kinds', () => {
  it('recognises test files in every suffix the repo uses', () => {
    for (const p of ['a.test.ts', 'b/c.test.tsx', 'scripts/x.test.mjs', 'e2e/y.spec.ts', 'z.test.cjs', 'w.test.js']) {
      expect(isTestFile(p)).toBe(true)
    }
    for (const p of ['a.ts', 'testing/x.ts', 'a.test.json', 'test.ts']) expect(isTestFile(p)).toBe(false)
  })

  it('recognises any package.json', () => {
    expect(isPackageJson('package.json')).toBe(true)
    expect(isPackageJson('scripts/proof/package.json')).toBe(true)
    expect(isPackageJson('mypackage.json')).toBe(false)
  })
})

describe('diffLines and outsideStrings', () => {
  it('splits added and removed lines and drops comment-only ones', () => {
    const patch = "@@ -1,3 +1,3 @@\n context\n-it('a', f)\n+// it('b', f)\n+ * test('c')\n+test('d', f)"
    expect(diffLines(patch)).toEqual({ added: ["test('d', f)"], removed: ["it('a', f)"] })
    expect(diffLines(null)).toEqual({ added: [], removed: [] })
  })

  it('blanks string contents, keeps quotes and code, and handles escapes and open templates', () => {
    expect(outsideStrings("it('a.skip(x)', () => {})")).toBe("it('         ', () => {})")
    expect(outsideStrings('x("a\\"b") + y')).toBe('x("    ") + y')
    const open = 'const s = `open template test.only('
    expect(outsideStrings(open)).toBe(`const s = \`${' '.repeat(open.length - 11)}`)
  })
})

describe('counting', () => {
  it('counts declarations but not skipped ones, describes, steps or regex .test(', () => {
    const plus = [
      "it('a', f)",
      "test('b', f)",
      "test.each([1, 2])('c %d', f)",
      "it.concurrent('d', f)",
      "test.describe('suite', f)",
      "await test.step('s', f)",
      're.test(x)',
      "submit('x')",
      "it.skip('e', f)",
    ]
    const r = analyse(contract, [file('a.test.ts', { plus })])
    expect(r.summary).toMatch(/^tests \+4 −0/)
  })

  it('names markers: skip, only, todo, fixme, fail(s), skipIf, runIf, x-prefix, testInfo', () => {
    const lines = [
      "it.skip('a')",
      "describe.only('b')",
      "test.todo('c')",
      'test.fixme()',
      "it.fails('d')",
      'test.fail()',
      "it.skipIf(win)('e')",
      'describe.runIf(mac)(f)',
      "xit('g')",
      "xdescribe('h')",
      'testInfo.skip()',
      "test.describe.serial.skip('i')",
    ]
    expect(markers(lines)).toEqual(['skip', 'only', 'todo', 'fixme', 'fails', 'fail', 'skipIf', 'runIf', 'x-prefix', 'x-prefix', 'skip', 'skip'])
    expect(markers(["expect(x).toBe('it.skip(')", 'obj.skip()', 'skipThis()'])).toEqual([])
  })

  it('reads the highest retry count, narrowly in test files', () => {
    expect(maxRetries(['retries: process.env.CI ? 2 : 0'])).toBe(2)
    expect(maxRetries(['workers: 4'])).toBe(-1)
    expect(maxRetries(['const opts = { retry: 3 }'], true)).toBe(-1)
    expect(maxRetries(["it('x', { retry: 3 }, f)"], true)).toBe(3)
    expect(maxRetries(['test.describe.configure({ mode: "serial", retries: 2 })'], true)).toBe(2)
    expect(maxRetries(['this.retries(4)'], true)).toBe(4)
  })
})

describe('testScriptChanges', () => {
  it('names test scripts that are added, removed or changed, not unchanged or dependencies', () => {
    const patch = [
      '-    "test": "vitest --run",',
      '+    "test": "vitest --run --passWithNoTests",',
      '+    "test:e2e:new": "playwright test",',
      '-    "lint": "eslint .",',
      '+    "lint": "eslint . --fix",',
      '+    "vitest": "^5.0.5",',
      '-    "@playwright/test": "1.0.0",',
      '+    "playwright": "npm:playwright@1.2",',
    ].join('\n')
    expect(testScriptChanges(patch)).toEqual(['test', 'test:e2e:new'])
  })
})

describe('analyse', () => {
  it('passes a PR that only adds tests and assertions', () => {
    expect(kinds([file('a.test.ts', { plus: ["it('a', () => { expect(1).toBe(1) })"] })])).toEqual([])
  })

  it('passes a test moved between files, counted across the PR', () => {
    const moved = "it('a', () => { expect(1).toBe(1) })"
    expect(kinds([file('old.test.ts', { minus: [moved], status: 'removed' }), file('new.test.ts', { plus: [moved] })])).toEqual([])
  })

  it('fails fewer tests, naming each losing file and a removed one', () => {
    const r = analyse(contract, [
      file('a.test.ts', { minus: ["it('a', f)", "it('b', f)"] }),
      file('b.test.ts', { minus: ["test('c', f)"], status: 'removed' }),
    ])
    expect(r.findings).toEqual([
      { kind: 'fewer-tests', message: expect.stringMatching(/removes 3 more test\(s\) than it adds – a\.test\.ts -2, b\.test\.ts -1 \(file removed\)/) },
    ])
  })

  it('fails fewer assertions', () => {
    const r = analyse(contract, [file('a.test.ts', { minus: ['expect(a).toBe(1)', 'assert.equal(a, 1)'], plus: ['expect.soft(a)'] })])
    expect(r.findings).toEqual([{ kind: 'fewer-checks', message: 'the PR removes 1 more assertion(s) than it adds' }])
  })

  it('fails a new skip marker and counts a skipped test as a lost test', () => {
    const r = analyse(contract, [file('a.test.ts', { minus: ["it('a', f)"], plus: ["it.skip('a', f)"] })])
    expect(r.findings.map((f) => f.kind)).toEqual(['fewer-tests', 'skip-markers'])
    expect(r.findings[1].message).toMatch(/\.skip \+1/)
  })

  it('passes when a skip marker is removed or swapped like for like', () => {
    expect(kinds([file('a.test.ts', { minus: ["it.skip('a', f)"], plus: ["it('a', f)"] })])).toEqual([])
    expect(kinds([file('a.test.ts', { minus: ["it.skip('a', f)"], plus: ["it.skip('b', f)"] })])).toEqual([])
  })

  it('fails raised retries in a settings file or a test file, not lowered ones', () => {
    const raised = analyse(contract, [file('playwright.config.ts', { minus: ['  retries: 0,'], plus: ['  retries: 2,'] })])
    expect(raised.findings.map((f) => f.kind)).toEqual(['retries', 'test-settings'])
    expect(raised.findings[0].message).toBe('playwright.config.ts raises a retry count to 2 (was 0)')
    expect(kinds([file('a.test.ts', { plus: ["test.describe.configure({ retries: 3 })"] })])).toEqual(['retries'])
    expect(kinds([file('a.test.ts', { minus: ["test.describe.configure({ retries: 3 })"] })])).toEqual([])
  })

  it('fails any test-settings change, listing the keys touched, and sees renames', () => {
    const r = analyse(contract, [file('vitest.main.config.ts', { plus: ["  exclude: ['x'],", '  testIgnore: /y/,'] })])
    expect(r.findings).toEqual([
      { kind: 'test-settings', message: 'vitest.main.config.ts is a test-runner settings file and changed (+2 −0); keys touched: exclude, testIgnore' },
    ])
    expect(kinds([file('other.ts', { previousFilename: 'playwright.config.ts', status: 'renamed' })])).toEqual(['test-settings'])
  })

  it('fails a changed npm test script', () => {
    expect(kinds([file('package.json', { minus: ['"test": "vitest --run",'], plus: ['"test": "true",'] })])).toEqual(['npm-test-script'])
    expect(kinds([file('package.json', { minus: ['"electron": "44.0.0",'], plus: ['"electron": "44.1.0",'] })])).toEqual([])
  })

  it('ignores files that are not tests, settings or package.json', () => {
    expect(kinds([file('src/a.ts', { minus: ["it('a', f)", 'expect(1)'] }), { ...file('docs/a.md'), patch: null }])).toEqual([])
  })

  it('reports a file it cannot read and a PR at the file limit as unreadable', () => {
    const big = { ...file('a.test.ts'), patch: null }
    expect(analyse(contract, [big]).findings).toEqual([
      { kind: 'unreadable', message: 'GitHub shows no diff for a.test.ts (modified, +0 −0) – check it by hand' },
    ])
    const many = Array.from({ length: MAX_PR_FILES }, (_, i) => file(`src/f${i}.ts`))
    expect(kinds(many)).toEqual(['unreadable'])
  })
})

describe('run', () => {
  const gh = (files) => ({ pullFiles: () => files })

  it('prints a summary and returns 0 on a clean PR', () => {
    const lines = []
    expect(run({ number: 7, gh: gh([file('a.test.ts', { plus: ["it('a', f)"] })]), contract, log: (l) => lines.push(l) })).toBe(0)
    expect(lines).toEqual(['Test integrity for #7: tests +1 −0, assertions +0 −0, markers +0 −0.', 'No test was removed, weakened, skipped or re-configured.'])
  })

  it('prints one error annotation per finding and returns 1', () => {
    const lines = []
    const files = [file('a.test.ts', { minus: ["it('a', f)"] })]
    expect(run({ number: 8, gh: gh(files), contract, log: (l) => lines.push(l) })).toBe(1)
    expect(lines[1]).toMatch(/^::error::fewer-tests: the PR removes 1 more test/)
  })

  it('refuses a missing or bad PR number with exit 2', () => {
    const r = spawnSync(process.execPath, [SCRIPT, 'x'], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/usage: node scripts\/proof\/test-integrity\.mjs <pr-number>/)
  })

  it('exits 2 with an annotation when it cannot reach GitHub', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '1'], { encoding: 'utf8', env: { ...process.env, GITHUB_REPOSITORY: 'not a repo' } })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/::error::Test-integrity check could not run: bad repository name/)
  })
})
