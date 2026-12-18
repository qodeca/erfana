// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser tab's routing state (spec 025, 025-FR-014, 025-FR-025,
 * 025-FR-047 to 025-FR-053, 025-FR-065; ADR 0011 decisions 11–16; spec change
 * S-29).
 *
 * One pure reducer, run by main's routers and mirrored in the renderer:
 * `reduceRouting(state, event)` returns the next state and the effects the
 * caller performs (start or discard a capture, unfreeze, move focus, show a
 * note). Time arrives in events (`now`, from the injected clock), so the
 * reducer never reads a clock.
 *
 * While keyboard focus is in the tab exactly one of five states applies –
 * browse, pick, menu, dialog, toolbar ({@link routingMode}); with focus
 * elsewhere the tab is `out` and receives no key. {@link routeKey} decides
 * where one key press goes in each state. The status bar's mode label
 * (025-FR-065) is not worded here: the renderer derives the place
 * (`pickPlace`) and `selectModeCopy.ts` words it (plan D20).
 */
import {
  isImeComposing,
  isKeyPress,
  isMacPlatform,
  isZoomAction,
  matchBrowserKey,
  matchMacEditRole,
  matchPickKey,
  matchMenuKey,
  matchReservedKey,
  type BrowserKeyAction,
  type BrowserKeyInput,
  type MacEditRole,
  type PickKeyAction,
  type ReservedKey
} from './browserKeys'
import { KEY_MOVE_END_TEXT } from '../selectMode/selectModeCopy'

/** Page clicks are ignored this long after a row above the page appears or goes (025-FR-047). */
export const CLICK_GUARD_MS = 500

/**
 * The double-click interval when the operating system's is not known.
 * Electron does not expose the system setting; 500 ms is the Windows default
 * and longer than the macOS and GNOME defaults, so a real double-click is
 * always inside it.
 */
export const DEFAULT_DOUBLE_CLICK_MS = 500

/** Fixed status-slot notes, with how long each shows (025-FR-025 to 025-FR-027, 025-FR-048). */
export const STATUS_NOTES = Object.freeze({
  loadAPage: { text: 'Load a page to use Select mode', ms: 4000 },
  /** Only when no keyboard start target exists either (plan D29). */
  moveTheMouse: { text: 'Nothing to select here yet – move the mouse over the page', ms: 4000 },
  pageMoved: { text: 'The page moved – click again', ms: 4000 },
  topOfPage: { text: KEY_MOVE_END_TEXT.topOfPage, ms: 4000 },
  backAtStart: { text: KEY_MOVE_END_TEXT.backAtStart, ms: 4000 },
  noChild: { text: KEY_MOVE_END_TEXT.noChild, ms: 4000 },
  firstSibling: { text: KEY_MOVE_END_TEXT.firstSibling, ms: 4000 },
  lastSibling: { text: KEY_MOVE_END_TEXT.lastSibling, ms: 4000 },
  elementGone: { text: 'That element is gone – select again', ms: 4000 }
} as const)
export type StatusNote = keyof typeof STATUS_NOTES

/** The notice when the page itself navigates while the menu is open (025-FR-053). */
export const PAGE_CHANGED_NOTICE = 'The page changed – select the element again'

export type FocusPlace = 'out' | 'page' | 'toolbar'
export type PickSurface = 'none' | 'menu' | 'dialog'
/** Why the tab is `out` with pick mode on, for the banner (025-FR-065). */
export type OutReason = 'none' | 'menuClosedOnLeave' | 'dialogKept'
export type RoutingMode = 'out' | 'browse' | 'pick' | 'menu' | 'dialog' | 'toolbar'

export interface RoutingState {
  readonly focus: FocusPlace
  readonly pick: boolean
  readonly surface: PickSurface
  readonly frozen: boolean
  /** An element is highlighted under the mouse. */
  readonly highlighted: boolean
  /** A pick was confirmed and its capture is being taken ("Capturing…"). */
  readonly capturing: boolean
  /** A web page is loaded (not an empty tab or an Erfana page), so pick mode may start. */
  readonly pageLoaded: boolean
  readonly outReason: OutReason
  /** Focus came back from outside with pick on: the next page click only focuses (025-FR-048). */
  readonly firstClickOnlyFocuses: boolean
  /** Page clicks, Enter and the second Ctrl/Cmd+E before this time are dropped (click guard, S-29). */
  readonly clickGuardUntil: number
  /** Clicks before this time are the rest of the double-click that confirmed a pick (025-FR-049). */
  readonly ignoreClicksUntil: number
  /**
   * Key confirms before this time are the rest of a double press that sent (025-FR-049, 025-FR-060); a new outline
   * (the pointer moved onto an element) ends it, so a deliberate pick right after a send confirms.
   */
  readonly ignoreKeyConfirmsUntil: number
  /** The page navigated while the dialog was open (025-FR-053): the dialog stays, pick mode is off. */
  readonly dialogAfterReload: boolean
}

