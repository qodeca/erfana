// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { EXIT, STATUS } from './lib/result.mjs'
import { DEFAULT_SIGNER_WORKFLOW } from './items/fake-old-build.mjs'
import { fakeRun, json } from './test/fake-gh.mjs'
import { ITEMS, USAGE, main, makeContext, parseArgs, runSuite } from './redteam.mjs'

const SCRIPT = fileURLToPath(new URL('./redteam.mjs', import.meta.url))
const EMPTY_DIR = mkdtempSync(path.join(tmpdir(), 'erfana-redteam-cli-'))
afterAll(() => rmSync(EMPTY_DIR, { recursive: true, force: true }))

function capture() {
  const out = []
  const err = []
  return { out, err, log: (s) => out.push(s), errLog: (s) => err.push(s) }
}

describe('parseArgs', () => {
  it('has safe defaults: every item, qodeca/erfana, develop', () => {
    const o = parseArgs([])
    expect(o).toMatchObject({ dryRun: false, items: [1, 2, 3, 4, 5, 6, 7, 8], repo: 'qodeca/erfana', base: 'develop', signerWorkflow: DEFAULT_SIGNER_WORKFLOW, timeoutMin: 20, e2eRuns: 30, streak: 10 })
  })
  it('reads every option', () => {
    const o = parseArgs(['--dry-run', '--items', '3, 6', '--json', 'o.json', '--repo', 'a/b', '--base', 'graph', '--signer-workflow', '.github/workflows/b.yml', '--timeout-min', '5', '--e2e-runs', '50', '--streak', '12', '--managed-dir', 'M', '-h'])
    expect(o).toMatchObject({ dryRun: true, items: [3, 6], json: 'o.json', repo: 'a/b', base: 'graph', signerWorkflow: '.github/workflows/b.yml', timeoutMin: 5, e2eRuns: 50, streak: 12, managedDir: 'M', help: true })
  })
  it.each([
    [['--items', '9'], /no item 9/],
    [['--items', 'x'], /positive whole number/],
    [['--streak', '0'], /positive whole number/],
    [['--repo'], /needs a value/],
    [['--repo', '--dry-run'], /needs a value/],
    [['--repo', 'a/b/c'], /bad --repo/],
    [['--base', '../x'], /bad --base/],
    [['--signer-workflow', 'evil.yml'], /bad --signer-workflow/],
    [['--wat'], /unknown argument/],
  ])('rejects %j', (argv, message) => {
    expect(() => parseArgs(argv)).toThrow(message)
  })
})

describe('runSuite', () => {
  const ctxFor = (routes, extra = {}) => {
    const { run, calls } = fakeRun(routes)
    return { ctx: makeContext(parseArgs(['--managed-dir', EMPTY_DIR]), { run, ...extra }), calls }
  }

  it('dry run: plans the GitHub items, runs only local ones, calls no gh', async () => {
    const { ctx, calls } = ctxFor([['remote get-url', 'https://github.com/qodeca/erfana']])
    const results = await runSuite(ctx, { items: ITEMS.map((i) => i.id), dryRun: true })
    expect(results.map((r) => [r.id, r.status])).toEqual([
      [1, 'planned'], [2, 'planned'], [3, 'not-ready'], [4, 'planned'], [5, 'planned'], [6, 'not-ready'], [7, 'dropped'], [8, 'planned'],
    ])
    expect(calls.filter((c) => c.cmd === 'gh')).toEqual([])
  })

  it('checks the workflow scope once, and stops side-branch items without it', async () => {
    const { ctx, calls } = ctxFor([['-i user', 'X-OAuth-Scopes: repo\n']])
    const results = await runSuite(ctx, { items: [1, 2, 4], dryRun: false })
    expect(results.every((r) => r.status === STATUS.ERROR && /workflow" scope/.test(r.summary))).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('turns an item that throws into an error and goes on', async () => {
    const { ctx } = ctxFor([['run list', 'not json']])
    const results = await runSuite(ctx, { items: [8, 7], dryRun: false })
    expect(results.map((r) => r.status)).toEqual([STATUS.DROPPED, STATUS.ERROR])
    expect(results[1].summary).toMatch(/^the item could not run: /)
  })
})

describe('main', () => {
  it('prints usage on a bad argument and exits 2', async () => {
    const c = capture()
    expect(await main(['--nope'], { log: c.log, err: c.errLog })).toBe(EXIT.USAGE)
    expect(c.err[0]).toContain(USAGE)
  })
  it('prints help and exits 0', async () => {
    const c = capture()
    expect(await main(['--help'], { log: c.log })).toBe(EXIT.OK)
    expect(c.out[0]).toBe(USAGE)
  })
  it('writes the JSON report and exits 3 when something is not proven', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'erfana-redteam-json-'))
    try {
      const file = path.join(dir, 'r.json')
      const runs = Array.from({ length: 3 }, (_, i) => ({ databaseId: i, status: 'completed', conclusion: 'success', createdAt: `2026-12-0${i + 1}T00:00:00Z`, url: 'u' }))
      const { run } = fakeRun([['run list', json(runs)]])
      const c = capture()
      const code = await main(['--items', '7,8', '--json', file], { log: c.log, overrides: { run, now: () => 0 } })
      expect(code).toBe(EXIT.UNPROVEN)
      const report = JSON.parse(readFileSync(file, 'utf8'))
      expect(report).toMatchObject({ repo: 'qodeca/erfana', base: 'develop', dryRun: false, finishedAt: '1970-01-01T00:00:00.000Z' })
      expect(report.results.map((r) => r.status)).toEqual(['dropped', 'not-ready'])
      expect(c.out[0]).toMatch(/\[NOT-READY\] 8\./)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('command line', () => {
  it('runs a dry run end to end and exits 0', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--dry-run', '--managed-dir', EMPTY_DIR], { encoding: 'utf8', timeout: 60000 })
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('DRY RUN (nothing on GitHub was read or changed)')
    expect(r.stdout).toContain('[DROPPED] 7.')
  })
})
