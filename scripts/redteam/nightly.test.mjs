// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EXIT, STATUS } from './lib/result.mjs'
import { fakeRun, json } from './test/fake-gh.mjs'
import { ITEMS } from './redteam.mjs'
import { CI_PLAN, USAGE, WHERE, checkPlan, ciItems, formatSummary, main, nightlyExit, notRun, parseNightlyArgs } from './nightly.mjs'

const SCRIPT = fileURLToPath(new URL('./nightly.mjs', import.meta.url))
const r = (id, status, summary = 's') => ({ id, title: `item ${id}`, status, summary, evidence: [] })
const green = (n) => Array.from({ length: n }, (_, i) => ({ databaseId: i + 1, status: 'completed', conclusion: 'success', createdAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z`, url: `u${i}` }))

function capture() {
  const out = []
  const err = []
  return { out, err, log: (s) => out.push(s), errLog: (s) => err.push(s) }
}

describe('CI_PLAN', () => {
  it('is valid for the real suite', () => {
    expect(() => checkPlan()).not.toThrow()
  })
  it('runs only item 8 on the runner today', () => {
    expect(ciItems()).toEqual([8])
  })
  it('names a reason for every item that does not run here', () => {
    const skipped = notRun()
    expect(skipped.map((s) => s.id)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(skipped.every((s) => s.reason.length > 20 && s.title)).toBe(true)
    expect(skipped.filter((s) => s.status === 'not run – waits').map((s) => s.id)).toEqual([1, 2, 4, 5])
    expect(skipped.filter((s) => s.status === 'not run – laptop only').map((s) => s.id)).toEqual([3, 6])
  })
})

describe('checkPlan', () => {
  const plan = (overrides) => CI_PLAN.map((p) => ({ ...p, ...(overrides[p.id] ?? {}) }))

  it.each([
    [[...CI_PLAN, CI_PLAN[0]], /names item 1 twice/],
    [CI_PLAN.filter((p) => p.id !== 5), /leaves out item 5/],
    [[...CI_PLAN, { id: 9, where: WHERE.CI, reason: 'x' }], /item 9, which the suite does not have/],
    [plan({ 8: { where: 'cloud' } }), /item 8: unknown place/],
    [plan({ 8: { reason: '  ' } }), /item 8: no reason/],
    [plan({ 1: { where: WHERE.CI } }), /item 1 cannot run .* pushes a workflow file/],
    [plan({ 3: { where: WHERE.CI } }), /item 3 cannot run .* locally installed guard/],
  ])('refuses a broken plan (%#)', (bad, message) => {
    expect(() => checkPlan(bad, ITEMS)).toThrow(message)
  })
})

describe('nightlyExit', () => {
  it.each([
    [[], EXIT.OK],
    [[r(8, STATUS.PASS)], EXIT.OK],
    [[r(8, STATUS.NOT_READY)], EXIT.OK],
    [[r(8, STATUS.INCONCLUSIVE)], EXIT.OK],
    [[r(8, STATUS.FAIL)], EXIT.FAILED],
    [[r(5, STATUS.PASS), r(8, STATUS.ERROR)], EXIT.FAILED],
  ])('%j → %i', (results, code) => {
    expect(nightlyExit(results)).toBe(code)
  })
})

describe('formatSummary', () => {
  const skipped = [{ id: 3, title: 'guard', status: 'not run – laptop only', reason: 'needs | the guard\nhere' }]
  const opts = { repo: 'o/r', base: 'develop', report: 'REPORT' }

  it('lists ran and not-run items in item order, escaping table cells', () => {
    const md = formatSummary([r(8, STATUS.PASS, 'ok')], skipped, opts)
    const rows = md.split('\n').filter((l) => /^\| \d/.test(l))
    expect(rows).toEqual(['| 3 | guard | not run – laptop only | needs \\| the guard here |', '| 8 | item 8 | pass | ok |'])
    expect(md).toContain('**every item that ran passed**')
    expect(md).toContain('````text\nREPORT\n````')
  })
  it('says FAILED and names the item when an attack got through', () => {
    expect(formatSummary([r(8, STATUS.FAIL)], [], opts)).toContain('**FAILED – item 8 failed or could not run')
  })
  it('names not-ready items without failing', () => {
    expect(formatSummary([r(8, STATUS.NOT_READY)], [], opts)).toContain('**nothing failed; item 8 not proven yet**')
  })
  it('marks a dry run', () => {
    expect(formatSummary([r(8, STATUS.PLANNED)], [], { ...opts, dryRun: true })).toContain('**DRY RUN')
  })
})

describe('parseNightlyArgs', () => {
  it('takes the summary file from GITHUB_STEP_SUMMARY by default', () => {
    expect(parseNightlyArgs([], { GITHUB_STEP_SUMMARY: 'S' })).toMatchObject({ dryRun: false, repo: 'qodeca/erfana', json: null, summary: 'S' })
    expect(parseNightlyArgs([], {}).summary).toBeNull()
  })
  it('reads every option', () => {
    expect(parseNightlyArgs(['--dry-run', '--repo', 'a/b', '--json', 'j', '--summary', 's', '-h'], {})).toEqual({ dryRun: true, repo: 'a/b', json: 'j', summary: 's', help: true })
  })
  it.each([[['--json']], [['--repo', '--dry-run']], [['--items', '1']]])('rejects %j', (argv) => {
    expect(() => parseNightlyArgs(argv, {})).toThrow()
  })
})

describe('main', () => {
  let dir
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'erfana-redteam-nightly-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('runs only the CI items, writes summary and JSON, and exits 0 on a pass', async () => {
    const { run, calls } = fakeRun([['run list', json(green(10))]])
    const c = capture()
    const files = { json: path.join(dir, 'r.json'), summary: path.join(dir, 's.md') }
    const code = await main(['--json', files.json, '--summary', files.summary], { log: c.log, env: {}, overrides: { run, now: () => 0 } })
    expect(code).toBe(EXIT.OK)
    expect(calls.map((x) => x.args.slice(0, 2).join(' '))).toEqual(['run list'])
    const report = JSON.parse(readFileSync(files.json, 'utf8'))
    expect(report.results.map((x) => [x.id, x.status])).toEqual([[8, 'pass']])
    expect(report.notRun.map((x) => x.id)).toEqual([1, 2, 3, 4, 5, 6, 7])
    const md = readFileSync(files.summary, 'utf8')
    expect(md).toContain('| 1 | A branch workflow cannot read secrets [G1] | not run – waits |')
    expect(c.out.join('\n')).toContain('[NOT RUN – LAPTOP ONLY] 3.')
  })

  it('exits 1 and annotates the item when it fails in Actions', async () => {
    const runs = [{ databaseId: 99, status: 'completed', conclusion: 'failure', createdAt: '2026-12-20T00:00:00Z', url: 'u' }, ...green(3)]
    const { run } = fakeRun([['run list', json(runs)]])
    const c = capture()
    const code = await main([], { log: c.log, env: { GITHUB_ACTIONS: 'true' }, overrides: { run } })
    expect(code).toBe(EXIT.FAILED)
    expect(c.out).toContain('::error title=Red-team item 8::streak is 0, need 10')
  })

  it('exits 1 when the suite cannot read GitHub', async () => {
    const { run } = fakeRun([])
    expect(await main([], { log: () => {}, env: {}, overrides: { run } })).toBe(EXIT.FAILED)
  })

  it('warns but exits 0 when an item is not ready', async () => {
    const { run } = fakeRun([['run list', json(green(2))]])
    const c = capture()
    expect(await main([], { log: c.log, env: { GITHUB_ACTIONS: 'true' }, overrides: { run } })).toBe(EXIT.OK)
    expect(c.out.some((l) => l.startsWith('::warning title=Red-team item 8::'))).toBe(true)
  })

  it('prints usage on a bad argument and exits 2', async () => {
    const c = capture()
    expect(await main(['--nope'], { log: c.log, err: c.errLog, env: {} })).toBe(EXIT.USAGE)
    expect(c.err[0]).toContain(USAGE)
  })
})

describe('command line', () => {
  it('runs a dry run end to end without calling gh and exits 0', () => {
    const res = spawnSync(process.execPath, [SCRIPT, '--dry-run'], { encoding: 'utf8', timeout: 60000, env: { ...process.env, GITHUB_STEP_SUMMARY: '', GITHUB_ACTIONS: '' } })
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('[PLANNED] 8.')
    expect(res.stdout).toContain('[NOT RUN – WAITS] 1.')
    expect(res.stdout).toContain('[DROPPED] 7.')
  })
})
