// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ALONE, SIDE_BY_SIDE, phaseOneGroups } from './check-all.mjs'
import { projects } from './lib/test-cov-projects.mjs'

const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const line = ({ command, args }) => [command, ...args].join(' ')
const all = { ...SIDE_BY_SIDE, ...ALONE }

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

  it('runs every vitest project of test:cov under coverage, with the config that holds its floors', () => {
    for (const { config, vitestProjects } of projects) {
      for (const project of vitestProjects) {
        const runs = Object.values(all).filter((step) => step.args.includes(config) && step.args.includes(project) && !line(step).includes('--merge-reports'))
        expect(runs, project).toHaveLength(1)
        expect(runs[0].args).toContain('--coverage')
      }
    }
  })

  it('checks the floors of each pass exactly once, and main on the merged report of both its parts', () => {
    for (const { config, vitestProjects } of projects) {
      const gates = Object.values(all).filter((step) => step.args.includes(config) && !line(step).includes('--coverage.thresholds=false'))
      expect(gates, config).toHaveLength(1)
      for (const project of vitestProjects) expect(gates[0].args).toContain(project)
    }
  })

  it('never lets a --coverage switch follow a --coverage option, which it would reset', () => {
    for (const step of Object.values(all)) {
      const option = step.args.findIndex((arg) => arg.startsWith('--coverage.'))
      if (option >= 0) expect(step.args.indexOf('--coverage')).toBeLessThan(option)
    }
  })

  it.each(['win32', 'darwin', 'linux'])('runs each check of the first phase exactly once on %s', (platform) => {
    expect(phaseOneGroups(platform).flat().sort()).toEqual(Object.keys(SIDE_BY_SIDE).sort())
  })

  it('gives the main suite the machine to itself on Windows, and runs all together elsewhere (#700)', () => {
    expect(phaseOneGroups('win32')).toContainEqual(['coverage main'])
    expect(phaseOneGroups('win32')).toContainEqual(['coverage preload', 'coverage renderer'])
    expect(phaseOneGroups('linux')).toHaveLength(1)
    expect(phaseOneGroups('darwin')).toHaveLength(1)
  })

  it('keeps the timing-budget suites out of the part that shares the machine', () => {
    expect(Object.values(SIDE_BY_SIDE).some((step) => step.args.includes('main-perf'))).toBe(false)
    expect(Object.values(ALONE)[0].args).toContain('main-perf')
  })
})
