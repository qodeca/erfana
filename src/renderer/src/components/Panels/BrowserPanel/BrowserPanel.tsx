// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * BrowserPanel – a built-in browser tab in the editor area (spec 025,
 * 025-FR-001 to 025-FR-004, 025-FR-007, 025-FR-063; solution design § 9.1,
 * commit 17; design `docs/designs/browser/`, proposed).
 *
 * The page runs in a native view main owns; this panel is the DOM around it:
 * the navigation row (with More and the address chips), the find row, the
 * strip rows (the refused address first), and the page area whose
 * placeholder the view covers – or an Erfana page drawn there instead – plus
 * the page right-click menu and Clear browsing data (commit 18); the pick
 * row, the page's still image under Erfana's surfaces, the prompt-actions
 * panel and the instruction dialog (commit 19, `useBrowserPick`). Glue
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
import { DOCKVIEW_PANEL_VISIBLE, useDockviewValue } from '../../../hooks/useDockviewValue'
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
import { useBrowserKeys } from './useBrowserKeys'
import { useBrowserPageFocus } from './useBrowserPageFocus'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { StripRows } from './StripRows'
import { FindRow } from './FindRow'
import { AddressChips } from './AddressChips'
import { PageContextMenu } from './PageContextMenu'
import { ClearDataDialog } from './ClearDataDialog'
import type { MoreMenuActions } from './MoreMenu'
import { openInSystemBrowser } from './browserDataActions'
import { ForgetDataDialog } from './ForgetDataDialog'
import { PickRow } from './PickRow'
import { PickAnnouncer } from './PickAnnouncer'
import { ToolbarTooltipBubble, useToolbarTooltip } from './ToolbarTooltip'
import { PickSurface } from './PickSurface'
import { TargetChooser, type TargetChooserHandle } from './TargetChooser'
import { WidthPresetMenu } from './WidthPresetMenu'
import { WidthPresetAnnouncer } from './WidthPresetAnnouncer'
import { drawnPercent } from './browserMenus.logic'
import { useBrowserTarget } from './useBrowserTarget'
import { useBrowserPick } from './useBrowserPick'
import { useStillSurface } from './useStillSurface'
import { pickPlace } from './pickRow.logic'
import { ACTION_NAMES } from './browserSend'
import { useBrowserStillStore } from '../../../stores/useBrowserStillStore'
import { useProjectManagementContextSafe } from '../../../context/ProjectManagementContext'
import { useTerminalPortalOptional } from '../../../context/TerminalPortalContext'
import { useStartIfGone } from '../TerminalPanel/hooks/useStartIfGone'
import './BrowserPanel.css'
import './BrowserChrome.css'
import './PickRow.css'

const NO_ROWS: readonly ShownStripRow[] = []

