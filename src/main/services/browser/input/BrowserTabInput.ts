// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The input side of one browser tab, in main (spec 025, 025-FR-014,
 * 025-FR-019, 025-FR-047 to 025-FR-052; ADR 0011 decisions 11–16; solution
 * design § 7).
 *
 * Holds the tab's routing state – the shared pure reducer
 * (`shared/browser/routingState.ts`), which the renderer mirrors – and wires
 * the page's input to it:
 *
 * - the key router ({@link BrowserKeyRouter}) on `before-input-event`, and
 *   the mouse router ({@link BrowserMouseRouter}) on `before-mouse-event`;
 * - where keyboard focus is: the page's own `focus` / `blur`, and the
 *   renderer's reports of toolbar focus and of where focus came from (the
 *   first-click rule applies only to focus from outside the tab);
 * - the click guard: {@link BrowserTabInput.recordRowShift} when the page
 *   area moved because a row above it appeared or went;
 * - page full screen, so Esc exits it before the page sees it.
 *
 * Keys Erfana acts on are performed here or handed to the owning window:
 * browser keys and reserved keys go out as `browser-tab:forwardedKey`
 * actions (ADR 0011 decision 14), Ctrl/Cmd+E and the pick keys run through
 * the reducer, and the macOS Edit roles and application keys run in main
 * (`macAppRoles.ts`). A browser key that navigates or closes the tab ends
 * pick mode silently first (025-FR-052).
 *
 * The page view ignores the application menu's shortcuts while focused, so
 * Erfana's app shortcuts never fire from a page (025-FR-047).
 *
 * Reducer effects this module does not perform itself – capture start and
 * discard, unfreeze, the page-changed notice, toolbar focus targets – go to
 * {@link BrowserTabInputDeps.onEffect} and to the attached pick pipeline
 * (`pick/BrowserTabPick.ts`), which perform them.
 */
import type { Clock } from '../../../../shared/clock'
import {
  isLeavingAction,
  type BrowserKeyAction,
  type BrowserKeyInput,
  type PickKeyAction, type PickRefineMove,
  type ReservedKey
} from '../../../../shared/browser/browserKeys'
import {
  DEFAULT_DOUBLE_CLICK_MS,
  INITIAL_ROUTING_STATE,
  reduceRouting,
  routeKey,
  routingMode,
  type KeyRouteContext,
  type RoutingEffect,
  type RoutingEvent,
  type RoutingState
} from '../../../../shared/browser/routingState'
import type { ForwardedKeyAction, PickEvent } from '../../../../shared/ipc/browser-tab-schema'
import { logger } from '../../LoggingService'
import { BrowserKeyRouter, type KeyRouteActions, type PreventableEvent } from './browserKeyRouter'
import { BrowserMouseRouter, type RoutedMouseInput, type RouterClickPoint, type RouterSelected, type RouterSelection } from './browserMouseRouter'
import type { ToolbarKeyTarget } from './appWindowBrowserKeys'
import { reportConfirm } from './confirmLog'
import { performMacAppKey, performMacEditRole, type EditableContents, type MacAppKeyTargets } from './macAppRoles'

/**
 * The isolated world the full-screen exit runs in: the page's own
 * `document.exitFullscreen` may be replaced by the page, the isolated world's
 * cannot. Distinct from the preview's worlds (997–999).
 */
export const EXIT_FULLSCREEN_WORLD_ID = 996

/** Leaves page full screen and the pointer lock; runs in {@link EXIT_FULLSCREEN_WORLD_ID}. */
const EXIT_FULLSCREEN_SCRIPT =
  'if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); if (document.pointerLockElement) document.exitPointerLock();'

type Listener = (...args: unknown[]) => void

/** The page `webContents` surface the tab's input needs. */
export interface TabInputContents extends EditableContents {
  on(event: string, listener: Listener): unknown
  removeListener(event: string, listener: Listener): unknown
  focus(): void
  isFocused(): boolean
  isDestroyed(): boolean
  setIgnoreMenuShortcuts(ignore: boolean): void
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: Array<{ code: string }>, userGesture?: boolean): Promise<unknown>
  /** Electron's `sendInputEvent`: the held press of a Select-mode drag, replayed to the page (#530). */
  sendInputEvent?(event: { type: 'mouseDown'; x: number; y: number; button: 'left'; clickCount: number }): void
  /** The page's current main frame (Electron's `WebFrameMain`); null while there is none. */
  readonly mainFrame?: { readonly processId: number; readonly routingId: number } | null
}

