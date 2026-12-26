// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Linux Claude Code process detector.
 *
 * The rule is the macOS one (`MacClaudeProcessDetector`): a process below the
 * terminal counts as Claude when the basename of any argument is exactly
 * `claude`. `/proc` keeps the arguments apart, so an argument with spaces in it
 * is one argument here. The working folder and the start time come from `/proc`
 * too; either may be missing, and the caller then falls back as on macOS.
 */
import type { ClaudeDetection } from './types'
import { AbstractClaudeProcessDetector } from './AbstractClaudeProcessDetector'
import { TICKS_PER_SECOND, procCwd, readBootTimeMs, readProcTable, type ProcEntry } from '../../process/procfs'

/** As on macOS: the status bar refreshes about once a second. */
const LIVENESS_TTL_MS = 4000

export class LinuxClaudeProcessDetector extends AbstractClaudeProcessDetector {
  protected readonly livenessTtlMs = LIVENESS_TTL_MS
  readonly resolvesLiveCwd = true

  constructor(
    private readonly procRoot = '/proc',
    now: () => number = Date.now
  ) {
    // The base class runs a program for its probe; this one starts none.
    super(() => Promise.reject(new Error('not used on Linux')), now)
  }

  protected async computeDetection(rootPid: number): Promise<ClaudeDetection> {
    const rows = await readProcTable(this.procRoot)
    const match = this.findClaudeDescendant(rows, rootPid, isClaude)
    if (match === undefined) return { running: false }

    const [cwd, bootMs] = await Promise.all([procCwd(match.pid, this.procRoot), readBootTimeMs(this.procRoot)])
    const detection: ClaudeDetection = { running: true }
    if (cwd !== undefined) detection.cwd = cwd
    if (bootMs !== undefined) detection.startedAtMs = bootMs + (match.startTicks * 1000) / TICKS_PER_SECOND
    return detection
  }
}

function isClaude(row: ProcEntry): boolean {
  return row.args.some((arg) => arg.slice(arg.lastIndexOf('/') + 1) === 'claude')
}
