// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { classifyEnd, nextStart, planSlots } from './session-policy.mjs'

const detect = { rateLimited: ['usage limit reached'], contextFull: ['prompt is too long'] }
const restart = { maxCrashes: 3, windowMinutes: 60, backoffSeconds: [10, 60], rateLimitWaitMinutes: 30, idleMinutes: 15 }
const NOW = Date.parse('2026-12-15T10:00:00Z')
const TICK = 30_000
const MIN = 60_000

describe('classifyEnd', () => {
  it('trusts the saved state for rate limits and full context', () => {
    expect(classifyEnd({ code: 1, state: { status: 'rate-limited' }, detect })).toBe('rate-limited')
    expect(classifyEnd({ code: 0, state: { status: 'context-full' }, detect })).toBe('context-full')
  })

  it('reads the output tail when the session died before writing its state', () => {
    expect(classifyEnd({ code: 1, tail: 'Claude AI Usage Limit Reached|1765800000', detect })).toBe('rate-limited')
    expect(classifyEnd({ code: 1, tail: 'Error: Prompt is too long', detect })).toBe('context-full')
  })

  it('treats any other non-zero exit as a crash, even with an old "done" state', () => {
    expect(classifyEnd({ code: 1, state: { status: 'done' }, detect })).toBe('crash')
    expect(classifyEnd({ code: null, state: null, detect })).toBe('crash')
  })

  it('splits clean exits into done and waiting', () => {
    expect(classifyEnd({ code: 0, state: { status: 'done' }, detect })).toBe('done')
    expect(classifyEnd({ code: 0, state: { status: 'waiting' }, detect })).toBe('waiting')
    expect(classifyEnd({ code: 0, state: null, detect })).toBe('waiting')
  })

  it('a stop by the supervisor wins over everything else', () => {
    expect(classifyEnd({ code: 1, killedFor: 'lease-lost', tail: 'usage limit reached', detect })).toBe('lease-lost')
    expect(classifyEnd({ code: 1, killedFor: 'stopped', detect })).toBe('stopped')
  })
})

describe('nextStart', () => {
  it('backs off after each crash and gives up past maxCrashes in the window', () => {
    const first = nextStart('crash', null, [], NOW, restart, TICK)
    expect(first).toMatchObject({ action: 'resume', at: NOW + 10_000, crashes: [NOW] })
    const second = nextStart('crash', null, first.crashes, NOW + MIN, restart, TICK)
    expect(second.at).toBe(NOW + MIN + 60_000)
    const fourth = nextStart('crash', null, [NOW, NOW + 1, NOW + 2], NOW + 3, restart, TICK)
    expect(fourth.action).toBe('give-up')
  })

  it('forgets crashes older than the window and keeps the last backoff step', () => {
    const later = NOW + 61 * MIN
    expect(nextStart('crash', null, [NOW, NOW + 1, NOW + 2], later, restart, TICK)).toMatchObject({ action: 'resume', crashes: [later] })
    expect(nextStart('crash', null, [later - 2, later - 1], later, restart, TICK).at).toBe(later + 60_000)
  })

  it('resumes a rate-limited session at its reset time, or after the default wait', () => {
    const retryAt = '2026-12-15T11:30:00Z'
    expect(nextStart('rate-limited', { retryAt }, [], NOW, restart, TICK)).toMatchObject({ action: 'resume', at: Date.parse(retryAt) })
    expect(nextStart('rate-limited', null, [], NOW, restart, TICK).at).toBe(NOW + 30 * MIN)
    // A reset time in the past means "now", not a time-travel.
    expect(nextStart('rate-limited', { retryAt: '2026-12-15T09:00:00Z' }, [], NOW, restart, TICK).at).toBe(NOW)
  })

  it('does not count rate limits or full contexts as crashes', () => {
    expect(nextStart('rate-limited', null, [NOW - 1], NOW, restart, TICK).crashes).toEqual([NOW - 1])
    expect(nextStart('context-full', null, [], NOW, restart, TICK)).toMatchObject({ action: 'fresh', at: NOW, crashes: [] })
  })

  it('wakes a waiting session at its wake time and restarts a finished one fresh after the idle wait', () => {
    expect(nextStart('waiting', { wakeAt: '2026-12-15T10:05:00Z' }, [], NOW, restart, TICK).at).toBe(NOW + 5 * MIN)
    expect(nextStart('waiting', {}, [], NOW, restart, TICK).at).toBe(NOW + 15 * MIN)
    expect(nextStart('done', {}, [], NOW, restart, TICK)).toMatchObject({ action: 'fresh', at: NOW + 15 * MIN })
  })

  it('waits a tick after losing the lease and never restarts a stopped session', () => {
    expect(nextStart('lease-lost', null, [], NOW, restart, TICK)).toMatchObject({ action: 'resume', at: NOW + TICK })
    expect(nextStart('stopped', null, [], NOW, restart, TICK).action).toBe('none')
  })
})

describe('planSlots', () => {
  const s = (id, role) => ({ id, role })
  it('runs the lead and builders up to the cap; the rest are skipped with the reason', () => {
    const sessions = [s('lead', 'lead'), s('b1', 'builder'), s('b2', 'builder'), s('b3', 'builder'), s('b4', 'builder')]
    const { run, skipped } = planSlots(sessions, 3)
    expect(run.map((x) => x.id)).toEqual(['lead', 'b1', 'b2', 'b3'])
    expect(skipped).toEqual([{ id: 'b4', reason: "the level's WIP cap is 3 builders" }])
  })

  it('handles no builders and a cap of zero', () => {
    expect(planSlots([s('lead', 'lead')], 3).run).toHaveLength(1)
    expect(planSlots([s('b1', 'builder')], 0).skipped).toHaveLength(1)
  })
})