export const INITIAL_ROUTING_STATE: RoutingState = Object.freeze({
  focus: 'out',
  pick: false,
  surface: 'none',
  frozen: false,
  highlighted: false,
  capturing: false,
  pageLoaded: false,
  outReason: 'none',
  firstClickOnlyFocuses: false,
  clickGuardUntil: 0,
  ignoreClicksUntil: 0,
  ignoreKeyConfirmsUntil: 0,
  dialogAfterReload: false
})

export type RoutingEvent =
  | { readonly type: 'pageLoaded'; readonly loaded: boolean }
  | { readonly type: 'focusPage'; readonly from: 'outside' | 'tab' }
  | { readonly type: 'focusToolbar' }
  | { readonly type: 'focusOut' }
  /** The **Select mode** toggle. */
  | { readonly type: 'pickButton' }
  /** Ctrl/Cmd+E with page focus: starts pick mode, or picks at once (025-FR-028); `select` as for `enter`. */
  | { readonly type: 'pickShortcut'; readonly now: number; readonly select?: boolean }
  /** Esc with page focus in pick mode. */
  | { readonly type: 'pickEsc' }
  | { readonly type: 'hover'; readonly element: boolean }
  /**
   * Enter in pick mode. With `select` (the tab draws the "…" bubble, owner decisions 2026-12-16) it only selects the
   * outlined element; without, it confirms at once – the tab cannot draw a bubble (Wayland).
   */
  | { readonly type: 'enter'; readonly now: number; readonly select?: boolean }
  /** A primary click on the page area; `doubleClickMs` is the OS double-click interval; `select` as for `enter`. */
  | { readonly type: 'pageClick'; readonly now: number; readonly doubleClickMs: number; readonly select?: boolean }
  /**
   * Open the Select menu for what is selected: a click on the "…" bubble (`doubleClickMs` given – the rest of a
   * double-click must not close the menu), or a key (Enter on the selected element, Shift+F10, the Menu key).
   */
  | { readonly type: 'openMenu'; readonly now: number; readonly doubleClickMs?: number }
  /** **Select this element** from a pointer right-click: selects at once (025-FR-057). */
  | { readonly type: 'contextMenuPick' }
  | { readonly type: 'captureReady' }
  | { readonly type: 'captureFailed' }
  /** Main froze the page after a shortcut pick's hints finished (025-FR-028). */
  | { readonly type: 'frozen' }
  | { readonly type: 'menuClose'; readonly reason: 'esc' | 'toolbarClick' | 'focusAddress' | 'f6' | 'shiftF6' }
  | { readonly type: 'dialogOpen' }
  | { readonly type: 'dialogClose' }
  /** The capture was sent; `doubleClickMs` is the double-press interval a stray second confirm falls in. */
  | { readonly type: 'sent'; readonly now: number; readonly doubleClickMs: number }
  /** The page committed a new document by itself (script, link, redirect). */
  | { readonly type: 'pageNavigated' }
  /** A browser key navigated or closed the tab, the tab was hidden, or the page crashed or hung. */
  | { readonly type: 'endSilently' }
  /** A row above the page appeared or went (025-FR-047). */
  | { readonly type: 'rowShift'; readonly now: number; readonly pointerOverPage: boolean }

export type FocusTarget = 'page' | 'address' | 'pickButton' | 'previousZoneLast'

