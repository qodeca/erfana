// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Preview find controller (Issue #74, work item 35).
 *
 * Wraps Chromium's `webContents.findInPage` / `stopFindInPage` for one preview
 * page. Chromium emits `found-in-page` MANY times per search as it scans, with
 * intermediate counts that jump around; only the event carrying
 * `finalUpdate: true` holds the settled match total. This controller therefore
 * **forwards a count only on `finalUpdate: true`** — forwarding intermediate
 * updates makes the match counter flicker (design §1.4 / §1.9).
 *
 * `clearHighlights` pushes a zero count to listeners BEFORE calling
 * `stopFindInPage('clearSelection')`: the count must reach zero as the
 * highlights clear, and `stopFindInPage` emits no terminating `found-in-page`
 * of its own, so the zero has to be pushed explicitly and first.
 *
 * @see docs/designs/html-preview/sd-074-html-preview.md §1.4
 */

/** A settled/interim Chromium `found-in-page` payload (structural subset). */
export interface FoundInPageResult {
  requestId: number
  activeMatchOrdinal: number
  matches: number
  finalUpdate: boolean
}

/** An isolated world of its own, so the page's scripts cannot see or change the call. */
const FIND_WORLD_ID = 992

/** How long a new find waits for the page to drop its caret: a busy page must not hold the find. */
export const CARET_DROP_TIMEOUT_MS = 250

/** The `WebContents` find surface this controller uses. Structural for tests. */
export interface PreviewFindContents {
  findInPage(
    text: string,
    options: { forward: boolean; findNext: boolean; matchCase: boolean }
  ): number
  stopFindInPage(action: 'clearSelection' | 'keepSelection' | 'activateSelection'): void
  /** Absent only in tests: a page always has it. */
  executeJavaScriptInIsolatedWorld?(worldId: number, scripts: { code: string }[]): Promise<unknown>
  on(
    event: 'found-in-page',
    listener: (event: unknown, result: FoundInPageResult) => void
  ): void
  off(
    event: 'found-in-page',
    listener: (event: unknown, result: FoundInPageResult) => void
  ): void
}

/** Options accepted by {@link IPreviewFindController.find}. */
export interface PreviewFindOptions {
  forward: boolean
  /** Step to the next or previous match of the current query; `false` starts a new search. */
  findNext: boolean
  matchCase: boolean
}

/** The normalised count forwarded to the renderer. */
export interface PreviewFindCount {
  total: number
  activeOrdinal: number
}

export interface IPreviewFindController {
  /** Start / advance a search. Empty text clears highlights instead. */
  find(text: string, options: PreviewFindOptions): void
  /** Push a zero count then clear the page selection. */
  clearHighlights(): void
  /** Detach the `found-in-page` listener (called on panel close). */
  dispose(): void
}

export class PreviewFindController implements IPreviewFindController {
  private readonly wc: PreviewFindContents
  private readonly onCount: (count: PreviewFindCount) => void
  private readonly listener: (event: unknown, result: FoundInPageResult) => void
  private disposed = false
  /** The new query that waits for the page's selection to go; a newer request replaces it. */
  private waiting: (() => void) | null = null
  private waitTimer: ReturnType<typeof setTimeout> | undefined

  constructor(wc: PreviewFindContents, onCount: (count: PreviewFindCount) => void) {
    this.wc = wc
    this.onCount = onCount
    this.listener = (_event, result) => {
      // Only the settled update carries the true total; interim ones flicker.
      if (result.finalUpdate) {
        this.onCount({ total: result.matches, activeOrdinal: result.activeMatchOrdinal })
      }
    }
    this.wc.on('found-in-page', this.listener)
  }

  find(text: string, options: PreviewFindOptions): void {
    if (this.disposed) {
      return
    }
    // Chromium's findInPage throws on an empty string; treat it as a clear.
    if (text.length === 0) {
      this.clearHighlights()
      return
    }
    const run = (): void => {
      this.stopWaiting()
      // Electron's `findNext` means "begin a new find session": true for a
      // query's first request, false for a step to the next or previous match
      // (`FindInPageOptions`). Ours means the opposite – step within the current
      // session – so it is inverted here, at the one Electron boundary. Passed
      // through unchanged, every fresh query was a step in a session that did not
      // exist, and Chromium reported no matches (#124, WI-25).
      this.wc.findInPage(text, {
        forward: options.forward,
        findNext: !options.findNext,
        matchCase: options.matchCase
      })
    }
    if (options.findNext) {
      // A step needs its session: a query that still waits starts now
      this.waiting?.()
      run()
      return
    }
    // Chromium starts a new session at the page's selection – the caret a click
    // left counts – so a first find could begin at "5 of 60". `stopFindInPage`
    // and `unselect` both leave that caret, so the page itself drops it.
    this.wc.stopFindInPage('clearSelection')
    const cleared = this.wc.executeJavaScriptInIsolatedWorld?.(FIND_WORLD_ID, [{ code: 'getSelection()?.removeAllRanges()' }])
    if (cleared === undefined) {
      run()
      return
    }
    this.stopWaiting()
    this.waiting = run
    const start = (): void => {
      if (this.waiting === run && !this.disposed) run()
    }
    this.waitTimer = setTimeout(start, CARET_DROP_TIMEOUT_MS)
    void cleared.then(start, start)
  }

  /** Forget the query that waits, and its time limit. */
  private stopWaiting(): void {
    clearTimeout(this.waitTimer)
    this.waiting = null
  }

  clearHighlights(): void {
    if (this.disposed) {
      return
    }
    this.stopWaiting()
    // Push zero FIRST — stopFindInPage emits no terminating found-in-page.
    this.onCount({ total: 0, activeOrdinal: 0 })
    this.wc.stopFindInPage('clearSelection')
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.stopWaiting()
    this.wc.off('found-in-page', this.listener)
  }
}

/** Factory mirroring the codebase interface + class + factory convention. */
export function createPreviewFindController(
  wc: PreviewFindContents,
  onCount: (count: PreviewFindCount) => void
): IPreviewFindController {
  return new PreviewFindController(wc, onCount)
}
