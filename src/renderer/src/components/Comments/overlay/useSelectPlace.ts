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
 * leaves Select mode (spec 024 D-01 mode-leave rules, `commentModeEscape.ts`).
 *
 * Focus in another panel (#530 "The violet label") is `out`: the label asks
 * for a click on the preview. It is read only while Erfana's own document has
 * focus – while a native page view (the HTML preview's page) or another app
 * has it, the document cannot tell where focus went, and the content's words
 * stay.
 *
 * @module components/Comments/overlay/useSelectPlace
 */
import { useEffect, useState } from 'react'
import type { SelectModePlace } from '../../../../../shared/selectMode/selectModeCopy'
import { useLatestRef } from '../../../hooks/useLatestRef'

/** Where focus can be, apart from the menu, which the host knows. */
type FocusPlace = Extract<SelectModePlace, 'page' | 'dialog' | 'out'>

/**
 * Where `active` (the focused element) is: in a modal dialog; outside `home`
 * (the tab's own panel) while the document has focus – another panel; or on
 * the tab. Without `home`, never outside.
 */
export function focusPlaceOf(active: Element | null, home: Element | null = null): FocusPlace {
  if (active?.closest('[aria-modal="true"]') != null) return 'dialog'
  const elsewhere = home !== null && active !== null && active !== active.ownerDocument.body && !home.contains(active)
  return elsewhere && active.ownerDocument.hasFocus() ? 'out' : 'page'
}

/**
 * The place the Select-mode tab names.
 *
 * @param on - Select mode is on and the preview is shown; off, the answer is `'page'` and nothing is listened to.
 * @param menuOpen - The Select menu is open.
 * @param home - The tab's own panel, for `out`; none, focus is never `out`.
 * @returns `'menu'`, `'dialog'`, `'out'` or `'page'`.
 */
export function useSelectPlace(on: boolean, menuOpen: boolean, home: () => Element | null = () => null): SelectModePlace {
  const [place, setPlace] = useState<FocusPlace>('page')
  const homeRef = useLatestRef(home)
  useEffect(() => {
    if (!on) return undefined
    let live = true
    const read = (): void => {
      if (live) setPlace(focusPlaceOf(document.activeElement, homeRef.current()))
    }
    // During `focusout` the focus has not moved yet: read where it lands.
    const readSettled = (): void => queueMicrotask(read)
    read()
    document.addEventListener('focusin', read)
    document.addEventListener('focusout', readSettled)
    // The document losing or getting focus back (a native page view took it, or gave it back).
    window.addEventListener('blur', read)
    window.addEventListener('focus', read)
    return () => {
      live = false
      document.removeEventListener('focusin', read)
      document.removeEventListener('focusout', readSettled)
      window.removeEventListener('blur', read)
      window.removeEventListener('focus', read)
      setPlace('page')
    }
  }, [on, homeRef])
  if (!on) return 'page'
  return menuOpen ? 'menu' : place
}