export type RoutingEffect =
  /**
   * Confirm: take the capture; main freezes the page after its reads (plan D10). `forSelected`: for what is selected
   * (`openMenu`) – the selected element or words, not whatever is under the press.
   */
  | { readonly type: 'startCapture'; readonly forSelected?: boolean }
  /**
   * A key confirm with nothing outlined: main outlines the keyboard start
   * target (the focused element, else the first one in view) and confirms it,
   * or shows the `moveTheMouse` note when there is none (plan D29).
   */
  | { readonly type: 'seedThenConfirm' }
  /** Select the element clicked, or the outlined one for a key: its outline stays and the "…" bubble shows; no capture. */
  | { readonly type: 'select' }
  | { readonly type: 'discardCapture' }
  | { readonly type: 'unfreeze' }
  | { readonly type: 'pickMode'; readonly on: boolean }
  | { readonly type: 'note'; readonly note: StatusNote }
  | { readonly type: 'notice'; readonly text: typeof PAGE_CHANGED_NOTICE }
  | { readonly type: 'focus'; readonly target: FocusTarget }
  /** The page click was not delivered (browse: click guard). */
  | { readonly type: 'dropClick' }

export interface RoutingResult {
  readonly state: RoutingState
  readonly effects: readonly RoutingEffect[]
}

/** Which of the five states applies, or `out` (025-FR-014). */
export function routingMode(s: RoutingState): RoutingMode {
  if (s.focus === 'out') return 'out'
  if (s.surface !== 'none') return s.surface
  if (s.focus === 'toolbar') return 'toolbar'
  return s.pick ? 'pick' : 'browse'
}

const result = (state: RoutingState, ...effects: RoutingEffect[]): RoutingResult => ({ state, effects })

/** Close the menu or dialog without sending: discard the capture, unfreeze. */
function closeSurface(s: RoutingState, effects: RoutingEffect[]): RoutingState {
  if (s.surface !== 'none' || s.capturing) effects.push({ type: 'discardCapture' })
  if (s.frozen) effects.push({ type: 'unfreeze' })
  return { ...s, surface: 'none', frozen: false, capturing: false, dialogAfterReload: false }
}

/** End pick mode and close everything without sending and without a notice (025-FR-052). */
function endPick(s: RoutingState): RoutingResult {
  const effects: RoutingEffect[] = []
  const closed = closeSurface(s, effects)
  if (s.pick) effects.push({ type: 'pickMode', on: false })
  return { state: { ...closed, pick: false, highlighted: false, outReason: 'none', firstClickOnlyFocuses: false }, effects }
}

function startPick(s: RoutingState): RoutingResult {
  if (!s.pageLoaded) return result(s, { type: 'note', note: 'loadAPage' })
  const state = { ...s, pick: true, focus: 'page' as const, outReason: 'none' as const, firstClickOnlyFocuses: false }
  return result(state, { type: 'pickMode', on: true }, { type: 'focus', target: 'page' })
}

/**
 * Confirm the highlighted element by Enter, Shift+F10, the Menu key or the
 * second Ctrl/Cmd+E (S-29: the click guard applies). With nothing outlined,
 * main seeds the keyboard start target and confirms it (plan D29).
 */
function confirmByKey(s: RoutingState, now: number, select = false): RoutingResult {
  if (s.capturing) return result(s)
  // The second Enter of a double press that sent (Explain pressed twice): like the second press of a double-click
  // that confirmed a pick (025-FR-049), it is the same act – nothing new outlined since – so it is dropped silently;
  // it would otherwise start a new capture where the send left nothing to see (025-FR-060).
  if (now < s.ignoreKeyConfirmsUntil) return result(s)
  if (now < s.clickGuardUntil) return result(s, { type: 'note', note: 'pageMoved' })
  if (!s.highlighted) return result(s, { type: 'seedThenConfirm' })
  if (select) return result(s, { type: 'select' })
  return result({ ...s, capturing: true }, { type: 'startCapture' })
}

/**
 * Open the Select menu for what is selected (owner decisions 2026-12-16): the same guards as a confirm – a capture
 * already being taken, the after-send double press (keys), the click guard – then the capture starts. A bubble click
 * gives the page focus, as a page click does, and starts the double-click window that keeps its second press from
 * closing the menu.
 */
function openMenu(s: RoutingState, now: number, doubleClickMs: number | undefined): RoutingResult {
  if (!s.pick || s.surface !== 'none' || s.focus === 'out' || s.capturing) return result(s)
  if (doubleClickMs === undefined) {
    if (s.focus !== 'page' || now < s.ignoreKeyConfirmsUntil) return result(s)
    if (now < s.clickGuardUntil) return result(s, { type: 'note', note: 'pageMoved' })
    return result({ ...s, capturing: true }, { type: 'startCapture', forSelected: true })
  }
  const focused = { ...s, focus: 'page' as const, firstClickOnlyFocuses: false }
  if (now < s.clickGuardUntil) return result(focused, { type: 'note', note: 'pageMoved' })
  return result({ ...focused, capturing: true, ignoreClicksUntil: now + doubleClickMs }, { type: 'startCapture', forSelected: true })
}

