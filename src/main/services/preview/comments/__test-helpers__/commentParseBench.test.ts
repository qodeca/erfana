// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { gateDecided, median, round, type Sample } from './commentParseBench'

const samples = (...busy: number[]): Sample[] => busy.map(busyMs => ({ busyMs, latencyMs: busyMs }))

/** Feed the runs one by one, as a suite does, and return the ones it measured. */
function measured(runs: readonly Sample[], budget: number, needed: number): Sample[] {
  const kept: Sample[] = []
  for (const run of runs) {
    kept.push(run)
    if (gateDecided(kept, budget, needed, false)) break
  }
  return kept
}

const fastest = (runs: readonly Sample[]): number => round(Math.min(...runs.map(run => run.busyMs)))

describe('gateDecided', () => {
  it('gives a "fastest of seven" gate the answer all seven runs give, for every pattern of slow and fast runs', () => {
    for (let pattern = 0; pattern < 2 ** 7; pattern += 1) {
      const runs = samples(...Array.from({ length: 7 }, (_, i) => ((pattern >> i) & 1 ? 30 : 31)))
      expect(fastest(measured(runs, 30, 1)) <= 30).toBe(fastest(runs) <= 30)
    }
  })

  it('gives a "median of five" gate the answer all five runs give, once three are within budget', () => {
    for (let pattern = 0; pattern < 2 ** 5; pattern += 1) {
      const runs = samples(...Array.from({ length: 5 }, (_, i) => ((pattern >> i) & 1 ? 10 : 11)))
      const decidedEarly = runs.some((_, i) => gateDecided(runs.slice(0, i + 1), 10, 3, false))
      expect(decidedEarly).toBe(median(runs.map(run => run.busyMs)) <= 10)
    }
  })

  it('measures every run while none is within budget, so a slow result is never cut short', () => {
    expect(measured(samples(40, 39, 38, 37, 36, 35, 34), 30, 1)).toHaveLength(7)
  })

  it('stops at the first run within budget, rounded as the gates round it', () => {
    expect(measured(samples(40, 30.04, 12), 30, 1)).toHaveLength(2)
    expect(measured(samples(40, 30.06, 12), 30, 1)).toHaveLength(3)
  })

  it('measures every run when all figures are asked for', () => {
    expect(gateDecided(samples(1, 1, 1), 30, 1, true)).toBe(false)
  })
})
