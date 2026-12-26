// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Reload for a page that hangs. A renderer stuck in a loop never answers a
 * plain reload, so its process is ended first (`forcefullyCrashRenderer`, as
 * Electron documents for hung pages and `BrowserTabPage` does) and the page
 * loads once `render-process-gone` says it ended. Every preview has its own
 * session, so no other page shares that process.
 *
 * That event may never come. After {@link PROCESS_END_TIMEOUT_MS} the wait is
 * given up, so the next Reload ends the process again instead of doing nothing.
 *
 * @module services/preview/previewHangRecovery
 */
import { stablePathDigest } from '../../../shared/stablePathDigest'
import { logger } from '../LoggingService'

/** How long a reload waits for the hung page's process to end. */
export const PROCESS_END_TIMEOUT_MS = 5000

/** What a page's process did, as the lifecycle reports it. */
export interface PreviewHangRecovery {
  /** The page stopped answering. */
  unresponsive(): void
  /** The page answers again; `true` when it had been reported as hung. */
  responsive(): boolean
  /** The process is gone; `true` when this module ended it to reload – no crash to report. */
  processGone(): boolean
  /** Whether the page hangs now: a reload has to end its process, and nothing else can move it. */
  isHung(): boolean
  /** Run `start` now, or once the hung page's process has ended. */
  reload(start: () => void): void
  /** The view goes: forget the reload that waits, and its time limit. */
  dispose(): void
}

/**
 * @param panelId - Names the preview in the log, as a digest.
 * @param contents - The page. Without `forcefullyCrashRenderer` (a test double) a reload always starts at once.
 */
export function createPreviewHangRecovery(
  panelId: string,
  contents: { forcefullyCrashRenderer?(): void }
): PreviewHangRecovery {
  let hung = false
  /** The reload that waits for the process to end. */
  let waiting: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  function stopWaiting(): void {
    waiting = null
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  return {
    unresponsive: () => {
      hung = true
    },
    responsive: () => {
      // The process is being ended: its last answer changes nothing.
      if (!hung || waiting !== null) return false
      hung = false
      return true
    },
    processGone: () => {
      const start = waiting
      hung = false
      stopWaiting()
      start?.()
      return start !== null
    },
    isHung: () => hung,
    reload: start => {
      if (!hung || contents.forcefullyCrashRenderer === undefined) {
        start()
        return
      }
      const ending = waiting !== null
      waiting = start
      if (ending) return
      timer = setTimeout(() => {
        stopWaiting()
        logger.warn('Preview reload: the process of a hung page did not end', {
          panelId: stablePathDigest(panelId)
        })
      }, PROCESS_END_TIMEOUT_MS)
      contents.forcefullyCrashRenderer()
    },
    dispose: stopWaiting
  }
}
