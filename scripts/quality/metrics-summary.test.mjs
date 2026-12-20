// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { MEMORY_BUDGET_PCT, compareRuns, median, phaseByType, phaseFigures, summariseRuns } from './metrics-summary.mjs'
import { buildRecord, formatRecord, parseArgs } from './summarise-metrics.mjs'

const sample = (t, phase, mb, cpu, pagesMb = mb / 2) => ({
  t,
  phase,
  workingSetKb: mb * 1024,
  cpuPercent: cpu,
  byType: { Browser: { workingSetKb: 100 * 1024, cpuPercent: cpu / 2 }, Tab: { workingSetKb: (mb - 100) * 1024, cpuPercent: cpu / 2 } },
  pagesWorkingSetKb: pagesMb * 1024
})

describe('median', () => {
  it.each([
    [[], Number.NaN],
    [[5], 5],
    [[3, 1, 2], 2],
    [[4, 1, 3, 2], 2.5]
  ])('of %j is %d', (values, expected) => {
    expect(median(values)).toEqual(expected)
  })
})

describe('phaseFigures', () => {
  const samples = [
    sample(0, 'load', 900, 90),
    sample(1000, 'idle', 1000, 50),
    sample(2000, 'idle', 1100, 4),
    sample(3000, 'idle', 1200, 2),
    sample(4000, 'cycle', 1500, 30)
  ]

  it('summarises one phase', () => {
    expect(phaseFigures(samples, 'idle')).toEqual({
      samples: 3,
      workingSetMedianMb: 1100,
      workingSetMaxMb: 1200,
      pagesWorkingSetMedianMb: 550,
      cpuMeanPercent: 18.7,
      cpuMaxPercent: 50
    })
  })

  it('drops the settling seconds at the phase start', () => {
    expect(phaseFigures(samples, 'idle', { skipSeconds: 1 })).toMatchObject({ samples: 2, cpuMeanPercent: 3, workingSetMedianMb: 1150 })
  })

  it('is null for a phase with no samples, or none left after skipping', () => {
    expect(phaseFigures(samples, 'scroll')).toBeNull()
    expect(phaseFigures(samples, 'cycle', { skipSeconds: 5 })).toBeNull()
  })

  it('gives per-type medians', () => {
    expect(phaseByType(samples, 'idle')).toEqual({ Browser: 100, Tab: 1000 })
    expect(phaseByType(samples, 'none')).toEqual({})
  })
})

describe('compareRuns', () => {
  it('compares the medians and flags more than the budget', () => {
    expect(compareRuns([1000, 1100, 1050], [1150, 1160, 1170], MEMORY_BUDGET_PCT)).toEqual({
      baselineMedian: 1050, candidateMedian: 1160, deltaPct: 10.5, overBudget: true
    })
    expect(compareRuns([1000], [1100], MEMORY_BUDGET_PCT)).toMatchObject({ deltaPct: 10, overBudget: false })
    expect(compareRuns([1000], [900], MEMORY_BUDGET_PCT)).toMatchObject({ deltaPct: -10, overBudget: false })
  })

  it('handles a zero baseline without dividing by it', () => {
    expect(compareRuns([0], [0], 20)).toEqual({ baselineMedian: 0, candidateMedian: 0, deltaPct: null, overBudget: false })
    expect(compareRuns([0], [1], 20)).toMatchObject({ deltaPct: null, overBudget: true })
  })

  it('refuses an empty side or a non-number', () => {
    expect(() => compareRuns([], [1], 10)).toThrow(/runs on both sides/)
    expect(() => compareRuns([Number.NaN], [1], 10)).toThrow(/medians must be numbers/)
  })
})

const run = (config, scenario, workingSetMedianMb, cpuMeanPercent) => ({
  identity: { config, os: { key: 'mac' } },
  scenario,
  data: { phases: { idle: { workingSetMedianMb, pagesWorkingSetMedianMb: workingSetMedianMb / 2, cpuMeanPercent } } }
})

describe('summariseRuns', () => {
  it('reports medians per group and compares C1 to C0', () => {
    const { summary, comparisons } = summariseRuns([
      run('C0', 'S2', 1000, 2), run('C0', 'S2', 1200, 3), run('C0', 'S2', 1100, 4),
      run('C1', 'S2', 1300, 3), run('C1', 'S2', 1250, 3), run('C1', 'S2', 1210, 3)
    ])
    expect(summary).toContainEqual({ os: 'mac', config: 'C0', scenario: 'S2', runs: 3, workingSetMedianMb: 1100, pagesWorkingSetMedianMb: 550, cpuMeanPercent: 3 })
    expect(comparisons).toEqual([
      {
        os: 'mac', config: 'C1', scenario: 'S2',
        memory: { baselineMedian: 1100, candidateMedian: 1250, deltaPct: 13.6, overBudget: true, action: 'fix task (D-31)' },
        cpu: { baselineMedian: 3, candidateMedian: 3, deltaPct: 0, overBudget: false, action: 'none' }
      }
    ])
  })

  it('says so when a configuration has no C0 baseline', () => {
    expect(summariseRuns([run('C2', 'S2', 1000, 1)]).comparisons).toEqual([
      { os: 'mac', config: 'C2', scenario: 'S2', status: 'no C0 baseline for this OS and scenario' }
    ])
  })

  it('refuses a run without its steady-phase figures', () => {
    expect(() => summariseRuns([{ identity: { config: 'C0', os: { key: 'mac' } }, scenario: 'S3', data: { phases: {} } }])).toThrow(/no steady-phase figures/)
  })
})

describe('summarise-metrics CLI parts', () => {
  let dir
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = undefined
  })

  it('parses --out and the files', () => {
    expect(parseArgs(['--out', 'x.json', 'a.json', 'b.json'])).toEqual({ out: 'x.json', files: ['a.json', 'b.json'] })
    expect(() => parseArgs(['a.json'])).toThrow(/usage/)
    expect(() => parseArgs(['--out', 'x.json'])).toThrow(/no result files/)
  })

  it('formats a record that parses back whole, one run per line', () => {
    const record = { generatedAt: '2026-12-20T00:00:00.000Z', summary: [{ a: 1 }], comparisons: [], runs: [{ x: [1, 2] }, { y: 'z' }] }
    const text = formatRecord(record)
    expect(JSON.parse(text)).toEqual(record)
    expect(text.split('\n').filter((line) => line.startsWith('    {"'))).toHaveLength(2)
  })

  it('refuses a file that fails the schema', () => {
    dir = mkdtempSync(join(tmpdir(), 'quality-metrics-'))
    const file = join(dir, 'bad.json')
    writeFileSync(file, JSON.stringify({ schema: 'erfana.quality-result' }))
    expect(() => buildRecord([file])).toThrow(/bad\.json:/)
  })
})
