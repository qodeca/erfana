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
 * window's pages get no keys until the user clicks or tabs into one, or Erfana focuses one. Main hears a click in a
 * page from the page itself; a press on a page that the engine gives to this window instead focuses the element, and
 * main would go on dropping the page's keys – so the layer hands that press on ({@link ElementFocusLink.pressed}, #721).
 *
 * Page focus: the guest's own `webContents` says it is focused even while a toolbar button is, so main takes
 * page focus from here. The layer reports each change of the page element that has the window's focus
 * (`browser-tab:elementFocus`), and gives an element the focus when main moves it into a page itself – Select
 * mode starting, a click main took – (`browser-tab:focusElement`).
 *
 * Device mode (engine plan A5, 025-FR-012): at Phone and Tablet, and in the width-only fit, main places the
 * page smaller than the page area, centred, as it places a native view; it sends where the element goes in its
 * clip (`browser-tab:fit`) and {@link PageHostLayer.fit} puts it there. `null` fills the clip again.
 *
 * A frozen page (it waits in `alert` or `confirm`, or it hangs) draws nothing, and on Linux the engine then keeps
 * the page's old place for the mouse: the row that came above the page is on screen, but a click on it goes to the
 * page and is lost (measured on Linux x64, 17 of 40 runs). Drawing the window again does not help; taking the page
 * out of the picture and back does. So a frozen page that moves is hidden for two frames ({@link PageHostLayer.freeze}).
 */
import type { BrowserRect } from '../../../../../shared/ipc/browser-tab-schema'
import { browserTabGateway } from '../../browserTabGateway'
import { logger } from '../../../utils/logger'
import { isMacOS } from '../../../utils/platform'
import { watchErfanaDrags } from './pageHostDrags'
import './pageHostLayer.css'

/** The `src` prefix main's attach guard accepts; the ticket follows it. */
export const WEBVIEW_SRC_PREFIX = 'about:blank#erfana-ticket='
/** How long a mounted element may take to attach. */
export const ATTACH_TIMEOUT_MS = 5_000

/**
 * How long a removed, attached page waits for main to report its guest gone ({@link PageHostLayer.gone}) before
 * its element is taken out anyway. Main closes an unclaimed guest within 15 s (`CLAIM_WINDOW_MS`).
 */
export const LEAVE_TIMEOUT_MS = 20_000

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
  /** Tab `tabId`'s page is frozen, or no longer: while it is, each move takes it out of the picture for two frames. */
  freeze(tabId: string, frozen: boolean): void
  /**
   * Forget `panelId`'s page and hide it. An attached page's element stays until main reports its guest gone
   * ({@link gone}); see the S4 note in the code.
   */
  remove(panelId: string): void
  /** Main reported tab `tabId` closed, so its guest is gone: its element may leave the document now. */
  gone(tabId: string): void
  /**
   * Give tab `tabId`'s shown element the window's focus (engine plan A4): main's `focusPage` focuses the guest
   * only, and the window's own focus would stay on Erfana's control. `false` for an unknown or hidden tab.
   */
  focus(tabId: string): boolean
  /** Whether tab `tabId`'s page is one of the layer's elements; a tab a page opened is a native view and is not. */
  hosts(tabId: string): boolean
  /** How many elements the layer holds (tests and diagnostics). */
  size(): number
  /** Where every shown page is now (CSS px in the window): what an Erfana surface over a page crosses (engine plan A7). */
  shownRects(): readonly BrowserRect[]
}

interface Entry {
  readonly clip: HTMLElement
  tabId: string | null
  /** Its guest attached: taking the element out now would ask main to detach it (see `remove`). */
  attached: boolean
  /** The last placement, while the page is shown; `null` while hidden or never placed. */
  shownAt: BrowserRect | null
}

/** Main's side of page focus: hears which tab's element has the window's focus, and asks for one to take it. */
export interface ElementFocusLink {
  report(tabId: string, focused: boolean): void
  listen(focus: (tabId: string) => void): void
  /** The user pressed on this tab's page element, and this document got the press: the page may have the keys. */
  pressed?(tabId: string): void
}

/**
 * How long the window must stay without focus before its page element counts as having lost it. As focus moves into
 * a page the engine takes the window's focus away and gives it back at once (1 ms apart, measured, Electron 46);
 * main would read that as the user coming back from another app. Nobody leaves an app and returns this fast.
 */
export const FOCUS_BLINK_MS = 50

