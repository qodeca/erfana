// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Where focus is while a renderer-hosted preview's Select mode is on (#507
 * "Mode label", plan D20): the mode tab follows it – on the content it names
 * the outlined target; in the Select menu, the prompt dialog or the toolbar
 * it says how to get back (`selectModeLabel`).
 *
 * The menu is the host's own state; the dialog is any modal dialog holding
 * focus (the prompt dialog a menu item opens, `aria-modal="true"`). Read on
 * every `focusin` while the mode is on, and once more after every
 * `focusout` settles (QG-8 F10): a dialog that closes and drops focus on
 * `<body>` fires no `focusin`, and the tab must not keep saying "dialog".
 *
 * The toolbar keeps the content's words: in a preview, Esc on the toolbar
 * leaves Select mode (spec 024 D-01 mode-leave rules, `commentModeEscape.ts`),
 * so the browser's "Esc returns to the page" would not be true here.
 *
 * @module components/Comments/overlay/useSelectPlace
 */
import { useEffect, useState } from 'react'
import type { SelectModePlace } from '../../../../../shared/selectMode/selectModeCopy'

/** Where focus can be, apart from the menu, which the host knows. */
type FocusPlace = Extract<SelectModePlace, 'page' | 'dialog'>

/** Where `active` (the focused element) is: in a modal dialog, or anywhere else. */
export function focusPlaceOf(active: Element | null): FocusPlace {
  return active?.closest('[aria-modal="true"]') != null ? 'dialog' : 'page'
}

/**
 * The place the Select-mode tab names.
 *
 * @param on - Select mode is on and the preview is shown; off, the answer is `'page'` and nothing is listened to.
 * @param menuOpen - The Select menu is open.
 * @returns `'menu'`, `'dialog'` or `'page'`.
 */
export function useSelectPlace(on: boolean, menuOpen: boolean): SelectModePlace {
  const [place, setPlace] = useState<FocusPlace>('page')
  useEffect(() => {
    if (!on) return undefined
    let live = true
    const read = (): void => {
      if (live) setPlace(focusPlaceOf(document.activeElement))
    }
    // During `focusout` the focus has not moved yet: read where it lands.
    const readSettled = (): void => queueMicrotask(read)
    read()
    document.addEventListener('focusin', read)
    document.addEventListener('focusout', readSettled)
    return () => {
      live = false
      document.removeEventListener('focusin', read)
      document.removeEventListener('focusout', readSettled)
      setPlace('page')
    }
  }, [on])
  if (!on) return 'page'
  return menuOpen ? 'menu' : place
}
