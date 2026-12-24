// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Builds one tab's key and mouse routers (`BrowserTabInput.ts`) with its
 * events wired to the owning window (spec 025, ADR 0011 decisions 11–16).
 * Moved out of `BrowserTabService.ts`, which is at its size limit.
 */
import type { Clock } from '../../../../shared/clock'
import { BROWSER_TAB_EVENTS } from '../../../../shared/ipc/browser-tab-channels'
import { FocusElementEventSchema, FocusEventSchema, ForwardedKeyEventSchema, PickEventSchema } from '../../../../shared/ipc/browser-tab-schema'
import type { BrowserTab, TabHost } from '../BrowserTab'
import { FocusSourceLog } from '../page/focusSourceLog'
import { sendTabEvent } from '../tabEventSend'
import { BrowserTabInput } from './BrowserTabInput'
import type { AppWindowContents } from './appWindowBrowserKeys'
import type { MacAppKeyTargets } from './macAppRoles'

/** What each tab's input routing needs (`input/BrowserTabInput.ts`). */
export interface TabInputSetup {
  /** `process.platform`. */
  readonly platform: string
  readonly clock: Pick<Clock, 'now'>
  /** Where the macOS application keys act for a tab in `host`. */
  readonly macAppKeys: (host: TabHost) => MacAppKeyTargets
  /** `host`'s menu layer (#530 slice 12), or `null` where it does not run. */
  readonly menuLayer?: (host: TabHost) => TabMenuLayer | null
}

/** What a tab's input routing asks of its window's menu layer (`menuLayer/MenuLayerHost.ts`). */
export interface TabMenuLayer {
  /** A page press while the layer shows a menu: `true` when the layer closed it (the press is dropped). */
  pagePress(): boolean
  /** Whether the layer has a menu open. */
  isMenuOpen(): boolean
  /** The menu view's keys, which the window's browser keys hear too (#530 D14); `null` once the view is gone. */
  menuKeySource(): AppWindowContents | null
}

/** The routers of `tab` in `host`; `zoom` reaches the tab's page features, `releaseKeys` the window's key guard. */
export function newTabInput(
  tab: Pick<BrowserTab, 'id' | 'contents' | 'isAttached' | 'focusPage' | 'firstDocument'> & { readonly surface: Pick<BrowserTab['surface'], 'engine'> },
  host: TabHost,
  setup: TabInputSetup,
  zoom: (step: 'in' | 'out' | 'reset') => void,
  onSurface?: (open: boolean) => void,
  releaseKeys?: () => void
): BrowserTabInput {
  const tabId = tab.id
  const layer = (): TabMenuLayer | null => (setup.menuLayer === undefined || host.isDestroyed() ? null : setup.menuLayer(host))
  const focusSources = new FocusSourceLog(tabId)
  return new BrowserTabInput({
    tabId,
    contents: tab.contents,
    platform: setup.platform,
    clock: setup.clock,
    macAppKeys: setup.macAppKeys(host),
    zoom,
    onSurface,
    focusWindow: () => {
      if (!host.isDestroyed()) host.webContents.focus()
    },
    isBlankStart: (url) => tab.firstDocument.isPrime(url),
    pageInWindow: () => tab.isAttached(),
    refocusWhenShown: () => tab.focusPage(),
    layerMenuPress: setup.menuLayer === undefined ? undefined : () => layer()?.pagePress() ?? false,
    layerMenuOpen: setup.menuLayer === undefined ? undefined : () => layer()?.isMenuOpen() ?? false,
    pageElement: tab.surface.engine !== 'webview' ? undefined : {
      focus: () => {
        if (host.isDestroyed()) return
        releaseKeys?.()
        // Only when another view on the window (a menu layer) has the keyboard: a window that has it would blink.
        if (!host.webContents.isFocused()) host.webContents.focus()
        sendTabEvent(host, BROWSER_TAB_EVENTS.focusElement, FocusElementEventSchema, { tabId })
      }
    },
    focusMoved: (source, context) => focusSources.report(source, context),
    events: {
      forwardedKey: (action) => sendTabEvent(host, BROWSER_TAB_EVENTS.forwardedKey, ForwardedKeyEventSchema, { tabId, action }),
      pageFocus: (pageFocused) => sendTabEvent(host, BROWSER_TAB_EVENTS.focus, FocusEventSchema, { tabId, pageFocused }),
      pick: (event) => sendTabEvent(host, BROWSER_TAB_EVENTS.pick, PickEventSchema, event)
    }
  })
}
