// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Reload for a page that hangs. A renderer stuck in a loop never answers a
 * plain reload, so its process is ended first (`forcefullyCrashRenderer`, as
 * Electron documents for hung pages and `BrowserTabPage` does) and the page
 * loads once `render-process-gone` says it ended. Every preview has its own
 * session, so no other page shares that process.
 *
 * @module services/preview/previewHangRecovery
 */

/** What a page's process did, as the lifecycle reports it. */
export interface PreviewHangRecovery {
  /** The page stopped answering. */
  unresponsive(): void
  /** The page answers again; `true` when it had been reported as hung. */
  responsive(): boolean
  /** The process is gone; `true` when this module ended it to reload – no crash to report. */
  processGone(): boolean
  /** Run `start` now, or once the hung page's process has ended. */
  reload(start: () => void): void
}

/**
 * @param contents - The page. Without `forcefullyCrashRenderer` (a test double) a reload always starts at once.
 */
export function createPreviewHangRecovery(contents: { forcefullyCrashRenderer?(): void }): PreviewHangRecovery {
  let hung = false
  /** The reload that waits for the process to end. */
  let waiting: (() => void) | null = null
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
      waiting = null
      start?.()
      return start !== null
    },
    reload: start => {
      if (!hung || contents.forcefullyCrashRenderer === undefined) {
        start()
        return
      }
      const ending = waiting !== null
      waiting = start
      if (!ending) contents.forcefullyCrashRenderer()
    }
  }
}
