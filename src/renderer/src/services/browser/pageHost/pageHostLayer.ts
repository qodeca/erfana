// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The `<webview>` page host (engine plan A3, `docs/engine/plan/03-app-migration.md` § 3.3;
 * decisions in `docs/engine/a0-design-notes.md`). Used only when the window runs the `<webview>`
 * engine (`browserTabGateway.engine()`).
 *
 * One body-level layer holds one clip per browser tab, and each clip one `<webview>`. An element is
 * appended once and never moved to another parent – moving or removing it destroys its guest – so a
 * tab switch, a group move, a split, a maximise or a hidden panel never re-attach the page. The
 * panel's placeholder decides where the clip goes: every placement the bounds owner sends to main
 * (`browserViewBounds`) is applied here first, in the same frame. Hiding is CSS only.
 *
 * Open, per panel: main issues a ticket (`prepareWebview`), {@link PageHostLayer.mount} creates the
 * element with the ticket in its `src` and waits for `did-attach`, then `browser-tab:create` with the
 * ticket makes the tab around the attached guest; {@link PageHostLayer.adopt} then keys the clip by
 * its tab id.
 *
 * Keys (engine plan A4, L10): when focus moves from a page to one of Erfana's own controls – a click, a
 * key or a script (the find row, the address bar, the palette, a dialog) – the layer claims the window's
 * key guard in main (`browser-tab:claimFocus`, `src/main/services/browser/input/keyGuard.ts`), so the
 * window's pages get no keys until the user clicks or tabs into one, or Erfana focuses one.
 *
 * Device mode (engine plan A5, 025-FR-012): at Phone and Tablet, and in the width-only fit, main places the
 * page smaller than the page area, centred, as it places a native view; it sends where the element goes in its
 * clip (`browser-tab:fit`) and {@link PageHostLayer.fit} puts it there. `null` fills the clip again.
 */
import type { BrowserRect } from '../../../../../shared/ipc/browser-tab-schema'
import { browserTabGateway } from '../../browserTabGateway'
import { logger } from '../../../utils/logger'
import './pageHostLayer.css'

/** The `src` prefix main's attach guard accepts; the ticket follows it. */
export const WEBVIEW_SRC_PREFIX = 'about:blank#erfana-ticket='
/** How long a mounted element may take to attach. */
export const ATTACH_TIMEOUT_MS = 5_000

export type MountResult = { readonly ok: true } | { readonly error: string }

export interface PageHostLayer {
  /** Create `panelId`'s element for `ticket` and wait for its guest to attach. */
  mount(panelId: string, ticket: string): Promise<MountResult>
  /** `panelId`'s page is tab `tabId` from now on. */
  adopt(panelId: string, tabId: string): void
  /** Place tab `tabId`'s clip at `rect` (CSS px in the window) and show or hide it; an unknown tab is ignored. */
  place(tabId: string, rect: BrowserRect, shown: boolean): void
  /** Put tab `tabId`'s element at `page` inside its clip (CSS px), or fill the clip (`null`); kept for a tab not yet adopted. */
  fit(tabId: string, page: BrowserRect | null): void
  /** Remove `panelId`'s element (its guest goes with it). */
  remove(panelId: string): void
  /**
   * Give tab `tabId`'s shown element the window's focus (engine plan A4): main's `focusPage` focuses the guest
   * only, and the window's own focus would stay on Erfana's control. `false` for an unknown or hidden tab.
   */
  focus(tabId: string): boolean
  /** How many elements the layer holds (tests and diagnostics). */
  size(): number
  /** Where every shown page is now (CSS px in the window): what an Erfana surface over a page crosses (engine plan A7). */
  shownRects(): readonly BrowserRect[]
}

interface Entry {
  readonly clip: HTMLElement
  tabId: string | null
  /** The last placement, while the page is shown; `null` while hidden or never placed. */
  shownAt: BrowserRect | null
}

/** A page element: focus on it is a page's, not Erfana's. */
const isPage = (target: EventTarget | null): boolean => target instanceof Element && target.tagName === 'WEBVIEW'

/**
 * `docOf` and `timersOf` are read on first use, so importing this module needs no DOM. `claimFocus` is called
 * when focus moves from a page to anything else in the document. `listenFit` is called once, when the layer is
 * first made, with what applies main's `fit` events.
 */
