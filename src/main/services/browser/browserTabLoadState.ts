// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A browser tab's load-state listeners (025-FR-002, S21; #499 probe P1),
 * kept out of `BrowserTab.ts`: the pending and committed address, the
 * title, the device mode's navigation start and commit, the local-load
 * arm – and the blank first document's events, which are not the page's
 * (`page/tabFirstDocument.ts`).
 */
import type { WebContents } from 'electron'
import { sanitizePageText } from '../../../shared/browser/pageText'
import type { PageDeviceMode } from './page/PageDeviceMode'
import type { TabFirstDocument } from './page/tabFirstDocument'
import type { TabLocalLoad } from './local/tabLocalLoad'

/** What the listeners read and change of their tab. */
export interface TabLoadStateHost {
  readonly firstDocument: Pick<TabFirstDocument, 'isPrime' | 'isPriming' | 'committed'>
  readonly deviceMode: Pick<PageDeviceMode, 'navigationStarted' | 'committed'>
  readonly localLoad: Pick<TabLocalLoad, 'navigationStarted' | 'end'>
  committedUrl(): string | null
  /** A main-frame address committed: a new document (title cleared) or a same-document change. */
  setCommitted(url: string, newDocument: boolean): void
  setPending(url: string | null, alwaysEmit?: boolean): void
  title(): string
  setTitle(title: string): void
  changed(): void
}

type LoadStateContents = Pick<WebContents, 'on' | 'navigationHistory'>

/**
 * Take the name the history already has for the page. The engine tells a name only when it changes, so a reload of
 * the same page tells nothing. A page without a name has '' here, never its address.
 */
function takeKnownTitle(contents: LoadStateContents, host: Pick<TabLoadStateHost, 'title' | 'setTitle'>): void {
  if (host.title() !== '') return
  const history = contents.navigationHistory
  const known = history.getEntryAtIndex(history.getActiveIndex())?.title ?? ''
  if (known !== '') host.setTitle(sanitizePageText(known))
}

/** Listen on `contents` for the main frame's navigations and loads. */
export function listenForLoadState(contents: LoadStateContents, host: TabLoadStateHost): void {
  contents.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument || host.firstDocument.isPrime(details.url)) return
    host.deviceMode.navigationStarted()
    host.localLoad.navigationStarted(details.url, Boolean(details.initiator), host.committedUrl())
    // A navigation the page started drops the user's pending address.
    if (details.initiator) host.setPending(null)
  })
  contents.on('did-navigate', (_event, url) => {
    if (host.firstDocument.isPrime(url)) return
    host.firstDocument.committed()
    host.localLoad.end()
    host.setCommitted(url, true)
    takeKnownTitle(contents, host)
    host.setPending(null, true)
    host.deviceMode.committed()
  })
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame) return
    host.setCommitted(url, false)
    host.changed()
  })
  contents.on('did-fail-load', (_event, _code, _description, url, isMainFrame) => {
    if (!isMainFrame || host.firstDocument.isPrime(url)) return
    host.firstDocument.committed()
    // An older load replaced by the pending one fails too: it must not clear the newer one.
    host.localLoad.end(url)
    host.setPending(null, true)
  })
  contents.on('did-start-loading', () => host.changed())
  contents.on('did-stop-loading', () => {
    if (host.firstDocument.isPriming) return
    takeKnownTitle(contents, host)
    host.localLoad.end()
    host.setPending(null, true)
  })
  contents.on('page-title-updated', (_event, title) => {
    host.setTitle(sanitizePageText(title))
    host.changed()
  })
}
