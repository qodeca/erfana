// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * ProjectPathChecker
 *
 * Asks the file system about remembered project folders without letting a
 * drive that is offline hold up the main process.
 *
 * A file call cannot be cancelled: one that hangs on a network drive keeps its
 * thread of Node's file pool (four threads for the whole process) until the
 * system gives up. So a check holds its slot until the call itself ends, not
 * until its caller stops waiting. While hung calls hold every slot, later
 * checks run out of time and answer `unknown`.
 *
 * A path on a drive that is not mounted answers ENOENT like a deleted folder,
 * so a missing path is `gone` only while the root of its volume is there.
 *
 * Single Responsibility: bounded, never-throwing path checks
 */

import { realpath } from 'fs/promises'
import { createConcurrencyLimit } from '../utils/concurrencyLimit'
import { volumeRoot } from '../utils/volumeRoot'
import { withTimeout } from '../utils/withTimeout'

/** Half of Node's file pool, so other file work always has threads left */
const MAX_PARALLEL_CHECKS = 2

/** Errors that say the path is missing, not just out of reach for now */
const MISSING_CODES: ReadonlySet<string | undefined> = new Set(['ENOENT', 'ENOTDIR'])

/** What is known about a path; `unknown` = no answer in time, no access, or its drive is not there */
export type PathCheck =
  | { status: 'found'; realPath: string }
  | { status: 'gone' }
  | { status: 'unknown' }

export class ProjectPathChecker {
  private readonly slots = createConcurrencyLimit(MAX_PARALLEL_CHECKS)

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  /**
   * Check one path. Never throws.
   *
   * @param path - Path to look up
   * @param timeoutMs - Longest wait for the answer, the wait for a slot included
   */
  async check(path: string, timeoutMs: number): Promise<PathCheck> {
    const waiter = new AbortController()
    // One slot covers both file calls, so the parallel limit holds
    const lookup = this.slots.run(() => this.lookUp(path, waiter.signal))
    try {
      return await withTimeout(lookup, timeoutMs, 'Project path check')
    } catch {
      waiter.abort()
      return { status: 'unknown' }
    }
  }

  /**
   * The file calls of one check. Once `waiter` is aborted nobody waits for the
   * answer any more, so no further call is started.
   *
   * @throws The file system's error when it does not tell whether the path exists
   */
  private async lookUp(path: string, waiter: AbortSignal): Promise<PathCheck> {
    if (waiter.aborted) return { status: 'unknown' }
    try {
      return { status: 'found', realPath: await realpath(path) }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code
      if (!MISSING_CODES.has(code) || waiter.aborted) throw error
    }
    await realpath(volumeRoot(path, this.platform))
    return { status: 'gone' }
  }
}
