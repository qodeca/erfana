// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tab's status bar (#508; spec 025, 025-FR-011, 025-FR-012,
 * 025-FR-054, 025-FR-065; design docs/designs/select-mode/README.md § Browser
 * status bar; proposed Status bar card, `.erf-status-bar`). Always present at
 * `--header-height` under the page area – empty at full height when there is
 * nothing to show – so the page never jumps (ADR 0011 zones: toolbar → page
 * area → status bar). It takes the text the toolbar used to carry:
 *
 * the Select mode label for where focus is (`browserSelectLabel`, plan D20), a
 * note or error (2 s or 4 s, as before), the hover label, "Capturing…" or
 * "Page paused", held site requests, the width preset, the scale, "Width
 * only", and two buttons: **zoom** (resets zoom) and **pop-up blocked** (moves
 * focus to the pop-up row).
 *
 * - **Fit is measured** (`useStatusFit`): the bar watches its own size and
 *   takes the design's steps (`statusBar.logic.ts`) one at a time while the
 *   items overflow, undoing them when the level below fits with `--space-4`
 *   to spare. Items never shrink or cut: each is `white-space: nowrap` and
 *   leaves whole.
 * - **Buttons** sit in one `role="toolbar"` cluster named "Browser status"
 *   with a roving tabindex: one Tab stop while it holds a button, none when it
 *   holds none. F6 reaches it after the page (`data-brw-zone="status"`). A
 *   focused button that goes – its value back to normal, or dropped for room –
 *   sends focus to the address field.
 * - **Pop-up blocked, icon only** (step 7) keeps its name and gets the app
 *   tooltip with the same words, drawn in the bar end-aligned before it.
 * - **No live region**: the bar changes with every pointer move; what must be
 *   heard goes through the tab's one polite region (`PickAnnouncer`, plan D15).
 *
 * The hover label is read here from the store, so a hover crossing the page
 * re-renders the bar alone.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SquareArrowOutUpRight } from 'lucide-react'
import { useBrowserPickStore, type PickTabView } from '../../../stores/useBrowserPickStore'
import type { BrowserTabState } from '../../../stores/useBrowserTabStore'
import { browserSelectLabel, selectModeShortLabel } from '../../../../../shared/selectMode/selectModeCopy'
import { fitPercent } from './browserMenus.logic'
import { browserShortcut } from './browserShortcuts'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { heldRequestsText, NOTE_SHORT_TEXT, NOTE_TEXT, noteDuration, selectPlaceOf, type PickPlace } from './pickRow.logic'
import { layoutAt, nextFitLevel, fitSteps, statusItems, type ShownItem, type StatusInput } from './statusBar.logic'
import { ToolbarTooltipBubble, tooltipOnly, useToolbarTooltip } from './ToolbarTooltip'
import { useRovingToolbar } from './useRovingToolbar'
import { presetText } from './WidthPresetMenu'
import './BrowserStatusBar.css'

/** Props for {@link BrowserStatusBar}. */
export interface BrowserStatusBarProps {
  readonly tabId: string | null
  /** The tab's pick state, without the hover label – the bar reads that itself. */
  readonly pick: PickTabView
  /** Where keyboard focus is, for the Select label. */
  readonly place: PickPlace
  /** Site requests held while the menu or dialog is open (S-28); 0 when none. */
  readonly heldRequests: number
  readonly state: BrowserTabState | null
  /** The tab's pop-up row is in the strip. */
  readonly popupBlocked: boolean
  /** Where focus goes when a focused button leaves the bar. */
  readonly addressRef: React.RefObject<HTMLInputElement>
  readonly onResetZoom: () => void
  readonly onShowPopupRow: () => void
}

/** The pop-up button's name in both forms; the full form's visible words start it (speech input). */
export const POPUP_NAME = 'Pop-up blocked – go to the pop-up row'

const ICON = { size: 14, strokeWidth: 2, 'aria-hidden': true } as const

/** Room an undo must leave, in px: the `--space-4` token, read once from the bar. */
function spareRoom(bar: HTMLElement): number {
  const token = parseFloat(getComputedStyle(bar).getPropertyValue('--space-4'))
  return Number.isFinite(token) && token > 0 ? token : 0
}