export function createPageHostLayer(
  docOf: () => Document = () => document,
  timersOf: () => Pick<Window, 'setTimeout' | 'clearTimeout'> = () => window,
  claimFocus: () => void = () => undefined,
  listenFit: (apply: (tabId: string, page: BrowserRect | null) => void) => void = () => undefined
): PageHostLayer {
  let root: HTMLElement | null = null
  let listening = false
  const byPanel = new Map<string, Entry>()
  const panelOfTab = new Map<string, string>()
  /** Each tab's element rectangle from main's last `fit`; absent: fill the clip. */
  const fits = new Map<string, BrowserRect>()

  const applyFit = (entry: Entry): void => {
    const page = entry.clip.querySelector<HTMLElement>('webview')
    const rect = entry.tabId === null ? undefined : fits.get(entry.tabId)
    if (page === null) return
    if (rect === undefined) {
      delete page.dataset.fit
      for (const side of ['left', 'top', 'width', 'height'] as const) page.style.removeProperty(side)
      return
    }
    page.dataset.fit = 'true'
    page.style.left = `${rect.x}px`
    page.style.top = `${rect.y}px`
    page.style.width = `${rect.width}px`
    page.style.height = `${rect.height}px`
  }

  const fit = (tabId: string, page: BrowserRect | null): void => {
    if (page === null) fits.delete(tabId)
    else fits.set(tabId, { ...page })
    const panelId = panelOfTab.get(tabId)
    const entry = panelId === undefined ? undefined : byPanel.get(panelId)
    if (entry !== undefined) applyFit(entry)
  }

  const layer = (): HTMLElement => {
    if (root !== null && root.isConnected) return root
    const doc = docOf()
    root = doc.createElement('div')
    root.className = 'erf-page-host'
    root.id = 'erf-page-host'
    doc.body.appendChild(root)
    if (!listening) {
      listening = true
      listenFit(fit)
    }
    const dragging = (on: boolean) => () => root?.setAttribute('data-dragging', String(on))
    doc.addEventListener('dragstart', dragging(true), true)
    doc.addEventListener('dragend', dragging(false), true)
    doc.addEventListener('drop', dragging(false), true)
    // Main's guard starts claimed; it needs a new claim only once a page had focus.
    let pageHadFocus = false
    doc.addEventListener(
      'focusin',
      (event) => {
        if (isPage(event.target)) pageHadFocus = true
        else if (pageHadFocus) {
          pageHadFocus = false
          claimFocus()
        }
      },
      true
    )
    return root
  }

  const remove = (panelId: string): void => {
    const entry = byPanel.get(panelId)
    if (entry === undefined) return
    byPanel.delete(panelId)
    if (entry.tabId !== null) {
      panelOfTab.delete(entry.tabId)
      fits.delete(entry.tabId)
    }
    entry.clip.remove()
  }

  return {
    mount: (panelId, ticket) => {
      remove(panelId)
      const doc = docOf()
      const timers = timersOf()
      const clip = doc.createElement('div')
      clip.className = 'erf-page-host__clip'
      clip.dataset.panelId = panelId
      // eslint-disable-next-line no-restricted-syntax -- the A3 page host: the one <webview>, behind the S4 attach guard and the own-engine flag
      const page = doc.createElement('webview') as unknown as HTMLElement
      page.className = 'erf-page-host__page'
      page.setAttribute('src', `${WEBVIEW_SRC_PREFIX}${ticket}`)
      clip.appendChild(page)
      const entry: Entry = { clip, tabId: null, shownAt: null }
      byPanel.set(panelId, entry)
      return new Promise<MountResult>((resolve) => {
        const timer = timers.setTimeout(() => {
          if (byPanel.get(panelId) === entry) remove(panelId)
          resolve({ error: 'The page did not attach' })
        }, ATTACH_TIMEOUT_MS)
        page.addEventListener('did-attach', () => {
          timers.clearTimeout(timer)
          resolve(byPanel.get(panelId) === entry ? { ok: true } : { error: 'The tab closed' })
        }, { once: true })
        // Appended last, once: the element is never moved after this (A0).
        layer().appendChild(clip)
      })
    },

    adopt: (panelId, tabId) => {
      const entry = byPanel.get(panelId)
      if (entry === undefined) return
      entry.tabId = tabId
      entry.clip.dataset.tabId = tabId
      panelOfTab.set(tabId, panelId)
      applyFit(entry)
    },

    fit,

    place: (tabId, rect, shown) => {
      const panelId = panelOfTab.get(tabId)
      const entry = panelId === undefined ? undefined : byPanel.get(panelId)
      if (entry === undefined) return
      const style = entry.clip.style
      style.left = `${rect.x}px`
      style.top = `${rect.y}px`
      style.width = `${rect.width}px`
      style.height = `${rect.height}px`
      entry.clip.dataset.shown = String(shown)
      entry.shownAt = shown && rect.width > 0 && rect.height > 0 ? { ...rect } : null
    },

    remove,

    focus: (tabId) => {
      const panelId = panelOfTab.get(tabId)
      const entry = panelId === undefined ? undefined : byPanel.get(panelId)
      if (entry === undefined || entry.clip.dataset.shown !== 'true') return false
      const page = entry.clip.querySelector('webview')
      if (!(page instanceof HTMLElement)) return false
      page.focus()
      return true
    },

    size: () => byPanel.size,

    shownRects: () => [...byPanel.values()].flatMap((entry) => (entry.shownAt === null ? [] : [entry.shownAt]))
  }
}

/** The window's page host. */
export const pageHostLayer: PageHostLayer = createPageHostLayer(
  undefined,
  undefined,
  () => {
    browserTabGateway.claimFocus().catch((error: unknown) => logger.warn('Browser key guard claim failed', { error: String(error) }))
  },
  (apply) => {
    browserTabGateway.onFit((event) => apply(event.tabId, event.page))
  }
)
