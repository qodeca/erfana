// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The 500 ms pointer guard for an Erfana DOM surface over a `<webview>` page (engine plan A7, threat T20,
 * check G-28, owner default D-41).
 *
 * On the native-view engine a menu, toast or find bar over a live page is drawn in the menu layer, whose
 * views drop pointer presses for `POINTER_GUARD_MS` after they show or their items change
 * (`src/main/services/menuLayer/layerView.ts`, QG SEC-6). On the `<webview>` engine the same surfaces are
 * DOM over the page, so the same window is kept here: a press aimed at the page – or at what was there a
 * moment ago – does not land on an item that has just appeared under the pointer.
 *
 * The guard arms when `armKey` becomes non-null or changes (a menu's item set, a surface opening), but
 * only while browser pages are DOM and the element crosses a shown page – the cases where the native
 * engine draws the surface in the layer. Everywhere else nothing is armed, so the stock engine and DOM
 * surfaces away from a page behave as before. Keys are never guarded.
 *
 * While armed, a capture listener on `window` – which runs before React's listeners and the surface's
 * own – cancels every press, release and click whose target is inside the element.
 */
import { useEffect, type RefObject } from 'react'
import type { BrowserRect } from '../../../shared/ipc/browser-tab-schema'
import { rectsOverlap, type DOMRectLike } from '../services/nativeViews/nativeViewGeometry'
import { pageHostLayer } from '../services/browser/pageHost/pageHostLayer'
import { browserPagesInDom } from '../services/browser/pageHost/pagesInDom'

/** How long after a surface shows or changes its presses are ignored – the menu layer's `POINTER_GUARD_MS`. */
export const PAGE_POINTER_GUARD_MS = 500

/** The pointer events the guard cancels: the layer's `mouseDown`, `mouseUp` and `contextMenu`, and what they cause in the DOM. */
export const GUARDED_POINTER_EVENTS = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu'] as const

/** What the guard reads. Production reads the engine and the page host. */
export interface PagePointerGuardSources {
  /** Browser pages are DOM in this window (the `<webview>` engine). */
  readonly pagesInDom: () => boolean
  /** Where the shown pages are, in CSS px in the window. */
  readonly pageRects: () => readonly BrowserRect[]
  /** The clock the guard window is measured on. */
  readonly now: () => number
}

const PRODUCTION: PagePointerGuardSources = {
  pagesInDom: browserPagesInDom,
  pageRects: () => pageHostLayer.shownRects(),
  now: () => performance.now()
}

const CAPTURE = { capture: true } as const

/**
 * Whether `rect` overlaps any of `pages` (touching edges do not).
 *
 * @param rect - The surface, as `getBoundingClientRect()` reports it
 * @param pages - The shown pages
 * @returns `true` when the surface lies over a page
 */
export function crossesPage(rect: DOMRectLike, pages: readonly BrowserRect[]): boolean {
  return pages.some((page) => rectsOverlap(rect, { left: page.x, top: page.y, width: page.width, height: page.height }))
}

/**
 * Guard the element's pointer presses for {@link PAGE_POINTER_GUARD_MS} each time `armKey` changes.
 *
 * @param ref - The surface's root element
 * @param armKey - `null` while closed; a new value re-arms (an opened surface, a changed item set)
 * @param sources - {@link PagePointerGuardSources}; production by default
 */
export function usePagePointerGuard(ref: RefObject<HTMLElement | null>, armKey: string | null, sources: PagePointerGuardSources = PRODUCTION): void {
  useEffect(() => {
    if (armKey === null || !sources.pagesInDom()) return
    const element = ref.current
    if (element === null) return
    const until = sources.now() + PAGE_POINTER_GUARD_MS
    const drop = (event: Event): void => {
      if (sources.now() >= until) return
      if (!(event.target instanceof Node) || !element.contains(event.target)) return
      // Asked at the press, not when the guard arms: a surface in an `OverPage` frame gets its place only after this
      // effect ran, and would read as "not over a page" then.
      if (!crossesPage(element.getBoundingClientRect(), sources.pageRects())) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    for (const type of GUARDED_POINTER_EVENTS) window.addEventListener(type, drop, CAPTURE)
    return () => {
      for (const type of GUARDED_POINTER_EVENTS) window.removeEventListener(type, drop, CAPTURE)
    }
  }, [ref, armKey, sources])
}
