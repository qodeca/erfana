// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The minimal `<webview>` attach guard of engine plan A3 – a subset of the attach gate S4
 * (`docs/engine/plan/03-app-migration.md` § 3.4: L1 ticket, L2 `src`, L3 preferences by name,
 * L4 main-kind host, L5 registry slot). It runs app-wide: every `webContents` refuses an attach
 * unless all of these hold, and every refusal is logged.
 *
 *  - the host is a main-kind app window (`appWebContents`);
 *  - the element sets no attribute but `src` (L2, deny by default: `preload`, `nodeintegration`,
 *    `webpreferences`, `allowpopups`, `partition`, `useragent`, `blinkfeatures` and any later one);
 *  - its `src` is a ticket issued for that window, not used, not expired (`attachTickets`);
 *  - then nothing the element asked for survives: every preference key is deleted and the frozen
 *    browser literal is written by name, with the tab's session, `plugins: false`, `disablePopups: false`,
 *    `transparent: false` and no preload. A guest is see-through by default: a page that sets no background would
 *    show its black text on Erfana's dark panel, not on white as in every browser. Pop-ups are not disabled in Chromium: a page's open reaches the tab's window-open
 *    handler (`popups/TabWindowOpen.ts`), which allows it into a tab that adopts Chromium's
 *    `webContents` or blocks it with "Pop-up blocked", as on the native view (owner decision A8-Q2);
 *    the `allowpopups` attribute stays refused, so the window cannot choose this;
 *    `partition`, the user agent and the referrer go; `src` becomes plain `about:blank`, so the
 *    ticket never reaches the page or its history.
 *
 * The guest's own `web-contents-created` turn is let through by one registry expectation
 * (`browserSessionRegistry.expectWebview`), withdrawn on the next turn whether used or not. In that
 * turn the guard binds the guest to its ticket by identity and holds it ({@link holdGuest}): until a
 * tab takes it, it opens no window and navigates nowhere, like any `webContents` under the app-wide
 * baseline (`utils/webContentsBaseline.ts`).
 *
 * The guest shield (L6, {@link shieldGuest}) is installed in the same turn, before anything can call,
 * and at `did-attach-webview` the event strip (L7, {@link stripForwarders}) cuts the page events
 * Electron copies to the window.
 */
import { logger } from '../../LoggingService'
import { buildBrowserWebPreferences } from '../browserWebPreferences'
import type { AttachTickets, GuestLike } from './attachTickets'
import type { Session } from 'electron'

/** What the guard holds a guest with until a tab takes it. */
export interface HeldGuest extends GuestLike {
  setWindowOpenHandler(handler: () => { action: 'deny' }): void
  on(event: 'will-navigate', listener: (event: { preventDefault(): void }) => void): unknown
  on(event: 'did-attach' | 'destroyed', listener: () => void): unknown
  removeListener(event: 'will-navigate', listener: (event: { preventDefault(): void }) => void): unknown
}

/** What the guard needs of a `webContents`. */
export interface GuardedContents {
  readonly id: number
  getType(): string
  on(event: 'will-attach-webview', listener: (event: { preventDefault(): void }, webPreferences: Record<string, unknown>, params: Record<string, unknown>) => void): unknown
  on(event: 'did-attach-webview', listener: (event: unknown, guest: HeldGuest) => void): unknown
  on(event: 'did-navigate', listener: () => void): unknown
  on(event: 'render-process-gone', listener: () => void): unknown
  once(event: 'destroyed', listener: () => void): unknown
}

export interface AttachGuardDeps<P> {
  readonly tickets: AttachTickets<P, HeldGuest>
  /** Whether `contents` is a main-kind app window's `webContents`. */
  readonly isMainHost: (contents: GuardedContents) => boolean
  readonly expectWebview: (session: object) => () => void
  readonly platform: NodeJS.Platform
  /** The next turn (`setImmediate`): a refusal or a withdraw never runs inside Electron's callback. */
  readonly defer: (run: () => void) => void
}

