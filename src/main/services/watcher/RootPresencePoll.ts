// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * RootPresencePoll – notices that a watched project folder was moved, renamed
 * or deleted.
 *
 * The watch itself cannot be relied on for this: on macOS the system reports a
 * rename of the watched folder like a change of an entry with the folder's own
 * name, never as a watch error, so nothing ended the watch.
 *
 * Built to raise no false alarm:
 * - a folder counts as gone only after two misses in a row, so a folder that is
 *   replaced (a fresh clone, a sync program) is left alone;
 * - a drive that is not mounted, a denied folder and a slow answer are
 *   `unknown` (`ProjectPathChecker`), which starts the count again;
 * - only a folder that was seen once can go missing.
 */
import { ProjectPathChecker } from '../ProjectPathChecker'

/** Time between two looks; a move is reported after one to two of these */
const POLL_INTERVAL_MS = 5_000
/** Misses in a row before the folder counts as gone */
const MISSES_TO_REPORT = 2
/** Longest wait for one answer; no second look starts meanwhile */
const CHECK_TIMEOUT_MS = 30_000

export class RootPresencePoll {
  private timer: NodeJS.Timeout | null = null
  private checking = false
  /** Misses in a row per folder; a folder not seen yet has no entry */
  private readonly misses = new Map<string, number>()
  private readonly checker = new ProjectPathChecker()

  /**
   * @param roots - The folders watched now
   * @param onGone - Called once each time a folder goes missing
   */
  constructor(
    private readonly roots: () => Iterable<string>,
    private readonly onGone: (root: string) => void
  ) {}

  start(): void {
    if (this.timer === null) {
      this.timer = setInterval(() => void this.poll(), POLL_INTERVAL_MS)
      this.timer.unref()
    }
    // Look at once: a folder moved before the first interval ends would never count as seen
    void this.poll()
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
    this.misses.clear()
  }

  private async poll(): Promise<void> {
    if (this.checking) return
    this.checking = true
    try {
      for (const root of [...this.roots()]) await this.look(root)
    } finally {
      this.checking = false
    }
  }

  private async look(root: string): Promise<void> {
    const timer = this.timer
    const { status } = await this.checker.check(root, CHECK_TIMEOUT_MS)
    // Stopped, or stopped and started for another project, during the look
    if (timer === null || this.timer !== timer) return
    if (status === 'found') {
      this.misses.set(root, 0)
      return
    }
    const misses = this.misses.get(root)
    if (misses === undefined) return
    if (status === 'unknown') {
      // Past the report the count stays, so one loss is reported once
      if (misses < MISSES_TO_REPORT) this.misses.set(root, 0)
      return
    }
    this.misses.set(root, misses + 1)
    if (misses + 1 === MISSES_TO_REPORT) this.onGone(root)
  }
}
