// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { namedFiles, perfTestsFor, projectFiles, readersOf, selectTests, testDistances } from './test-selection.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

describe('namedFiles', () => {
  const known = new Set(['src/main/a.ts', 'src/shared/ipc/index.ts', 'src/main/b.tsx', 'src/main/w.ts', 'docs/x.md'])
  const names = (text) => [...namedFiles('src/main/a.ts', text, known)].sort()

  it('follows relative imports, aliases, folders and a file read by its path', () => {
    expect(names(`import { b } from './b'\nimport type { C } from '@shared/ipc'\nreadFileSync('docs/x.md')`)).toEqual(['docs/x.md', 'src/main/b.tsx', 'src/shared/ipc/index.ts'])
  })

  it('ignores the query of a worker import, the file itself and unknown names', () => {
    expect(names(`import w from './w?nodeWorker'; import './a'; import x from './missing'`)).toEqual(['src/main/w.ts'])
  })
})

describe('selectTests', () => {
  const readers = new Map(Object.entries({
    'src/a.ts': new Set(['src/a.test.ts', 'src/b.ts']),
    'src/b.ts': new Set(['src/b.test.ts', 'src/c.ts']),
    'src/c.ts': new Set(['src/c.test.ts']),
  }))

  it('takes the tests one and two imports away, nearest first, and says how many it left', () => {
    expect(selectTests(['src/a.ts'], readers)).toEqual({ selected: ['src/a.test.ts', 'src/b.test.ts'], left: 0 })
    expect(selectTests(['src/a.ts'], readers, 1)).toEqual({ selected: ['src/a.test.ts'], left: 1 })
  })

  it('always runs a test that changed itself', () => {
    expect(selectTests(['src/c.test.ts', 'src/a.ts'], readers, 1).selected).toContain('src/c.test.ts')
  })

  it('counts imports, not files, so a loop of imports ends', () => {
    const loop = new Map([['x.ts', new Set(['y.ts'])], ['y.ts', new Set(['x.ts', 'y.test.ts'])]])
    expect(testDistances(['x.ts'], loop)).toEqual(new Map([['y.test.ts', 2]]))
  })
})

describe('perfTestsFor', () => {
  const readers = new Map([['src/p.ts', new Set(['src/p.perf.test.ts', 'src/p.test.ts'])]])

  it('names the speed budgets that cover a change, and all of them for a changed tool or library', () => {
    expect(perfTestsFor(['src/p.ts'], readers)).toEqual(['src/p.perf.test.ts'])
    expect(perfTestsFor(['src/other.ts'], readers)).toEqual([])
    expect(perfTestsFor(['package-lock.json'], readers)).toBe('all')
  })
})

/** The proof that the fast check is worth running: 24 planted bugs that unit tests catch (scripts/planted-bugs/). */
describe('the planted bugs', () => {
  const folder = path.join(root, 'scripts/planted-bugs')
  const bugs = JSON.parse(fs.readFileSync(path.join(folder, 'bugs.json'), 'utf8'))
  const rows = fs.readFileSync(path.join(folder, 'caught-before.tsv'), 'utf8').trim().split(/\r?\n/).slice(1).map((row) => row.split('\t'))
  const byUnit = rows.filter(([, , , caughtBy]) => caughtBy.includes('unit'))
  const readers = readersOf(root, projectFiles(root))

  it('are 24 that unit tests catch', () => expect(byUnit).toHaveLength(24))

  it.each(byUnit.map(([id, , , , tests]) => [id, tests]))('%s: a test that catches it is picked', (id, tests) => {
    const catching = tests.split(' | ').map((test) => test.split(' > ')[0])
    const { selected } = selectTests([bugs.find((bug) => bug.id === id).file], readers)
    expect(selected.filter((file) => catching.includes(file))).not.toEqual([])
  })
})