/** What the tab's input tells the owning window. */
export interface TabInputEvents {
  forwardedKey(action: ForwardedKeyAction): void
  /** The page gained (true) or lost (false) keyboard focus. */
  pageFocus(focused: boolean): void
  /** Pick mode on or off, and the status-slot notes. */
  pick(event: PickEvent): void
}

export interface BrowserTabInputDeps {
  readonly tabId: string
  readonly contents: TabInputContents
  /** `process.platform`. */
  readonly platform: string
  readonly clock: Pick<Clock, 'now'>
  readonly events: TabInputEvents
  readonly macAppKeys: MacAppKeyTargets
  /** The operating system's double-click interval, when known. */
  readonly doubleClickMs?: number
  /** Matches Erfana's focus-panel shortcuts (reserved keys). */
  readonly focusPanelKeys?: (input: BrowserKeyInput) => boolean
  /** Zoom the page (025-FR-008); the zoom keys do nothing without it. */
  readonly zoom?: (step: 'in' | 'out' | 'reset') => void
  /** The arrows in pick mode (025-FR-027; Left and Right #530). */
  readonly refine?: (move: PickRefineMove) => void
  /** Reducer effects this module does not perform itself. */
  readonly onEffect?: (effect: RoutingEffect) => void
  /** A pick menu or dialog opened (`true`) or the last one closed (`false`): site requests wait meanwhile (S-28). */
  readonly onSurface?: (open: boolean) => void
  /**
   * Give OS keyboard focus to the owning window's own `webContents`. The
   * toolbar can take on-screen focus (Cmd/Ctrl+L) while the OS still sends
   * keys to the page view; this pulls them back (025-AC-071).
   */
  readonly focusWindow?: () => void
  /** Whether `url`, just committed, is the blank document before the tab's first page: there is nothing to select in it. */
  readonly isBlankStart?: (url: string) => boolean
  /**
   * Whether the page view is in its window now (`BrowserTab.isAttached`). Without it every page blur is read
   * as the page's own: see {@link BrowserTabInput} `onPageBlur`.
   */
  readonly pageInWindow?: () => boolean
  /**
   * Give the page keyboard focus again once it is back in its window (`BrowserTab.focusPage`), unless focus moves
   * elsewhere first: an Erfana overlay or a tab switch took the focused page out of its window.
   */
  readonly refocusWhenShown?: () => void
  /** A page press while the window's menu layer shows a menu: `true` when it closed the menu (the press is dropped). */
  readonly layerMenuPress?: () => boolean
  /**
   * Whether the window's menu layer has a menu open (#530 slice 12): the Select menu drawn above the live page takes
   * the keyboard there, so the page's blur is focus moving to the tab's own surface – see `onPageBlur`.
   */
  readonly layerMenuOpen?: () => boolean
  /**
   * Given on the `<webview>` host only, where the page is an element of Erfana's window. Its `webContents` says it is
   * focused even while a toolbar button is, and sends no `blur` (measured, Electron 46), so page focus is what the
   * window reports ({@link BrowserTabInput.reportElementFocus}), and `focus` moves the window's focus to the element.
   * Menus and dialogs over the page are DOM there: a blur under an open Select menu is read as with the layer.
   */
  readonly pageElement?: { focus(): void }
  /** Called just before the routing's `focus` effect or the mouse router moves focus into the page (`page/focusSourceLog.ts`). */
  readonly focusMoved?: (source: 'routing' | 'mouse', context: { readonly shown: boolean }) => void
}

/** What the routers ask about Select mode's selection: the mouse router's part, and the keys'. */
export interface TabInputSelected extends RouterSelected {
  /**
   * What a confirm key does now (`menuKey`: Shift+F10 or the Menu key, else Enter): `select` the outlined element,
   * `open` the Select menu for what is selected, or null – no bubble here, the key confirms at once.
   */
  keyConfirm(menuKey: boolean): 'select' | 'open' | null
  /** Esc: take the selection away; false when there was none (Esc then ends Select mode). */
  dismiss(): boolean
}