/**
 * Whether a primary press now would confirm a pick – Select mode on, no menu
 * or dialog, focus not outside the tab, and no first-click rule, click guard,
 * double-click window or capture in the way ({@link pageClick}'s confirm
 * branch). The mouse router holds such a press until it knows whether it is
 * a click or a drag that selects text (#530 "Click and selection").
 */
export function pressConfirms(s: RoutingState, now: number): boolean {
  const mode = routingMode(s)
  if (!s.pick || mode === 'out' || mode === 'menu' || mode === 'dialog' || s.firstClickOnlyFocuses) return false
  return now >= s.clickGuardUntil && now >= s.ignoreClicksUntil && !s.capturing
}

function pageClick(s: RoutingState, now: number, doubleClickMs: number, select = false): RoutingResult {
  const mode = routingMode(s)
  if (mode === 'dialog') return result(s)
  if (mode === 'out') {
    // A click from outside the tab only gives the page focus in pick mode (025-FR-048).
    const back = { ...s, focus: 'page' as const, outReason: 'none' as const, firstClickOnlyFocuses: false }
    if (s.surface === 'dialog') return result({ ...s, focus: 'page', outReason: 'none' })
    return s.pick ? result(back) : pageClick(back, now, doubleClickMs, select)
  }
  if (mode === 'menu') {
    if (now < s.ignoreClicksUntil) return result(s)
    const effects: RoutingEffect[] = []
    return { state: { ...closeSurface(s, effects), focus: 'page' }, effects }
  }
  const focused = { ...s, focus: 'page' as const }
  if (!s.pick) return now < s.clickGuardUntil ? result(focused, { type: 'dropClick' }) : result(focused)
  if (s.firstClickOnlyFocuses) return result({ ...focused, firstClickOnlyFocuses: false })
  if (now < s.clickGuardUntil) return result(focused, { type: 'note', note: 'pageMoved' })
  if (now < s.ignoreClicksUntil || s.capturing) return result(focused)
  // The click only selects: no capture and no menu until the bubble is clicked.
  if (select) return result(focused, { type: 'select' })
  return result({ ...focused, capturing: true, ignoreClicksUntil: now + doubleClickMs }, { type: 'startCapture' })
}

function closeMenu(s: RoutingState, reason: Extract<RoutingEvent, { type: 'menuClose' }>['reason']): RoutingResult {
  if (s.surface !== 'menu') return result(s)
  const effects: RoutingEffect[] = []
  const closed = closeSurface(s, effects)
  if (reason === 'esc') return { state: { ...closed, focus: 'page' }, effects }
  const target: FocusTarget | null =
    reason === 'focusAddress' ? 'address' : reason === 'f6' ? 'pickButton' : reason === 'shiftF6' ? 'previousZoneLast' : null
  if (target !== null) effects.push({ type: 'focus', target })
  return { state: { ...closed, focus: 'toolbar' }, effects }
}

function focusOut(s: RoutingState): RoutingResult {
  if (s.surface === 'dialog') return result({ ...s, focus: 'out', outReason: 'dialogKept' })
  const effects: RoutingEffect[] = []
  const wasMenu = s.surface === 'menu'
  const closed = closeSurface(s, effects)
  const outReason: OutReason = wasMenu && s.pick ? 'menuClosedOnLeave' : 'none'
  return { state: { ...closed, focus: 'out', outReason }, effects }
}

function pageNavigated(s: RoutingState): RoutingResult {
  if (s.surface === 'dialog') {
    const effects: RoutingEffect[] = []
    if (s.frozen) effects.push({ type: 'unfreeze' })
    if (s.pick) effects.push({ type: 'pickMode', on: false })
    return { state: { ...s, pick: false, frozen: false, highlighted: false, dialogAfterReload: true }, effects }
  }
  const hadMenu = s.surface === 'menu'
  const ended = endPick(s)
  return hadMenu ? { ...ended, effects: [...ended.effects, { type: 'notice', text: PAGE_CHANGED_NOTICE }] } : ended
}

