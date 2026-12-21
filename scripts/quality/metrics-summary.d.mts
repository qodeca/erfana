// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Types for metrics-summary.mjs (read by e2e/quality/p9-memory.bench.ts). */
export interface MetricsSample {
  /** ms since the run started. */
  t: number
  phase: string
  workingSetKb: number
  cpuPercent: number
  byType: Record<string, { workingSetKb: number; cpuPercent: number }>
  /** The browser tabs' page processes only. */
  pagesWorkingSetKb: number
}

export interface PhaseFigures {
  samples: number
  workingSetMedianMb: number
  workingSetMaxMb: number
  pagesWorkingSetMedianMb: number
  cpuMeanPercent: number
  cpuMaxPercent: number
}

export declare const MEMORY_BUDGET_PCT: number
export declare const CPU_BUDGET_PCT: number
export declare const STEADY_PHASE: Readonly<Record<'S1' | 'S2' | 'S3' | 'S4', string>>
export declare function median(values: readonly number[]): number
export declare function phaseFigures(samples: readonly MetricsSample[], phase: string, options?: { skipSeconds?: number }): PhaseFigures | null
export declare function phaseByType(samples: readonly MetricsSample[], phase: string): Record<string, number>
export declare function compareRuns(
  baselineRuns: readonly number[],
  candidateRuns: readonly number[],
  budgetPct: number
): { baselineMedian: number; candidateMedian: number; deltaPct: number | null; overBudget: boolean }
