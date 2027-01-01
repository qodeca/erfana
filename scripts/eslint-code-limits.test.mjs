// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The limits for new code, proven to fire: function size, nesting and import direction (eslint.config.mjs § Code
 * limits). Code that broke a limit before 31 December 2026 is listed in eslint-suppressions.json, with a count per file.
 * ESLint fails when a file has more findings than its count, and also when it has fewer: then
 * `npx eslint . --prune-suppressions` lowers the count. The totals below keep anyone from adding to the list by hand.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import { layerOf, wrongWay } from './lib/import-direction.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const eslint = new ESLint({ cwd: ROOT })
const LIMITS = ['max-lines-per-function', 'max-depth', 'erfana/import-direction']
const findings = async (file, code) => {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) })
  return result.messages.filter(({ ruleId }) => LIMITS.includes(ruleId)).map(({ ruleId, severity }) => [ruleId, severity])
}
const functionOf = (lines) => `export function f(): void {\n${'  g()\n'.repeat(lines - 2)}}\n`
const nested = (depth) => `export function f(a: boolean): void {\n${'if (a) {\n'.repeat(depth)}g()\n${'}\n'.repeat(depth)}}\n`

/** Lower a number when the list gets shorter. Never raise one: split the function or turn the import round. */
const TOTALS = { 'erfana/import-direction': 92, 'max-depth': 18, 'max-lines-per-function': 162 }

describe('limits for new code', () => {
  it.each(['src/main/services/probe.ts', 'src/renderer/src/components/Probe.tsx', 'src/preload/probe.ts', 'src/shared/probe.ts'])('hold in %s', async (file) => {
    expect(await findings(file, functionOf(101))).toEqual([['max-lines-per-function', 2]])
    expect(await findings(file, functionOf(100))).toEqual([])
    expect(await findings(file, nested(5))).toEqual([['max-depth', 2]])
    expect(await findings(file, nested(4))).toEqual([])
  })

  it('do not hold in a test, where one describe block holds many tests', async () => {
    expect(await findings('src/main/services/probe.test.ts', functionOf(300))).toEqual([])
  })

  it.each([
    ['src/main/services/probe.ts', '../ipc/registry'],
    ['src/main/services/browser/probe.ts', '../../ipc/registry'],
    ['src/main/utils/probe.ts', '../services/FileService'],
    ['src/main/utils/probe.ts', '@main/services/FileService'],
    ['src/main/utils/probe.ts', '@main/utils/../services/FileService'],
    ['src/renderer/src/hooks/probe.ts', '../components/Toast/Toast'],
    ['src/renderer/src/services/probe.ts', '../hooks/useX'],
    ['src/renderer/src/utils/probe.ts', '../stores/useX'],
    ['src/renderer/src/utils/probe.ts', '@renderer/services/fileGateway']
  ])('refuse the wrong import direction: %s imports %s', async (file, spec) => {
    for (const code of [`import { a } from '${spec}'\nexport const b = a`, `import type { A } from '${spec}'\nexport type B = A`, `export * from '${spec}'`, `export const load = () => import('${spec}')`, `export const load = () => import(\`${spec}\`)`, `export type A = import('${spec}').A`, `export type A = typeof import('${spec}')`, `import a = require('${spec}')\nexport const b = a`, `export const a = require('${spec}')`]) {
      expect(await findings(file, code), code).toContainEqual(['erfana/import-direction', 2])
    }
  })

  it.each([
    ['src/main/ipc/probe.ts', '../services/FileService'],
    ['src/main/services/probe.ts', '../utils/atomicWrite'],
    ['src/main/services/probe.ts', './browser/a'],
    ['src/main/services/browser/browserAppSetup.ts', '../../ipc/registry'],
    ['src/renderer/src/stores/probe.ts', '../services/fileGateway'],
    ['src/renderer/src/services/probe.ts', '../stores/useX'],
    ['src/renderer/src/components/Probe.tsx', '../hooks/useX'],
    ['src/renderer/src/hooks/probe.ts', '../constants/a'],
    ['src/renderer/src/hooks/probe.ts', 'react']
  ])('allow %s to import %s', (file, spec) => expect(wrongWay(file, spec)).toBeNull())

  it('know no layer for a folder that is not listed', () => {
    expect(layerOf('src/renderer/src/constants/a.ts')).toBeNull()
    expect(layerOf('src/shared/a.ts')).toBeNull()
  })
})

/** The list where this branch left `origin/develop`, or null when that branch or the list is not there. */
function listOnBase() {
  try {
    const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    return JSON.parse(git('show', `${git('merge-base', 'origin/develop', 'HEAD')}:eslint-suppressions.json`))
  } catch {
    return null
  }
}

/** `file: rule` for each count that is higher than it was. */
const grown = (now, before) =>
  Object.entries(now).flatMap(([file, rules]) => Object.entries(rules).filter(([rule, { count }]) => count > (before[file]?.[rule]?.count ?? 0)).map(([rule]) => `${file}: ${rule}`))

describe('the list of old code that breaks a limit', () => {
  const list = JSON.parse(readFileSync(path.join(ROOT, 'eslint-suppressions.json'), 'utf8'))

  it('holds only the three limits, and no more findings than its totals', () => {
    const totals = {}
    for (const rules of Object.values(list)) for (const [rule, { count }] of Object.entries(rules)) totals[rule] = (totals[rule] ?? 0) + count
    expect(totals).toEqual(TOTALS)
  })

  // The totals alone would let one file grow while another shrinks. GitHub's test jobs have no base branch to compare with.
  const before = listOnBase()
  it.skipIf(before === null)('has no file with more findings than on develop', () => {
    expect(grown(list, before)).toEqual([])
  })

  it('sees a file that got longer while another got shorter', () => {
    const count = (n) => ({ 'max-depth': { count: n } })
    expect(grown({ a: count(2), b: count(1) }, { a: count(1), b: count(2) })).toEqual(['a: max-depth'])
    expect(grown({ a: count(1), b: count(1) }, { a: count(1) })).toEqual(['b: max-depth'])
    expect(grown({ a: count(1) }, { a: count(2), b: count(1) })).toEqual([])
  })
})
