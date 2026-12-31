// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
//
// Regression guard for the owner decision of 2026-10-27, "run speed tests
// alone": the timing-budget suites (`*.perf.test.*`) run in their own vitest
// project, `main-perf`, one file at a time and only after every other file of
// the run – in `npm test` / `npm run test:ci` (vitest.config.ts) and in
// `npm run test:main`, `npm run test:cov` and the CI Coverage job
// (vitest.main.config.ts). Their budgets are main-thread and event-loop time,
// which every test file running beside them only adds to.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import yaml from 'js-yaml'

import rootConfig from '../vitest.config.ts'
import mainConfig from '../vitest.main.config.ts'
import { mainPerfProject, mainProject, PERF_TEST_PATTERN } from '../vitest.main.projects.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('main-perf runs the timing-budget suites alone (owner decision 2026-10-27)', () => {
  it('takes the *.perf.test.* files out of main, and nothing else', () => {
    expect(mainProject.test.exclude).toContain(PERF_TEST_PATTERN)
    expect(mainPerfProject.test.include).toEqual(
      mainProject.test.include.map((glob) => glob.replace('*.test.', '*.perf.test.'))
    )
  })

  it('runs one file at a time, in a group after every other project', () => {
    expect(mainPerfProject.test.fileParallelism).toBe(false)
    expect(mainPerfProject.test.sequence.groupOrder).toBeGreaterThan(0)
    // Every other project stays in vitest's first group (groupOrder 0).
    expect(mainProject.test.sequence).toBeUndefined()
    for (const file of ['vitest.preload.config.ts', 'vitest.renderer.config.ts']) {
      expect(readFileSync(join(root, file), 'utf8'), file).not.toMatch(/groupOrder/)
    }
  })

  it('is part of every run that runs main', () => {
    expect(rootConfig.test.projects).toEqual(expect.arrayContaining([mainProject, mainPerfProject]))
    expect(mainConfig.test.projects).toEqual([mainProject, mainPerfProject])
  })
})

// The CI parts: scripts/test-cov.test.mjs proves that they run every project once and in full.
describe('CI runs every unit test once, main-perf alone', () => {
  const { jobs } = yaml.load(readFileSync(join(root, '.github', 'workflows', 'checks.yml'), 'utf8'))
  const parts = jobs['coverage-part'].strategy.matrix.include

  it('gives main-perf a part, and so a computer, of its own', () => {
    const scopes = parts.map((part) => part.scope).filter((scope) => scope.includes(mainPerfProject.test.name))
    expect(scopes).toEqual([`--project ${mainPerfProject.test.name}`])
  })

  it('has parts for every project of the whole suite', () => {
    const named = new Set(parts.map((part) => /--project (\S+)/.exec(part.scope)[1]))
    const files = { 'vitest.preload.config.ts': 'preload', 'vitest.renderer.config.ts': 'renderer' }
    const all = rootConfig.test.projects.map((project) => (typeof project === 'string' ? files[project.replace('./', '')] : project.test.name))
    expect([...named].sort()).toEqual(all.sort())
  })

  it('runs no unit test in a second job, and passes `Unit tests` only when every part passed', () => {
    const testing = Object.entries(jobs).filter(([, job]) => job.steps.some((step) => /vitest(?!.*--merge-reports)|npm (run )?test/.test(step.run ?? '')))
    expect(testing.map(([id]) => id)).toEqual(['coverage-part'])
    expect(jobs.test.name).toBe('Unit tests')
    expect(jobs.test.needs).toBe('coverage-part')
    expect(jobs.test.if).toMatch(/^always\(\)/)
    expect(jobs.test.steps[0].env.PARTS_RESULT).toBe('${{ needs.coverage-part.result }}')
    expect(jobs.test.steps[0].run).toContain('!= "success"')
  })

  it('keeps the chokidar guard and the deprecation tripwire with the tests', () => {
    const { steps } = jobs['coverage-part']
    const guard = steps.find((step) => step.name === 'Guard - chokidar 5 pinned, no braces in production')
    expect(parts.map((part) => `matrix.part == '${part.part}'`)).toContain(guard.if)
    expect(steps.find((step) => (step.run ?? '').includes('npx vitest')).run).toContain("grep -iE 'deprecated|DEP[0-9]+'")
  })
})
