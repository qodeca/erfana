// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What each browser tab's main page is waiting for (spec 025, 025-FR-022,
 * 025-FR-056).
 *
 * - **The network.** From the start of a main-frame load until its response
 *   begins, the engine holds back the messages of the hang probe
 *   (`cdp/browserHangProbe.ts`), so a page behind a sign-in question or a slow
 *   server looked hung. {@link PageWaitTab.setLoading} pauses the probe for
 *   that time only: once the response is there, a page that does not take it
 *   is hung and is reported.
 * - **Another tab's sign-in question.** The engine loads one address once at a
 *   time per profile, so a second tab on the same protected address waits
 *   without a question of its own while the first one asks. That tab shows a
 *   `signInWait` row. When the first tab's question ends the engine goes on:
 *   the second tab loads with the session's own sign-in, or asks itself.
 *
 * This module only reads who waits for what: it never sees a user name or a
 * password, and never answers a question. Tabs of different projects have
 * different profiles and are never matched.
 */
import { randomUUID } from 'node:crypto'
import type { StripEvent } from '../../../../shared/ipc/browser-tab-schema'

export const SIGN_IN_WAIT_TEXT = 'Another tab asks you to sign in to this page. This tab continues when you answer there.'

export interface PageWaitTab {
  readonly tabId: string
  readonly projectRoot: string
  readonly emit: (event: StripEvent) => void
  /** The main page waits for a response (`true`), or no longer does. */
  readonly setLoading: (loading: boolean) => void
}

/** One tab's side; every call names what happened to its main page. */
export interface PageWaitLink {
  /** A main-frame load started, or was redirected, to `url`. */
  loading(url: string): void
  /** The response began, the page committed, or the load stopped. */
  settled(): void
  /** The tab's own sign-in question for its main page opened for `url`, or ended (`null`). */
  asking(url: string | null): void
  detach(): void
}

interface Entry {
  readonly tab: PageWaitTab
  loadingUrl: string | null
  askingUrl: string | null
  rowId: string | null
}

/** The address as the network sees it: a fragment is never sent. */
function requestAddress(url: string): string {
  const hash = url.indexOf('#')
  return hash < 0 ? url : url.slice(0, hash)
}

export class PageWaits {
  private readonly entries = new Set<Entry>()

  constructor(private readonly newId: () => string = () => randomUUID().replaceAll('-', '')) {}

  attachTab(tab: PageWaitTab): PageWaitLink {
    const entry: Entry = { tab, loadingUrl: null, askingUrl: null, rowId: null }
    this.entries.add(entry)
    return {
      loading: (url) => {
        entry.loadingUrl = requestAddress(url)
        tab.setLoading(true)
        this.update()
      },
      settled: () => {
        entry.loadingUrl = null
        tab.setLoading(false)
        this.update()
      },
      asking: (url) => {
        entry.askingUrl = url === null ? null : requestAddress(url)
        this.update()
      },
      detach: () => {
        this.entries.delete(entry)
        this.show(entry, false)
        this.update()
      }
    }
  }

  private update(): void {
    for (const entry of this.entries) this.show(entry, this.waitsForAnother(entry))
  }

  private waitsForAnother({ tab, loadingUrl, askingUrl }: Entry): boolean {
    if (loadingUrl === null || askingUrl !== null) return false
    return [...this.entries].some((other) => other.askingUrl === loadingUrl && other.tab.projectRoot === tab.projectRoot)
  }

  private show(entry: Entry, waits: boolean): void {
    if (waits === (entry.rowId !== null)) return
    const { tabId, emit } = entry.tab
    if (entry.rowId !== null) {
      const requestId = entry.rowId
      entry.rowId = null
      emit({ tabId, op: 'withdraw', requestId })
      return
    }
    entry.rowId = this.newId()
    emit({
      tabId,
      op: 'add',
      row: { requestId: entry.rowId, kind: 'signInWait', text: SIGN_IN_WAIT_TEXT, answers: [], takesFocus: false }
    })
  }
}