/** Replace `prefs` with the frozen browser literal for `session`, key by key (the element's keys are deleted, never merged). */
export function writeGuestPreferences(prefs: Record<string, unknown>, session: object, platform: NodeJS.Platform): void {
  for (const key of Object.keys(prefs)) delete prefs[key]
  Object.assign(prefs, buildBrowserWebPreferences(session as Session, platform), { plugins: false, disablePopups: false, transparent: false })
}

/** The element attributes Electron always sends: the instance id and `src` (checked as a ticket). */
const EXPECTED_PARAMS = new Set(['instanceId', 'src'])

/** The first attribute the element set beyond {@link EXPECTED_PARAMS}, by name, or `null`. Unset attributes arrive as `false`, `''` or nothing. */
export function unexpectedParam(params: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(params)) {
    if (EXPECTED_PARAMS.has(key)) continue
    if (value === undefined || value === null || value === false || value === '') continue
    return key
  }
  return null
}

/** `will-attach-webview` on `host`: approve and rewrite, or refuse (logged). */
export function onWillAttach<P>(deps: AttachGuardDeps<P>, host: GuardedContents, event: { preventDefault(): void }, prefs: Record<string, unknown>, params: Record<string, unknown>): boolean {
  const refuse = (reason: string): false => {
    event.preventDefault()
    logger.warn('Refused a <webview> attach', { reason, hostId: host.id })
    return false
  }
  if (!deps.isMainHost(host)) return refuse('not a main window')
  const extra = unexpectedParam(params)
  if (extra !== null) return refuse(`attribute ${extra} set`)
  const approval = deps.tickets.approve(host.id, params.src)
  if (!approval.ok) return refuse(approval.reason)
  writeGuestPreferences(prefs, approval.binding.session, deps.platform)
  params.src = 'about:blank'
  delete params.partition
  delete params.useragent
  delete params.httpreferrer
  const withdraw = deps.expectWebview(approval.binding.session)
  deps.defer(() => {
    withdraw()
    deps.tickets.disarm()
  })
  return true
}

/** Listeners the guard itself adds to a guest: the strip never removes them. */
const ownListeners = new WeakSet<object>()

/**
 * The page events Electron may still copy to the window (L7 allow-list): the element's own lifecycle
 * (`did-attach`, `destroyed`, `close`, `render-process-gone`, focus) and the
 * loading steps, none of which carries page data. Not `load-commit` or `did-fail-load`: they carry
 * sub-frame URLs (an OAuth code, threat T6). Not `-will-enter-html-full-screen`: on it the element makes itself the
 * window's full-screen element, and a page would cover Erfana's address bar and notices (OD-4, 025-FR-019, threat
 * T24). Without it a page in full screen fills its own box. `focus` and `blur` are not forwarded by Electron; the
 * app's own hooks use them (`pageClipboardMarks`).
 */
export const FORWARDED_EVENT_ALLOW_LIST: ReadonlySet<string> = new Set([
  'did-attach',
  'destroyed',
  'close',
  'render-process-gone',
  '-focus-change',
  'did-start-loading',
  'did-stop-loading',
  'dom-ready',
  'did-finish-load',
  'focus',
  'blur'
])

/** What the strip needs of a guest's event emitter. */
export interface StrippableGuest {
  eventNames(): Array<string | symbol>
  rawListeners(event: string | symbol): AnyListener[]
  removeListener(event: string | symbol, listener: (...args: never[]) => void): unknown
}

type AnyListener = (...args: never[]) => unknown
type ListenerSnapshot = ReadonlyMap<string | symbol, ReadonlySet<AnyListener>>

/**
 * Every listener `guest` has now, per event: taken when the guest is created, before Electron's `<webview>`
 * code adds its forwarders. It keeps what was added before it: Electron's own `_init` listeners
 * (`-will-add-new-contents`, `-add-new-contents`, `-run-dialog` – the engine runs `_init` before it emits
 * `web-contents-created`) and the app's `web-contents-created` handlers installed before this guard
 * (`registerWebContentsBaseline`'s `will-navigate`, `watchPageClipboard`'s focus and blur). A handler
 * installed after the guard would lose its listeners at the strip: install new ones before
 * `installWebviewHost`. `browser-webview-shield.e2e.ts` checks the kept listeners on a real guest.
 */
