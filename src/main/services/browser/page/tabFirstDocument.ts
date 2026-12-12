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
import type { PageDeviceMode } from './PageDeviceMode'

/** The blank document an empty tab commits before its first page. */
export const PRIME_URL = 'about:blank'
/** How long that commit may take before the page loads anyway. */
export const PRIME_TIMEOUT_MS = 2_000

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
  /** The page loaded after a prime has not committed yet: its commit drops the blank entry. */
  private primedLoad = false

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
    this.primedLoad = true
    loadNow(url)
  }

  /**
   * The page committed (not the blank document). After a prime, the blank
   * document's history entry goes, so Back does not lead to it.
   */
  committed(): void {
    if (!this.primedLoad) return
    this.primedLoad = false
    const history = this.deps.contents.navigationHistory
    const active = history.getActiveIndex()
    const blank = history.getAllEntries().findIndex((entry, index) => index < active && entry.url === PRIME_URL)
    if (blank >= 0) history.removeEntryAtIndex(blank)
  }
}