/** The tab's pick pipeline, attached after the routers exist (`pick/BrowserPicks.ts`). */
export interface TabInputPick {
  /** Pick mode went on or off. */
  mode(on: boolean): void
  refine(move: PickRefineMove): void
  /** The arrow moves pressed before now while any still runs, else null: a confirm key waits for them. */
  readonly walking?: () => Promise<void> | null
  /** The page's text selection in Select mode (#530), for the mouse router. */
  readonly selection?: RouterSelection
  /** The pick's click point, armed for a click decided after its release (#530). */
  readonly clickPoint?: RouterClickPoint
  /** What Select mode has selected and its "…" bubble (owner decisions 2026-12-16, `pick/pickSelected.ts`). */
  readonly selected?: TabInputSelected
  /** A reducer effect the routers do not perform (capture start and discard, unfreeze). */
  onEffect(effect: RoutingEffect): void
}

export class BrowserTabInput implements ToolbarKeyTarget {
  private routing: RoutingState = INITIAL_ROUTING_STATE
  private fullscreen = false
  private toolbarFocused = false
  /** The renderer's word on where the next page focus comes from. */
  private nextFocusOrigin: 'outside' | 'toolbar' | null = null
  private readonly keys: BrowserKeyRouter
  private readonly mouse: BrowserMouseRouter
  private readonly listeners: Array<[string, Listener]> = []
  private disposed = false
  private pick: TabInputPick | null = null
  /** The page document (its main frame) that last held keyboard focus or committed; null before either. */
  private focusDocument: string | null = null

  constructor(private readonly deps: BrowserTabInputDeps) {
    const actions: KeyRouteActions = {
      browserKey: (action) => this.browserKey(action),
      reservedKey: (key) => this.reservedKey(key),
      pickKey: (action) => this.pickKey(action),
      macEdit: (role) => performMacEditRole(deps.contents, role),
      exitFullscreen: () => this.exitFullscreen()
    }
    this.keys = new BrowserKeyRouter({
      platform: deps.platform,
      state: () => this.routing,
      context: () => this.keyContext(),
      actions
    })
    this.mouse = new BrowserMouseRouter({
      state: () => this.routing,
      dispatch: (event) => this.dispatch(event),
      now: () => deps.clock.now(),
      doubleClickMs: deps.doubleClickMs ?? DEFAULT_DOUBLE_CLICK_MS,
      mac: deps.platform === 'darwin',
      focusPage: () => this.focusPageNow('mouse'),
      replayPress: (at) => {
        if (!deps.contents.isDestroyed()) deps.contents.sendInputEvent?.({ type: 'mouseDown', x: at.x, y: at.y, button: 'left', clickCount: 1 })
      },
      selection: () => this.pick?.selection ?? null,
      clickPoint: () => this.pick?.clickPoint ?? null,
      selected: () => this.pick?.selected ?? null,
      layerMenuPress: deps.layerMenuPress
    })
    deps.contents.setIgnoreMenuShortcuts(true)
    this.listen('before-input-event', (event: PreventableEvent, input: BrowserKeyInput) => this.onKey(event, input))
    this.listen('before-mouse-event', (event: PreventableEvent, mouse: RoutedMouseInput) => this.mouse.handle(event, mouse))
    if (deps.pageElement === undefined) {
      this.listen('focus', () => this.onPageFocus())
      this.listen('blur', () => this.onPageBlur())
    }
    this.listen('enter-html-full-screen', () => {
      this.fullscreen = true
    })
    this.listen('leave-html-full-screen', () => {
      this.fullscreen = false
    })
    this.listen('did-navigate', (_event: unknown, url: string) => {
      this.focusDocument = this.mainDocument()
      this.dispatch({ type: 'pageLoaded', loaded: url !== '' && this.deps.isBlankStart?.(url) !== true })
    })
  }

  /** The tab's routing state now. */
  state(): RoutingState {
    return this.routing
  }