/** The next routing state and the effects to perform for one event. */
export function reduceRouting(s: RoutingState, e: RoutingEvent): RoutingResult {
  switch (e.type) {
    case 'pageLoaded':
      return e.loaded ? result({ ...s, pageLoaded: true }) : endPickAndUnload(s)
    case 'focusPage': {
      const firstClickOnlyFocuses = e.from === 'outside' && s.pick && s.surface === 'none'
      return result({ ...s, focus: 'page', outReason: 'none', firstClickOnlyFocuses })
    }
    case 'focusToolbar':
      return result({ ...s, focus: 'toolbar', outReason: 'none', firstClickOnlyFocuses: false })
    case 'focusOut':
      return focusOut(s)
    case 'pickButton':
      if (s.surface === 'menu') return closeMenu(s, 'toolbarClick')
      if (s.surface === 'dialog') return result(s)
      return s.pick ? endPick(s) : startPick(s)
    case 'pickShortcut':
      if (routingMode(s) === 'browse') return startPick(s)
      return routingMode(s) === 'pick' ? confirmByKey(s, e.now, e.select === true) : result(s)
    case 'pickEsc':
      return routingMode(s) === 'pick' ? endPick(s) : result(s)
    case 'hover':
      // Accepted (#530 L4): a pointer jitter that outlines the element again also ends the interval – 500 ms is short.
      return result({ ...s, highlighted: s.pick && e.element, ignoreKeyConfirmsUntil: e.element ? 0 : s.ignoreKeyConfirmsUntil })
    case 'enter':
      return routingMode(s) === 'pick' ? confirmByKey(s, e.now, e.select === true) : result(s)
    case 'pageClick':
      return pageClick(s, e.now, e.doubleClickMs, e.select === true)
    case 'openMenu':
      return openMenu(s, e.now, e.doubleClickMs)
    case 'contextMenuPick':
      if (!s.pageLoaded || s.capturing || s.surface !== 'none') return result(s)
      return result(
        { ...s, pick: true, focus: 'page', capturing: true, outReason: 'none' },
        ...(s.pick ? [] : [{ type: 'pickMode', on: true } as const]),
        { type: 'startCapture' }
      )
    case 'captureReady':
      return s.capturing ? result({ ...s, capturing: false, surface: 'menu' }) : result(s)
    case 'captureFailed':
      return result({ ...s, capturing: false })
    case 'frozen':
      return s.surface === 'none' ? result(s, { type: 'unfreeze' }) : result({ ...s, frozen: true })
    case 'menuClose':
      return closeMenu(s, e.reason)
    case 'dialogOpen':
      return s.surface === 'menu' ? result({ ...s, surface: 'dialog' }) : result(s)
    case 'dialogClose': {
      if (s.surface !== 'dialog') return result(s)
      const effects: RoutingEffect[] = []
      return { state: { ...closeSurface(s, effects), focus: s.focus === 'out' ? 'out' : 'page' }, effects }
    }
    case 'sent': {
      // Select mode stays on after a send (#509, plan D24); only the page resumes.
      const effects: RoutingEffect[] = s.frozen ? [{ type: 'unfreeze' }] : []
      // Accepted (#530 L5): an element outlined before a late `sent` lands takes no Enter for up to 500 ms – it is short.
      const ignoreKeyConfirmsUntil = e.now + e.doubleClickMs
      const state = { ...s, surface: 'none' as const, frozen: false, highlighted: false, dialogAfterReload: false, ignoreKeyConfirmsUntil }
      return { state, effects }
    }
    case 'pageNavigated':
      return pageNavigated(s)
    case 'endSilently':
      return endPick(s)
    case 'rowShift':
      return e.pointerOverPage ? result({ ...s, clickGuardUntil: e.now + CLICK_GUARD_MS }) : result(s)
  }
}

/** An empty tab or an Erfana page: pick mode is unavailable there (025-FR-025). */
function endPickAndUnload(s: RoutingState): RoutingResult {
  const ended = endPick(s)
  return { ...ended, state: { ...ended.state, pageLoaded: false } }
}

