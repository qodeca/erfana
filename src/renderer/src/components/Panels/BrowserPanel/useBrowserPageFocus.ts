// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Moves keyboard focus from the tab's toolbar into its page (spec 025,
 * 025-FR-002, 025-FR-051; ADR 0011 decision 16).
 *
 * Main is told where focus comes from **before** it is asked to focus the
 * page – `focusOrigin(tabId, 'toolbar')`, then `focusPage` – so the first-click
 * rule applies only to focus from outside the tab.
 *
 * Only a shown page can take focus. A request for the live page of the
 * editor tab on screen goes to main at once even while an Erfana surface's
 * still image covers it (the Select menu or prompt dialog closing, a send):
 * main keeps it until the page is shown again and drops it if focus moves
 * elsewhere first (`BrowserTab.focusPage`). A request made while the page is
 * not shown yet for another reason – Enter in the address bar of an empty
 * tab, whose view the guard shows only once the load leaves the empty page –
 * waits here for main's report that the page is shown, and is dropped if an
 * Erfana page (a load error) takes the area instead or the panel unmounts.
 * A request dropped here (not shown and not waiting, or an Erfana page took
 * the area) logs one line saying which.
 *
 * On the `<webview>` engine the page element must take the window's focus too. A tab switch asks while the
 * element is not shown yet (the guard shows it a moment later): the element then takes focus once main reports the
 * page shown, unless focus moved on to another element of Erfana's in the meantime, or {@link SHOW_WAIT_MS} passed.
 *
 * Main moving keyboard focus into the page view does not blur Erfana's own
 * document, so whatever toolbar control asked keeps DOM focus. `onFocused`
 * runs once main has focused the page, for the panel to let go of it (the
 * address field shows its formatted display only at rest).
 */
import { useCallback, useEffect, useRef } from 'react'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { browserViewBounds } from '../../../services/browser/browserViewBounds'
import { pageHostLayer } from '../../../services/browser/pageHost/pageHostLayer'
import { getOverlayGuard } from '../../../services/preview/OverlayGuardService'
import { logger } from '../../../utils/logger'

/** Longest a `<webview>` page element waits to be shown before it takes the window's focus. */
export const SHOW_WAIT_MS = 5_000

/** Options for {@link useBrowserPageFocus}. */
export interface UseBrowserPageFocusOptions {
  readonly panelId: string
  readonly tabId: string | null
  /** The Erfana page in the page area (`state.erfanaPage`); any but `empty` drops a waiting request. */
  readonly erfanaPage: string | null
  /** The editor tab is the one on screen (its page may still be covered by an Erfana surface's still image). */
  readonly onScreen?: boolean
  /** Runs once main has focused the page on this hook's request. */
  readonly onFocused?: () => void
}

/**
 * Whether keyboard focus moved to another element of Erfana's document since `atRequest` had it – a click outside
 * the Select menu that landed on the terminal, say. Focus that fell to the body (the focused menu item or dialog
 * went) has gone nowhere.
 */
function focusMovedOn(atRequest: Element | null): boolean {
  const now = document.activeElement
  return now !== null && now !== atRequest && now !== document.body
}

/**
 * Asks main to focus the page; resolves `true` once it did, `false` when it failed (logged) or focus moved on to
 * another element before the request went out – the report of that move reached main first, so main could not
 * drop the request for it.
 */
async function focusFromToolbar(tabId: string, atRequest: Element | null): Promise<boolean> {
  try {
    await browserTabGateway.focusOrigin(tabId, 'toolbar')
    if (focusMovedOn(atRequest)) return false
    await browserTabGateway.focusPage(tabId)
    // The <webview> engine: the page element must hold the window's focus too, or keys stay with the toolbar.
    if (browserTabGateway.engine() === 'webview' && !pageHostLayer.focus(tabId)) focusElementOnceShown(tabId, atRequest)
    return true
  } catch (error) {
    logger.warn('Browser tab page could not take focus', {
      error: error instanceof Error ? error.message : String(error)
    })
    return false
  }
}

/** Ends the wait of the last {@link focusElementOnceShown}, if it still waits. */
let stopWaiting: (() => void) | null = null

/**
 * The page element of `tabId` takes the window's focus once main reports the page shown – unless focus moved on to
 * another element first, or {@link SHOW_WAIT_MS} passed.
 */
function focusElementOnceShown(tabId: string, atRequest: Element | null): void {
  // One request waits at a time: an older one must not focus its page after a newer one asked.
  stopWaiting?.()
  const stop = (): void => {
    clearTimeout(timer)
    off()
  }
  const off = browserViewBounds.onVisibilityApplied((shownTab, visible) => {
    if (shownTab !== tabId || !visible) return
    stop()
    if (!focusMovedOn(atRequest)) pageHostLayer.focus(tabId)
  })
  const timer = setTimeout(stop, SHOW_WAIT_MS)
  stopWaiting = stop
}

/** Why the panel let a focus request go without asking main, as logged. */
type FocusDropReason = 'not-shown' | 'erfana-page'

/**
 * One line for a focus request the panel dropped. Ids, flags and the Erfana
 * page's kind only – never the page's address or content. Main rate-caps
 * renderer log records per window (`logging-handlers.ts`).
 */
function logFocusDrop(tabId: string | null, reason: FocusDropReason, context: Readonly<Record<string, string | boolean | null>>): void {
  logger.info('Browser tab page focus request dropped', { tabId, reason, ...context })
}

/**
 * The panel's "focus the page" action.
 *
 * @param options - {@link UseBrowserPageFocusOptions}
 * @returns `focusPage(waitForShow)`: with `waitForShow`, a page not yet shown takes focus once it is
 *
 * @example
 * ```ts
 * const focusPage = useBrowserPageFocus({ panelId, tabId, erfanaPage })
 * focusPage(true) // after Enter in the address bar
 * ```
 */
export function useBrowserPageFocus(
  options: UseBrowserPageFocusOptions
): (waitForShow?: boolean) => void {
  const { panelId, tabId, erfanaPage, onScreen = false } = options
  const waitingRef = useRef(false)
  const onFocusedRef = useRef(options.onFocused)
  // For the drop log only: the effect below must not re-run when the tab changes.
  const tabIdRef = useRef(tabId)
  useEffect(() => {
    onFocusedRef.current = options.onFocused
    tabIdRef.current = tabId
  })
  const request = useCallback((tab: string) => {
    void focusFromToolbar(tab, document.activeElement).then(focused => {
      if (focused) onFocusedRef.current?.()
    })
  }, [])

  useEffect(() => {
    if (tabId === null) return
    return browserViewBounds.onVisibilityApplied((shownTab, visible) => {
      if (shownTab !== tabId || !visible || !waitingRef.current) return
      waitingRef.current = false
      request(tabId)
    })
  }, [tabId, request])

  // An Erfana page took the area that a waiting request was for.
  useEffect(() => {
    if (erfanaPage === null || erfanaPage === 'empty' || !waitingRef.current) return
    waitingRef.current = false
    logFocusDrop(tabIdRef.current, 'erfana-page', { erfanaPage })
  }, [erfanaPage])

  return useCallback(
    (waitForShow = false) => {
      if (tabId === null) return
      const shown = onScreen || getOverlayGuard().visiblePanelId() === panelId
      if (shown && erfanaPage === null) {
        waitingRef.current = false
        request(tabId)
        return
      }
      waitingRef.current = waitForShow
      if (!waitForShow) logFocusDrop(tabId, 'not-shown', { panelShown: getOverlayGuard().visiblePanelId() === panelId, erfanaPage })
    },
    [panelId, tabId, erfanaPage, onScreen, request]
  )
}
