// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { budgetsOf, planSteps } from './check-fast.mjs'

const names = (changed, tests = []) => Object.keys(planSteps(changed, tests, () => true))

it.each([
  ['src/shared/a.ts', ['typecheck node', 'typecheck web']],
  ['src/main/a.ts', ['typecheck node']],
  ['src/preload/a.ts', ['typecheck node', 'typecheck web']],
  ['src/renderer/src/a.tsx', ['typecheck web']],
  ['e2e/a.e2e.ts', ['typecheck e2e']],
  ['docs/a.md', []],
])('%s gets the type checks that read it', (file, expected) => {
  expect(names([file]).filter((name) => name.startsWith('typecheck')).sort()).toEqual(expected)
})

it('lints only the changed files, and leaves out a deleted one', () => {
  const steps = planSteps(['src/main/a.ts', 'src/main/gone.ts'], [], (file) => !file.includes('gone'))
  expect(steps.eslint.args).toContain('src/main/a.ts')
  expect(steps.eslint.args).not.toContain('src/main/gone.ts')
})

it('checks styles and the design pages for a changed style sheet', () => {
  expect(names(['src/renderer/src/index.css'])).toEqual(expect.arrayContaining(['stylelint', 'design']))
  expect(names(['src/main/a.ts'])).not.toContain('stylelint')
})

it('runs the picked tests, and no test step when there is none', () => {
  expect(planSteps(['src/main/a.ts'], ['src/main/a.test.ts'], () => true)['tests (1 files)'].args).toContain('src/main/a.test.ts')
  expect(names(['docs/a.md']).some((name) => name.startsWith('tests'))).toBe(false)
})

it('keeps a speed budget out of the steps that run side by side, and runs it alone', () => {
  const tests = ['src/main/a.test.ts', 'src/main/a.perf.test.ts']
  const together = Object.values(planSteps(['src/main/a.ts'], tests, () => true)).flatMap(({ args }) => args)
  expect(together).toContain('src/main/a.test.ts')
  expect(together).not.toContain('src/main/a.perf.test.ts')
  expect(budgetsOf(tests)).toEqual(['src/main/a.perf.test.ts'])
})

it('refuses a file name with a typing mistake, which would check nothing and pass', () => {
  const run = spawnSync(process.execPath, ['scripts/check-fast.mjs', '--base', 'HEAD', '--list', 'src/main/no-such-file.ts'], { encoding: 'utf8' })
  expect(run.status).toBe(1)
  expect(run.stderr).toContain('src/main/no-such-file.ts')
  expect(spawnSync(process.execPath, ['scripts/check-fast.mjs', '--base', 'HEAD', '--list', 'src/main/index.ts'], { encoding: 'utf8' }).status).toBe(0)
})
