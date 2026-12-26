// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The page right-click menu (spec 025, 025-FR-057; design § Page right-click
 * menu; deck *Page right-click menu*; Menu card, decided). Main decides what
 * is in it (`browser-tab:contextMenu`) and does what an item names
 * (`contextAction`, checked against the live menu); this draws it with the
 * shared {@link ContextMenu} at the point the page was clicked. It is named
 * "Page actions"; a link menu is named by the link's host instead (OD-12) – a
 * menu draws no header line (#530).
 *
 * Where the window's menu layer is ready (#530 D14, slice 12), the menu is
 * drawn in it, above the live page, and no picture is taken. Without it the
 * DOM menu cannot draw over a live page (ADR 0011 decision 3): the window's
 * event wiring (`browserTabEvents`) puts the page's still image up before the
 * menu opens, and the menu registers as an occluder, so the page area shows
 * its picture while it is open (commit 19). Closing lets any picture go and
 * returns focus to the page.
 */
import { useCallback } from 'react'
import { useBrowserChromeStore } from '../../../stores/useBrowserChromeStore'
import { useBrowserStillStore } from '../../../stores/useBrowserStillStore'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { browserStill, CONTEXT_MENU_STILL_HOLDER } from '../../../services/browser/browserStill'
import { isMacOS } from '../../../utils/platform'
import { pageHostLayer } from '../../../services/browser/pageHost/pageHostLayer'
import { browserPageInDom } from '../../../services/browser/pageHost/pagesInDom'
import { logger } from '../../../utils/logger'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { CONTEXT_ACTION_LABELS, contextActionShortcut, linkMenuName, needsPageFocus, pageMenuEntries, pageViewPointInWindow } from './browserMenus.logic'

/** The page menu's accessible name when it is not about a link. */
const PAGE_MENU_NAME = 'Page actions'

/**
 * Where the clicked point is in the window.
 *
 * A native page view reports the point in its own view: it is placed by the page area's origin (and the
 * centring of a width preset). A `<webview>` page (engine plan A7) is a guest in the window's own document,
 * and Chromium reports its menu point in the embedder's (the window's) coordinates already – measured on
 * Erfana's own engine: a right-click at window (773, 381) came as (773, 381), the page itself saw (287, 191).
 * Adding the origin there put the menu one page origin away, off the page.
 *
 * @param point - Main's point
 * @param pageOrigin - The page area in the window
 * @param stillWidth - The open picture's width in device px, or `null`
 * @param inDom - The page is a `<webview>` (the window's engine)
 * @returns The point in window CSS px
 */
export function menuPointInWindow(
  point: { readonly x: number; readonly y: number },
  pageOrigin: PageContextMenuProps['pageOrigin'],
  stillWidth: number | null,
  inDom: boolean
): { x: number; y: number } {
  if (inDom) return { x: point.x, y: point.y }
  const rect = pageOrigin() ?? { left: 0, top: 0, width: 0 }
  const ratio = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
  return pageViewPointInWindow(point, rect, stillWidth === null ? rect.width : stillWidth / ratio)
}

/** Props for {@link PageContextMenu}. */
export interface PageContextMenuProps {
  readonly tabId: string | null
  /**
   * Where the page area sits in the window. The menu's point is relative to the page view, which a width preset
   * narrower than the area (Phone, Tablet) centres in it.
   */
  readonly pageOrigin: () => { readonly left: number; readonly top: number; readonly width: number } | null
  /** Return focus to the page once the menu is gone. */
  readonly onClosed: () => void
}

/**
 * Renders this tab's open page menu, or nothing.
 *
 * @param props - {@link PageContextMenuProps}
 * @returns The menu
 */
export function PageContextMenu({ tabId, pageOrigin, onClosed }: PageContextMenuProps): JSX.Element | null {
  const menu = useBrowserChromeStore(s => (tabId !== null && s.menu?.tabId === tabId ? s.menu : null))
  // The picture the menu opens over is the page view's own size: its width tells where the view sits (plan D12).
  const still = useBrowserStillStore(s => (tabId === null ? null : (s.byTab.get(tabId)?.image ?? null)))
  const close = useCallback(() => {
    // An item that focuses the page closes the menu by that (`DomMenuHost`), and the menu closes after every item.
    if (useBrowserChromeStore.getState().menu?.tabId !== tabId) return
    useBrowserChromeStore.getState().closeMenu()
    if (tabId !== null) browserStill.release(tabId, CONTEXT_MENU_STILL_HOLDER)
    onClosed()
  }, [tabId, onClosed])
  if (menu === null || tabId === null) return null
  const mac = isMacOS()
  const items: ContextMenuItem[] = pageMenuEntries(menu.items).map(entry =>
    entry.separator
      ? { label: '', action: () => undefined, separator: true }
      : {
          label: CONTEXT_ACTION_LABELS[entry.action],
          shortcut: contextActionShortcut(entry.action, mac),
          action: () => {
            // Focus went back to what had it before the menu, which may be the terminal. Main edits the page at once,
            // and `onClosed` brings the page its focus only some round trips later: which came first was luck.
            if (needsPageFocus(entry.action)) pageHostLayer.focus(tabId)
            browserTabGateway.contextAction({ tabId, menuId: menu.menuId, action: entry.action }).catch((error: unknown) => {
              logger.warn('Browser page menu action failed', { error: error instanceof Error ? error.message : String(error) })
            })
          }
        }
  )
  const at = menuPointInWindow(menu.at, pageOrigin, still === null ? null : still.width, browserPageInDom(tabId))
  // ContextMenu opens 8px right of and below its anchor: the anchor is the clicked point.
  const x = at.x - 8
  const y = at.y - 8
  return (
    <ContextMenu
      key={menu.menuId}
      x={x}
      y={y}
      items={items}
      ariaLabel={linkMenuName(menu.linkOrigin) ?? PAGE_MENU_NAME}
      onClose={close}
    />
  )
}