/**
 * The fit level of the bar behind `barRef`: measured after each draw, one
 * step at a time, before the browser paints (so a step never flickers). A
 * change of items starts again from the full forms.
 *
 * @param barRef - The bar
 * @param key - Changes whenever the items' words change
 * @param max - The number of steps
 * @returns The level to draw
 */
function useStatusFit(barRef: React.RefObject<HTMLElement>, key: string, max: number): number {
  const [level, setLevel] = useState(0)
  const [seenKey, setSeenKey] = useState(key)
  const [roomTick, setRoomTick] = useState(0)
  /** The content width measured at each level drawn since the items last changed. */
  const widths = useRef<number[]>([])
  // New words: start again from the full forms (state adjusted during render, React's pattern).
  if (seenKey !== key) {
    setSeenKey(key)
    setLevel(0)
  }

  useLayoutEffect(() => {
    if (seenKey !== key) return
    const bar = barRef.current
    if (bar === null) return
    if (level === 0) widths.current = []
    const content = bar.scrollWidth
    widths.current[level] = content
    const next = nextFitLevel({ level, max, content, room: bar.clientWidth, below: widths.current[level - 1], spare: spareRoom(bar) })
    // The step is measured from the bar's laid-out widths in this layout effect, before paint.
    if (next !== level) setLevel(next)
  }, [barRef, key, seenKey, level, max, roomTick])

  useEffect(() => {
    const bar = barRef.current
    if (bar === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setRoomTick(tick => tick + 1))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [barRef])

  return Math.min(level, max)
}

/** Hands focus to the address field when the button behind the returned ref goes while focused. */
function useFocusHandoff(shown: boolean, addressRef: React.RefObject<HTMLInputElement>): React.RefCallback<HTMLButtonElement> {
  const [node, setNode] = useState<HTMLButtonElement | null>(null)
  const hadFocus = useRef(false)
  useLayoutEffect(() => {
    if (shown || !hadFocus.current) return
    hadFocus.current = false
    addressRef.current?.focus()
  }, [shown, addressRef])
  useLayoutEffect(() => {
    if (node === null) return
    const onFocus = (): void => {
      hadFocus.current = true
    }
    const onBlur = (event: FocusEvent): void => {
      // A blur because the button left the DOM keeps the flag for the handoff above.
      if (event.relatedTarget !== null) hadFocus.current = false
    }
    node.addEventListener('focus', onFocus)
    node.addEventListener('blur', onBlur)
    return () => {
      node.removeEventListener('focus', onFocus)
      node.removeEventListener('blur', onBlur)
    }
  }, [node])
  return setNode
}

/**
 * What the bar can show for this tab, worded.
 *
 * @param props - The bar's props
 * @param label - The hovered element's label
 * @returns {@link StatusInput}
 */
export function statusInput(props: Pick<BrowserStatusBarProps, 'pick' | 'place' | 'heldRequests' | 'state' | 'popupBlocked'>, label: string | null): StatusInput {
  const { pick, state } = props
  const selecting = pick.on || pick.capture !== null
  const place = selectPlaceOf(props.place)
  const zoom = state?.zoomPercent ?? 100
  return {
    select: selecting ? { text: browserSelectLabel(place), short: selectModeShortLabel(place) } : null,
    note: pick.note === null ? null : { text: NOTE_TEXT[pick.note], short: NOTE_SHORT_TEXT[pick.note] ?? NOTE_TEXT[pick.note] },
    hover: pick.on ? label : null,
    capture: pick.capturing ? 'capturing' : pick.capture !== null && pick.frozen ? 'paused' : null,
    held: heldRequestsText(props.heldRequests),
    preset: state === null || state.widthPreset === 'full' ? null : presetText(state.widthPreset),
    scale: fitPercent(state?.fitScale),
    widthOnly: state?.deviceNote === 'widthOnly',
    zoom: state !== null && state.erfanaPage === null && zoom !== 100 ? zoom : null,
    popupBlocked: props.popupBlocked
  }
}

/** The class of a text item; the Select label and a note read in primary text, the hover label in mono. */
function textClass(entry: ShownItem): string {
  const base = `erf-status-bar__value erf-brw-statusbar__item erf-brw-statusbar__item--${entry.id}`
  return entry.id === 'select' || entry.id === 'note' ? base : `${base} erf-status-bar__value--quiet`
}

/**
 * Renders the status bar.
 *
 * @param props - {@link BrowserStatusBarProps}
 * @returns The bar
 */
export function BrowserStatusBar(props: BrowserStatusBarProps): JSX.Element {
  const { tabId, pick, addressRef } = props
  const barRef = useRef<HTMLDivElement>(null)
  const [cluster, setCluster] = useState<HTMLElement | null>(null)
  // Read here, not in the panel: each hovered element re-renders the bar alone (performance review).
  const label = useBrowserPickStore(s => (tabId === null ? null : (s.byTab.get(tabId)?.label ?? null)))

  // A note shows for its time, then goes (a newer note restarts it).
  useEffect(() => {
    if (pick.note === null || tabId === null) return
    const seq = pick.noteSeq
    const timer = setTimeout(() => useBrowserPickStore.getState().clearNote(tabId, seq), noteDuration(pick.note))
    return () => clearTimeout(timer)
  }, [pick.note, pick.noteSeq, tabId])

  const items = useMemo(() => statusItems(statusInput(props, label)), [props, label])
  const key = items.map(entry => `${entry.id}:${entry.text}`).join('|')
  const level = useStatusFit(barRef, key, fitSteps(items).length)
  const shown = layoutAt(items, level)
  const text = shown.filter(entry => entry.kind === 'text')
  const lead = text.filter(entry => entry.id === 'select' || entry.id === 'note' || entry.id === 'hover')
  const values = text.filter(entry => !lead.includes(entry))
  const zoom = shown.find(entry => entry.id === 'zoom')
  const popup = shown.find(entry => entry.id === 'popup')

  const zoomRef = useFocusHandoff(zoom !== undefined, addressRef)
  const popupRef = useFocusHandoff(popup !== undefined, addressRef)
  useRovingToolbar(cluster)
  const tooltipRows = useMemo(() => [barRef], [])
  const tooltip = useToolbarTooltip({ rows: tooltipRows, band: barRef, scope: barRef, enabled: true, align: 'end' })
  const reset = browserShortcut('zoomReset')

  return (
    <div ref={barRef} className="erf-status-bar erf-brw-statusbar" data-fit-level={level} data-testid={BROWSER_TEST_IDS.STATUS_BAR}>
      <span className="erf-status-bar__lead">
        {lead.map(entry => (
          <span key={entry.id} className={textClass(entry)} data-status-item={entry.id}>
            {entry.text}
          </span>
        ))}
      </span>
      <span className="erf-status-bar__spacer" />
      <span className="erf-status-bar__values">
        {values.map(entry => (
          <span key={entry.id} className={textClass(entry)} data-status-item={entry.id}>
            {entry.text}
          </span>
        ))}
        {(zoom !== undefined || popup !== undefined) && (
          <span ref={setCluster} className="erf-brw-statusbar__cluster" role="toolbar" aria-label="Browser status" data-brw-zone="status">
            {zoom !== undefined && (
              <button
                ref={zoomRef}
                type="button"
                className="erf-brw-statusbar__button"
                data-status-item="zoom"
                aria-label={`${zoom.text} zoom, reset to 100%`}
                aria-keyshortcuts={reset.aria}
                // The name and the shortcut already say it: the bubble adds nothing to read (QG-8 UX-06).
                {...tooltipOnly(`Reset zoom to 100% (${reset.label})`)}
                onClick={props.onResetZoom}
              >
                {zoom.text}
              </button>
            )}
            {popup !== undefined && (
              <button
                ref={popupRef}
                type="button"
                className="erf-brw-statusbar__button erf-brw-statusbar__button--warning"
                data-status-item="popup"
                data-icon-only={popup.iconOnly ? 'true' : undefined}
                aria-label={POPUP_NAME}
                {...(popup.iconOnly ? tooltipOnly(POPUP_NAME) : {})}
                onClick={props.onShowPopupRow}
              >
                <SquareArrowOutUpRight {...ICON} />
                {!popup.iconOnly && <span>{popup.text}</span>}
              </button>
            )}
          </span>
        )}
      </span>
      <ToolbarTooltipBubble view={tooltip.view} />
    </div>
  )
}
