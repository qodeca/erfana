// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A browser tab's keys on the renderer side (spec 025, 025-FR-014,
 * 025-FR-047, 025-FR-051; solution design § 7; ADR 0011 decisions 13–14).
 *
 * - **Forwarded keys.** Main takes the browser and reserved keys from page
 *   focus – and, while this tab reports toolbar focus, from Erfana's window –
 *   and sends them as named actions for one tab. Only this tab's actions are
 *   acted on, so the active-panel gate holds by construction.
 * - **Toolbar focus.** Focus anywhere in the panel's own DOM (the navigation
 *   row, an Erfana page) is reported with `toolbarFocus`, so main's
 *   app-window router consumes the browser keys instead of Erfana's menu
 *   (Ctrl/Cmd+R must reload the page, not Erfana).
 * - **F6, Shift+F6 and Esc in the toolbar** (reserved keys reach the
 *   renderer unchanged): F6 and Shift+F6 move forward and back round the
 *   zones – the toolbar (the navigation and pick rows, one `role="toolbar"`,
 *   #508), the strip, the find row, the page and the status bar while it
 *   holds a button (025-FR-047, #508 D14) – and wrap. F6 into the toolbar
 *   lands on the address bar; into the status bar, on its current button.
 *   From the page main forwards them: F6 goes to the status bar, else the
 *   address bar; Shift+F6 to the last control of the find row, else the
 *   strip, else the toolbar. With the Select menu open they close it first,
 *   like a toolbar click (025-FR-049). With the in-panel dialog open it
 *   takes the page's place in the cycle, so F6 always comes back to it
 *   (design UX-02).
 * - **Esc on a toolbar button** returns focus to the page – or, while the
 *   dialog is open, to the dialog (UX-02). The address bar handles its own
 *   Esc.
 */
import { useCallback, useEffect, useRef } from 'react'
import type { DockviewApi, DockviewPanelApi } from 'dockview'
import type { ForwardedKeyAction } from '../../../../../shared/ipc/browser-tab-schema'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { openBrowserTab } from '../../../utils/openBrowserTab'
import { requestBrowserPanelClose } from '../../../services/browser/browserTabLifecycle'
import { logger } from '../../../utils/logger'
import { useLatestRef } from '../../../hooks/useLatestRef'

/** Options for {@link useBrowserKeys}. */
export interface UseBrowserKeysOptions {
  readonly tabId: string | null
  /** The editor panel, for the user's close. */
  readonly panelId: string
  /** Open the find row (Ctrl/Cmd+F, 025-FR-008). */
  readonly openFind: () => void
  /** The panel's dockview api: closing, and its group for editor-tab switching. */
  readonly api: Pick<DockviewPanelApi, 'close' | 'group'>
  readonly containerApi: DockviewApi
  /** The panel root: the toolbar-focus scope. */
  readonly rootRef: React.RefObject<HTMLElement>
  /** The navigation row. */
  readonly navRef: React.RefObject<HTMLElement>
  /** Focus and select the address bar. */
  readonly focusAddress: () => void
  /** Focus the navigation row's last control (Shift+F6 from the page). */
  readonly focusLastTool: () => void
  /** Move focus into the page area: the live page, or an Erfana page's content. */
  readonly focusPageArea: () => void
  /** The pick surface open over the page (#509: the Select menu or the prompt dialog). */
  readonly pickSurface?: 'none' | 'menu' | 'dialog'
  /** Close the Select menu without sending, as a toolbar click does. */
  readonly closeMenu?: () => void
  /** Move focus into the open prompt dialog (design UX-02). */
  readonly focusDialog?: () => void
}

/** The tab's one toolbar: the navigation row and the pick row (#508). */
const TOOLBAR_ZONE = '[data-brw-zone="toolbar"]'
/** The status bar's button cluster, a zone after the page while it holds a button (#508, D14). */
const STATUS_ZONE = '[data-brw-zone="status"]'
/** The F6 zones before the page, in order (025-FR-047). */
const ZONE_SELECTORS = [TOOLBAR_ZONE, '[data-testid="browser-strip"]', '[data-testid="browser-find-row"]'] as const
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]'

/** One stop of the F6 cycle: a zone, or the page (the dialog while it is open). */
type ZoneStop = HTMLElement | 'page'

function holdsControl(zone: HTMLElement | null): zone is HTMLElement {
  return zone !== null && zone.querySelector(FOCUSABLE) !== null
}

/** The zones before the page that hold a control now, in F6 order: the toolbar first. */
function liveZones(root: HTMLElement): HTMLElement[] {
  return ZONE_SELECTORS.map(selector => root.querySelector<HTMLElement>(selector)).filter(holdsControl)
}

/** The status bar's cluster while it holds a button, else `null`. */
function liveStatus(root: HTMLElement): HTMLElement | null {
  const status = root.querySelector<HTMLElement>(STATUS_ZONE)
  return holdsControl(status) ? status : null
}

/** The F6 cycle: the zones before the page, the page, then the status bar while it holds a button. */
function zoneStops(root: HTMLElement): ZoneStop[] {
  const status = liveStatus(root)
  return [...liveZones(root), 'page', ...(status === null ? [] : [status])]
}

/** Focus the status bar's current button: the one its roving tabindex holds, else its first. */
function focusStatus(zone: HTMLElement): void {
  ;(zone.querySelector<HTMLElement>('[tabindex="0"]') ?? zone.querySelector<HTMLElement>(FOCUSABLE))?.focus()
}

/** Focus the first or the last control of `zone`; the toolbar starts at the address bar, the status bar at its current button. */
function focusZone(zone: HTMLElement, end: 'first' | 'last', focusAddress: () => void): void {
  if (zone.matches(STATUS_ZONE)) return focusStatus(zone)
  if (end === 'first' && zone.matches(TOOLBAR_ZONE)) return focusAddress()
  const controls = [...zone.querySelectorAll<HTMLElement>(FOCUSABLE)]
  ;(end === 'first' ? controls[0] : controls[controls.length - 1])?.focus()
}

/** Handlers the panel root wires. */
export interface BrowserKeyHandlers {
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
  readonly onFocus: () => void
  readonly onBlur: (event: React.FocusEvent<HTMLElement>) => void
}

/** Activate the next or previous tab of `api`'s group, wrapping around. */
function cycleEditorTab(api: Pick<DockviewPanelApi, 'group'>, step: 1 | -1): void {
  const panels = api.group.panels
  if (panels.length < 2) return
  const current = panels.findIndex(panel => panel.id === api.group.activePanel?.id)
  const next = panels[(current + step + panels.length) % panels.length]
  next.api.setActive()
}

/**
 * Wires a browser panel's keys.
 *
 * @param options - {@link UseBrowserKeysOptions}
 * @returns The panel root's key and focus handlers
 */
export function useBrowserKeys(options: UseBrowserKeysOptions): BrowserKeyHandlers {
  const { tabId, rootRef, navRef } = options
  const latest = useLatestRef(options)
  /**
   * The tab whose toolbar focus was reported, and whether main still routes by
   * that report (`false` once main says the page took focus).
   */
  const reportedRef = useRef<{ readonly tab: string; readonly current: boolean } | null>(null)

  const act = useCallback(
    (action: ForwardedKeyAction): void => {
      const { tabId: tab, api, containerApi, focusAddress, focusLastTool, rootRef } = latest.current
      if (tab === null) return
      const fail = (error: unknown): void =>
        logger.warn('Browser key action failed', {
          action,
          error: error instanceof Error ? error.message : String(error)
        })
      switch (action) {
        case 'focusAddress':
          // With the Select menu open, Ctrl/Cmd+L closes it without sending first (025-FR-049).
          if (latest.current.pickSurface === 'menu') latest.current.closeMenu?.()
          return focusAddress()
        case 'focusNextZone': {
          // F6 from the page: the status bar while it holds a button, else round to the address bar (#508, D14).
          const status = rootRef.current === null ? null : liveStatus(rootRef.current)
          return status === null ? focusAddress() : focusStatus(status)
        }
        case 'focusPreviousZone': {
          const zones = rootRef.current === null ? [] : liveZones(rootRef.current)
          const last = zones[zones.length - 1]
          // With no zone laid out yet, More – the navigation row's last control, always shown (OD-22).
          return last === undefined ? focusLastTool() : focusZone(last, 'last', focusAddress)
        }
        case 'reload':
          return void browserTabGateway.history(tab, 'reload').catch(fail)
        case 'back':
        case 'forward':
          return void browserTabGateway.history(tab, action).catch(fail)
        case 'devTools':
          return void browserTabGateway.devTools(tab).catch(fail)
        case 'closeTab':
          return requestBrowserPanelClose(latest.current.panelId, () => api.close())
        case 'newTab':
          return void openBrowserTab(containerApi)
        case 'nextEditorTab':
          return cycleEditorTab(api, 1)
        case 'previousEditorTab':
          return cycleEditorTab(api, -1)
        case 'find':
          return latest.current.openFind()
        case 'focusPanel':
          // The focus-panel key map is not built yet.
          logger.debug('Browser key action not available yet', { action })
      }
    },
    [latest]
  )

  useEffect(() => {
    if (tabId === null) return
    return browserTabGateway.onForwardedKey(event => {
      if (event.tabId === tabId) act(event.action)
    })
  }, [tabId, act])

  const report = useCallback((tab: string | null, focused: boolean): void => {
    const reported = reportedRef.current
    if (focused && tab !== null && (reported === null || reported.tab !== tab || !reported.current)) {
      reportedRef.current = { tab, current: true }
      browserTabGateway.toolbarFocus(tab, true)
    } else if (!focused && reported !== null) {
      browserTabGateway.toolbarFocus(reported.tab, false)
      reportedRef.current = null
    }
  }, [])

  // A tab change or unmount ends what was reported.
  useEffect(() => () => report(null, false), [tabId, report])

  // The page took keyboard focus, so main routes keys to the page whatever this root reported last. Focus can
  // reach the page without a blur here – the focused strip button is removed, then the emptied strip focuses the
  // page – so the next focus in the toolbar is reported again (025-AC-065). A blur still reports the end.
  useEffect(() => {
    if (tabId === null) return
    return browserTabGateway.onFocus(event => {
      const reported = reportedRef.current
      if (event.tabId === tabId && event.pageFocused && reported !== null) reportedRef.current = { tab: reported.tab, current: false }
    })
  }, [tabId])

  const onFocus = useCallback(() => report(latest.current.tabId, true), [latest, report])

  const onBlur = useCallback(
    (event: React.FocusEvent<HTMLElement>) => {
      const next = event.relatedTarget
      if (next instanceof Node && rootRef.current?.contains(next)) return
      // A menu this tab opened (the Select menu, More) draws in the portal: focus there has not left the
      // tab, and main must not close the open Select menu as if it had (025-FR-030).
      if (next instanceof Element && next.closest('#portal-root') !== null) return
      report(null, false)
    },
    [rootRef, report]
  )

  /** F6 (or Shift+F6) from `target`: the next (or previous) stop of the cycle, wrapping. */
  const moveZone = useCallback(
    (target: Node | null, back: boolean): void => {
      const { pickSurface = 'none', closeMenu, focusAddress, focusPageArea } = latest.current
      const root = rootRef.current
      if (root === null) return
      if (pickSurface === 'menu') {
        // Closes like a toolbar click: F6 to the Select mode toggle, Shift+F6 to the strip's last control, else More (025-FR-049).
        closeMenu?.()
        const strip = root.querySelector<HTMLElement>('[data-testid="browser-strip"]')
        if (!back) root.querySelector<HTMLElement>('[data-brw-zone="pick"]')?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
        else if (holdsControl(strip)) focusZone(strip, 'last', focusAddress)
        else latest.current.focusLastTool()
        return
      }
      const stops = zoneStops(root)
      const at = target === null ? -1 : stops.findIndex(stop => stop !== 'page' && stop.contains(target))
      if (at === -1) {
        // Anywhere outside the zones – the page area, an Erfana page, the dialog – is the page's stop:
        // F6 from there goes where main's forwarded F6 from the page goes.
        act(back ? 'focusPreviousZone' : 'focusNextZone')
        return
      }
      const next = stops[(at + (back ? -1 : 1) + stops.length) % stops.length]
      if (next !== 'page') focusZone(next, back ? 'last' : 'first', focusAddress)
      else if (pickSurface === 'dialog') latest.current.focusDialog?.()
      else focusPageArea()
    },
    [latest, rootRef, act]
  )

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return
      const target = event.target instanceof Node ? event.target : null
      const inNav = target !== null && navRef.current?.contains(target) === true
      if (event.key === 'F6' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        moveZone(target, event.shiftKey)
        return
      }
      if (event.key === 'Tab' && event.ctrlKey && !event.metaKey && !event.altKey && latest.current.pickSurface !== 'dialog') {
        // Ctrl+Tab from the tab's own controls, the menu included: the next editor tab (025-FR-049, 025-FR-051).
        event.preventDefault()
        act(event.shiftKey ? 'previousEditorTab' : 'nextEditorTab')
        return
      }
      // The status bar's buttons too: its label says Esc returns there as well (QG-8 UX-02).
      const inToolbar = target instanceof Element && target.closest(`${TOOLBAR_ZONE}, ${STATUS_ZONE}`) !== null
      if (event.key === 'Escape' && (inNav || inToolbar) && target instanceof HTMLButtonElement) {
        event.preventDefault()
        // With the dialog open, Esc in the toolbar returns to the dialog, not to the page (design UX-02).
        if (latest.current.pickSurface === 'dialog') latest.current.focusDialog?.()
        else latest.current.focusPageArea()
      }
    },
    [navRef, latest, moveZone, act]
  )

  return { onKeyDown, onFocus, onBlur }
}
