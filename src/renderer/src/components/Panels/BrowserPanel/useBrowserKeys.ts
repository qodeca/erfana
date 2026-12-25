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
 *   zones – the toolbar (both rows, one `role="toolbar"`, #508), the strip,
 *   the find row and the page (025-FR-047) – and wrap. The status bar is gone
 *   (#530). F6 into the toolbar lands on the address bar; Shift+F6 into it
 *   on its current roving stop (the control last focused there). From the
 *   page main forwards them: F6 goes to the address bar; Shift+F6 to the last
 *   control of the find row, else the strip, else the toolbar's stop. With
 *   the Select menu open they close it first, like a toolbar click
 *   (025-FR-049). The prompt dialog is modal (#530):
 *   while it is open the panel's keys never reach here.
 * - **Esc on a toolbar button** returns focus to the page. The address bar
 *   handles its own Esc.
 */
import { useCallback, useEffect, useRef } from 'react'
import type { DockviewApi, DockviewPanelApi } from 'dockview'
import type { ForwardedKeyAction } from '../../../../../shared/ipc/browser-tab-schema'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { blurIntoMenuLayer } from '../../../services/menuLayer/layerMenuOpen'
import { openBrowserTab } from '../../../utils/openBrowserTab'
import { requestBrowserPanelClose } from '../../../services/browser/browserTabLifecycle'
import { logger } from '../../../utils/logger'
import { useLatestRef } from '../../../hooks/useLatestRef'

/** Whether focus that goes to `next` goes into tab `tabId`'s own `<webview>` page: it stays in the tab. */
export function focusInPageOf(tabId: string | null, next: EventTarget | null): boolean {
  return tabId !== null && next instanceof Element && next.closest<HTMLElement>('.erf-page-host__clip')?.dataset.tabId === tabId
}

/** Options for {@link useBrowserKeys}. */
export interface UseBrowserKeysOptions {
  readonly tabId: string | null
  /** The editor panel, for the user's close. */
  readonly panelId: string
  /** This is the editor tab in front (dockview's `isActive`). */
  readonly active: boolean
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
  /** Move focus into the page area: the live page, or an Erfana page's content. */
  readonly focusPageArea: () => void
  /** The pick surface open over the page (#509: the Select menu or the prompt dialog). */
  readonly pickSurface?: 'none' | 'menu' | 'dialog'
  /** Close the Select menu without sending, as a toolbar click does. */
  readonly closeMenu?: () => void
}

/** The tab's one toolbar: the navigation row and the second row (#508, #530). */
const TOOLBAR_ZONE = '[data-brw-zone="toolbar"]'
/** The F6 zones before the page, in order (025-FR-047). */
const ZONE_SELECTORS = [TOOLBAR_ZONE, '[data-testid="browser-strip"]'] as const
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]'

/** One stop of the F6 cycle: a zone, or the page. */
type ZoneStop = HTMLElement | 'page'

function holdsControl(zone: HTMLElement | null): zone is HTMLElement {
  return zone !== null && zone.querySelector(FOCUSABLE) !== null
}

/** The zones before the page that hold a control now, in F6 order: the toolbar first. */
function liveZones(root: HTMLElement, tabId: string | null): HTMLElement[] {
  // The find bar comes last: in the panel, or – above a `<webview>` page – in the window's portal (`OverPage`).
  const find = tabId === null ? null : document.querySelector<HTMLElement>(`[data-brw-find="${tabId}"]`)
  return [...ZONE_SELECTORS.map(selector => root.querySelector<HTMLElement>(selector)), find].filter(holdsControl)
}

/** The F6 cycle: the zones before the page, then the page. */
function zoneStops(root: HTMLElement, tabId: string | null): ZoneStop[] {
  return [...liveZones(root, tabId), 'page']
}

/**
 * F6 is keyboard navigation, but the key often reaches the renderer from the native page (main forwards it), so the
 * renderer has seen no key of its own and a script focus would not match `:focus-visible`: no ring and no app
 * tooltip on the control it lands on. Ask for the keyboard look explicitly (Chromium 144+, as useHostPointerKeys does).
 */
const KEYBOARD_FOCUS: FocusOptions = { focusVisible: true }

/** Focus the toolbar's current roving stop (#530: where Shift+F6 lands now More is gone), else its last control. */
function focusToolbarStop(toolbar: HTMLElement | null): void {
  if (toolbar === null) return
  const controls = [...toolbar.querySelectorAll<HTMLElement>(FOCUSABLE)]
  ;(toolbar.querySelector<HTMLElement>('[tabindex="0"]:not(input)') ?? controls[controls.length - 1])?.focus(KEYBOARD_FOCUS)
}

/** Focus the first or the last control of `zone`; the toolbar starts at the address bar and ends at its roving stop. */
function focusZone(zone: HTMLElement, end: 'first' | 'last', focusAddress: () => void): void {
  if (zone.matches(TOOLBAR_ZONE)) return end === 'first' ? focusAddress() : focusToolbarStop(zone)
  const controls = [...zone.querySelectorAll<HTMLElement>(FOCUSABLE)]
  ;(end === 'first' ? controls[0] : controls[controls.length - 1])?.focus(KEYBOARD_FOCUS)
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
  const { tabId, rootRef, navRef, active } = options
  const latest = useLatestRef(options)
  /**
   * The tab whose toolbar focus was reported, and whether main still routes by
   * that report (`false` once main says the page took focus).
   */
  const reportedRef = useRef<{ readonly tab: string; readonly current: boolean } | null>(null)

  const act = useCallback(
    (action: ForwardedKeyAction): void => {
      const { tabId: tab, api, containerApi, focusAddress, rootRef } = latest.current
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
        case 'focusNextZone':
          // F6 from the page: round to the address bar.
          return focusAddress()
        case 'focusPreviousZone': {
          const root = rootRef.current
          const zones = root === null ? [] : liveZones(root, tab)
          const last = zones[zones.length - 1]
          // With no zone laid out yet, the toolbar's current stop.
          return last === undefined ? focusToolbarStop(root?.querySelector<HTMLElement>(TOOLBAR_ZONE) ?? null) : focusZone(last, 'last', focusAddress)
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

  // So does another editor tab coming to the front. The pressed button can be gone by then ("Allow once" opens the
  // blocked pop-up and takes its bar away), and a removed button sends no blur: main went on giving Cmd+W to this tab.
  useEffect(() => {
    if (!active) report(null, false)
  }, [active, report])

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
      // A menu this tab opened (the Select menu, a row-2 dropdown, "…") draws in the portal: focus there has not left the
      // tab, and main must not close the open Select menu as if it had (025-FR-030).
      if (next instanceof Element && next.closest('#portal-root') !== null) return
      // Nor has focus the menu layer took (#530 D14): a layer menu is the tab's own surface too.
      if (blurIntoMenuLayer(next)) return
      // Straight into this tab's own `<webview>` page (Esc in the Select menu gives it back): main hears of the page
      // first. Told only of the leave, it read focus as gone from the tab and spent the next click on coming back.
      const tab = latest.current.tabId
      if (tab !== null && focusInPageOf(tab, next)) browserTabGateway.elementFocus(tab, true)
      report(null, false)
    },
    [latest, rootRef, report]
  )

  /** F6 (or Shift+F6) from `target`: the next (or previous) stop of the cycle, wrapping. */
  const moveZone = useCallback(
    (target: Node | null, back: boolean): void => {
      const { pickSurface = 'none', closeMenu, focusAddress, focusPageArea } = latest.current
      const root = rootRef.current
      if (root === null) return
      if (pickSurface === 'menu') {
        // Closes like a toolbar click: F6 to the Select mode toggle, Shift+F6 to the strip's last control, else the
        // toolbar's current stop (025-FR-049).
        closeMenu?.()
        const strip = root.querySelector<HTMLElement>('[data-testid="browser-strip"]')
        if (!back) root.querySelector<HTMLElement>('[data-brw-zone="pick"]')?.querySelector<HTMLElement>(FOCUSABLE)?.focus(KEYBOARD_FOCUS)
        else if (holdsControl(strip)) focusZone(strip, 'last', focusAddress)
        else focusToolbarStop(root.querySelector<HTMLElement>(TOOLBAR_ZONE))
        return
      }
      const stops = zoneStops(root, latest.current.tabId)
      const at = target === null ? -1 : stops.findIndex(stop => stop !== 'page' && stop.contains(target))
      if (at === -1) {
        // Anywhere outside the zones – the page area, an Erfana page – is the page's stop:
        // F6 from there goes where main's forwarded F6 from the page goes.
        act(back ? 'focusPreviousZone' : 'focusNextZone')
        return
      }
      const next = stops[(at + (back ? -1 : 1) + stops.length) % stops.length]
      if (next !== 'page') focusZone(next, back ? 'last' : 'first', focusAddress)
      else focusPageArea()
    },
    [latest, rootRef, act]
  )

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return
      // The modal prompt dialog portals out of the panel, but React still bubbles its keys here: they are
      // the dialog's alone (#530 – Tab stays inside, F6 and Ctrl+Tab move nothing behind it).
      if (latest.current.pickSurface === 'dialog') return
      const target = event.target instanceof Node ? event.target : null
      const inNav = target !== null && navRef.current?.contains(target) === true
      if (event.key === 'F6' && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        moveZone(target, event.shiftKey)
        return
      }
      if (event.key === 'Tab' && event.ctrlKey && !event.metaKey && !event.altKey) {
        // Ctrl+Tab from the tab's own controls, the menu included: the next editor tab (025-FR-049, 025-FR-051).
        event.preventDefault()
        act(event.shiftKey ? 'previousEditorTab' : 'nextEditorTab')
        return
      }
      const inToolbar = target instanceof Element && target.closest(TOOLBAR_ZONE) !== null
      if (event.key === 'Escape' && (inNav || inToolbar) && target instanceof HTMLButtonElement) {
        event.preventDefault()
        latest.current.focusPageArea()
      }
    },
    [navRef, latest, moveZone, act]
  )

  return { onKeyDown, onFocus, onBlur }
}
