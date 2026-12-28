// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What a `BrowserTab` reaches outside itself: the served local folders and
 * its CDP session. Moved out of `BrowserTab.ts` (max-lines); re-exported there.
 */
import type { WebContents } from 'electron'
import type { DeviceEmulationPort } from './cdp/cdpDeviceEmulation'

/** The served local folders, as a tab uses them (`local/LocalFileServers.ts`). */
export interface TabLocalFiles {
  isLocalAddress(url: string): boolean
  /** Arm `url` for one Erfana-started top-level load. */
  arm(url: string): void
  /** Drop the arm of `url`: its load never started. */
  disarm?(url: string): void
  /** `file://<path>` for a served address, or `null`. */
  displayAddress(url: string): string | null
  /** The served folders' gate (`LocalFileServers.allowsRequest`), for what the page navigates. */
  allowsRequest(request: { url: string; resourceType: string; topUrl: string | null; contentsId?: number }): boolean
  /** Record the tab's pending top-level load (`null`, or a non-served address, clears it). */
  setPendingLoad(contentsId: number, url: string | null): void
  /** The tab's pending load ended; with `url`, only when that address is the pending one. */
  endPendingLoad(contentsId: number, url?: string): void
}

/** What a tab tells its CDP session (`cdp/BrowserCdpSession.ts`). */
export interface BrowserTabCdpLink {
  /** Shown or hidden: the hang probe runs every second only on a shown tab. */
  setVisible(visible: boolean): void
  /** The main page waits for a response (`site/pageWaits.ts`): the hang probe pauses. */
  setLoading?(loading: boolean): void
  detach(): void
  /** The session's device-emulation port (#499); absent without one (the tab is width only at Phone and Tablet). */
  readonly device?: DeviceEmulationPort
}

/**
 * Where the tab's CDP session attaches. Called once, after the tab's
 * listeners are in place and before its first page loads; `null` when no
 * session could attach (the tab works without one).
 */
export type BrowserTabCdpHook = (contents: WebContents) => BrowserTabCdpLink | null
