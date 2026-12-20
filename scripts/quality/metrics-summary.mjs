// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Memory and CPU numbers of the engine-switch quality runs (engine PLAN M5,
 * task Q5 / rows P9, P10 of `docs/engine/plan/05-quality-a11y-ime.md` § 3.7).
 *
 * A run (`e2e/quality/p9-memory.bench.ts`) samples `app.getAppMetrics()` once
 * a second into {@link MetricsSample}s, tagged with the scenario phase. This
 * module turns samples into per-phase figures, a set of runs into medians (the
 * plan reports the median of 3), and two configurations into a comparison:
 * memory over +10 % against C0 becomes a fix task, not a stop (D-31, PLAN M5);
 * idle CPU over +20 % relative fails P10's bar.
 *
 * CLI: `scripts/quality/summarise-metrics.mjs`. This module has no
 * `import.meta`: the bench imports it through Playwright's CommonJS transform.
 *
 * @typedef {{ t: number, phase: string, workingSetKb: number, cpuPercent: number, byType: Record<string, { workingSetKb: number, cpuPercent: number }>, pagesWorkingSetKb: number }} MetricsSample
 */

/** D-31 / PLAN M5: memory more than this much above C0 becomes a fix task. */
export const MEMORY_BUDGET_PCT = 10
/** P10: idle CPU at most this much above C0 (relative). */
export const CPU_BUDGET_PCT = 20

/**
 * Median (mean of the middle two for an even count); NaN for none.
 *
 * @param {readonly number[]} values
 * @returns {number}
 */
