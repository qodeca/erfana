// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/** The parts CI splits its suites into: a part left out would leave its tests unrun with every check green. */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { greenWindowsRun, JOB } from './windows-run-green.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// A Windows checkout has CRLF line ends.
const workflow = (name) => readFileSync(`${root}/.github/workflows/${name}`, 'utf8').replaceAll('\r\n', '\n')
const upTo = (total) => Array.from({ length: total }, (_, i) => i + 1)

describe('the CI split', () => {
  it('runs every e2e shard, under the total its names give', () => {
    const text = workflow('e2e-linux.yml')
    const shards = /^ +shard: \[([\d, ]+)\]$/m.exec(text)[1].split(', ').map(Number)
    expect(shards).toEqual(upTo(shards.length))
    expect(new Set([...text.matchAll(/matrix\.shard \}\}\/(\d+)/g)].map((match) => Number(match[1])))).toEqual(new Set([shards.length]))
  })

  it('runs every shard of each split unit suite, on Linux and at night on Windows', () => {
    const suites = new Map()
    for (const [, suite, shard, total] of (workflow('checks.yml') + workflow('e2e-nightly.yml')).matchAll(/'([^']+) --shard=(\d+)\/(\d+)'/g)) {
      suites.set(suite, [...(suites.get(suite) ?? []), [Number(shard), Number(total)]])
    }
    expect([...suites.keys()].sort()).toEqual(['--project main', '--project renderer', 'npx vitest --run --config vitest.main.config.ts --project main'])
    for (const shards of suites.values()) expect(shards).toEqual(upTo(shards.length).map((shard) => [shard, shards.length]))
  })

  it('gives the signature check a download cache of its own, so it does not ask npm for every attestation on each run', () => {
    expect(/ {2}audit-signatures:\n[\s\S]*?npm audit signatures\n\n/.exec(workflow('checks.yml'))[0]).toContain('cache-name: npm-signatures')
    const action = readFileSync(`${root}/.github/actions/setup-node-with-retry/action.yml`, 'utf8')
    expect(action).toContain("key: ${{ inputs.cache-name }}-${{ runner.os }}-${{ hashFiles('package-lock.json') }}")
  })

  it('names only test files that exist in the Windows terminal part', () => {
    const names = /^ +TERMINAL: (.+)$/m.exec(workflow('e2e-nightly.yml'))[1].split(' ')
    const files = readdirSync(`${root}/src/main`, { recursive: true }).map(String).filter((file) => /\.test\.ts$/.test(file))
    expect(names.filter((name) => !files.some((file) => file.includes(name)))).toEqual([])
  })

  it('keeps the eight required check names, each on exactly one job', () => {
    const names = ['checks.yml', 'e2e-linux.yml', 'secret-scan.yml'].flatMap((name) => Object.values(yaml.load(workflow(name)).jobs).map((job) => job.name))
    for (const check of ['Lint', 'Typecheck', 'Unit tests', 'Build', 'Coverage', 'License compliance', 'Secret scan', 'E2E (Linux, xvfb)']) {
      expect(names.filter((name) => name === check), check).toHaveLength(1)
    }
  })

  it('scans a pull request from outside under the required name, and never leaves a skipped job with that name', () => {
    const job = yaml.load(workflow('e2e-linux.yml')).jobs['outside-secret-scan']
    expect(job.name).toBe("${{ github.event.pull_request.head.repo.fork && 'Secret scan' || 'Secret scan (outside pull requests only)' }}")
    expect(job.if).toBe("github.event_name == 'pull_request' && github.event.pull_request.head.repo.fork")
    expect(job.steps.at(-1).run).toBe('node scripts/secret-scan.mjs --own')
  })

  it('asks for a green Windows run before a release, under the name the night run gives that job', () => {
    expect(Object.values(yaml.load(workflow('e2e-nightly.yml')).jobs).map((job) => job.name)).toContain(JOB)
    expect(workflow('release.yml')).toContain('node scripts/windows-run-green.mjs "$(git rev-parse HEAD)"')
  })

  it('takes the saved e2e image at night, under the key the pull request run saves it with', () => {
    const inputs = "INPUTS_HASH: ${{ hashFiles('e2e/docker/**', 'scripts/e2e-linux.sh') }}"
    for (const name of ['e2e-linux.yml', 'e2e-nightly.yml']) {
      expect(workflow(name)).toContain(inputs)
      expect(workflow(name)).toMatch(/e2e-linux-image-\$\{RUNNER_OS\}-\$\{RUNNER_ARCH\}/)
    }
  })
})

describe('the Windows run a release asks for', () => {
  const job = (name, conclusion) => ({ name, conclusion })
  const COMMIT = 'a'.repeat(40)
  const night = (id, over = {}) => ({ id, head_sha: COMMIT, event: 'schedule', ...over })

  it('is a run whose Windows job passed, also when a speed test of that run failed', () => {
    const jobs = { 1: [job(JOB, 'failure')], 2: [job('E2E Nightly (Linux, timing and perf)', 'failure'), job(JOB, 'success')] }
    expect(greenWindowsRun([night(1), night(2)], COMMIT, (id) => jobs[id])).toEqual(night(2))
  })

  it('is not a skipped, a red or a missing one', () => {
    expect(greenWindowsRun([night(1)], COMMIT, () => [job(JOB, 'skipped')])).toBeNull()
    expect(greenWindowsRun([night(1)], COMMIT, () => [job('Windows checks (tests 1/4)', 'success')])).toBeNull()
    expect(greenWindowsRun([], COMMIT, () => [])).toBeNull()
  })

  it('is not a run of another commit, or of a pull request, whose workflow file comes from elsewhere', () => {
    const green = () => [job(JOB, 'success')]
    expect(greenWindowsRun([night(1, { event: 'workflow_dispatch' })], COMMIT, green)).not.toBeNull()
    expect(greenWindowsRun([night(1, { event: 'pull_request' })], COMMIT, green)).toBeNull()
    expect(greenWindowsRun([night(1, { head_sha: 'b'.repeat(40) })], COMMIT, green)).toBeNull()
  })
})