  /** Run one routing event through the reducer and perform its effects; returns the effects. */
  dispatch(event: RoutingEvent): readonly RoutingEffect[] {
    if (this.disposed) return []
    const { state, effects } = reportConfirm(this.deps.tabId, this.routing, event, reduceRouting(this.routing, event))
    const wasOpen = this.routing.surface !== 'none'
    this.routing = state
    for (const effect of effects) this.perform(effect)
    if (wasOpen !== (state.surface !== 'none')) this.deps.onSurface?.(!wasOpen)
    return effects
  }

  /** The renderer says where keyboard focus comes from as it moves into the page. */
  reportFocusOrigin(from: 'outside' | 'toolbar'): void {
    this.nextFocusOrigin = from
  }

  /** The window says whether the tab's page element has its focus (`<webview>` host; ignored for a native view). */
  reportElementFocus(focused: boolean): void {
    if (this.deps.pageElement === undefined || this.disposed || this.deps.contents.isDestroyed()) return
    if (focused) this.onPageFocus()
    else this.onPageBlur()
  }

  /** The renderer says whether the tab's toolbar (or another Erfana surface of the tab) has focus. */
  reportToolbarFocus(focused: boolean): void {
    this.toolbarFocused = focused
    if (focused) {
      // A closing tab's page is gone: Electron throws on a destroyed webContents, and there is nothing to route.
      if (this.routing.focus === 'toolbar' || this.deps.contents.isDestroyed()) return
      // The page still holds the OS keyboard: move it to the window; the page's blur then routes to the toolbar.
      // A `<webview>` page holds no keyboard of its own: the control that reports has the window's focus already.
      const pageHoldsKeyboard = (): boolean => this.deps.pageElement === undefined && this.deps.contents.isFocused()
      if (pageHoldsKeyboard()) this.deps.focusWindow?.()
      if (!pageHoldsKeyboard()) this.dispatch({ type: 'focusToolbar' })
      return
    }
    if (this.routing.focus === 'toolbar') this.dispatch({ type: 'focusOut' })
  }

  /** The page area moved because a row above it appeared or went (click guard, 025-FR-047). */
  recordRowShift(): void {
    this.dispatch({ type: 'rowShift', now: this.deps.clock.now(), pointerOverPage: this.mouse.isPointerOverPage() })
  }

  /** `LayerKeyTarget` (`appWindowBrowserKeys.ts`): the tab's Select menu is open, so a key in the menu layer is this tab's. */
  pickMenuOpen(): boolean {
    return this.routing.surface === 'menu'
  }

  /** {@link ToolbarKeyTarget}: a browser key pressed while this tab's toolbar has focus. */
  toolbarBrowserKey(input: BrowserKeyInput): boolean {
    if (this.routing.focus !== 'toolbar') return false
    const route = routeKey(this.routing, input, this.deps.platform, this.keyContext())
    if (route.to !== 'erfana' || route.key.kind !== 'browser') return false
    this.browserKey(route.key.action)
    return true
  }

  /** Attach the tab's pick pipeline: it gets pick mode, Up and Down, and the effects not performed here. */
  attachPick(pick: TabInputPick): void {
    this.pick = pick
  }

  /** Remove every listener; the tab is closing. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.deps.contents.isDestroyed()) return
    for (const [event, listener] of this.listeners) this.deps.contents.removeListener(event, listener)
  }

  /**
   * Listen to one `webContents` event. Electron types each event's arguments
   * in its own overload; the surface here is the emitter's untyped one, so the
   * listener's own argument types are asserted at this one place.
   */
  private listen<A extends unknown[]>(event: string, typed: (...args: A) => void): void {
    const listener = typed as unknown as Listener
    this.deps.contents.on(event, listener)
    this.listeners.push([event, listener])
  }

  private keyContext(): KeyRouteContext {
    return { fullscreenOrPointerLock: this.fullscreen, focusPanelKeys: this.deps.focusPanelKeys }
  }

  private onKey(event: PreventableEvent, input: BrowserKeyInput): void {
    // A key reaching the page proves page focus, even if the focus event is still on its way.
    if (this.routing.focus !== 'page') this.enterPage()
    this.mouse.key(input)
    this.keys.handle(event, input)
  }