/** The first focusable element of an Erfana page, for F6 and Esc. */
const ERFANA_PAGE_FOCUSABLE =
  '.erf-brw-frame__erfana button, .erf-brw-frame__erfana [tabindex="-1"]'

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
  const tabId = useBrowserTabStore(s => s.tabByPanel.get(panelId) ?? null)
  const entry = useBrowserTabStore(s => (tabId === null ? undefined : s.byTab.get(tabId)))
  const localAddresses = useBrowserTabStore(s => s.localAddresses)
  const rows = useBrowserChromeStore(s => (tabId === null ? NO_ROWS : (s.rows.get(tabId) ?? NO_ROWS)))
  const findResult = useBrowserChromeStore(s => (tabId === null ? undefined : s.find.get(tabId)))
  const heldRequests = useBrowserChromeStore(s => (tabId === null ? 0 : (s.held.get(tabId) ?? 0)))
  const [findOpen, setFindOpen] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [forgetOpen, setForgetOpen] = useState(false)
  const state = entry?.state ?? null
  const pageFocused = entry?.pageFocused ?? false
  const live = state !== null && state.erfanaPage === null
  const still = useBrowserStillStore(s => (tabId === null ? null : (s.byTab.get(tabId) ?? null)))
  const projectPath = useProjectManagementContextSafe()?.projectPath ?? null
  const [toolbarFocused, setToolbarFocused] = useState(false)
  /** Focus left the tab with the panel open, which closed it; until focus comes back (025-FR-065). */
  const [panelClosedOnLeave, setPanelClosedOnLeave] = useState(false)
  const moreStill = useStillSurface(tabId, 'more')
  const suggestStill = useStillSurface(tabId, 'suggestions')
  const targetStill = useStillSurface(tabId, 'target')
  const widthStill = useStillSurface(tabId, 'width')
  const target = useBrowserTarget()

  const rootRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const addressRef = useRef<HTMLInputElement>(null)
  const lastToolRef = useRef<HTMLButtonElement>(null)
  const placeholderRef = useRef<HTMLDivElement>(null)
  const pageAreaRef = useRef<HTMLDivElement>(null)
  const pickRowRef = useRef<HTMLDivElement>(null)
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
  // an open prompt-actions panel for it (that would drop the held capture).
  const releasingAddressRef = useRef(false)
  const releaseAddress = useCallback(() => {
    if (document.activeElement !== addressRef.current) return
    releasingAddressRef.current = true
    try {
      addressRef.current?.blur()
    } finally {
      releasingAddressRef.current = false
    }
  }, [])
  const focusPage = useBrowserPageFocus({ panelId, tabId, erfanaPage: state?.erfanaPage ?? null, onFocused: releaseAddress })
  useEffect(() => {
    if (pageFocused) releaseAddress()
  }, [pageFocused, releaseAddress])

  const focusAddress = useCallback(() => {
    addressRef.current?.focus()
    addressRef.current?.select()
  }, [])
  const focusLastTool = useCallback(() => lastToolRef.current?.focus(), [])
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

  // The panel's and the dialog's target button, so the banner's Choose terminal opens its menu (025-FR-061).
  const panelTargetRef = useRef<TargetChooserHandle>(null)
  const openTargetMenu = useCallback(() => panelTargetRef.current?.openMenu(), [])
  const terminalPortal = useTerminalPortalOptional()
  // Open terminal: a new terminal once the target's shell has exited; with none at all, showing the panel starts one.
  const startIfGone = useStartIfGone(
    target.terminalId,
    useCallback(async () => {
      // `terminalControls` is a getter over a ref: read at the press, never from a render.
      await terminalPortal?.terminalControls?.restart()
    }, [terminalPortal])
  )
  const startTerminal = useCallback(() => {
    startIfGone().catch((error: unknown) => {
      logger.warn('Browser Open terminal failed', { error: errorText(error) })
    })
  }, [startIfGone])
  const pick = useBrowserPick({ tabId, live, target, containerApi, projectPath, focusPage: focusPageArea, openTargetMenu, startTerminal })
  // The "panel closed when you left" banner lasts until focus is back in the tab or pick mode ends
  // (state adjusted during render, React's pattern for state derived from a change).
  if (panelClosedOnLeave && (pageFocused || toolbarFocused || !pick.tab.on)) setPanelClosedOnLeave(false)
  const dialogOpen = pick.surface === 'dialog'

  // While the dialog is open the rows above the page are inert (025-FR-050);
  // with the panel open they stay live, and a press on them closes it (025-FR-049).
  useEffect(() => {
    const root = rootRef.current
    if (root === null) return
    const rows = [navRef.current, pickRowRef.current, root.querySelector<HTMLElement>(`[data-testid="${BROWSER_TEST_IDS.STRIP}"]`)]
    for (const row of rows) if (row !== null) row.inert = dialogOpen
  }, [dialogOpen])

  const openFind = useCallback(() => {
    if (live) setFindOpen(true)
  }, [live])

  // Toolbar tooltips: on hover and keyboard focus, drawn in the pick row's band, two-press Esc (025-AC-065).
  const tooltipRows = useMemo(() => [navRef, pickRowRef], [])
  const tooltip = useToolbarTooltip({ rows: tooltipRows, band: pickRowRef, scope: rootRef, enabled: !dialogOpen })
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
    focusLastTool,
    focusPageArea,
    pickSurface: pick.surface,
    closePanel: () => pick.close('toolbar')
  })

  // A new empty tab opens with the address bar focused (025-FR-001), once it is drawn –
  // after dockview's own group focus on activation.
  const wantsAddressFocus = useRef(params?.focusAddress === true)
  useEffect(() => {
    if (!wantsAddressFocus.current || !isVisible) return
    wantsAddressFocus.current = false
    const frame = requestAnimationFrame(focusAddress)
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

  const mayTakeFocus = useCallback(
    () =>
      pageFocused ||
      (document.activeElement !== null &&
        rootRef.current?.contains(document.activeElement) === true),
    [pageFocused]
  )

  const moreActions = useMemo<MoreMenuActions>(
    () => ({
      zoom: step => {
        if (tabId !== null) browserTabGateway.zoom(tabId, step).catch(fail('Browser tab zoom failed'))
      },
      widthPreset: preset => {
        if (tabId !== null) browserTabGateway.widthPreset(tabId, preset).catch(fail('Browser width preset failed'))
      },
      find: () => setFindOpen(true),
      openInSystemBrowser: () => {
        if (tabId !== null) void openInSystemBrowser(tabId)
      },
      devTools: () => {
        if (tabId !== null) browserTabGateway.devTools(tabId).catch(fail('Browser tab DevTools failed'))
      },
      clearData: () => setClearOpen(true),
      forget: () => setForgetOpen(true)
    }),
    [tabId]
  )

  const popupBlocked = rows.some(shown => shown.row.kind === 'popupBlocked')
  const showPopupRow = useCallback(() => {
    rootRef.current?.querySelector<HTMLElement>('[data-strip-kind="popupBlocked"]')?.focus()
  }, [])
  const closeFind = useCallback(() => {
    setFindOpen(false)
    if (tabId !== null) useBrowserChromeStore.getState().clearFind(tabId)
    if (live) focusPage()
  }, [tabId, live, focusPage])
  const pageOrigin = useCallback(() => placeholderRef.current?.getBoundingClientRect() ?? null, [])
  const afterMenu = useCallback(() => {
    if (live) focusPage()
  }, [live, focusPage])

  const place = pickPlace({ surface: pick.surface, pageFocused, toolbarFocused, panelClosedOnLeave })
  const targetButton = (variant: 'row' | 'panel'): JSX.Element => (
    <TargetChooser
      target={target}
      lastCapture={pick.lastCapture}
      onChosen={pick.targetChosenAgain}
      onShowTerminal={pick.showTerminal}
      onOpenCapture={pick.openCapture}
      variant={variant}
      still={variant === 'row' ? targetStill : undefined}
      handleRef={variant === 'panel' ? panelTargetRef : undefined}
    />
  )
  const { surface, close: closePick } = pick
  // Another editor tab hid this one: the menu or dialog closes without sending, its capture goes
  // and the page runs again; the dialog's text stays for the next dialog (025-FR-052).
  useEffect(() => {
    if (!isVisible && surface !== 'none') closePick('tabHidden')
  }, [isVisible, surface, closePick])
  /** A press on the navigation row, the pick row or the strip closes the panel without sending (025-FR-049). */
  const onRowPress = useCallback(
    (event: React.PointerEvent) => {
      if (surface !== 'panel' || !(event.target instanceof Element)) return
      if (event.target.closest('.erf-brw-nav, .erf-brw-pick, .erf-site-prompts') !== null) closePick('toolbar')
    },
    [surface, closePick]
  )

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
        // A menu this tab opened (the panel's target menu) draws in the portal: focus there has not left the tab.
        const intoPortal = next instanceof Element && next.closest('#portal-root') !== null
        if (!intoPortal && (!(next instanceof Node) || rootRef.current?.contains(next) !== true)) {
          setToolbarFocused(false)
          // Focus left the tab: the panel closes and its capture goes; a dialog stays with its text (025-FR-014).
          // The banner then says why the panel went (025-FR-065). Focus that went into the page has not left it.
          if (surface === 'panel' && !releasingAddressRef.current) {
            closePick('focusLeft')
            setPanelClosedOnLeave(true)
          }
        }
        keys.onBlur(event)
      }}
      onPointerDownCapture={onRowPress}
    >
      <NavigationRow
        ref={navRef}
        state={state}
        addressRef={addressRef}
        lastToolRef={lastToolRef}
        onBack={() => history('back')}
        onForward={() => history('forward')}
        onReload={() => history('reload')}
        onStop={() => history('stop')}
        onDevTools={() => {
          if (tabId === null) return
          browserTabGateway.devTools(tabId).catch((error: unknown) => {
            logger.warn('Browser tab DevTools failed', { error: errorText(error) })
          })
        }}
        onSubmitAddress={(input, source = 'address') => load(input, source)}
        moreStill={moreStill}
        suggestStill={suggestStill}
        onAddressEscape={() => {
          setRefused(null)
          if (live) focusPage()
        }}
        onAddressEdit={() => setRefused(null)}
        errorId={refused === null ? null : refusedId}
        onOpenInSystemBrowser={() => (tabId === null ? Promise.resolve() : openInSystemBrowser(tabId))}
        moreActions={moreActions}
        widthLocked={pick.surface !== 'none'}
        chips={
          <AddressChips
            state={state}
            popupBlocked={popupBlocked}
            addressRef={addressRef}
            onResetZoom={() => moreActions.zoom('reset')}
            onShowPopupRow={showPopupRow}
          />
        }
      />
      <PickRow
        ref={pickRowRef}
        tabId={tabId}
        pick={pick.tab}
        live={live}
        place={place}
        still={still !== null}
        heldRequests={heldRequests}
        notice={pick.notice}
        onToggle={pick.togglePick}
        onShowTerminal={pick.showTerminal}
        onOpenCapture={pick.openCapture}
        onNoticeDone={pick.dismissNotice}
        target={targetButton('row')}
        widthPreset={
          state !== null && <WidthPresetMenu
              preset={state.widthPreset}
              fitScale={state.fitScale}
              deviceNote={state.deviceNote}
              reloading={state.presetReloading === true}
              dormant={state.erfanaPage !== null}
              onChoose={moreActions.widthPreset}
              still={widthStill}
              disabled={pick.surface !== 'none'}
            />
        }
        surface={pick.surface}
        tooltip={<ToolbarTooltipBubble view={tooltip.view} />}
        tooltipOpen={tooltip.view !== null}
      />
      <WidthPresetAnnouncer tabId={tabId} state={state} />
      <PickAnnouncer tabId={tabId} sent={pick.notice?.text ?? null} sentKey={pick.notice} sending={pick.busy !== null} sendingText={pick.busy === null ? null : `Sending ${ACTION_NAMES[pick.busy]} to ${target.terminalName ?? 'the terminal'}…`} />
      {findOpen && live && tabId !== null && <FindRow tabId={tabId} result={findResult} onClose={closeFind} />}
      <StripRows tabId={tabId} rows={rows} refused={refused} refusedId={refusedId} onEmpty={focusPageArea} />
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
        onStillPress={() => {
          if (pick.surface === 'panel') pick.close('clickOutside')
        }}
        overlay={
          <PickSurface pick={pick} image={still?.image ?? null} zoomPercent={drawnPercent(state)} target={targetButton('panel')} />
        }
      />
      <PageContextMenu tabId={tabId} pageOrigin={pageOrigin} onClosed={afterMenu} />
      {clearOpen && <ClearDataDialog onClose={() => setClearOpen(false)} />}
      {forgetOpen && <ForgetDataDialog onClose={() => setForgetOpen(false)} />}
    </div>
  )
}