export function snapshotListeners(guest: StrippableGuest): ListenerSnapshot {
  return new Map(guest.eventNames().map((name) => [name, new Set(guest.rawListeners(name))]))
}

/**
 * The event strip (engine plan S4, L7; `04-security.md` § 4.3, threat T6). Between the guest's creation
 * and `did-attach-webview`, Electron's `createGuest` adds one forwarder per `<webview>` event (34 on
 * Electron 46), plus `-ipc-message-host` and `will-frame-navigate`, each sending the page's event –
 * console text, context-menu selection, titles, sub-frame URLs – to the window. Every listener added
 * in that span on an event outside {@link FORWARDED_EVENT_ALLOW_LIST} is removed, deny by default, so a
 * forwarder a later Electron adds is cut too; listeners present at creation and the guard's own stay.
 * The tab's own listeners come later, when a tab takes the guest. Returns the stripped event names.
 */
export function stripForwarders(guest: StrippableGuest, before: ListenerSnapshot): string[] {
  const stripped: string[] = []
  for (const name of guest.eventNames()) {
    if (typeof name === 'string' && FORWARDED_EVENT_ALLOW_LIST.has(name)) continue
    const kept = before.get(name)
    for (const listener of guest.rawListeners(name)) {
      if (kept?.has(listener) === true || ownListeners.has(listener)) continue
      guest.removeListener(name, listener as (...args: never[]) => void)
      if (!stripped.includes(String(name))) stripped.push(String(name))
    }
  }
  return stripped
}

/** Each guest's listeners at creation, for the strip at `did-attach-webview`. */
const snapshots = new WeakMap<object, ListenerSnapshot>()

/** Hold `guest` until a tab takes it: window opens denied, navigations refused. Returns the release (the open handler is replaced by the tab's own). */
export function holdGuest(guest: HeldGuest): () => void {
  guest.setWindowOpenHandler(() => ({ action: 'deny' }))
  const refuse = (event: { preventDefault(): void }): void => {
    logger.warn('Blocked a <webview> guest navigation before its tab took it')
    event.preventDefault()
  }
  ownListeners.add(refuse)
  guest.on('will-navigate', refuse)
  return () => {
    guest.removeListener('will-navigate', refuse)
  }
}

/**
 * The guest shield (engine plan S4, L6; `docs/engine/plan/04-security.md` § 4.4, threat T5). The main
 * renderer owns the `<webview>` element, whose methods and properties (`loadURL`, `executeJavaScript`,
 * `insertCSS`, `sendInputEvent`, `openDevTools`, `downloadURL`, `print`, `setUserAgent`, the zoom and
 * audio setters, … – Electron 46 has 72 names) each reach this guest through one Electron check:
 * `getGuestForFrame` in Electron's `lib/browser/guest-view-manager.ts` refuses the call ("Access
 * denied") unless `guest.hostWebContents === event.sender`. An own, non-configurable
 * `hostWebContents` that is always `null` makes that check refuse every host call, property read
 * and property write – the whole list, including names a later Electron adds – while main keeps
 * calling the guest's methods directly (no flag, no gap across an `await`). Erfana itself never
 * reads a guest's `hostWebContents`; the tab knows its window from the ticket.
 */
export function shieldGuest(guest: object): void {
  Object.defineProperty(guest, 'hostWebContents', { get: () => null, enumerable: false, configurable: false })
}

/**
 * Attach once (engine plan S4, L11; threat T7). A guest attaches to its `<webview>` once. A second
 * attach – the window put its Surface Embed token on another `<embed>` (measured on the own engine:
 * a raw `<embed type="application/x-chromium-surface-embed">` with a tab's `data-content-id` attaches
 * that tab's page to it) – closes the guest on the next turn, never inside Electron's callback, unless
 * main armed a remount for it ({@link AttachTickets.armRemount}). A destroyed guest leaves the window's
 * live guests.
 */