export function median(values) {
  if (values.length === 0) return Number.NaN
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const round1 = (n) => Math.round(n * 10) / 10

/**
 * Figures for one phase of one run. `skipSeconds` drops the phase's first
 * samples (settling after load), so idle CPU is not the tail of loading.
 *
 * @param {readonly MetricsSample[]} samples
 * @param {string} phase
 * @param {{ skipSeconds?: number }} [options]
 * @returns {{ samples: number, workingSetMedianMb: number, workingSetMaxMb: number, pagesWorkingSetMedianMb: number, cpuMeanPercent: number, cpuMaxPercent: number } | null}
 */
export function phaseFigures(samples, phase, { skipSeconds = 0 } = {}) {
  const inPhase = samples.filter((s) => s.phase === phase)
  if (inPhase.length === 0) return null
  const start = inPhase[0].t
  const kept = inPhase.filter((s) => s.t - start >= skipSeconds * 1000)
  if (kept.length === 0) return null
  const mb = (kb) => round1(kb / 1024)
  const cpu = kept.map((s) => s.cpuPercent)
  return {
    samples: kept.length,
    workingSetMedianMb: mb(median(kept.map((s) => s.workingSetKb))),
    workingSetMaxMb: mb(Math.max(...kept.map((s) => s.workingSetKb))),
    pagesWorkingSetMedianMb: mb(median(kept.map((s) => s.pagesWorkingSetKb))),
    cpuMeanPercent: round1(cpu.reduce((a, b) => a + b, 0) / cpu.length),
    cpuMaxPercent: round1(Math.max(...cpu))
  }
}

/**
 * Per-process-type working set (MB) of one phase, median over its samples.
 *
 * @param {readonly MetricsSample[]} samples
 * @param {string} phase
 * @returns {Record<string, number>}
 */
export function phaseByType(samples, phase) {
  const inPhase = samples.filter((s) => s.phase === phase)
  const types = new Set(inPhase.flatMap((s) => Object.keys(s.byType)))
  const out = {}
  for (const type of [...types].sort()) {
    out[type] = round1(median(inPhase.map((s) => s.byType[type]?.workingSetKb ?? 0)) / 1024)
  }
  return out
}

/**
 * Candidate against baseline, each the median over its runs.
 *
 * @param {readonly number[]} baselineRuns
 * @param {readonly number[]} candidateRuns
 * @param {number} budgetPct
 * @returns {{ baselineMedian: number, candidateMedian: number, deltaPct: number | null, overBudget: boolean }}
 *   `deltaPct` is null when the baseline is 0 (any candidate above 0 is then over budget)
 */
export function compareRuns(baselineRuns, candidateRuns, budgetPct) {
  if (baselineRuns.length === 0 || candidateRuns.length === 0) throw new Error('a comparison needs runs on both sides')
  const baselineMedian = median(baselineRuns)
  const candidateMedian = median(candidateRuns)
  if (!(baselineMedian >= 0) || !(candidateMedian >= 0)) throw new Error(`medians must be numbers ≥ 0, got ${baselineMedian} and ${candidateMedian}`)
  const out = { baselineMedian: round1(baselineMedian), candidateMedian: round1(candidateMedian) }
  if (baselineMedian === 0) return { ...out, deltaPct: null, overBudget: candidateMedian > 0 }
  const deltaPct = round1(((candidateMedian - baselineMedian) / baselineMedian) * 100)
  return { ...out, deltaPct, overBudget: deltaPct > budgetPct }
}

/** The figure of a run that P9 and P10 compare, per scenario: the steady phase. */
export const STEADY_PHASE = { S1: 'idle', S2: 'idle', S3: 'scroll', S4: 'resize' }

/**
 * Group run results and compute per-group medians and, where a C0 group
 * exists for the same OS and scenario, the comparison of C1 and C2 to it.
 *
 * @param {ReadonlyArray<{ identity: { config: string, os: { key: string } }, scenario: string | null, data: Record<string, unknown> }>} runs
 */
export function summariseRuns(runs) {
  const groups = new Map()
  for (const run of runs) {
    const key = `${run.identity.os.key}|${run.identity.config}|${run.scenario}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(run)
  }
  const steadyOf = (run) => {
    const figures = /** @type {Record<string, ReturnType<typeof phaseFigures>>} */ (run.data.phases ?? {})
    const steady = figures[STEADY_PHASE[run.scenario] ?? 'idle']
    if (!steady) throw new Error(`run ${run.identity.config} ${run.scenario} has no steady-phase figures`)
    return steady
  }
  const summary = []
  for (const [key, group] of groups) {
    const [os, config, scenario] = key.split('|')
    const steady = group.map(steadyOf)
    summary.push({
      os,
      config,
      scenario,
      runs: group.length,
      workingSetMedianMb: round1(median(steady.map((f) => f.workingSetMedianMb))),
      pagesWorkingSetMedianMb: round1(median(steady.map((f) => f.pagesWorkingSetMedianMb))),
      cpuMeanPercent: round1(median(steady.map((f) => f.cpuMeanPercent)))
    })
  }
  const comparisons = []
  for (const row of summary) {
    if (row.config === 'C0') continue
    const base = groups.get(`${row.os}|C0|${row.scenario}`)
    if (!base) {
      comparisons.push({ os: row.os, config: row.config, scenario: row.scenario, status: 'no C0 baseline for this OS and scenario' })
      continue
    }
    const candidate = groups.get(`${row.os}|${row.config}|${row.scenario}`)
    const memory = compareRuns(base.map((r) => steadyOf(r).workingSetMedianMb), candidate.map((r) => steadyOf(r).workingSetMedianMb), MEMORY_BUDGET_PCT)
    const cpu = compareRuns(base.map((r) => steadyOf(r).cpuMeanPercent), candidate.map((r) => steadyOf(r).cpuMeanPercent), CPU_BUDGET_PCT)
    comparisons.push({
      os: row.os,
      config: row.config,
      scenario: row.scenario,
      memory: { ...memory, action: memory.overBudget ? 'fix task (D-31)' : 'none' },
      cpu: { ...cpu, action: cpu.overBudget ? 'P10 bar failed' : 'none' }
    })
  }
  return { summary, comparisons }
}
