// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tab's second row (#530 slice 10; design § The browser tab, § Row
 * 2, frames #browser-off, #row2-*, #browser-narrow): every action that used to
 * hide under More, as icon buttons, in this order –
 *
 * Select mode · Find in page, Page width ▾ · Open last capture, DevTools,
 * Open in system browser · Clear data ▾ – and, alone at the right end, Zoom − % +.
 *
 * - Built on the shared `ToolbarOverflow` (decided Toolbar overflow card):
 *   when the row runs out of room the actions go, from the end, into a "…"
 *   that appears only then, right after the actions; a dropdown that moves
 *   lists its choices there under a separator. Zoom is pinned and never moves.
 * - **No text** in the row except the zoom percent (the control's value):
 *   each button's description is the app tooltip, drawn above the row by the
 *   tab's toolbar (`appTooltipHost="parent"`), never over the page.
 * - A button that cannot act is `aria-disabled` with its reason in the
 *   tooltip: Select mode and Find without a page, Open last capture before the
 *   first send, Page width while the Select menu or dialog is open.
 * - **Select mode** toggles the mode (`aria-pressed`, lucide
 *   `square-mouse-pointer`); without a page its press shows "Load a page to
 *   use Select mode" (the toggle handles it).
 *
 * The row is a `role="group"` in the tab's one `role="toolbar"` (roving
 * tabindex, `useRovingToolbar`); `data-brw-zone="pick"` lets F6 land on the
 * toggle when it closes an open Select menu. While the Select menu or the
 * prompt dialog is open the row marks `data-surface`.
 */
import { forwardRef, useState } from 'react'
import { CodeXml, ExternalLink, Eraser, History, Search, SquareMousePointer } from 'lucide-react'
import type { PickTabView } from '../../../stores/useBrowserPickStore'
import type { BrowserTabState } from '../../../stores/useBrowserTabStore'
import type { WidthPresetId } from '../../../../../shared/browser/widthPresets'
import type { ZoomStep } from '../../../../../shared/browser/zoomSteps'
import { SELECT_MODE_NAME, disabledReason, toggleTooltip } from '../../../../../shared/selectMode/selectModeCopy'
import { ToolbarOverflow, type ToolbarEntry } from '../../ToolbarOverflow/ToolbarOverflow'
import { tooltipOnly, tooltipProps } from '../../Tooltip/tooltipProps'
import { formatShortcut } from '../../../utils/shortcutLabel'
import { browserShortcut } from './browserShortcuts'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { sentenceHost } from './erfanaPageCopy'
import { ClearDataMenu, CLEAR_DATA_NAME, clearDataItems } from './ClearDataMenu'
import { WidthPresetMenu, widthMenuItems } from './WidthPresetMenu'
import { PICK_SURFACE_REASON } from './widthPreset.logic'
import { ZoomControl } from './ZoomControl'
import type { StillSurface } from './useStillSurface'

/** Why Open last capture is disabled before the tab's first send (M16). */
export const NO_CAPTURE_REASON = 'Nothing sent from this browser tab yet'
/** Why Find, DevTools' page and the system browser wait. */
export const NO_PAGE_REASON = 'Load a page first'
/** The row's name, and the "…" menu's. */
export const PAGE_TOOLS_NAME = 'Page tools'

/** What the row's buttons do. */
export interface PickRowActions {
  readonly find: () => void
  readonly widthPreset: (preset: WidthPresetId) => void
  /** Open this tab's last capture (its context file) in an editor tab (#509). */
  readonly openLastCapture: (contextPath: string) => void
  readonly devTools: () => void
  /** Resolves when main answered. */
  readonly openInSystemBrowser: () => Promise<void>
  readonly clearData: () => void
  readonly forget: () => void
  readonly zoom: (step: ZoomStep) => void
}

/** Props for {@link PickRow}. */
export interface PickRowProps {
  /** The tab's pick state. */
  readonly pick: PickTabView
  /** A web page is shown: Select mode, Find, zoom and the system browser act on it. */
  readonly live: boolean
  readonly onToggle: () => void
  /** The tab's state (width, zoom, DevTools, origin), or `null` while it opens. */
  readonly state: BrowserTabState | null
  readonly actions: PickRowActions
  /** The context file of this tab's last send, or `null` before any. */
  readonly lastCapture?: string | null
  /** The Select menu or the prompt dialog is open over the page. */
  readonly surface?: 'none' | 'menu' | 'dialog'
  /** Open the dropdowns over the page's still image. */
  readonly widthStill?: StillSurface
  readonly clearStill?: StillSurface
}

const ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const

/** A tooltip with its reason line when the control cannot act. */
const withReason = (text: string, reason: string | null): string => (reason === null ? text : `${text}\n${reason}`)

/**
 * Renders the row.
 *
 * @param props - {@link PickRowProps}
 * @param ref - The row element
 * @returns The row
 */
