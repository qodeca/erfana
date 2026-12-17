// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The app tooltip's bubble (#530, plan slice 2 step 5): one
 * `.erf-tooltip.erf-tooltip--floating` in `#portal-root`, at the fixed
 * coordinates `useAppTooltip` computes (Tooltip card, adopted `tooltip.css`).
 *
 * Two ways to use it:
 * - `<AppTooltip scope={rowRef} />` – runs the hook and draws the bubble;
 *   enough for a toolbar that needs nothing else.
 * - `const tooltip = useAppTooltip({ scope })` + `<AppTooltipBubble tooltip={tooltip} />`
 *   – for a surface that must call `tooltip.dismissHover()` itself (an Esc a
 *   native page took).
 *
 * While it is being measured the bubble is laid out but hidden (`visibility:
 * hidden` until `data-open`) and `aria-hidden`, so a screen reader never hears
 * a bubble that may not show. The trigger's own `aria-description` carries the
 * words either way.
 *
 * A line's shortcut – "Find in page (⌘F)" – is drawn as a `<kbd>` chip after
 * the words, with no brackets ("Find in page ⌘F", `tooltipShortcut.ts`).
 */
import { Fragment } from 'react'
import { createPortal } from 'react-dom'
import { useAppTooltip, type AppTooltipState, type UseAppTooltipOptions } from './useAppTooltip'
import { SHORTCUT_OR, splitShortcut } from './tooltipShortcut'
import './tooltip.css'

/** Test id of the app tooltip's bubble. */
export const APP_TOOLTIP_TEST_ID = 'app-tooltip'

/**
 * Draws the bubble a {@link useAppTooltip} state describes.
 *
 * @param props - The hook's state
 * @returns The bubble in `#portal-root`, or nothing
 */
export function AppTooltipBubble({ tooltip }: { readonly tooltip: AppTooltipState }): JSX.Element | null {
  const { view, bubbleRef, onBubblePointerLeave } = tooltip
  const portalRoot = typeof document === 'undefined' ? null : document.getElementById('portal-root')
  if (view === null || portalRoot === null) return null
  const { placement } = view
  const className = `erf-tooltip erf-tooltip--floating${placement?.side === 'below' ? ' erf-tooltip--below' : ''}`
  return createPortal(
    <span
      ref={bubbleRef}
      role="tooltip"
      className={className}
      style={placement === null ? undefined : { left: placement.left, top: placement.top }}
      data-open={placement === null ? undefined : ''}
      aria-hidden={placement === null ? true : undefined}
      data-testid={APP_TOOLTIP_TEST_ID}
      onPointerLeave={onBubblePointerLeave}
    >
      {view.lines.map((line, index) => {
        const { text, shortcuts } = splitShortcut(line)
        return (
          <span key={index} className="erf-tooltip__line">
            {text}
            {shortcuts.map((shortcut, at) => (
              // By position: one line may name the same shortcut twice (keyed by text, a duplicate would collide).
              <Fragment key={at}>
                {at === 0 ? ' ' : SHORTCUT_OR}
                <kbd>{shortcut}</kbd>
              </Fragment>
            ))}
          </span>
        )
      })}
    </span>,
    portalRoot
  )
}

/**
 * Runs the app tooltip for every `[data-tip]` control inside `scope` and draws it.
 *
 * @param props - {@link UseAppTooltipOptions}
 * @returns The bubble, or nothing
 *
 * @example
 * ```tsx
 * const row = useRef<HTMLDivElement>(null)
 * <div ref={row} role="toolbar">
 *   <button aria-label="Restart terminal" {...tooltipOnly('Restart terminal')} />
 * </div>
 * <AppTooltip scope={row} />
 * ```
 */
export function AppTooltip(props: UseAppTooltipOptions): JSX.Element | null {
  const tooltip = useAppTooltip(props)
  return <AppTooltipBubble tooltip={tooltip} />
}