/** A page element: focus on it is a page's, not Erfana's. */
const isPage = (target: EventTarget | null): boolean => target instanceof Element && target.tagName === 'WEBVIEW'

/**
 * `docOf` and `timersOf` are read on first use, so importing this module needs no DOM. `claimFocus` is called
 * when focus moves from a page to anything else in the document. `listenFit` is called once, when the layer is
 * first made, with what applies main's `fit` events; `elementFocus.listen` likewise, with what focuses a tab's element.
 */
export function createPageHostLayer(
  docOf: () => Document = () => document,
  timersOf: () => Pick<Window, 'setTimeout' | 'clearTimeout'> = () => window,
  claimFocus: () => void = () => undefined,
  listenFit: (apply: (tabId: string, page: BrowserRect | null) => void) => void = () => undefined,
  elementFocus: ElementFocusLink = { report: () => undefined, listen: () => undefined },
  /** Whether the engine keeps a frozen page's old place for the mouse here; macOS does not. */
  keepsOldPlace: () => boolean = () => false,
  /** Whether a press is the user's own, not one a script made. Only tests replace it. */
  isRealPress: (event: Event) => boolean = (event) => event.isTrusted
): PageHostLayer {
  let root: HTMLElement | null = null
  let listening = false
  /** Pages let the pointer through now (`watchErfanaDrags`). */
  let through = false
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

  /** The tab whose page element has the window's focus, as last reported to main. */
  let focusedTab: string | null = null
  /** The wait of {@link FOCUS_BLINK_MS} running now. */
  let blink: ReturnType<Window['setTimeout']> | undefined
  const reportFocus = (): void => settleFocus(false)
  const settleFocus = (waited: boolean): void => {
    timersOf().clearTimeout(blink)
    const doc = docOf()
    const active = doc.activeElement
    const page = tabOfPage(active)
    const tabId = doc.hasFocus() ? page : null
    if (tabId === focusedTab) return
    // The window lost its focus, not the element: main hears of it once it is no blink.
    if (tabId === null && page === focusedTab && !waited) {
      blink = timersOf().setTimeout(() => settleFocus(true), FOCUS_BLINK_MS)
      return
    }
    const before = focusedTab
    focusedTab = tabId
    if (before !== null) elementFocus.report(before, false)
    if (tabId !== null) elementFocus.report(tabId, true)
  }

  /** The tab whose page element `target` is, or null. */
  const tabOfPage = (target: EventTarget | null): string | null =>
    isPage(target) ? ((target as Element).closest<HTMLElement>('.erf-page-host__clip')?.dataset.tabId ?? null) : null

  const focus = (tabId: string): boolean => {
    const panelId = panelOfTab.get(tabId)
    const entry = panelId === undefined ? undefined : byPanel.get(panelId)
    if (entry === undefined || entry.clip.dataset.shown !== 'true') return false
    const page = entry.clip.querySelector('webview')
    if (!(page instanceof HTMLElement)) return false
    page.focus()
    return true
  }

  /** The tabs whose page is frozen. */
  const frozen = new Set<string>()

  /** Take a frozen page that moved out of the picture for two frames, so that the mouse finds its new place. */
  const redraw = (clip: HTMLElement): void => {
    const doc = docOf()
    const view = doc.defaultView
    if (view === null) return
    const page = clip.querySelector<HTMLElement>('webview')
    const hadFocus = page !== null && doc.activeElement === page
    clip.dataset.redraw = 'true'
    view.requestAnimationFrame(() =>
      view.requestAnimationFrame(() => {
        delete clip.dataset.redraw
        // A hidden element loses the focus; nothing else took it meanwhile.
        if (hadFocus && (doc.activeElement === null || doc.activeElement === doc.body)) page.focus()
      })
    )
  }

  /** Removed pages whose guest main has not reported gone yet, by tab: each takes its element out. */
  const leaving = new Map<string, () => void>()

  const layer = (): HTMLElement => {
    if (root !== null && root.isConnected) return root
    const doc = docOf()
    root = doc.createElement('div')
    root.className = 'erf-page-host'
    root.id = 'erf-page-host'
    doc.body.appendChild(root)
    root.dataset.dragging = String(through)
    if (listening) return root
    listening = true
    listenFit(fit)
    elementFocus.listen(focus)
    // Every way focus moves: within the document, and to or from another window, app or frame.
    for (const event of ['focusin', 'focusout'] as const) doc.addEventListener(event, reportFocus, true)
    for (const event of ['focus', 'blur'] as const) doc.defaultView?.addEventListener(event, reportFocus)
    // A press in a page reaches the page alone, and no page can send one here; a script of this window is not heard.
    doc.addEventListener('pointerdown', (event) => {
      const tabId = isRealPress(event) ? tabOfPage(event.target) : null
      if (tabId !== null) elementFocus.pressed?.(tabId)
    }, true)
    // A10: while Erfana's own press or drag runs, every page lets the pointer through (pageHostDrags.ts).
    watchErfanaDrags(doc, (on) => {
      through = on
      if (root !== null) root.dataset.dragging = String(on)
    })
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

  /**
   * S4: taking an element out while its guest lives makes Electron's element ask main to detach the guest,
   * which the guest shield refuses ("Access denied to guestInstanceId" in the window). Electron drops a guest
   * from its table when the guest is destroyed, before main reports the tab closed, so an element taken out
   * after that report asks for nothing. Until then it stays, hidden and unnamed.
   */
  const remove = (panelId: string): void => {
    const entry = byPanel.get(panelId)
    if (entry === undefined) return
    byPanel.delete(panelId)
    if (entry.tabId !== null) {
      panelOfTab.delete(entry.tabId)
      // The tab is closing: nobody is left to tell.
      if (focusedTab === entry.tabId) focusedTab = null
      fits.delete(entry.tabId)
      frozen.delete(entry.tabId)
    }
    const clip = entry.clip
    if (!entry.attached) {
      clip.remove()
      return
    }
    clip.dataset.shown = 'false'
    delete clip.dataset.panelId
    delete clip.dataset.tabId
    clip.dataset.leaving = 'true'
    const timers = timersOf()
    const tabId = entry.tabId
    const done = (): void => {
      timers.clearTimeout(timer)
      if (tabId !== null && leaving.get(tabId) === done) leaving.delete(tabId)
      clip.remove()
    }
    const timer = timers.setTimeout(done, LEAVE_TIMEOUT_MS)
    if (tabId !== null) leaving.set(tabId, done)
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
      const entry: Entry = { clip, tabId: null, attached: false, shownAt: null }
      byPanel.set(panelId, entry)
      return new Promise<MountResult>((resolve) => {
        const timer = timers.setTimeout(() => {
          if (byPanel.get(panelId) === entry) remove(panelId)
          resolve({ error: 'The page did not attach' })
        }, ATTACH_TIMEOUT_MS)
        page.addEventListener('did-attach', () => {
          entry.attached = true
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
      reportFocus()
    },

    fit,

    place: (tabId, rect, shown) => {
      const panelId = panelOfTab.get(tabId)
      const entry = panelId === undefined ? undefined : byPanel.get(panelId)
      if (entry === undefined) return
      const before = entry.shownAt
      const style = entry.clip.style
      style.left = `${rect.x}px`
      style.top = `${rect.y}px`
      style.width = `${rect.width}px`
      style.height = `${rect.height}px`
      entry.clip.dataset.shown = String(shown)
      entry.shownAt = shown && rect.width > 0 && rect.height > 0 ? { ...rect } : null
      const after = entry.shownAt
      if (before === null || after === null || !frozen.has(tabId) || !keepsOldPlace()) return
      if ((['x', 'y', 'width', 'height'] as const).some((side) => before[side] !== after[side])) redraw(entry.clip)
    },

    freeze: (tabId, on) => {
      if (on && panelOfTab.has(tabId)) frozen.add(tabId)
      else frozen.delete(tabId)
    },

    remove,

    gone: (tabId) => {
      leaving.get(tabId)?.()
      const panelId = panelOfTab.get(tabId)
      const entry = panelId === undefined ? undefined : byPanel.get(panelId)
      if (entry !== undefined) entry.attached = false
    },

    focus,

    hosts: (tabId) => panelOfTab.has(tabId),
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
  },
  {
    report: (tabId, focused) => browserTabGateway.elementFocus(tabId, focused),
    listen: (focus) => {
      browserTabGateway.onFocusElement((event) => focus(event.tabId))
    },
    pressed: (tabId) => {
      browserTabGateway.focusPage(tabId).catch((error: unknown) => logger.warn('Browser page press not handed on', { error: String(error) }))
    }
  },
  // Measured on Linux; Windows is not measured, and there the two frames do no harm.
  () => !isMacOS()
)
