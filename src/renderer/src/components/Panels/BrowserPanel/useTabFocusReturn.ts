// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Focus comes back to the browser tab's page or address bar when its editor tab is shown again (engine plan M4,
 * row W3 `two-webviews`), as a web browser does on a tab switch.
 *
 * The panel remembers the last of the two that held focus: the page or the address field (a `focusin` on it). The
 * page counts when main reports it focused, or – on the `<webview>` engine – when this tab's page element takes the
 * window's focus: there main's report can stay "focused" while the address field has focus, so a click back into
 * the page changes nothing in it (W3 measured that). Focus on another control of the tab forgets the place; focus
 * outside the tab – a click on another editor tab, the terminal – keeps it. When the editor tab turns active again,
 * focus goes back on the next frame, after dockview's own handling of the click.
 *
 * It goes back only while focus rests where a tab switch leaves it – the body, or a dock tab header (dockview's
 * `.dv-tab` takes focus on a click) – so a place the user chose (a click into another panel, a dialog) keeps it.
 */
import { useEffect, useRef, type RefObject } from 'react'

/** Where focus was in the tab. */
export type TabFocusPlace = 'page' | 'address'

/** Options for {@link useTabFocusReturn}. */
export interface UseTabFocusReturnOptions {
  /** The editor tab is the active one (dockview's `isActive`). */
  readonly active: boolean
  /** This tab's id: its `<webview>` page element sits in the page host under `[data-tab-id]`. */
  readonly tabId: string | null
  /** Main reports this tab's page focused. */
  readonly pageFocused: boolean
  /** The panel's root: focus on a control in it other than the address field forgets the place. */
  readonly rootRef: RefObject<HTMLElement | null>
  readonly addressRef: RefObject<HTMLInputElement | null>
  /** Puts focus in the page. */
  readonly focusPage: () => void
}

/** Whether focus rests where a tab switch leaves it: nowhere, the body, or a dock tab header. */
export function focusAtRest(active: Element | null): boolean {
  return active === null || active === document.body || active.closest('.dv-tab') !== null
}

/**
 * Returns focus to the tab's page or address bar when the editor tab is shown again.
 *
 * @param options - {@link UseTabFocusReturnOptions}
 */
export function useTabFocusReturn(options: UseTabFocusReturnOptions): void {
  const { active, tabId, pageFocused, rootRef, addressRef } = options
  const placeRef = useRef<TabFocusPlace | null>(null)
  const focusPageRef = useRef(options.focusPage)
  useEffect(() => {
    focusPageRef.current = options.focusPage
  })

  useEffect(() => {
    if (pageFocused) placeRef.current = 'page'
  }, [pageFocused])

  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof Element)) return
      // The <webview> engine: this tab's page element, in the page host outside the panel.
      if (target.tagName === 'WEBVIEW') {
        if (tabId !== null && target.closest('[data-tab-id]')?.getAttribute('data-tab-id') === tabId) placeRef.current = 'page'
        return
      }
      const root = rootRef.current
      if (root === null || !root.contains(target)) return
      placeRef.current = target === addressRef.current ? 'address' : null
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [tabId, rootRef, addressRef])

  const wasActiveRef = useRef(active)
  useEffect(() => {
    const was = wasActiveRef.current
    wasActiveRef.current = active
    const place = placeRef.current
    if (!active || was || place === null) return
    const frame = requestAnimationFrame(() => {
      if (!focusAtRest(document.activeElement)) return
      // Plain focus, no select: the field keeps its caret or selection, as it was left.
      if (place === 'address') addressRef.current?.focus()
      else focusPageRef.current()
    })
    return () => cancelAnimationFrame(frame)
  }, [active, addressRef])
}
