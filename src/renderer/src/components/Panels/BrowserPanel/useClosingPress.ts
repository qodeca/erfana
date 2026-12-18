// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The press that is closing the Select menu, if a press is (#530).
 *
 * Esc, Cancel and a click outside the menu hand the keyboard back to the page once the menu has gone
 * (`useBrowserPick`). A click outside that lands on a control of Erfana's own – the address bar, a toolbar button,
 * the terminal – gives that control focus, and the page must not take it back. Whether focus has moved by the time
 * the page is asked cannot tell: React may commit the close only after the press's own focus moved (Linux e2e,
 * `browser-send-keys` 025-AC-063), so the moved-on check then compares the control with itself. The press says it
 * at once: the DOM menu closes in the press's capture phase, while this hook's window listener – which runs before
 * any document listener – has already recorded the press target, kept until that press's dispatch is over.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'

/** What a press focuses: an enabled form control, a link, an editable or any element with a tab index. */
const TAKES_FOCUS = [
  'input:not(:disabled)',
  'textarea:not(:disabled)',
  'select:not(:disabled)',
  'button:not(:disabled)',
  'a[href]',
  '[tabindex]',
  '[contenteditable]:not([contenteditable="false"])'
].join(', ')

/**
 * Whether a press on `target` gives keyboard focus to one of Erfana's own controls – or, for the focused element,
 * whether it is one. The nearest focusable element
 * decides; one that holds the page area (`pageArea`) does not count: every dock panel sits in a `tabindex="-1"`
 * wrapper, so a press on the page's still picture or the panel's blank area would otherwise count, and the
 * keyboard would be left on an invisible wrapper instead of the page.
 */
export function takesFocus(target: Element | null, pageArea: Element | null): boolean {
  const focusable = target?.closest(TAKES_FOCUS) ?? null
  return focusable !== null && !(pageArea !== null && focusable.contains(pageArea))
}

/**
 * Whether a press is a later press of a double-click that landed on the page area – its still picture. The first
 * press of that double-click opened the Select menu (on the "…" bubble, in the page view), and the second lands
 * here once the still covers the page: it is the same act, so it must not close the menu it just opened
 * (025-FR-049; main ignores it the same way on the live page, `routingState` `ignoreClicksUntil`). The system counts
 * the presses of one double-click (`detail` 2 and up, within its double-click interval), so a later, single click
 * on the picture still closes the menu.
 *
 * @param target - The press's target, or null outside a press
 * @param count - The press's click count (`MouseEvent.detail`)
 * @param pageArea - The element holding the page's still picture
 */
export function repeatPressOnPage(target: Element | null, count: number, pageArea: Element | null): boolean {
  return count > 1 && target !== null && pageArea !== null && pageArea.contains(target)
}

/** The press being dispatched now. */
export interface ClosingPress {
  /** Its target, or null outside a press. */
  readonly target: () => Element | null
  /** Its click count (`MouseEvent.detail`: 2 for the second press of a double-click); 0 outside a press. */
  readonly count: () => number
}

/**
 * Record each press while `active`.
 *
 * @param active - A Select menu may be open (a capture is held)
 * @returns The press being dispatched now
 */
export function useClosingPress(active: boolean): ClosingPress {
  const press = useRef<{ target: Element | null; count: number } | null>(null)
  useEffect(() => {
    if (!active) return
    let done: ReturnType<typeof setTimeout> | undefined
    const onPress = (event: MouseEvent): void => {
      press.current = { target: event.target instanceof Element ? event.target : null, count: event.detail }
      clearTimeout(done)
      // A task later: the press's whole dispatch, and the close it causes, see it; a later Esc does not.
      done = setTimeout(() => {
        press.current = null
      }, 0)
    }
    window.addEventListener('mousedown', onPress, { capture: true })
    return () => {
      window.removeEventListener('mousedown', onPress, { capture: true })
      clearTimeout(done)
      press.current = null
    }
  }, [active])
  const target = useCallback(() => press.current?.target ?? null, [])
  const count = useCallback(() => press.current?.count ?? 0, [])
  return useMemo(() => ({ target, count }), [target, count])
}

/** Whether the press closing the menu is a double-click's second press on the page area ({@link repeatPressOnPage}). */
export function repeatedOnPage(press: ClosingPress, pageArea: { readonly current: HTMLElement | null } | undefined): boolean {
  return repeatPressOnPage(press.target(), press.count(), pageArea?.current ?? null)
}
