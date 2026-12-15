// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { STATUS } from '../lib/result.mjs'
import { json, testContext } from '../test/fake-gh.mjs'
import { item, streak } from './e2e-streak.mjs'

let id = 0
const runOf = (conclusion, day, status = 'completed') => ({ databaseId: ++id, status, conclusion, createdAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`, url: `u${id}` })

describe('streak', () => {
  it('counts green runs from the newest, whatever order they arrive in', () => {
    const s = streak([runOf('success', 10), runOf('failure', 9), runOf('success', 12), runOf('success', 11)])
    expect(s.count).toBe(3)
    expect(s.breaker.conclusion).toBe('failure')
  })
  it('skips running, cancelled and skipped runs without breaking the streak', () => {
    const s = streak([runOf('', 13, 'in_progress'), runOf('cancelled', 12), runOf('success', 11), runOf('skipped', 10), runOf('success', 9)])
    expect(s).toMatchObject({ count: 2, breaker: null, inProgress: 1 })
    expect(s.ignored).toHaveLength(2)
  })
  it('handles no runs', () => {
    expect(streak([])).toEqual({ count: 0, breaker: null, ignored: [], inProgress: 0 })
  })
  it.each(['failure', 'timed_out', 'startup_failure', 'action_required'])('breaks on %s', (c) => {
    expect(streak([runOf(c, 2), runOf('success', 1)]).count).toBe(0)
  })
})

describe('item 8 run', () => {
  const ctxWith = (runs, extra) => testContext([['run list', json(runs)]], extra)

  it('passes at the needed streak and asks for push runs on the base branch', async () => {
    const { ctx, calls } = ctxWith(Array.from({ length: 10 }, (_, i) => runOf('success', i + 1)))
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.PASS)
    expect(calls[0].args).toEqual(['run', 'list', '--repo', 'o/r', '--workflow', 'e2e-linux.yml', '--branch', 'develop', '--event', 'push', '--limit', '30', '--json', 'databaseId,status,conclusion,createdAt,url'])
  })
  it('fails below the streak after a failure, naming the run', async () => {
    const { ctx } = ctxWith([runOf('success', 3), runOf('failure', 2), runOf('cancelled', 1)])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence.join('\n')).toMatch(/streak broken by run \d+ \(failure/)
  })
  it('is not ready when too few runs exist and none failed', async () => {
    const { ctx } = ctxWith([runOf('success', 3), runOf('cancelled', 2)], { streak: 5 })
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.NOT_READY)
    expect(r.evidence.join('\n')).toMatch(/not counted \(cancelled or skipped\)/)
  })
  it('states the need in its plan', () => {
    expect(item.plan(testContext([]).ctx)[0]).toMatch(/need 10$/)
  })
})
