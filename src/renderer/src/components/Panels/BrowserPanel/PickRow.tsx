// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The pick row (spec 025, 025-FR-011, 025-FR-012, 025-FR-025; #507, #508;
 * design docs/designs/select-mode/ § Browser status bar; ADR 0011 decision 5:
 * always reserved). Icons only, under the navigation row: the **Select mode**
 * toggle, a spacer and the width preset (`WidthPresetMenu`). Every status
 * the row used to carry – the mode label, the hover label, "Capturing…",
 * "Page paused", held requests, notes – is in the status bar
 * (`BrowserStatusBar`, #508).
 *
 * - **Select mode** toggles the mode (`aria-pressed`, lucide
 *   `square-mouse-pointer`, plan D22); on an empty tab or an Erfana page it
 *   is `aria-disabled`, its press shows "Load a page to use Select mode", and
 *   its tooltip and description say the same. Its tooltip names the key
 *   (`toggleTooltip`).
 * - While the Select menu or the dialog is open the row marks
 *   `data-surface`; the width preset is `aria-disabled` meanwhile (#499).
 * - **Tooltips** of the whole toolbar draw inside this row's band
 *   (`ToolbarTooltip`).
 *
 * The row sits in the tab's one `role="toolbar"` with the navigation row
 * (roving tabindex, `useRovingToolbar`); `data-brw-zone="pick"` lets F6
 * land on the toggle when it closes an open menu.
 */
import { forwardRef } from 'react'
import { SquareMousePointer } from 'lucide-react'
import type { PickTabView } from '../../../stores/useBrowserPickStore'
import { SELECT_MODE_NAME, disabledReason, toggleTooltip } from '../../../../../shared/selectMode/selectModeCopy'
import { browserShortcut } from './browserShortcuts'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { tooltipOnly, tooltipProps } from './ToolbarTooltip'

/** Props for {@link PickRow}. */
export interface PickRowProps {
  /** The tab's pick state. */
  readonly pick: PickTabView
  /** A web page is shown: Select mode may start. */
  readonly live: boolean
  readonly onToggle: () => void
  /** The width preset menu button. */
  readonly widthPreset?: React.ReactNode
  /** The Select menu or the prompt dialog is open over the page. */
  readonly surface?: 'none' | 'menu' | 'dialog'
  /** The toolbar tooltip bubble, drawn in this row's band. */
  readonly tooltip?: React.ReactNode
}

/**
 * Renders the pick row.
 *
 * @param props - {@link PickRowProps}
 * @param ref - The row, the tooltip band
 * @returns The row
 */
export const PickRow = forwardRef<HTMLDivElement, PickRowProps>(function PickRow(props, ref) {
  const { pick, live } = props
  const shortcut = browserShortcut('pick')
  const tooltip = live ? toggleTooltip(shortcut.label) : disabledReason('emptyTab')
  return (
    <div
      ref={ref}
      className="erf-brw-pick"
      role="group"
      aria-label="Select mode and page width"
      data-brw-zone="pick"
      data-picking={pick.on ? 'true' : undefined}
      data-surface={props.surface === undefined || props.surface === 'none' ? undefined : props.surface}
      data-testid={BROWSER_TEST_IDS.PICK_ROW}
    >
      <button
        type="button"
        className="erf-brw-pickbtn"
        aria-label={SELECT_MODE_NAME}
        aria-pressed={pick.on}
        aria-disabled={live ? undefined : true}
        aria-keyshortcuts={shortcut.aria}
        // Live, the name and the shortcut say the tooltip's words (QG-8 UX-06); disabled, the reason is read.
        {...(live ? tooltipOnly(tooltip) : tooltipProps(tooltip))}
        onClick={props.onToggle}
      >
        <SquareMousePointer size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <span className="erf-brw-spacer" />
      {props.widthPreset}
      {props.tooltip}
    </div>
  )
})
