// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's violet label in the browser tab (#530 "The violet label",
 * #browser-on, #browser-note, #browser-away, #browser-menu; plan slice 9
 * step 2). One label, top centre over the page area, in the UI font, only
 * while Select mode is on – never on the element, never two at once, none
 * while a dialog is open. Display only: no control.
 *
 * The page is a native view that paints over Erfana's DOM, so the label is
 * drawn as a row directly above the page area: the permanent fallback of the
 * label drawn over the page (plan T1; M5 – accepted debt: the row takes one
 * row from the page while Select mode is on). It holds the words the bottom
 * status bar used to: the outlined element, the key that gets out, and the
 * notes (4 s each), all from `browserLabelForms`, fitted to the room measured
 * with `useSelectLabelFit` – whole items leave, never a cut word.
 *
 * Over the page (#530 plan slice 12 step 10, design D14): where the window's
 * menu layer can place a label over a page (`menuLayerStatus.label`), the
 * words go to main (`browser-tab:selectLabel`), which draws them in a
 * mouse-transparent child window top centre over the live page. The row is
 * then kept only to fit the words – laid out at the page area's width with
 * no height and hidden – so the page does not lose a row and does not move.
 *
 * The hover label is read here from the store, so a hover crossing the page
 * re-renders the row alone; the note's timer lives here too, and so does
 * "Page paused" (QG-9 D-c): shown as a note for 4 s when the page freezes
 * under a held capture, once per Select session, gone at once when the page
 * runs again.
 */
import { useEffect, useMemo, useState } from 'react'
import { browserTabGateway } from '../../../services/browserTabGateway'
import { ensureMenuLayerStatus, useMenuLayerStatus } from '../../../services/menuLayer/menuLayerStatus'
import { useBrowserPickStore, type PickTabView } from '../../../stores/useBrowserPickStore'
import { useSelectLabelFit } from '../../../hooks/useSelectLabelFit'
import { BROWSER_TEST_IDS } from './browserTestIds'
import { browserLabelForms, noteDuration, PAUSED_NOTE_MS, type PickPlace } from './pickRow.logic'
import { useCoveredByOverlay } from './useCoveredByOverlay'
import './SelectLabelRow.css'

/** Props for {@link SelectLabelRow}. */
export interface SelectLabelRowProps {
  readonly tabId: string | null
  /** The tab's pick state, without the hover label – the row reads that itself. */
  readonly pick: PickTabView
  /** Where keyboard focus is; the toolbar reads as outside the page (QG M6). */
  readonly place: PickPlace
}

/**
 * Whether "Page paused" holds the label now: from the page freezing, for
 * {@link PAUSED_NOTE_MS}, once per Select session; never while the page runs.
 *
 * @param on - Select mode is on
 * @param frozen - The page is frozen under the held capture
 * @returns `true` while the note shows
 */
function usePausedNote(on: boolean, frozen: boolean): boolean {
  const [seen, setSeen] = useState({ on, frozen })
  /** Shown already in this Select session. */
  const [shownThisSession, setShownThisSession] = useState(false)
  const [showing, setShowing] = useState(false)
  // Adjusted during render: a session starts when the mode turns on; a freeze shows it once.
  if (seen.on !== on || seen.frozen !== frozen) {
    setSeen({ on, frozen })
    const newSession = on && !seen.on
    const show = frozen && !seen.frozen && (newSession || !shownThisSession)
    if (newSession) setShownThisSession(show)
    if (show) setShownThisSession(true)
    setShowing(show || (showing && frozen))
  }
  useEffect(() => {
    if (!showing) return
    const timer = setTimeout(() => setShowing(false), PAUSED_NOTE_MS)
    return () => clearTimeout(timer)
  }, [showing])
  return showing && frozen
}

/**
 * Renders the violet label's row while Select mode is on, or nothing.
 *
 * @param props - {@link SelectLabelRowProps}
 * @returns The row, or `null`
 */
export function SelectLabelRow({ tabId, pick, place }: SelectLabelRowProps): JSX.Element | null {
  const [label, setLabel] = useState<HTMLDivElement | null>(null)
  const overPage = useMenuLayerStatus(s => s.label)
  useEffect(() => ensureMenuLayerStatus(), [])
  const hover = useBrowserPickStore(s => (tabId === null ? null : (s.byTab.get(tabId)?.label ?? null)))

  // A note shows for its time, then goes (a newer note restarts it).
  useEffect(() => {
    if (pick.note === null || tabId === null) return
    const seq = pick.noteSeq
    const timer = setTimeout(() => useBrowserPickStore.getState().clearNote(tabId, seq), noteDuration(pick.note))
    return () => clearTimeout(timer)
  }, [pick.note, pick.noteSeq, tabId])

  const paused = usePausedNote(pick.on, pick.frozen)
  const forms = useMemo(
    () => browserLabelForms({ on: pick.on, held: pick.capture !== null, place, note: pick.note, capturing: pick.capturing, paused, hover }),
    [pick.on, pick.capture, place, pick.note, pick.capturing, paused, hover]
  )
  const text = useSelectLabelFit(forms, label)
  const shown = pick.on || pick.capture !== null

  // Over the page: main draws the words; `null` takes the label away (mode off, a dialog, the panel going, or a menu
  // open in the label's place – the label's window lies above every menu, so it would hide the menu's items).
  const covered = useCoveredByOverlay(label)
  const sent = overPage && shown && tabId !== null && !covered ? text : null
  useEffect(() => {
    if (!overPage || tabId === null) return
    browserTabGateway.selectLabel(tabId, sent)
  }, [overPage, tabId, sent])
  useEffect(() => {
    if (!overPage || tabId === null) return
    return () => browserTabGateway.selectLabel(tabId, null)
  }, [overPage, tabId])

  // The row stays while Select mode is on, its label hidden where there is none (a dialog), so the page under it
  // does not move each time the place changes.
  if (!shown) return null
  return (
    <div
      className={overPage ? 'erf-brw-select-label-row erf-brw-select-label-row--over' : 'erf-brw-select-label-row'}
      data-testid={BROWSER_TEST_IDS.SELECT_LABEL_ROW}
      data-over-page={overPage || undefined}
      aria-hidden={overPage || undefined}
    >
      {text === null ? (
        <div ref={setLabel} className="erf-brw-select-label erf-brw-select-label--none" aria-hidden="true">
          {'\u00a0'}
        </div>
      ) : (
        <div ref={setLabel} className="erf-brw-select-label" data-testid={BROWSER_TEST_IDS.SELECT_LABEL}>
          {text}
        </div>
      )}
    </div>
  )
}
