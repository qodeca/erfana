// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The address of the document a browser tab's main frame shows: its last
 * cross-document navigation (`did-navigate`), never an in-page one (#530
 * QG-7 S4).
 *
 * `webContents.getURL()` follows `history.pushState` and `replaceState`, so a
 * page can make it name any path on its origin while the document it shows
 * came from another file. Add comment ties a pick to the file the document
 * was loaded from, so it keys on this address instead
 * (`comments/BrowserComments.ts`). Null until the first navigation commits.
 */
import type { WebContents } from 'electron'

/** The main frame's document address, read on demand. */
export interface TabDocumentAddress {
  /** The last cross-document address the main frame committed, or null before the first one. */
  current(): string | null
}

/** `did-navigate` only: Electron fires it for the main frame's cross-document navigations. */
type DocumentNavigationContents = Pick<WebContents, 'on'>

/** Follow `contents`' main-frame document address from now on; listen before the first page loads. */
export function trackDocumentAddress(contents: DocumentNavigationContents): TabDocumentAddress {
  let url: string | null = null
  contents.on('did-navigate', (_event, committed) => {
    url = committed
  })
  return { current: () => url }
}
