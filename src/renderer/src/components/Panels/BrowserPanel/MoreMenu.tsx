// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * **More** on the navigation row (spec 025, 025-FR-023, 025-FR-008,
 * 025-FR-012, 025-FR-057; deck *More* and *More menu items*; owner decision
 * OD-22: always shown). A menu button over the shared {@link ContextMenu}
 * (Menu card, decided – its whole keyboard contract), opening under the
 * button. It opens over the page's still image (`still`, ADR 0011, commit
 * 19); while it is open the native page is hidden by the native-view guard
 * (the menu registers as an occluder).
 *
 * Items: the Page width group (Full width, Phone width, Phone landscape,
 * Tablet width, Tablet landscape, with no separator inside – More's own
 * separators mark its groups; the reason lines follow `presetChange` – kept
 * here at every width, so the choice stays reachable when the pick row's
 * width preset folds away; disabled with the pick row button's reason while a
 * pick menu or dialog is open, #499 – the keyboard reaches More then), Zoom in,
 * Zoom out and Zoom: {n}% – reset, Find in page…, Open in system browser,
 * Open last capture (the context file of this tab's last send; disabled with
 * its reason drawn until there is one – #509, plan D24, M16), DevTools, then
 * Clear browsing data… and Forget this project's browser data…. While the navigation row has folded tools into More (design
 * § States › Tiers, steps 4 and 7), they lead the menu (`navItems`).
 */
import { useState } from 'react'
import { Ellipsis } from 'lucide-react'
import type { WidthPresetId } from '../../../../../shared/browser/widthPresets'
import type { ZoomStep } from '../../../../../shared/browser/zoomSteps'
import { ContextMenu, type ContextMenuItem } from '../../ContextMenu/ContextMenu'
import { formatShortcut } from '../../../utils/shortcutLabel'
import { canZoom, widthPresetItems } from './browserMenus.logic'
import { PICK_SURFACE_REASON } from './WidthPresetMenu'
import type { StillSurface } from './useStillSurface'
import { tooltipProps } from './ToolbarTooltip'
import { WidthPresetIcon } from './WidthPresetIcon'

/** What More's items do. */
export interface MoreMenuActions {
  readonly zoom: (step: ZoomStep) => void
  readonly widthPreset: (preset: WidthPresetId) => void
  readonly find: () => void
  readonly openInSystemBrowser: () => void
  readonly devTools: () => void
  /** Open this tab's last capture (its context file) in an editor tab (#509, plan D24). */
  readonly openLastCapture: (contextPath: string) => void
  readonly clearData: () => void
  readonly forget: () => void
}

/** The tab facts More's items depend on. */
export interface MoreMenuFacts {
  readonly zoomPercent: number
  readonly widthPreset: WidthPresetId
  /** A web page is shown (zoom, find, system browser and DevTools act on it). */
  readonly live: boolean
  readonly devToolsOpen: boolean
  /** A pick menu or dialog is open (#499): the Page width choices do nothing, as the pick row's button. */
  readonly widthLocked?: boolean
  /** `state.presetReloading`: a preset reload is in flight (the reason lines say a choice joins it). */
  readonly presetReloading?: boolean
  /** `state.erfanaPage !== null`: one of Erfana's own pages shows (a choice applies to the next page). */
  readonly dormant?: boolean
  /** The context file of this tab's last send, or `null` before any (Open last capture). */
  readonly lastCapture?: string | null
}

/** Why Open last capture is disabled before the tab's first send (the Menu card's described item, M16). */
export const NO_CAPTURE_REASON = 'Nothing sent from this browser tab yet'

const SEPARATOR: ContextMenuItem = { label: '', action: () => undefined, separator: true }

/**
 * More's items, in deck order.
 *
 * @param facts - {@link MoreMenuFacts}
 * @param actions - {@link MoreMenuActions}
 * @returns The menu entries
 */
export function moreMenuItems(facts: MoreMenuFacts, actions: MoreMenuActions): ContextMenuItem[] {
  const noPage = 'Load a page first'
  const ctx = { reloading: facts.presetReloading === true, dormant: facts.dormant === true }
  const widths: ContextMenuItem[] = widthPresetItems(facts.widthPreset, ctx).map(preset => ({
    label: preset.label,
    // The preset's icon, as on the pick row's button; the lime check at the end marks the current one.
    icon: <WidthPresetIcon preset={preset.id} />,
    checked: preset.id === facts.widthPreset,
    checkKind: 'radio',
    radioMark: 'check',
    action: () => actions.widthPreset(preset.id),
    ...(facts.widthLocked === true ? { disabled: true, reason: PICK_SURFACE_REASON } : preset.reason === undefined ? {} : { reason: preset.reason })
  }))
  const zoomTo = (step: 'in' | 'out'): Partial<ContextMenuItem> =>
    !facts.live ? { disabled: true, reason: noPage } : canZoom(facts.zoomPercent, step) ? {} : { disabled: true, reason: step === 'in' ? 'Already at the largest zoom' : 'Already at the smallest zoom' }
  return [
    ...widths,
    SEPARATOR,
    { label: 'Zoom in', shortcut: formatShortcut('+', { mod: true }), action: () => actions.zoom('in'), ...zoomTo('in') },
    { label: 'Zoom out', shortcut: formatShortcut('-', { mod: true }), action: () => actions.zoom('out'), ...zoomTo('out') },
    {
      label: `Zoom: ${facts.zoomPercent}% – reset`,
      shortcut: formatShortcut('0', { mod: true }),
      action: () => actions.zoom('reset'),
      ...(facts.zoomPercent === 100 ? { disabled: true, reason: 'Already at 100%' } : {})
    },
    { label: 'Find in page…', shortcut: formatShortcut('F', { mod: true }), action: actions.find, ...(facts.live ? {} : { disabled: true, reason: noPage }) },
    SEPARATOR,
    { label: 'Open in system browser', action: actions.openInSystemBrowser, ...(facts.live ? {} : { disabled: true, reason: noPage }) },
    lastCaptureItem(facts.lastCapture ?? null, actions),
    { label: facts.devToolsOpen ? 'Show DevTools' : 'DevTools', shortcut: 'F12', action: actions.devTools },
    SEPARATOR,
    { label: 'Clear browsing data…', action: actions.clearData },
    { label: "Forget this project's browser data…", action: actions.forget, danger: true }
  ]
}

/** Open last capture: the last send's context file, or disabled with its reason drawn (M16). */
function lastCaptureItem(lastCapture: string | null, actions: MoreMenuActions): ContextMenuItem {
  if (lastCapture === null) return { label: 'Open last capture', action: () => undefined, disabled: true, reason: NO_CAPTURE_REASON }
  return { label: 'Open last capture', action: () => actions.openLastCapture(lastCapture) }
}

/** Props for {@link MoreMenu}. */
export interface MoreMenuProps extends MoreMenuFacts {
  readonly actions: MoreMenuActions
  /** The button (the row's last control, for Shift+F6). */
  readonly buttonRef: React.RefObject<HTMLButtonElement>
  /** Opens the menu over the page's still image; without it the menu opens at once. */
  readonly still?: StillSurface
  /** The navigation tools folded off the row, listed first (`foldedNavItems`). */
  readonly navItems?: readonly ContextMenuItem[]
}

/**
 * The More button and its menu.
 *
 * @param props - {@link MoreMenuProps}
 * @returns The button, and the menu while open
 */
export function MoreMenu({ actions, buttonRef, still, navItems = [], ...facts }: MoreMenuProps): JSX.Element {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const show = (): void => {
    const rect = buttonRef.current?.getBoundingClientRect()
    // ContextMenu opens 8px right of and below its anchor; anchor it on the button's bottom-left.
    setAt(rect === undefined ? { x: 0, y: 0 } : { x: rect.left - 8, y: rect.bottom - 8 })
  }
  const open = (): void => (still === undefined ? show() : still.open(show))
  const close = (): void => {
    setAt(null)
    still?.close()
  }
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="erf-brw-tool erf-brw-tool--more"
        aria-label="More"
        {...tooltipProps('More actions')}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={() => (at === null ? open() : close())}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' && at === null) {
            event.preventDefault()
            open()
          }
        }}
      >
        <Ellipsis size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      {at !== null && (
        <ContextMenu x={at.x} y={at.y} items={navItems.length === 0 ? moreMenuItems(facts, actions) : [...navItems, SEPARATOR, ...moreMenuItems(facts, actions)]} ariaLabel="More" onClose={close} />
      )}
    </>
  )
}
