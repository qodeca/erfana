// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
//
// Regression guard for issue #133: under vitest 3 each per-project config
// auto-discovered `vitest.workspace.ts`, so a coverage pass without
// `--project <name>` silently expanded to all three projects and the suite ran
// about three times per `npm run test:cov`. The flag stays as a guard: these
// assertions fail the moment it is dropped from either the runner's passes or
// the per-area npm scripts.

import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import yaml from 'js-yaml'

import { projects, coverageArgs, projectScope } from './lib/test-cov-projects.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'))
const checksWorkflow = yaml.load(readFileSync(join(here, '..', '.github', 'workflows', 'checks.yml'), 'utf8'))
const coverageJob = checksWorkflow.jobs.coverage
const partJob = checksWorkflow.jobs['coverage-part']

const projectNames = ['main', 'preload', 'renderer']

describe('test-cov project scoping (issue #133)', () => {
  it('covers each workspace project exactly once, with its own config', () => {
    expect(projects.map((project) => project.name)).toEqual(projectNames)
    expect(projects.map((project) => project.config)).toEqual(
      projectNames.map((name) => `vitest.${name}.config.ts`)
    )
  })

  it('scopes every coverage pass with --project <name>', () => {
    for (const project of projects) {
      const args = coverageArgs(project)
      const flagIndex = args.indexOf('--project')
      expect(flagIndex, `${project.name} pass must carry --project`).toBeGreaterThanOrEqual(0)
      expect(args[flagIndex + 1]).toBe(project.name)
      expect(args).toContain('--coverage')
    }
  })

  it('starts vitest through node, never npx, and leaves out/ in place', () => {
    // Node refuses to spawn `npx.cmd` without a shell on Windows (EINVAL), so
    // an npx-based runner fails every pass there before a test runs. And a
    // moved `out/` cannot be moved back while anything watches it.
    const runner = readFileSync(join(here, 'test-cov.mjs'), 'utf8')
    expect(runner).toContain('process.execPath')
    expect(runner).not.toMatch(/['"]npx(\.cmd)?['"]/)
    expect(runner).not.toMatch(/renameSync/)
    expect(existsSync(join(here, '..', 'node_modules', 'vitest', 'vitest.mjs'))).toBe(true)
  })

  it('runs main-perf, the timing-budget suites, in the main pass and no other', () => {
    // Owner decision 2026-10-27, "run speed tests alone": main-perf runs after
    // main, one file at a time, and its coverage merges into coverage/main.
    expect(projects.map((project) => project.vitestProjects)).toEqual([['main', 'main-perf'], ['preload'], ['renderer']])
  })

  it('scopes the per-area npm scripts with the same --project flags', () => {
    for (const project of projects) {
      expect(pkg.scripts[`test:${project.name}`]).toContain(projectScope(project).join(' '))
    }
  })

  it('scopes the CI Coverage merge steps exactly as this runner does', () => {
    // The Coverage job merges the three passes itself rather than through this
    // runner, so a pass that changes here must change there too.
    const runs = coverageJob.steps.map((step) => step.run ?? '')
    for (const project of projects) {
      const merge = `npx ${coverageArgs(project).join(' ')} --merge-reports="$RUNNER_TEMP/coverage-blobs/${project.name}"`
      expect(runs, `${project.name} merge step`).toContain(merge)
    }
  })
})

// M1 item 20: the Coverage job's passes run as parallel parts (vitest blob
// reports) and the `Coverage` job merges them and checks the floors there. These
// hold the split to the whole: every part is one slice of one pass, the slices
// of a pass add up to the pass, no part's floor-free flag reaches a merge, and
// the merge waits for every part.
describe('CI coverage parts add up to the three passes (M1 item 20)', () => {
  const parts = partJob.strategy.matrix.include

  /** `--shard=i/n` in a part's scope → [i, n], or null for an unsharded part. */
  const shardOf = (part) => {
    const m = /--shard=(\d+)\/(\d+)/.exec(part.scope)
    return m ? [Number(m[1]), Number(m[2])] : null
  }
  /** The `--project` names a part's scope runs. */
  const projectsOf = (part) => [...part.scope.matchAll(/--project (\S+)/g)].map((m) => m[1])

  it('gives every pass parts that run exactly its vitest projects, each one whole', () => {
    for (const project of projects) {
      const mine = parts.filter((part) => part.config === project.config)
      expect(mine.length, `${project.name} has parts`).toBeGreaterThan(0)
      expect(mine.every((part) => part.part === project.name || part.part.startsWith(`${project.name}-`))).toBe(true)
      // Each vitest project of the pass: either one unsharded part, or shards
      // 1..n of one n, each once.
      for (const name of project.vitestProjects) {
        const runs = mine.filter((part) => projectsOf(part).includes(name))
        expect(runs.every((part) => projectsOf(part).length === 1), `${name} parts scope one project`).toBe(true)
        const shards = runs.map(shardOf)
        if (shards.length === 1 && shards[0] === null) continue
        const total = shards[0]?.[1]
        expect(shards.every((s) => s !== null && s[1] === total), `${name} shards agree on n`).toBe(true)
        expect(shards.map((s) => s[0]).sort((a, b) => a - b)).toEqual(Array.from({ length: total }, (_, i) => i + 1))
      }
      const scoped = new Set(mine.flatMap(projectsOf))
      expect([...scoped].sort(), `${project.name} parts run only its projects`).toEqual([...project.vitestProjects].sort())
    }
    // No part outside the three passes.
    expect(parts.every((part) => projects.some((project) => project.config === part.config))).toBe(true)
  })

  it('switches the floors off in the parts and only there, and saves a blob report', () => {
    const partRun = partJob.steps.find((step) => (step.run ?? '').includes('npx vitest')).run
    expect(partRun).toContain('--coverage.thresholds=false')
    expect(partRun).toContain('--reporter=blob')
    expect(partRun).toContain('--coverage ')
    expect(JSON.stringify(coverageJob)).not.toContain('thresholds=false')
  })

  it('merges only after every part passed, with every part blob present', () => {
    expect(coverageJob.name).toBe('Coverage')
    expect(coverageJob.needs).toBe('coverage-part')
    expect(coverageJob.if).toMatch(/^always\(\)/)
    expect(coverageJob.steps[0].env.PARTS_RESULT).toBe('${{ needs.coverage-part.result }}')
    expect(coverageJob.steps[0].run).toContain('!= "success"')
    // Each pass's download picks up exactly its own parts' artifacts.
    const artifacts = parts.map((part) => ({ config: part.config, name: `coverage-blob-${part.part}` }))
    for (const project of projects) {
      const download = coverageJob.steps.find((step) => step.with?.path?.endsWith(`/coverage-blobs/${project.name}/`))
      expect(download, `${project.name} download step`).toBeDefined()
      const glob = new RegExp(`^${download.with.pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\-]/g, '\\$&')).join('.*')}$`)
      expect(artifacts.filter((a) => glob.test(a.name)).map((a) => a.name)).toEqual(
        artifacts.filter((a) => a.config === project.config).map((a) => a.name)
      )
    }
    expect(partJob.steps.find((step) => step.with?.name).with.name).toBe('coverage-blob-${{ matrix.part }}')
    const expected = coverageJob.steps.find((step) => step.env?.EXPECTED_BLOBS).env.EXPECTED_BLOBS
    const counts = Object.fromEntries(expected.split(' ').map((entry) => entry.split('=')))
    expect(Object.keys(counts).sort()).toEqual(projectNames)
    for (const project of projects) {
      expect(Number(counts[project.name]), `${project.name} blob count`).toBe(
        parts.filter((part) => part.config === project.config).length
      )
    }
  })
})