/** Where one key press goes (025-FR-047 to 025-FR-051). */
export type KeyRoute =
  /** Deliver to the page. */
  | { readonly to: 'page' }
  /** Deliver to the focused Erfana control (toolbar field, menu, dialog) or the IME composition. */
  | { readonly to: 'focused' }
  /** Leave to the operating system (Cmd+Tab, Alt+Tab, Alt+F4, the Windows key). */
  | { readonly to: 'os' }
  /** Nobody receives it. */
  | { readonly to: 'drop' }
  | { readonly to: 'erfana'; readonly key: ErfanaKey }

export type ErfanaKey =
  | { readonly kind: 'browser'; readonly action: BrowserKeyAction }
  | { readonly kind: 'reserved'; readonly key: ReservedKey }
  | { readonly kind: 'pick'; readonly action: PickKeyAction }
  | { readonly kind: 'macEdit'; readonly action: MacEditRole }
  | { readonly kind: 'exitFullscreen' }

export interface KeyRouteContext {
  /** A popup window: no pick, address bar or new tab (025-FR-014). */
  readonly popup?: boolean
  /** Page fullscreen or pointer lock is active (025-FR-019). */
  readonly fullscreenOrPointerLock?: boolean
  /** Matches Erfana's focus-panel shortcuts (reserved keys). */
  readonly focusPanelKeys?: (input: BrowserKeyInput) => boolean
}

const POPUP_DEAD_KEYS: ReadonlySet<BrowserKeyAction> = new Set(['pick', 'focusAddress', 'newTab'])

function routeReserved(key: ReservedKey, mode: RoutingMode, platform: string): KeyRoute {
  if (key.kind === 'os') {
    const performed = isMacPlatform(platform) && key.action !== 'system'
    return performed ? { to: 'erfana', key: { kind: 'reserved', key } } : { to: 'os' }
  }
  const f6 = key.action === 'focusNextZone' || key.action === 'focusPreviousZone'
  if (f6 && mode === 'dialog') return { to: 'drop' }
  return { to: 'erfana', key: { kind: 'reserved', key } }
}

function routeBrowserKey(action: BrowserKeyAction, mode: RoutingMode, popup: boolean): KeyRoute {
  if (popup && POPUP_DEAD_KEYS.has(action)) return { to: 'drop' }
  if (mode === 'menu' && (action === 'pick' || action === 'find' || isZoomAction(action))) return { to: 'drop' }
  if (mode === 'toolbar' && action === 'pick') return { to: 'drop' }
  return { to: 'erfana', key: { kind: 'browser', action } }
}

/** The route for keys that match nothing above, by state. */
function routeOther(input: BrowserKeyInput, mode: RoutingMode, platform: string): KeyRoute {
  switch (mode) {
    case 'browse':
      return { to: 'page' }
    case 'pick': {
      const action = matchPickKey(input, platform)
      return action === null ? { to: 'drop' } : { to: 'erfana', key: { kind: 'pick', action } }
    }
    case 'menu':
      return matchMenuKey(input, platform) === null ? { to: 'drop' } : { to: 'focused' }
    default:
      return { to: 'focused' }
  }
}

/**
 * Where a key event goes in the current state. Key releases and auto-repeats
 * of keys Erfana consumed are dropped by the router, which remembers them; a
 * release reaching this function routes like any key with no binding.
 */
export function routeKey(
  s: RoutingState,
  input: BrowserKeyInput,
  platform: string,
  ctx: KeyRouteContext = {}
): KeyRoute {
  const mode = routingMode(s)
  if (mode === 'out') return { to: 'focused' }
  if (!isKeyPress(input)) return routeOther({ ...input, key: '', code: '' }, mode, platform)
  if (isImeComposing(input)) return mode === 'pick' ? { to: 'drop' } : mode === 'browse' ? { to: 'page' } : { to: 'focused' }
  if (ctx.fullscreenOrPointerLock === true && input.key === 'Escape') {
    return { to: 'erfana', key: { kind: 'exitFullscreen' } }
  }
  const reserved = matchReservedKey(input, platform, ctx.focusPanelKeys)
  if (reserved !== null) return routeReserved(reserved, mode, platform)
  if (mode === 'dialog') return { to: 'focused' }
  const browser = matchBrowserKey(input, platform)
  if (browser !== null) return routeBrowserKey(browser, mode, ctx.popup === true)
  const edit = matchMacEditRole(input, platform)
  if (edit !== null && mode === 'browse') return { to: 'erfana', key: { kind: 'macEdit', action: edit } }
  return routeOther(input, mode, platform)
}

