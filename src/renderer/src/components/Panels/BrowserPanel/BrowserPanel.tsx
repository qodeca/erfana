// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * BrowserPanel – a built-in browser tab in the editor area (spec 025,
 * 025-FR-001 to 025-FR-004, 025-FR-007, 025-FR-063; solution design § 9.1,
 * commit 17; design `docs/designs/browser/`, proposed).
 *
 * The page runs in a native view main owns; this panel is the DOM around it,
 * in ADR 0011's zones: the toolbar – row 1, navigation and the address
 * (`NavigationRow`), and row 2, every page action (`PickRow`), one
 * `role="toolbar"` with a roving tabindex (#508) and one app tooltip drawn
 * above the rows, never over the page (#530) – the find row, the strip rows
 * (the refused address first), Select mode's violet label (#530,
 * `SelectLabelRow`) and the page area whose placeholder the view covers – or
 * an Erfana page drawn there instead. There is no status bar (#530): its
 * values live on their controls and strip rows. Plus the page right-click
 * menu, the Clear data dialogs (commit 18), the page's still image under Erfana's surfaces, the
 * Select menu and the prompt dialog (#509, `useBrowserPick`). Glue
 * only: the tab's lifetime is `browserTabLifecycle`, its state the browser tab
 * store, where the page sits `useBrowserBounds`, keys `useBrowserKeys`, focus
 * into the page `useBrowserPageFocus`, decisions `browserPanel.logic.ts`.
 *
 * Whether the page shows is the native-view guard's decision alone (active
 * tab, no overlay, not collapsed, no Erfana page) – nothing here shows or
 * hides it. The panel renders `always`, so a hidden tab keeps its page loaded
 * and its DOM mounted (025-FR-007). The error boundary is mounted at the
 * registration site (`EditorAreaSplitPanel`), keyed by the project.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { IDockviewPanelProps } from 'dockview'
import { DOCKVIEW_PANEL_ACTIVE, DOCKVIEW_PANEL_VISIBLE, useDockviewValue } from '../../../hooks/useDockviewValue'
import { useBrowserTabStore } from '../../../stores/useBrowserTabStore'
import { useBrowserChromeStore, type ShownStripRow } from '../../../stores/useBrowserChromeStore'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { ensureBrowserTab } from '../../../services/browser/browserTabLifecycle'
import type { BrowserPanelParams } from '../../../utils/openBrowserTab'
import { showErrorToast } from '../../../utils/toastHelpers'
import { logger } from '../../../utils/logger'
import { NavigationRow } from './NavigationRow'
import { PageArea } from './PageArea'
import { refusedMessage } from './browserPanel.logic'
import { useBrowserBounds } from './useBrowserBounds'
import { focusInPageOf, useBrowserKeys } from './useBrowserKeys'
import { useBrowserPageFocus } from './useBrowserPageFocus'
import { useTabFocusReturn } from './useTabFocusReturn'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { StripRows } from './StripRows'
import { FindRow } from './FindRow'
import { PageContextMenu } from './PageContextMenu'
import { ClearDataDialog } from './ClearDataDialog'
import { openInSystemBrowser } from './browserDataActions'
import { ForgetDataDialog } from './ForgetDataDialog'
import { PickRow, type PickRowActions } from './PickRow'
import { PickSurface } from './PickSurface'
import { blurIntoMenuLayer } from '../../../services/menuLayer/layerMenuOpen'
import { SelectLabelRow } from './SelectLabelRow'
import { AppTooltipBubble } from '../../Tooltip/AppTooltip'
import { useAppTooltip } from '../../Tooltip/useAppTooltip'
import { useRovingToolbar } from './useRovingToolbar'
import { drawnPercent } from './browserMenus.logic'
import { useBrowserTarget } from './useBrowserTarget'
import { useBrowserPick } from './useBrowserPick'
import { useStillSurface } from './useStillSurface'
import { pickPlace } from './pickRow.logic'
import { useBrowserStillStore } from '../../../stores/useBrowserStillStore'
import { useMenuLayerStatus } from '../../../services/menuLayer/menuLayerStatus'
import { browserPageInDom } from '../../../services/browser/pageHost/pagesInDom'
import { usePreviewOccluded } from '../HtmlPreviewPanel/hooks/usePreviewOccluded'
import { useProjectManagementContextSafe } from '../../../context/ProjectManagementContext'
import './BrowserPanel.css'
import './BrowserChrome.css'
import './PickRow.css'

const NO_ROWS: readonly ShownStripRow[] = []

/** The first focusable element of an Erfana page, for F6 and Esc. */
const ERFANA_PAGE_FOCUSABLE =
  '.erf-brw-frame__erfana button, .erf-brw-frame__erfana [tabindex="-1"]'

/** Whether a browser tab other than `tabId` has its page focused – focus that went from this tab to another tab's page. */
function otherPageFocused(tabId: string | null): boolean {
  for (const entry of useBrowserTabStore.getState().byTab.values()) {
    if (entry.tabId !== tabId && entry.pageFocused) return true
  }
  return false
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A rejection handler that logs `what`. */
function fail(what: string): (error: unknown) => void {
  return error => logger.warn(what, { error: errorText(error) })
}

/**
 * A browser tab's panel.
 *
 * @param props - Dockview panel props with {@link BrowserPanelParams}
 * @returns The panel
 *
 * @example
 * ```ts
 * openBrowserTab(dockviewApi) // adds { component: 'browser', params: { panelId, focusAddress: true } }
 * ```
 */
export function BrowserPanel(props: IDockviewPanelProps<BrowserPanelParams>): JSX.Element {
  const { params, api, containerApi } = props
  const panelId = params?.panelId || api.id
  const adoptTabId = params?.tabId
  const isVisible = useDockviewValue(api, DOCKVIEW_PANEL_VISIBLE)
  const isActive = useDockviewValue(api, DOCKVIEW_PANEL_ACTIVE)
  const tabId = useBrowserTabStore(s => s.tabByPanel.get(panelId) ?? null)
  const entry = useBrowserTabStore(s => (tabId === null ? undefined : s.byTab.get(tabId)))
  const localAddresses = useBrowserTabStore(s => s.localAddresses)
  const rows = useBrowserChromeStore(s => (tabId === null ? NO_ROWS : (s.rows.get(tabId) ?? NO_ROWS)))
  const findResult = useBrowserChromeStore(s => (tabId === null ? undefined : s.find.get(tabId)))
  const [findOpen, setFindOpen] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [forgetOpen, setForgetOpen] = useState(false)
  const state = entry?.state ?? null
  const pageFocused = entry?.pageFocused ?? false
  const live = state !== null && state.erfanaPage === null
  const still = useBrowserStillStore(s => (tabId === null ? null : (s.byTab.get(tabId) ?? null)))
  // With the menu layer ready a pick puts up no still: the Select menu's surface renders over the live page.
  const layerMenu = useMenuLayerStatus(s => s.menu)
  // An overlay covers this tab's page (the guard's own rule): the find bar's layer copy goes with the live page.
  const occluded = usePreviewOccluded(panelId)
  const projectPath = useProjectManagementContextSafe()?.projectPath ?? null
  const [toolbarFocused, setToolbarFocused] = useState(false)
  /** Focus left the tab with the Select menu open, which closed it; until focus comes back (025-FR-065). */
  const [menuClosedOnLeave, setMenuClosedOnLeave] = useState(false)
  const suggestStill = useStillSurface(tabId, 'suggestions')
  const widthStill = useStillSurface(tabId, 'width', { menu: true })
  const clearStill = useStillSurface(tabId, 'clear', { menu: true })
  const target = useBrowserTarget()

  const rootRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const addressRef = useRef<HTMLInputElement>(null)
  const placeholderRef = useRef<HTMLDivElement>(null)
  const pageAreaRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const bindToolbar = useCallback((element: HTMLDivElement | null) => {
    toolbarRef.current = element
    setToolbar(element)
  }, [])
  useRovingToolbar(toolbar)
  const [refused, setRefused] = useState<string | null>(null)
  const refusedId = `erf-brw-refused-${useId().replace(/[^\w-]/g, '')}`

  // Open (or adopt) the tab once per panel; a refusal closes the editor tab with a toast.
  useEffect(() => {
    let current = true
    void ensureBrowserTab(panelId, adoptTabId).then(result => {
      if (!current || !('error' in result)) return
      showErrorToast("Browser tab couldn't open", result.error)
      api.close()
    })
    return () => {
      current = false
    }
  }, [panelId, adoptTabId, api])

  useBrowserBounds({ panelId, tabId, placeholderRef, isVisible })
  // The page view taking keyboard focus does not blur Erfana's document, so the address field
  // would keep DOM focus – and hide its formatted, fitted display – until a click elsewhere.
  // It lets go once the page has focus: after Enter or Esc sent it there, or a click on the page.
  // The blur is focus moving into the page, not leaving the tab: the root's blur handler must not close
  // an open Select menu for it (that would drop the held capture).
  const releasingAddressRef = useRef(false)
  // This tab's page was the last focus owner: it took focus, and no element outside the tab (nor another tab's
  // page) has taken it since. Main focusing the page just before an Erfana page replaces it (Enter to an address
  // whose certificate is refused) leaves focus on the body once the view goes: the arrival focus still belongs here.
  const pageOwnedFocusRef = useRef(false)
  const releaseAddress = useCallback(() => {
    pageOwnedFocusRef.current = true
    if (document.activeElement !== addressRef.current) return
    releasingAddressRef.current = true
    try {
      addressRef.current?.blur()
    } finally {
      releasingAddressRef.current = false
    }
  }, [])
  const focusPage = useBrowserPageFocus({ panelId, tabId, erfanaPage: state?.erfanaPage ?? null, onScreen: isVisible, onFocused: releaseAddress })
  useEffect(() => {
    if (pageFocused) releaseAddress()
  }, [pageFocused, releaseAddress])
  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      // On the `<webview>` host the page is an element outside the root: focus there is this tab's own.
      if (focusInPageOf(tabId, event.target)) pageOwnedFocusRef.current = true
      else if (!(event.target instanceof Node) || rootRef.current?.contains(event.target) !== true) pageOwnedFocusRef.current = false
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [tabId])

  const focusAddress = useCallback(() => {
    addressRef.current?.focus()
    addressRef.current?.select()
  }, [])
  const focusPageArea = useCallback(() => {
    if (live) {
      focusPage()
      return
    }
    const target = pageAreaRef.current?.querySelector<HTMLElement>(ERFANA_PAGE_FOCUSABLE)
    // A first-run empty tab has nothing to focus: F6 wraps to the address bar, so the cycle never stops (025-FR-047).
    if (target === null || target === undefined) focusAddress()
    else target.focus()
  }, [live, focusPage, focusAddress])
  // Back on this editor tab, focus returns to the page or the address bar that had it (engine plan M4, row W3).
  useTabFocusReturn({ active: isActive, tabId, pageFocused, rootRef, addressRef, focusPage: focusPageArea })

  const pick = useBrowserPick({ tabId, live, target, containerApi, projectPath, focusPage: focusPageArea, pageArea: pageAreaRef })
  // The "menu closed when you left" banner lasts until focus is back in the tab or Select mode ends
  // (state adjusted during render, React's pattern for state derived from a change).
  if (menuClosedOnLeave && (pageFocused || toolbarFocused || !pick.tab.on)) setMenuClosedOnLeave(false)
  // With the Select menu open a press on the rows is the menu's click outside, which closes it (025-FR-049).

  const openFind = useCallback(() => {
    if (live) setFindOpen(true)
  }, [live])

  // Toolbar tooltips: one app tooltip for both rows, on hover and keyboard focus, drawn above the control – over
  // Erfana's own chrome, never over the live page (#530, 025-AC-065). Outside Select mode the first Esc only hides
  // a focus tooltip; in Select mode it hides it and routes, in one press (QG-4b M12).
  const escRoutes = pick.tab.on || pick.surface !== 'none'
  const tooltip = useAppTooltip({ scope: toolbarRef, escRoutes })
  // An Esc the page took ended pick mode: a hover-only tooltip goes with that press (025-AC-065).
  const pickOn = pick.tab.on
  const { dismissHover } = tooltip
  useEffect(() => {
    dismissHover()
  }, [pickOn, dismissHover])

  const keys = useBrowserKeys({
    tabId,
    panelId,
    openFind,
    api,
    containerApi,
    rootRef,
    navRef,
    focusAddress,
    focusPageArea,
    pickSurface: pick.surface,
    closeMenu: () => pick.close('toolbar')
  })

  // A new empty tab opens with the address bar focused (025-FR-001), once it is drawn –
  // after dockview's own group focus on activation.
  const wantsAddressFocus = useRef(params?.focusAddress === true)
  useEffect(() => {
    if (!wantsAddressFocus.current || !isVisible) return
    // Spent only once focus moved: a frame cancelled first (the tab hid, or a StrictMode re-run) is asked for again
    const frame = requestAnimationFrame(() => {
      wantsAddressFocus.current = false
      focusAddress()
    })
    return () => cancelAnimationFrame(frame)
  }, [isVisible, focusAddress])

  const load = useCallback(
    async (input: string, source: 'address' | 'history'): Promise<boolean> => {
      if (tabId === null) return false
      try {
        const response = await browserTabGateway.navigate({ tabId, input, source })
        if ('ok' in response) {
          setRefused(null)
          focusPage(true)
          return true
        }
        const message = refusedMessage(response, input)
        if (message !== null) setRefused(message)
        else showErrorToast("Couldn't open the address", 'error' in response ? response.error : '')
      } catch (error) {
        logger.warn('Browser tab navigation failed', { error: errorText(error) })
        showErrorToast("Couldn't open the address", 'The browser tab did not answer.')
      }
      return false
    },
    [tabId, focusPage]
  )

  const history = useCallback(
    (step: 'back' | 'forward' | 'reload' | 'stop') => {
      if (tabId === null) return
      browserTabGateway.history(tabId, step).catch((error: unknown) => {
        logger.warn('Browser tab history step failed', { step, error: errorText(error) })
      })
    },
    [tabId]
  )

  // An arriving Erfana page takes focus only from this tab: its page or toolbar has it, or it fell to the body
  // from this tab's page (never focus another panel holds).
  const mayTakeFocus = useCallback(() => {
    const active = document.activeElement
    if (pageFocused || focusInPageOf(tabId, active) || (active !== null && rootRef.current?.contains(active) === true)) return true
    return (active === null || active === document.body) && pageOwnedFocusRef.current && !otherPageFocused(tabId)
  }, [pageFocused, tabId])

  const rowActions = useMemo<PickRowActions>(
    () => ({
      zoom: step => {
        if (tabId !== null) browserTabGateway.zoom(tabId, step).catch(fail('Browser tab zoom failed'))
      },
      widthPreset: preset => {
        if (tabId !== null) browserTabGateway.widthPreset(tabId, preset).catch(fail('Browser width preset failed'))
      },
      find: openFind,
      openInSystemBrowser: () => (tabId === null ? Promise.resolve() : openInSystemBrowser(tabId)),
      devTools: () => {
        if (tabId !== null) browserTabGateway.devTools(tabId).catch(fail('Browser tab DevTools failed'))
      },
      openLastCapture: pick.openCapture,
      clearData: () => setClearOpen(true),
      forget: () => setForgetOpen(true)
    }),
    [tabId, pick.openCapture, openFind]
  )
  const closeFind = useCallback(() => {
    setFindOpen(false)
    if (tabId !== null) useBrowserChromeStore.getState().clearFind(tabId)
    if (live) focusPage()
  }, [tabId, live, focusPage])
  const pageOrigin = useCallback(() => placeholderRef.current?.getBoundingClientRect() ?? null, [])
  const afterMenu = useCallback(() => {
    if (live) focusPage()
  }, [live, focusPage])

  const place = pickPlace({ surface: pick.surface, pageFocused, toolbarFocused, menuClosedOnLeave })
  const { surface, close: closePick } = pick
  // Leaving the tab ends Select mode (#530 "End"): another editor tab hid this one. An open menu or dialog closes
  // without sending, its capture goes and the page runs again; the dialog's text stays for the next dialog
  // (025-FR-052). With nothing open the mode simply turns off.
  useEffect(() => {
    if (isVisible) return
    if (surface !== 'none') closePick('tabHidden')
    else if (pickOn && tabId !== null) browserTabGateway.pickMode(tabId, false).catch(fail('Browser pickMode failed'))
  }, [isVisible, surface, closePick, pickOn, tabId])

  return (
    <div
      ref={rootRef}
      className="erf-brw"
      data-testid={BROWSER_TEST_IDS.PANEL}
      data-browser-tab-id={tabId ?? undefined}
      onKeyDown={keys.onKeyDown}
      onFocus={() => {
        setToolbarFocused(true)
        keys.onFocus()
      }}
      onBlur={event => {
        const next = event.relatedTarget
        // A menu this tab opened (the Select menu, a row-2 dropdown) draws in the portal: focus there has not left the tab.
        const intoPortal = next instanceof Element && next.closest('#portal-root') !== null
        // Nor has focus that the menu layer took (#530 D14) – as it opens, or again after Explain kept the menu
        // open: the layer reports a real leave itself, through the menu's onClose.
        if (!intoPortal && !blurIntoMenuLayer(next) && (!(next instanceof Node) || rootRef.current?.contains(next) !== true)) {
          setToolbarFocused(false)
          // Focus left the tab: the menu closes and its capture goes; a dialog stays with its text (025-FR-014).
          // The banner then says why the menu went (025-FR-065). Focus that went into the page has not left it.
          // On the `<webview>` host the page is an element here: the closing menu itself reports how it closed.
          if (surface === 'menu' && !releasingAddressRef.current && !focusInPageOf(tabId, next)) {
            closePick('focusLeft')
            setMenuClosedOnLeave(true)
          }
        }
        keys.onBlur(event)
      }}
    >
      <div
        ref={bindToolbar}
        className="erf-brw-toolbar"
        role="toolbar"
        aria-label="Browser toolbar"
        data-brw-zone="toolbar"
        data-testid={BROWSER_TEST_IDS.TOOLBAR}
      >
        <NavigationRow
          ref={navRef}
          state={state}
          addressRef={addressRef}
          onBack={() => history('back')}
          onForward={() => history('forward')}
          onReload={() => history('reload')}
          onStop={() => history('stop')}
          onSubmitAddress={(input, source = 'address') => load(input, source)}
          suggestStill={suggestStill}
          onAddressEscape={() => {
            setRefused(null)
            if (live) focusPage()
          }}
          onAddressEdit={() => setRefused(null)}
          errorId={refused === null ? null : refusedId}
        />
        <PickRow
          pick={pick.tab}
          live={live}
          onToggle={pick.togglePick}
          state={state}
          actions={rowActions}
          lastCapture={pick.lastCapture}
          surface={pick.surface}
          widthStill={widthStill}
          clearStill={clearStill}
        />
      </div>
      <AppTooltipBubble tooltip={tooltip} />
      {findOpen && live && tabId !== null && (
        <FindRow tabId={tabId} result={findResult} onClose={closeFind} onScreen={isVisible} pageLive={isVisible && !occluded && still === null} />
      )}
      <StripRows tabId={tabId} rows={rows} refused={refused} refusedId={refusedId} onEmpty={focusPageArea} />
      <SelectLabelRow tabId={tabId} pick={pick.tab} place={place} />
      <PageArea
        tabId={tabId}
        state={state}
        pageFocused={pageFocused}
        placeholderRef={placeholderRef}
        pageAreaRef={pageAreaRef}
        localAddresses={localAddresses}
        onOpen={url => void load(url, 'history')}
        mayTakeFocus={mayTakeFocus}
        still={still}
        outline={pick.tab.capture?.summary.box ?? null}
        pickFrame={pick.tab.on || pick.surface !== 'none' ? (pageFocused || toolbarFocused ? 'on' : 'away') : null}
        overlayOverLive={layerMenu || browserPageInDom(tabId)}
        overlay={
          <PickSurface
            pick={pick}
            image={still?.image ?? null}
            zoomPercent={drawnPercent(state)}
            pageOrigin={pageOrigin}
            visible={isVisible}
            pageUrl={state?.committedUrl ?? null}
          />
        }
      />
      <PageContextMenu tabId={tabId} pageOrigin={pageOrigin} onClosed={afterMenu} />
      {clearOpen && <ClearDataDialog onClose={() => setClearOpen(false)} />}
      {forgetOpen && <ForgetDataDialog onClose={() => setForgetOpen(false)} />}
    </div>
  )
}