  private onPageFocus(): void {
    this.deps.events.pageFocus(true)
    this.focusDocument = this.mainDocument()
    if (this.routing.focus !== 'page') this.enterPage()
  }

  private enterPage(): void {
    this.focusDocument = this.mainDocument()
    const origin = this.nextFocusOrigin ?? (this.routing.focus === 'toolbar' ? 'toolbar' : 'outside')
    this.nextFocusOrigin = null
    this.dispatch({ type: 'focusPage', from: origin === 'toolbar' ? 'tab' : 'outside' })
  }

  private onPageBlur(): void {
    this.deps.events.pageFocus(false)
    this.keys.reset()
    this.mouse.reset()
    if (this.routing.focus !== 'page') return
    // A navigation that commits a new document moves focus from the old document's widget to the new one's: on
    // Linux a blur, after the new document became the main frame, then a focus. That blur is no focus leaving
    // the tab – routed, it closed an open pick menu as "focus left" and ended pick mode as `navigated` instead of
    // `pageChanged` (025-AC-025). The new document's focus follows; a later blur of the current document routes.
    // A page whose process ended (a crash) has no main document to compare: its blur routes as before.
    const current = this.mainDocument()
    if (this.focusDocument !== null && current !== null && current !== this.focusDocument) return
    // Under an open pick panel or dialog the still image covers the page area: Erfana took the page out of its
    // window and handed the keyboard to its own (`page/TabPageFocus.ts`). That blur is focus moving to
    // the tab's own surface, not leaving the tab. Routed as `focusOut` whenever it beat the panel's own focus
    // report, it closed the panel and dropped its capture, so every command then answered "The capture is no
    // longer held" (UAT, 2026-12-07). Focus that really leaves the tab is the renderer's to report.
    // With the menu layer (#530 slice 12) the page stays live in its window under the Select menu, which the layer
    // draws and focuses: the same move to the tab's own surface. Read as `focusOut`, it dropped the capture the
    // moment the menu showed, and left the menu on screen with nothing behind it.
    // On the `<webview>` host the menu is DOM over the live page: the same move, with neither sign to see.
    if (this.routing.surface !== 'none' && this.surfaceTookKeyboard()) {
      this.dispatch({ type: 'focusToolbar' })
      return
    }
    // With no pick surface open, a page taken out of its window while focused was covered by another Erfana
    // overlay – a toast with no room beside the page, a dialog – or its editor tab was hidden. Focus goes to the
    // window meanwhile and comes back to the page when it is shown again, unless it moves elsewhere first.
    if (this.deps.pageInWindow?.() === false) this.deps.refocusWhenShown?.()
    this.dispatch(this.toolbarFocused ? { type: 'focusToolbar' } : { type: 'focusOut' })
  }

  /** Whether a page blur under an open pick surface is that surface taking the keyboard (see {@link onPageBlur}). */
  private surfaceTookKeyboard(): boolean {
    const { pageInWindow, layerMenuOpen, pageElement } = this.deps
    return pageInWindow?.() === false || layerMenuOpen?.() === true || pageElement !== undefined
  }

  /**
   * The page's main document, as `processId:routingId` of its main frame;
   * null when there is none or it cannot be read – Electron throws for a
   * frame whose process is gone (a crash, a killed hung page).
   */
  private mainDocument(): string | null {
    if (this.deps.contents.isDestroyed()) return null
    try {
      const frame = this.deps.contents.mainFrame
      return frame === undefined || frame === null ? null : `${frame.processId}:${frame.routingId}`
    } catch {
      return null
    }
  }

  private browserKey(action: BrowserKeyAction): void {
    if (action === 'pick') {
      // In Select mode the shortcut is a confirm key, as Enter is (025-FR-028).
      if (routingMode(this.routing) === 'pick') this.confirmKey(false, this.deps.clock.now())
      else this.dispatch({ type: 'pickShortcut', now: this.deps.clock.now() })
      return
    }
    if (action === 'zoomIn' || action === 'zoomOut' || action === 'zoomReset') {
      this.deps.zoom?.(action === 'zoomIn' ? 'in' : action === 'zoomOut' ? 'out' : 'reset')
      return
    }
    // A key that navigates or closes the tab ends pick mode without sending (025-FR-052).
    if (isLeavingAction(action)) this.dispatch({ type: 'endSilently' })
    this.deps.events.forwardedKey(action)
  }