export function watchAttaches<P>(deps: AttachGuardDeps<P>, guest: HeldGuest): void {
  let attaches = 0
  const onAttach = (): void => {
    attaches += 1
    if (attaches === 1) return
    if (deps.tickets.takeRemount(guest.id)) {
      logger.info('Let an armed <webview> remount through')
      return
    }
    logger.warn('Closed a <webview> guest that attached a second time')
    deps.defer(() => {
      if (!guest.isDestroyed()) guest.close()
    })
  }
  const onGone = (): void => deps.tickets.forget(guest)
  ownListeners.add(onAttach)
  ownListeners.add(onGone)
  guest.on('did-attach', onAttach)
  guest.on('destroyed', onGone)
}

/** A `<webview>` guest was created: shield it, bind it to the armed ticket and hold it, or close it (logged). */
export function onGuestCreated<P>(deps: AttachGuardDeps<P>, guest: HeldGuest): boolean {
  shieldGuest(guest)
  snapshots.set(guest, snapshotListeners(guest as unknown as StrippableGuest))
  const release = holdGuest(guest)
  watchAttaches(deps, guest)
  if (deps.tickets.created(guest, release) !== null) return true
  logger.error('Closed a <webview> guest created outside the guard')
  deps.defer(() => {
    if (!guest.isDestroyed()) guest.close()
  })
  return false
}

/** `did-attach-webview` on `host`: the guest goes to its ticket, or is closed (logged). */
export function onDidAttach<P>(deps: AttachGuardDeps<P>, host: GuardedContents, guest: HeldGuest): boolean {
  if (deps.tickets.attached(host.id, guest) !== null) {
    const before = snapshots.get(guest)
    snapshots.delete(guest)
    if (before === undefined) {
      // No creation turn was seen, so nothing tells Electron's own listeners from the forwarders: stripping
      // all of them would break the guest's dialogs and new windows, keeping them would leak. Close it.
      logger.error('Closed a <webview> guest whose creation the guard did not see', undefined, { hostId: host.id })
      deps.defer(() => {
        if (!guest.isDestroyed()) guest.close()
      })
      return false
    }
    // Electron's own `did-attach` listener runs before this one (it emits `did-attach-webview`) and has
    // already called `loadURL(src)`, so the forwarders of that first load (did-start-navigation and the
    // like) fired before the strip. That first load is plain `about:blank`, never the ticket: the
    // `did-attach` closure in Electron's `guest-view-manager.ts` reads the same `params` object that
    // `onWillAttach` rewrote (`src = 'about:blank'`, no user agent, no referrer). The page loads later.
    const stripped = stripForwarders(guest as unknown as StrippableGuest, before)
    logger.info('Stripped the <webview> event forwarders', { hostId: host.id, events: stripped.length })
    return true
  }
  logger.error('Closed a <webview> guest that attached outside the guard', undefined, { hostId: host.id })
  deps.defer(() => {
    if (!guest.isDestroyed()) guest.close()
  })
  return false
}

/** Guard every `webContents` the app creates from now on (call before the first window). */
export function installWebviewAttachGuard<P>(app: { on(event: 'web-contents-created', listener: (event: unknown, contents: GuardedContents) => void): unknown }, deps: AttachGuardDeps<P>): void {
  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() === 'webview') onGuestCreated(deps, contents as unknown as HeldGuest)
    contents.on('will-attach-webview', (event, prefs, params) => {
      onWillAttach(deps, contents, event, prefs, params)
    })
    contents.on('did-attach-webview', (_e, guest) => {
      onDidAttach(deps, contents, guest)
    })
    // Lifetime (L9): a window whose document is replaced or whose renderer dies loses its guests and tickets.
    const id = contents.id
    const closeGuests = (why: string) => (): void => {
      const closed = deps.tickets.closeHost(id)
      if (closed > 0) logger.info('Closed the <webview> guests of a window', { hostId: id, why, closed })
    }
    // `did-navigate` is a committed main-frame, cross-document navigation (a reload too). Not
    // `did-start-navigation`: it fires before `will-navigate`, so a navigation the window's own guard
    // cancels (a dropped file, a hostile `location.href =`) would still close every browser tab.
    contents.on('did-navigate', closeGuests('navigation'))
    contents.on('render-process-gone', closeGuests('renderer gone'))
    contents.once('destroyed', closeGuests('destroyed'))
  })
}
