// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A reload must not take the keyboard (#530).
 *
 * When a previewed page loads a new document – the save of its file reloads it,
 * a link moves it – Chromium hands that page's `WebContents` keyboard focus as
 * the document commits, even when the reader is typing elsewhere and even when
 * the view is hidden behind an Erfana surface. Seen in the comment window: a
 * comment's edit rewrote the file, the page reloaded under the window, and the
 * keys left the window – a menu the menu layer had just opened lost its focus
 * to the page and closed as if the reader had clicked away.
 *
 * So a load that starts while the page does NOT hold the keyboard is armed until
 * it stops, and focus the page takes meanwhile goes back to the contents that
 * holds it for the reader – the holder – even when the load stops within the
 * grace below. The guard keeps out of the reader's way:
 *
 * - **The reader's own moves win.** A pointer or touch press on the page
 *   (`before-mouse-event`, `input-event`) disarms the load – a key does not:
 *   it was typed for the surface the load took the keyboard from. So does
 *   Erfana putting focus in the page itself ({@link LoadFocusGuard.allowFocus}). Chromium can report the
 *   focus of a click before the click, so focus is handed back only after
 *   {@link LOAD_FOCUS_GRACE_MS} with no press on the page.
 * - **The holder follows the reader.** When the holder loses the keyboard to
 *   another contents than this page – the menu layer opening a menu, the window
 *   taking it back – that contents becomes the holder.
 * - **Nothing is raised.** `webContents.focus()` also brings its window to the
 *   front, so focus is handed back only while the page's window is the active
 *   one (as `previewHostFocus.focusHostWhileKey`), only to contents of that
 *   window, and never to a menu-layer view that is hidden. A load that never
 *   stops is disarmed after {@link LOAD_ARMED_LIMIT_MS}.
 *
 * {@link loadIsTakingFocus} lets a surface that loses focus to such a page take
 * it back itself (the menu layer's open menu, `MenuLayerHost`); the guard then
 * finds the page no longer focused and leaves focus where it is.
 */
import type { Clock, TimerHandle } from '../../../shared/clock'

/** How long focus a load took may stay before it is handed back: a press reported after its focus still wins. */
export const LOAD_FOCUS_GRACE_MS = 50

/** The longest a load stays armed: a load whose stop never comes cannot keep taking the keyboard back for ever. */
export const LOAD_ARMED_LIMIT_MS = 5000

/** The listener shapes this module attaches. */
/** `did-start-navigation`'s details (Electron's event object), as `browserTabLoadState.ts` reads them. */
type NavigationListener = (details: { readonly isMainFrame?: unknown; readonly isSameDocument?: unknown }) => void
type PlainListener = () => void
type PressListener = (event: unknown, input: { type?: unknown }) => void
type FailListener = (event: unknown, code: unknown, description: unknown, url: unknown, isMainFrame: unknown) => void

/** The slice of the preview's `WebContents` this module reads. Structural for tests. */
export interface LoadFocusPage {
  isFocused(): boolean
  on(event: 'did-start-navigation', listener: NavigationListener): unknown
  on(event: 'focus' | 'did-stop-loading', listener: PlainListener): unknown
  on(event: 'before-mouse-event' | 'input-event', listener: PressListener): unknown
  on(event: 'did-fail-load', listener: FailListener): unknown
  removeListener(event: 'did-start-navigation', listener: NavigationListener): unknown
  removeListener(event: 'focus' | 'did-stop-loading', listener: PlainListener): unknown
  removeListener(event: 'before-mouse-event' | 'input-event', listener: PressListener): unknown
  removeListener(event: 'did-fail-load', listener: FailListener): unknown
}

/** A contents that may hold the keyboard (`WebContents`). Structural for tests. */
export interface FocusHolder {
  focus(): void
  isDestroyed(): boolean
  on(event: 'blur', listener: PlainListener): unknown
  removeListener(event: 'blur', listener: PlainListener): unknown
}

/** What the guard needs. */
export interface LoadFocusGuardDeps {
  /** The previewed page. */
  readonly page: LoadFocusPage
  /** The contents that holds keyboard focus now, or `null` (`webContents.getFocusedWebContents()`). */
  readonly focusedContents: () => FocusHolder | null
  /** Whether the page's window is the active one: focus handed back must not raise it. */
  readonly windowFocused: () => boolean
  /**
   * Whether `holder` may be given focus: contents of the page's own window (`WindowViewStack.ownsContents`) – never
   * another window's, which `focus()` would raise – and not a hidden menu-layer view (`isHiddenLayerContents`).
   */
  readonly mayReceive: (holder: FocusHolder) => boolean
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
}

/** A running guard. */
export interface LoadFocusGuard {
  /** Erfana puts focus in the page itself (`PreviewLiveView.focusPage`): the running load keeps it. */
  allowFocus(): void
  /** Stop listening. */
  dispose(): void
}

/**
 * A press: the reader acting on the page itself – a pointer or a touch only. A key is not: one that reaches the page
 * while the load holds the keyboard was typed for the surface the load took it from, and must not settle the
 * keyboard in the page.
 */
const PRESSES = new Set(['mouseDown', 'touchStart', 'gestureTap'])

/** The pages whose current load is armed. */
const armedPages = new WeakSet<object>()

/**
 * Whether `contents` is a previewed page whose load is taking keyboard focus it was not given – focus that moved to
 * it now is not the reader's.
 *
 * @param contents - The contents focus moved to
 * @returns `true` while that page's armed load runs
 */
export function loadIsTakingFocus(contents: object): boolean {
  return armedPages.has(contents)
}

/**
 * Attach the guard to one preview page.
 *
 * @param deps - {@link LoadFocusGuardDeps}
 * @returns The guard, to dispose with the view
 */
export function attachLoadFocusGuard(deps: LoadFocusGuardDeps): LoadFocusGuard {
  const { page, clock } = deps
  /** Who holds the keyboard for the reader while the current load is armed. */
  let holder: FocusHolder | null = null
  let handBack: TimerHandle | undefined
  let armedLimit: TimerHandle | undefined

  const cancelHandBack = (): void => {
    if (handBack !== undefined) clock.clearTimeout(handBack)
    handBack = undefined
  }
  const follow = (next: FocusHolder | null): void => {
    holder?.removeListener('blur', onHolderBlur)
    holder = next
    holder?.on('blur', onHolderBlur)
  }
  const cancelLimit = (): void => {
    if (armedLimit !== undefined) clock.clearTimeout(armedLimit)
    armedLimit = undefined
  }
  const disarm = (): void => {
    cancelHandBack()
    cancelLimit()
    follow(null)
    armedPages.delete(page)
  }
  /** The load stopped, failed or ran out of time: nothing more is armed, but focus it took just before is still handed back. */
  const onStop: PlainListener = () => {
    cancelLimit()
    armedPages.delete(page)
    if (handBack === undefined) follow(null)
  }
  const onFail: FailListener = (_event, _code, _description, _url, isMainFrame) => {
    if (isMainFrame === true) onStop()
  }
  /** The holder lost the keyboard: to this page it is the load's taking; to anything else, that is the holder now. */
  function onHolderBlur(): void {
    const now = deps.focusedContents()
    if (now === null || now === (page as unknown) || page.isFocused()) return
    follow(now)
  }
  const onStart: NavigationListener = (details) => {
    // A frame's load or a fragment step commits no new document of the page's own.
    if (details?.isMainFrame !== true || details.isSameDocument === true) return
    const focused = deps.focusedContents()
    // The page holds the keyboard as the reader's – nobody to hand it back to – or no contents holds it at all.
    if (focused === null || (page.isFocused() && holder === null)) {
      disarm()
      return
    }
    // The page holds it only because the last load took it, its hand-back still pending (a second reload inside the
    // grace): the holder and the hand-back stay, and the new load is armed again.
    if (!page.isFocused()) {
      cancelHandBack()
      follow(focused)
    }
    cancelLimit()
    armedPages.add(page)
    armedLimit = clock.setTimeout(() => {
      armedLimit = undefined
      onStop()
    }, LOAD_ARMED_LIMIT_MS)
  }
  const giveBack = (): void => {
    handBack = undefined
    const back = holder
    if (!armedPages.has(page)) follow(null)
    // Read when it runs: a surface that lost focus to the page may have taken it back already.
    if (back === null || !page.isFocused() || back.isDestroyed()) return
    if (!deps.windowFocused() || !deps.mayReceive(back)) return
    back.focus()
  }
  const onFocus: PlainListener = () => {
    if (holder === null || !armedPages.has(page)) return
    cancelHandBack()
    handBack = clock.setTimeout(giveBack, LOAD_FOCUS_GRACE_MS)
  }
  const onPress: PressListener = (_event, input) => {
    if (typeof input?.type === 'string' && PRESSES.has(input.type)) disarm()
  }

  page.on('did-start-navigation', onStart)
  page.on('focus', onFocus)
  page.on('did-stop-loading', onStop)
  page.on('did-fail-load', onFail)
  page.on('before-mouse-event', onPress)
  page.on('input-event', onPress)
  return {
    allowFocus: disarm,
    dispose(): void {
      disarm()
      page.removeListener('did-start-navigation', onStart)
      page.removeListener('focus', onFocus)
      page.removeListener('did-stop-loading', onStop)
      page.removeListener('did-fail-load', onFail)
      page.removeListener('before-mouse-event', onPress)
      page.removeListener('input-event', onPress)
    }
  }
}
