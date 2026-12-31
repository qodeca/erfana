// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DOCUMENTS, SIDE_BY_SIDE, isDocument, plan } from './check-all.mjs'
import { projects } from './lib/test-cov-projects.mjs'

const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const line = ({ command, args }) => [command, ...args].join(' ')
const PLATFORMS = ['win32', 'darwin', 'linux']
/** Every step of a plan, by name. */
const steps = (options) => {
  const { groups, alone } = plan(options)
  return Object.assign({}, ...groups, alone)
}

/** The plain scripts a package.json script ends up running: `npm run a && npm run b` opened up. */
const leaves = (name) => {
  const parts = scripts[name].split(' && ')
  return parts.every((part) => part.startsWith('npm run ')) ? parts.flatMap((part) => leaves(part.slice('npm run '.length))) : [name]
}

describe('npm run check', () => {
  it('runs every check the documents named one by one before it existed', () => {
    for (const name of ['lint:check', 'lint:css', 'check:claims', 'check:headers', 'check:links', ...leaves('typecheck')]) {
      expect(line(SIDE_BY_SIDE[name]), name).toBe(`npm run --silent ${name}`)
    }
    expect(line(SIDE_BY_SIDE.design)).toBe('npm run --silent design -- --check')
    expect(line(SIDE_BY_SIDE.build)).toMatch(/electron-vite\.js build$/)
  })

  it.each(PLATFORMS)('runs every unit test of every project on %s, whatever changed', (platform) => {
    const all = Object.values(steps({ perf: [], platform }))
    for (const { config, vitestProjects } of projects) {
      const [whole] = vitestProjects
      const runs = all.filter((step) => step.args.includes(config) && step.args.includes(whole))
      expect(runs, whole).toHaveLength(1)
      expect(line(runs[0])).not.toMatch(/--shard|\.test\./)
    }
  })

  it('runs the speed budgets that cover the change, all of them when that is not known, and none beside another check', () => {
    expect(plan({ perf: [] }).alone).toEqual({})
    expect(line(plan({ perf: ['src/a.perf.test.ts'] }).alone['speed budgets'])).toMatch(/src\/a\.perf\.test\.ts$/)
    expect(line(plan().alone['speed budgets'])).toContain('--project main-perf')
    for (const platform of PLATFORMS) {
      for (const group of plan({ platform }).groups) expect(Object.values(group).some((step) => line(step).includes('perf'))).toBe(false)
    }
  })

  it('gives the main suite the machine to itself on Windows, and runs all together elsewhere (#700)', () => {
    const names = (platform) => plan({ platform }).groups.map((group) => Object.keys(group))
    expect(names('win32')).toContainEqual(['tests main'])
    expect(names('win32')).toContainEqual(['tests preload', 'tests renderer'])
    expect(names('linux')).toHaveLength(1)
    expect(names('darwin')).toHaveLength(1)
    expect(names('win32').flat().sort()).toEqual(names('linux').flat().sort())
  })
})

describe('npm run check -- --coverage', () => {
  const all = Object.values(steps({ coverage: true, perf: [] }))

  it('runs every vitest project of test:cov under coverage, with the config that holds its floors', () => {
    for (const { config, vitestProjects } of projects) {
      for (const project of vitestProjects) {
        const runs = all.filter((step) => step.args.includes(config) && step.args.includes(project) && !line(step).includes('--merge-reports'))
        expect(runs, project).toHaveLength(1)
        expect(runs[0].args).toContain('--coverage')
      }
    }
  })

  it('checks the floors of each pass exactly once, and main on the merged report of both its parts', () => {
    for (const { config, vitestProjects } of projects) {
      const gates = all.filter((step) => step.args.includes(config) && !line(step).includes('--coverage.thresholds=false'))
      expect(gates, config).toHaveLength(1)
      for (const project of vitestProjects) expect(gates[0].args).toContain(project)
    }
  })

  it('never lets a --coverage switch follow a --coverage option, which it would reset', () => {
    for (const step of all) {
      const option = step.args.findIndex((arg) => arg.startsWith('--coverage.'))
      if (option >= 0) expect(step.args.indexOf('--coverage')).toBeLessThan(option)
    }
  })
})

describe('a change of documents only', () => {
  it('runs the document checks and the tests that read documents', () => {
    const names = Object.keys(steps({ documentsOnly: true }))
    expect(names).toEqual([...Object.keys(DOCUMENTS), 'tests of scripts'])
  })

  it.each(['docs/ci.md', 'README.md', 'specs/registry.json', 'docs/design-system/tokens.css'])('counts %s as a document', (file) => {
    expect(isDocument(file)).toBe(true)
  })

  it.each(['src/main/services/prompts/templates/a.md', 'e2e/fixtures/a.md', 'CLAUDE.md', 'SDLC.md', '.claude/agents/a.md', 'docs/claude-code/agent-guard.md', 'package.json'])(
    'does not count %s: the app bundles it, a test reads it or an agent follows it',
    (file) => expect(isDocument(file)).toBe(false)
  )
})