export const PickRow = forwardRef<HTMLDivElement, PickRowProps>(function PickRow(props, ref) {
  const { pick, live, state, actions, surface = 'none' } = props
  const [opening, setOpening] = useState(false)
  const lastCapture = props.lastCapture ?? null
  const widthLocked = surface !== 'none'
  const toggle = browserShortcut('pick')
  const toggleTip = live ? toggleTooltip(toggle.label) : disabledReason('emptyTab')
  const find = formatShortcut('F', { mod: true })
  const devToolsName = state?.devToolsOpen === true ? 'Show DevTools' : 'DevTools'
  const hasPage = live && state?.committedUrl !== null && state?.committedUrl !== undefined
  const preset = state?.widthPreset ?? 'full'
  const presetCtx = { reloading: state?.presetReloading === true, dormant: state !== null && state.erfanaPage !== null }

  const openExternal = (): void => {
    if (opening || !hasPage) return
    setOpening(true)
    void actions.openInSystemBrowser().finally(() => setOpening(false))
  }

  const entries: ToolbarEntry[] = [
    {
      id: 'select',
      icon: <SquareMousePointer {...ICON} />,
      iconName: 'square-mouse-pointer',
      label: SELECT_MODE_NAME,
      title: toggleTip,
      pressed: pick.on,
      onSelect: props.onToggle,
      ...(live ? {} : { disabled: true, reason: toggleTip }),
      content: (
        <button
          type="button"
          className="erf-brw-pickbtn"
          aria-label={SELECT_MODE_NAME}
          aria-pressed={pick.on}
          aria-disabled={live ? undefined : true}
          aria-keyshortcuts={toggle.aria}
          // Live, the name and the shortcut say the tooltip's words (QG-8 UX-06); disabled, the reason is read.
          {...(live ? tooltipOnly(toggleTip) : tooltipProps(toggleTip))}
          onClick={props.onToggle}
        >
          <SquareMousePointer {...ICON} />
        </button>
      )
    },
    {
      id: 'find',
      separatorBefore: true,
      icon: <Search {...ICON} />,
      iconName: 'search',
      label: 'Find in page',
      title: withReason(`Find in page (${find})`, live ? null : NO_PAGE_REASON),
      shortcut: find,
      onSelect: actions.find,
      ...(live ? {} : { disabled: true, disabledFocusable: true, reason: NO_PAGE_REASON })
    },
    {
      id: 'width',
      icon: null,
      label: 'Page width',
      title: 'Page width',
      onSelect: () => undefined,
      content: (
        <WidthPresetMenu
          preset={preset}
          fitScale={state?.fitScale}
          deviceNote={state?.deviceNote}
          reloading={presetCtx.reloading}
          dormant={presetCtx.dormant}
          onChoose={actions.widthPreset}
          still={props.widthStill}
          disabled={widthLocked}
        />
      ),
      menuItems: widthMenuItems(preset, actions.widthPreset, presetCtx).map(item =>
        widthLocked && item.separator !== true ? { ...item, disabled: true, reason: PICK_SURFACE_REASON } : item
      )
    },
    {
      id: 'capture',
      separatorBefore: true,
      icon: <History {...ICON} />,
      iconName: 'history',
      label: 'Open last capture',
      title: withReason('Open last capture', lastCapture === null ? NO_CAPTURE_REASON : null),
      onSelect: () => {
        if (lastCapture !== null) actions.openLastCapture(lastCapture)
      },
      ...(lastCapture === null ? { disabled: true, disabledFocusable: true, reason: NO_CAPTURE_REASON } : {})
    },
    {
      id: 'devTools',
      icon: <CodeXml {...ICON} />,
      iconName: 'code-xml',
      label: devToolsName,
      title: `${devToolsName} (F12)`,
      shortcut: 'F12',
      onSelect: actions.devTools
    },
    {
      id: 'system',
      icon: <ExternalLink {...ICON} />,
      iconName: 'external-link',
      label: 'Open in system browser',
      title: hasPage ? `Open ${sentenceHost(state?.origin ?? null)} in your system browser` : withReason('Open in system browser', NO_PAGE_REASON),
      onSelect: openExternal,
      busy: opening,
      busyLabel: 'Opening…',
      ...(hasPage ? {} : { disabled: true, disabledFocusable: true, reason: NO_PAGE_REASON })
    },
    {
      id: 'clear',
      separatorBefore: true,
      icon: <Eraser {...ICON} />,
      iconName: 'eraser',
      label: CLEAR_DATA_NAME,
      title: CLEAR_DATA_NAME,
      onSelect: () => undefined,
      content: <ClearDataMenu clearData={actions.clearData} forget={actions.forget} still={props.clearStill} />,
      menuItems: clearDataItems(actions)
    },
    { kind: 'spacer', id: 'gap' },
    {
      kind: 'pinned',
      id: 'zoom',
      // deviates: docs/design-system/system/patterns/toolbar-overflow/index.html – rule 4 pins zoom: it sits alone
      // at the row's end at every width (owner, 2026-12-13), so the actions give way instead.
      content: <ZoomControl percent={state?.zoomPercent ?? 100} live={live} onZoom={actions.zoom} />
    }
  ]

  return (
    <div
      ref={ref}
      className="erf-brw-pick"
      role="group"
      aria-label={PAGE_TOOLS_NAME}
      data-brw-zone="pick"
      data-picking={pick.on ? 'true' : undefined}
      data-surface={surface === 'none' ? undefined : surface}
      data-testid={BROWSER_TEST_IDS.PICK_ROW}
    >
      {/* deviates: docs/design-system/system/patterns/toolbar-overflow/index.html – rule 2: "…" follows the
          last action, before the zoom that stays apart at the row's end (#530 frame #browser-narrow). */}
      <ToolbarOverflow
        className="erf-brw-pick__bar"
        actions={entries}
        buttonClassName="erf-brw-tool"
        menuLabel={PAGE_TOOLS_NAME}
        appTooltip
        appTooltipHost="parent"
        moreAfterActions
      />
    </div>
  )
})
