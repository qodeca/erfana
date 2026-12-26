// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where keyboard focus goes, once, when a browser tab opens (spec 025, 025-FR-001): the address bar of a new empty
 * tab, or the page of a tab a page opened. Without the second, "Allow once" on a blocked pop-up left focus nowhere –
 * its button goes with its bar – and Ctrl/Cmd+W closed no tab at all.
 */
import { useEffect, useRef } from 'react'
import { useLatestRef } from '../../../hooks/useLatestRef'
import type { TabFocusPlace } from './useTabFocusReturn'

/** Options for {@link useOpeningFocus}. */
export interface UseOpeningFocusOptions {
  /** Where the opened tab wants focus, or `null` for nowhere. Read once, when the panel mounts. */
  readonly place: TabFocusPlace | null
  /** The editor tab is on screen. */
  readonly visible: boolean
  /** Main's tab is there: a page can be asked to take focus. */
  readonly hasTab: boolean
  readonly focusAddress: () => void
  readonly focusPage: () => void
}

/**
 * Puts focus where the opened tab wants it, on the frame after it is drawn – after dockview's own group focus.
 *
 * @param options - {@link UseOpeningFocusOptions}
 */
export function useOpeningFocus(options: UseOpeningFocusOptions): void {
  const { place, visible, hasTab } = options
  const latest = useLatestRef(options)
  const wantedRef = useRef(place)
  const ready = visible && (place !== 'page' || hasTab)
  useEffect(() => {
    if (wantedRef.current === null || !ready) return
    // Spent only once focus moved: a frame cancelled first (the tab hid, or a StrictMode re-run) is asked for again
    const frame = requestAnimationFrame(() => {
      const wanted = wantedRef.current
      wantedRef.current = null
      if (wanted === 'address') latest.current.focusAddress()
      else latest.current.focusPage()
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, latest])
}
