// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Zoom − % + alone at the right end of the browser's second row (#530 slice
 * 10; design § Row 2, frame #row2-zoom): "−" and "+" step the page's zoom
 * (`src/shared/browser/zoomSteps.ts`), and the percent is a button that resets
 * it to 100% – the zoom value the status bar used to show lives here now.
 *
 * Every button that cannot act uses `aria-disabled`, not `disabled`, so it
 * keeps keyboard focus and its tooltip says why (Toolbar rule "Disabled with a
 * reason"): "−" and "+" at the smallest and largest zoom, the percent at 100%
 * ("Already at 100%"), all three without a page. The trio keeps the row's gap
 * between its buttons (A19, `PickRow.css`).
 */
import { Minus, Plus } from 'lucide-react'
import type { ZoomStep } from '../../../../../shared/browser/zoomSteps'
import { formatShortcut } from '../../../utils/shortcutLabel'
import { tooltipProps } from '../../Tooltip/tooltipProps'
import { browserShortcut } from './browserShortcuts'
import { canZoom } from './browserMenus.logic'

/** Why a zoom button does nothing. */
export const ZOOM_REASONS = Object.freeze({
  noPage: 'Load a page first',
  largest: 'Already at the largest zoom',
  smallest: 'Already at the smallest zoom',
  atDefault: 'Already at 100%'
})

/** Props for {@link ZoomControl}. */
export interface ZoomControlProps {
  /** The page's zoom in percent (`state.zoomPercent`). */
  readonly percent: number
  /** A web page is shown: zoom acts on it. */
  readonly live: boolean
  readonly onZoom: (step: ZoomStep) => void
}

const ICON = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const

/** The reason a step cannot run now, or `null` when it can. */
export function zoomBlocked(percent: number, live: boolean, step: ZoomStep): string | null {
  if (!live) return ZOOM_REASONS.noPage
  if (step === 'reset') return percent === 100 ? ZOOM_REASONS.atDefault : null
  if (canZoom(percent, step)) return null
  return step === 'in' ? ZOOM_REASONS.largest : ZOOM_REASONS.smallest
}

/**
 * The zoom trio.
 *
 * @param props - {@link ZoomControlProps}
 * @returns A group of three buttons
 */
export function ZoomControl({ percent, live, onZoom }: ZoomControlProps): JSX.Element {
  const reset = browserShortcut('zoomReset')
  const button = (step: ZoomStep, tooltip: string): { 'aria-disabled'?: true; onClick: () => void; 'data-tip': string } => {
    const blocked = zoomBlocked(percent, live, step)
    const text = blocked === null ? tooltip : `${tooltip}\n${blocked}`
    return {
      ...tooltipProps(text),
      ...(blocked === null ? {} : { 'aria-disabled': true }),
      onClick: () => {
        if (blocked === null) onZoom(step)
      }
    }
  }
  return (
    <span className="erf-brw-zoom" role="group" aria-label="Zoom">
      <button type="button" className="erf-brw-tool" aria-label="Zoom out" {...button('out', `Zoom out (${formatShortcut('-', { mod: true })})`)}>
        <Minus {...ICON} />
      </button>
      <button
        type="button"
        className="erf-brw-zoom__pct"
        aria-label={`${percent}% zoom, reset to 100%`}
        aria-keyshortcuts={reset.aria}
        {...button('reset', `Reset zoom to 100% (${reset.label})`)}
      >
        {percent}%
      </button>
      <button type="button" className="erf-brw-tool" aria-label="Zoom in" {...button('in', `Zoom in (${formatShortcut('+', { mod: true })})`)}>
        <Plus {...ICON} />
      </button>
    </span>
  )
}
