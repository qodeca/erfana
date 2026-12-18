// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The navigation row – row 1 of the browser tab (spec 025, 025-FR-002,
 * 025-FR-003, 025-FR-013; #530 slice 10, UAT 5): Back, Forward, Reload or
 * Stop, and the address bar – nothing else. Every action that used to sit
 * here or under More is on the second row (`PickRow`).
 *
 * - **Back and Forward are `aria-disabled`, never `disabled`,** with no
 *   history (#530 QG-9 D-d; § Disabled with a reason): they keep keyboard
 *   focus, so the toolbar's arrow keys reach them and focus never drops to the
 *   document when one disables itself; the tooltip – their description – says
 *   why ("Back – no earlier page"), and a press does nothing.
 * - **Reload becomes Stop** while a page loads; Stop has no key (R5-M5).
 * - **Narrow widths**: nothing folds – the address field takes the room, and
 *   the origin formatter's own steps (path, subdomain labels, then the domain
 *   cut from its start) and an ellipsis fit it (`useOriginFit`).
 * - Icons only; each button's description is the app tooltip (`data-tip`).
 * - The row sits in the tab's one `role="toolbar"` with the second row: one
 *   Tab stop, the arrow keys move between the controls (`useRovingToolbar`),
 *   and the address field keeps its own ← and →.
 */
import { forwardRef } from 'react'
import { ArrowLeft, ArrowRight, RotateCw, X } from 'lucide-react'
import type { BrowserTabState } from '../../../stores/useBrowserTabStore'
import { tooltipProps } from '../../Tooltip/tooltipProps'
import { AddressBar } from './AddressBar'
import { browserShortcut } from './browserShortcuts'
import type { StillSurface } from './useStillSurface'

/** Props for {@link NavigationRow}. */
export interface NavigationRowProps {
  readonly state: BrowserTabState | null
  readonly addressRef: React.RefObject<HTMLInputElement>
  readonly onBack: () => void
  readonly onForward: () => void
  readonly onReload: () => void
  readonly onStop: () => void
  readonly onSubmitAddress: (input: string, source?: 'address' | 'history') => Promise<boolean>
  readonly onAddressEscape: () => void
  readonly onAddressEdit: () => void
  readonly errorId: string | null
  /** The page's still image under the address suggestions. */
  readonly suggestStill?: StillSurface
}

const TOOL_ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const

/**
 * Renders the navigation row.
 *
 * @param props - {@link NavigationRowProps}
 * @param ref - The row element (the toolbar-focus zone F6 leaves)
 * @returns The row
 */
export const NavigationRow = forwardRef<HTMLDivElement, NavigationRowProps>(
  function NavigationRow(props, ref) {
    const { state, addressRef, errorId } = props
    const canGoBack = state?.canGoBack ?? false
    const canGoForward = state?.canGoForward ?? false
    const loading = state?.loading ?? false
    const back = browserShortcut('back')
    const forward = browserShortcut('forward')
    const reload = browserShortcut('reload')

    return (
      <div
        ref={ref}
        className="erf-brw-nav"
        role="group"
        aria-label="Navigation"
      >
        <button
          type="button"
          className="erf-brw-tool"
          aria-label="Back"
          aria-keyshortcuts={back.aria}
          {...tooltipProps(canGoBack ? `Back (${back.label})` : 'Back – no earlier page')}
          aria-disabled={canGoBack ? undefined : true}
          onClick={canGoBack ? props.onBack : undefined}
        >
          <ArrowLeft {...TOOL_ICON} />
        </button>
        <button
          type="button"
          className="erf-brw-tool"
          aria-label="Forward"
          aria-keyshortcuts={forward.aria}
          {...tooltipProps(canGoForward ? `Forward (${forward.label})` : 'Forward – no later page')}
          aria-disabled={canGoForward ? undefined : true}
          onClick={canGoForward ? props.onForward : undefined}
        >
          <ArrowRight {...TOOL_ICON} />
        </button>
        {loading ? (
          <button type="button" className="erf-brw-tool" aria-label="Stop loading" {...tooltipProps('Stop loading')} onClick={props.onStop}>
            <X {...TOOL_ICON} />
          </button>
        ) : (
          <button
            type="button"
            className="erf-brw-tool"
            aria-label="Reload"
            aria-keyshortcuts={reload.aria}
            {...tooltipProps(`Reload (${reload.label})`)}
            onClick={props.onReload}
          >
            <RotateCw {...TOOL_ICON} />
          </button>
        )}
        <AddressBar
          ref={addressRef}
          state={state}
          onSubmit={props.onSubmitAddress}
          onEscape={props.onAddressEscape}
          onEdit={props.onAddressEdit}
          errorId={errorId}
          suggestStill={props.suggestStill}
        />
      </div>
    )
  }
)
