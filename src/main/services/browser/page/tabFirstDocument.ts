// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * An empty tab's first document at Phone or Tablet (#499 plan § 1.1, probe
 * P1): sent before a `WebContents`' first document, the device identity
 * misses that document's parser-preloaded subresources (a stylesheet, an
 * `<img>`). So the tab commits `about:blank` first, sends every device value
 * and awaits the answers (`PageDeviceMode.primeFirstDocument`, bounded),
 * then loads the page. The blank document's events are not the page's: the
 * tab ignores them through {@link TabFirstDocument.isPrime}.
 */
import type { NavigationHistory } from 'electron'
import { withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import { WEBVIEW_SRC_PREFIX } from '../webview/attachTickets'
import type { PageDeviceMode } from './PageDeviceMode'

/** The blank document an empty tab commits before its first page. */
export const PRIME_URL = 'about:blank'
/** How long that commit may take before the page loads anyway. */
export const PRIME_TIMEOUT_MS = 2_000

/** The blank document of a prime, or the one a `<webview>` guest starts on. */
const isBlank = (url: string): boolean => url === PRIME_URL || url.startsWith(WEBVIEW_SRC_PREFIX)

export interface TabFirstDocumentDeps {
  readonly contents: {
    loadURL(url: string): Promise<void>
    isDestroyed(): boolean
    readonly navigationHistory: Pick<NavigationHistory, 'getAllEntries' | 'getActiveIndex' | 'removeEntryAtIndex'>
  }
  readonly deviceMode: Pick<PageDeviceMode, 'needsBlankFirst' | 'primeFirstDocument'>
  readonly isClosed: () => boolean
}

export class TabFirstDocument {
  /** Renewed by every load: a superseded prime does not load. */
  private token = 0
  private priming = false
  /**
   * No page committed yet, or none since a prime: the next commit drops the blank entries before it. True from the
   * start, because a `<webview>` guest is created on a blank document of its own (`webview/attachTickets.ts`).
   */
  private blankBefore = true

  constructor(private readonly deps: TabFirstDocumentDeps) {}

  /** Whether the blank document is being committed now (its events are not the page's). */
  get isPriming(): boolean {
    return this.priming
  }

  /** Whether `url` is the blank document while it primes. */
  isPrime(url: string): boolean {
    return this.priming && url === PRIME_URL
  }

  /** Load `url` with `loadNow` – through the blank document first when the device mode needs it. */
  load(url: string, loadNow: (url: string) => void): void {
    const token = ++this.token
    if (!this.deps.deviceMode.needsBlankFirst()) {
      // A prime still waiting is superseded: its blank document's events must not be ignored past this load.
      this.priming = false
      loadNow(url)
      return
    }
    void this.primeThenLoad(url, token, loadNow)
  }

  private async primeThenLoad(url: string, token: number, loadNow: (url: string) => void): Promise<void> {
    this.priming = true
    try {
      await withTimeout(this.deps.contents.loadURL(PRIME_URL), PRIME_TIMEOUT_MS, 'blank document').catch((error: unknown) =>
        logger.debug('Browser tab blank document did not load', { error: error instanceof Error ? error.name : 'unknown' })
      )
      if (token === this.token && !this.deps.isClosed()) await this.deps.deviceMode.primeFirstDocument()
    } finally {
      if (token === this.token) this.priming = false
    }
    if (token !== this.token || this.deps.isClosed() || this.deps.contents.isDestroyed()) return
    this.blankBefore = true
    loadNow(url)
  }

  /**
   * The page committed (not the blank document), or its load failed. The
   * blank document's history entry goes, so Back does not lead to it; a load
   * that failed with the blank document still the current one leaves it to
   * the next page.
   */
  committed(): void {
    if (!this.blankBefore) return
    const history = this.deps.contents.navigationHistory
    const active = history.getActiveIndex()
    const entries = history.getAllEntries()
    const current = entries[active]
    if (current !== undefined && isBlank(current.url)) return
    this.blankBefore = false
    // From the last: removing one moves those after it.
    for (let index = active - 1; index >= 0; index--) {
      if (isBlank(entries[index].url)) history.removeEntryAtIndex(index)
    }
  }
}