  private reservedKey(key: ReservedKey): void {
    if (key.kind === 'app') {
      this.deps.events.forwardedKey(key.action)
      return
    }
    performMacAppKey(this.deps.macAppKeys, key.action)
  }

  private pickKey(action: PickKeyAction): void {
    const now = this.deps.clock.now()
    // Esc takes the selection away first, then ends Select mode (owner decisions 2026-12-16).
    if (action === 'exitPick') return void (this.pick?.selected?.dismiss() === true || this.dispatch({ type: 'pickEsc' }))
    if (action === 'confirm' || action === 'menu') this.confirmKey(action === 'menu', now)
    // Tab and Shift+Tab leave the page for the next or previous part of the window, as F6 does (#530 "Keys").
    else if (action === 'leave' || action === 'leaveBack') this.deps.events.forwardedKey(action === 'leave' ? 'focusNextZone' : 'focusPreviousZone')
    else if (this.deps.refine !== undefined) this.deps.refine(action)
    else this.pick?.refine(action)
  }

  /**
   * A confirm key in Select mode (owner decisions 2026-12-16): Enter on the outlined element selects it – its "…"
   * bubble appears; Enter on the selected element, Shift+F10 or the Menu key opens the Select menu for it. Where
   * the tab draws no bubble the key confirms at once, as before (plan D11).
   */
  private confirmKey(menuKey: boolean, now: number): void {
    // Keys are taken in the order pressed: arrows still moving the selection first, so the key acts where they end.
    const walking = this.pick?.walking?.() ?? null
    if (walking !== null) return void walking.then(() => this.confirmKey(menuKey, now))
    const intent = this.pick?.selected?.keyConfirm(menuKey) ?? null
    if (intent !== 'open') return void this.dispatch({ type: 'enter', now, ...(intent === 'select' ? { select: true } : {}) })
    // Refused (a guard): the selected words armed for this open are no one's.
    if (!this.dispatch({ type: 'openMenu', now }).some((effect) => effect.type === 'startCapture')) this.pick?.selection?.takeArmed()
  }

  private exitFullscreen(): void {
    this.deps.contents
      .executeJavaScriptInIsolatedWorld(EXIT_FULLSCREEN_WORLD_ID, [{ code: EXIT_FULLSCREEN_SCRIPT }], true)
      .catch((error: unknown) => {
        logger.warn('Browser tab could not leave full screen', { error: error instanceof Error ? error.message : String(error) })
      })
  }

  /** Move keyboard focus into the page, saying which call did (`page/focusSourceLog.ts`). */
  private focusPageNow(source: 'routing' | 'mouse'): void {
    if (this.deps.contents.isDestroyed()) return
    this.deps.focusMoved?.(source, { shown: this.deps.pageInWindow?.() ?? true })
    // One or the other: focusing a `<webview>`'s own `webContents` makes the window lose and regain its focus.
    ;(this.deps.pageElement ?? this.deps.contents).focus()
  }

  private perform(effect: RoutingEffect): void {
    const { tabId, events } = this.deps
    switch (effect.type) {
      case 'pickMode':
        events.pick({ tabId, kind: 'mode', on: effect.on })
        // A press held in Select mode is no longer one: it must not become a drag the mode guards (#530).
        if (!effect.on) this.mouse.reset()
        this.pick?.mode(effect.on)
        return
      case 'note':
        events.pick({ tabId, kind: 'note', note: effect.note })
        return
      case 'focus':
        if (effect.target === 'page' && !this.deps.contents.isDestroyed()) return this.focusPageNow('routing')
        this.deps.onEffect?.(effect)
        return
      case 'dropClick':
        // The mouse router acts on it (the press is not delivered).
        return
      default:
        this.deps.onEffect?.(effect)
        this.pick?.onEffect(effect)
    }
  }
}
