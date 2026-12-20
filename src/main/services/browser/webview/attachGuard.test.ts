// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({ mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { FORWARDED_EVENT_ALLOW_LIST, holdGuest, installWebviewAttachGuard, shieldGuest, snapshotListeners, stripForwarders, onDidAttach, onGuestCreated, onWillAttach, type AttachGuardDeps, type GuardedContents, type HeldGuest, type StrippableGuest } from './attachGuard'
import { AttachTickets, WEBVIEW_SRC_PREFIX } from './attachTickets'
import { BROWSER_WEB_PREFERENCES_LINUX } from '../browserWebPreferences'

const session = { name: 'browser' }
/** What Electron's element sends for a `<webview>` with only `src` set (`web-view-impl.ts` buildParams). */
const UNSET_ATTRIBUTES = { instanceId: 3, partition: '', useragent: '', httpreferrer: '', allowpopups: false, nodeintegration: false, nodeintegrationinsubframes: false, plugins: false, disablewebsecurity: false, preload: '', webpreferences: '', blinkfeatures: '', disableblinkfeatures: '' }
const host = { id: 7, getType: () => 'window', on: vi.fn(), once: vi.fn() } as unknown as GuardedContents
let nextId = 100
/** A guest: a real event emitter with the methods the hold uses. */
const makeGuest = () => {
  const g = Object.assign(new EventEmitter(), { id: nextId++, session, isDestroyed: () => false, close: vi.fn(), setWindowOpenHandler: vi.fn() })
  return { guest: g as unknown as HeldGuest & { close: Mock }, raw: g, listeners: () => g.listeners('will-navigate') as Array<(e: { preventDefault(): void }) => void> }
}

describe('the A3 <webview> attach guard', () => {
  let deps: AttachGuardDeps<string>
  let deferred: Array<() => void>
  let withdraw: Mock<() => void>
  let ticket: string
  beforeEach(() => {
    vi.clearAllMocks()
    deferred = []
    withdraw = vi.fn<() => void>()
    const tickets = new AttachTickets<string, HeldGuest>({ newId: () => '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4', setTimer: () => 0 as never, clearTimer: () => undefined })
    ticket = tickets.issue({ hostId: 7, windowId: 1, panelId: 'browser-panel-1', session, profile: 'p' })
    deps = { tickets, isMainHost: () => true, expectWebview: vi.fn(() => withdraw), platform: 'linux', defer: (run) => deferred.push(run) }
  })

  const attempt = (src: unknown, prefs: Record<string, unknown> = { nodeIntegration: true, preload: '/evil.js', webSecurity: false, sandbox: false, contextIsolation: false }, params: Record<string, unknown> = {}) => {
    const event = { preventDefault: vi.fn() }
    const allParams = { ...UNSET_ATTRIBUTES, src, ...params }
    const ok = onWillAttach(deps, host, event, prefs, allParams)
    return { ok, event, prefs, params: allParams }
  }

  it('approves its ticket and writes the frozen literal over every key the element asked for', () => {
    const { ok, event, prefs, params } = attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    expect(ok).toBe(true)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(prefs).toEqual({ ...BROWSER_WEB_PREFERENCES_LINUX, session, plugins: false, disablePopups: true })
    expect(prefs).not.toHaveProperty('preload')
    expect(params.src).toBe('about:blank')
    for (const key of ['partition', 'useragent', 'httpreferrer']) expect(params).not.toHaveProperty(key)
    expect(prefs.webviewTag).toBe(false)
    expect(prefs.sandbox).toBe(true)
    for (const key of ['preload', 'partition', 'zoomFactor']) expect(prefs).not.toHaveProperty(key)
    expect(deps.expectWebview).toHaveBeenCalledExactlyOnceWith(session)
    expect(withdraw).not.toHaveBeenCalled()
    deferred.forEach((run) => run())
    expect(withdraw).toHaveBeenCalledOnce()
  })

  it.each([
    ['preload', 'file:///evil.js'],
    ['nodeintegration', true],
    ['nodeintegrationinsubframes', true],
    ['plugins', true],
    ['disablewebsecurity', true],
    ['allowpopups', true],
    ['webpreferences', 'webviewTag=yes, nodeIntegration=yes'],
    ['blinkfeatures', 'X'],
    ['disableblinkfeatures', 'X'],
    ['useragent', 'evil'],
    ['httpreferrer', 'https://evil.test/'],
    ['partition', 'persist:other'],
    ['someFutureAttribute', 'on']
  ])('G-01: refuses an element that sets %s, before its ticket is spent', (key, value) => {
    const { ok, event } = attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`, undefined, { [key]: value })
    expect(ok).toBe(false)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(mockLogger.warn).toHaveBeenLastCalledWith('Refused a <webview> attach', { reason: `attribute ${key} set`, hostId: 7 })
    expect(deps.expectWebview).not.toHaveBeenCalled()
    expect(attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`).ok).toBe(true)
  })

  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', 'view-source:https://a.test/', 'https://a.test/', '', 'about:blank'])(
    'G-03: refuses src %j',
    (src) => {
      expect(attempt(src).ok).toBe(false)
      expect(deps.expectWebview).not.toHaveBeenCalled()
    }
  )

  it('refuses and logs: no ticket, a used ticket, a non-main host', () => {
    expect(attempt('about:blank').event.preventDefault).toHaveBeenCalled()
    expect(mockLogger.warn).toHaveBeenLastCalledWith('Refused a <webview> attach', { reason: 'src is not a ticket', hostId: 7 })
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    expect(attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`).ok).toBe(false)
    expect(mockLogger.warn).toHaveBeenLastCalledWith('Refused a <webview> attach', { reason: 'ticket already used', hostId: 7 })
    deps = { ...deps, isMainHost: () => false }
    expect(attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`).ok).toBe(false)
    expect(mockLogger.warn).toHaveBeenLastCalledWith('Refused a <webview> attach', { reason: 'not a main window', hostId: 7 })
    expect(deps.expectWebview).toHaveBeenCalledOnce()
  })

  it('closes (on the next turn) and logs a guest that was created or attached without an approval', () => {
    const { guest: created } = makeGuest()
    expect(onGuestCreated(deps, created)).toBe(false)
    deferred.forEach((run) => run())
    expect(created.close).toHaveBeenCalledOnce()
    deferred = []
    const { guest } = makeGuest()
    expect(onDidAttach(deps, host, guest)).toBe(false)
    expect(mockLogger.error).toHaveBeenCalled()
    expect(guest.close).not.toHaveBeenCalled()
    deferred.forEach((run) => run())
    expect(guest.close).toHaveBeenCalledOnce()
  })

  it('a guest created after its approval goes to the ticket, held until a tab takes it', () => {
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    const { guest, raw, listeners } = makeGuest()
    expect(onGuestCreated(deps, guest)).toBe(true)
    expect(raw.setWindowOpenHandler).toHaveBeenCalledOnce()
    expect(raw.setWindowOpenHandler.mock.calls[0]?.[0]()).toEqual({ action: 'deny' })
    expect(listeners()).toHaveLength(1)
    expect(onDidAttach(deps, host, guest)).toBe(true)
    expect(deps.tickets.take(ticket, 7, 'browser-panel-1')?.guest).toBe(guest)
    expect(listeners()).toHaveLength(0)
  })

  it('an approval whose guest was never created is disarmed on the next turn', () => {
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    deferred.forEach((run) => run())
    expect(onGuestCreated(deps, makeGuest().guest)).toBe(false)
  })

  // Documentation, not proof: this rebuilds Electron's check locally to show what the shield relies on. The proof is
  // browser-webview-shield.e2e.ts on the real engine; scripts/check-guest-view-choke.mjs checks the engine source.
  it('G-05 (documentation): the shield makes a copy of Electron\'s host check refuse every guest call, and cannot be undone', () => {
    const host7 = { id: 7 }
    const guest = { hostWebContents: host7 } as { hostWebContents: unknown }
    // Electron 46 `getGuestForFrame`: every host call, property read and write passes this test first.
    const hostMayCall = (sender: unknown): boolean => guest.hostWebContents === sender
    expect(hostMayCall(host7)).toBe(true)
    shieldGuest(guest)
    expect(hostMayCall(host7)).toBe(false)
    expect(guest.hostWebContents).toBeNull()
    expect(() => Object.defineProperty(guest, 'hostWebContents', { value: host7 })).toThrow(TypeError)
    expect(() => {
      'use strict'
      guest.hostWebContents = host7
    }).toThrow(TypeError)
    expect(guest.hostWebContents).toBeNull()
  })

  it('a created guest is shielded before it is bound, even one the guard then closes', () => {
    const { guest } = makeGuest()
    expect(onGuestCreated(deps, guest)).toBe(false)
    expect((guest as unknown as { hostWebContents: unknown }).hostWebContents).toBeNull()
  })

  it('G-09: the strip removes every forwarder added after creation outside the allow-list, and keeps the rest', () => {
    const { raw } = makeGuest()
    const appHook = vi.fn()
    raw.on('console-message', appHook) // present at creation: an app hook, kept
    const release = holdGuest(raw as unknown as HeldGuest) // the guard's own listener, kept
    const before = snapshotListeners(raw as unknown as StrippableGuest)
    const forwarder = vi.fn()
    // What Electron's createGuest adds: one forwarder per <webview> event, plus two more.
    for (const name of ['console-message', 'context-menu', 'page-title-updated', 'load-commit', 'did-fail-load', 'will-navigate', 'will-frame-navigate', '-ipc-message-host', 'some-future-event', 'did-attach', 'did-stop-loading', '-will-enter-html-full-screen', 'leave-html-full-screen', 'enter-html-full-screen']) raw.on(name, forwarder)
    raw.once('found-in-page', forwarder)
    const stripped = stripForwarders(raw as unknown as StrippableGuest, before)
    expect(stripped.sort()).toEqual(['-ipc-message-host', 'console-message', 'context-menu', 'did-fail-load', 'enter-html-full-screen', 'found-in-page', 'load-commit', 'page-title-updated', 'some-future-event', 'will-frame-navigate', 'will-navigate'])
    for (const name of stripped) expect(raw.listeners(name)).not.toContain(forwarder)
    expect(raw.listeners('console-message')).toEqual([appHook])
    expect(raw.listeners('will-navigate')).toHaveLength(1)
    // A9, G-18: Electron's element leaves its own full screen on the forwarded `leave-html-full-screen`.
    for (const name of ['did-attach', 'did-stop-loading', '-will-enter-html-full-screen', 'leave-html-full-screen']) expect(raw.listeners(name)).toEqual([forwarder])
    release()
  })

  it('G-09: the allow-list carries no event that holds page data', () => {
    for (const leaky of ['console-message', 'context-menu', 'page-title-updated', 'page-favicon-updated', 'load-commit', 'did-fail-load', 'did-navigate', 'did-frame-navigate', 'did-navigate-in-page', 'did-start-navigation', 'did-redirect-navigation', 'will-navigate', 'will-frame-navigate', '-ipc-message-host', 'update-target-url', 'found-in-page', 'devtools-open-url']) {
      expect(FORWARDED_EVENT_ALLOW_LIST.has(leaky), leaky).toBe(false)
    }
  })

  it('G-09: a guest attached through the guard is stripped at did-attach-webview', () => {
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    const { guest, raw } = makeGuest()
    onGuestCreated(deps, guest)
    const forwarder = vi.fn()
    raw.on('console-message', forwarder)
    expect(onDidAttach(deps, host, guest)).toBe(true)
    expect(raw.listeners('console-message')).toEqual([])
    expect(mockLogger.info).toHaveBeenCalledWith('Stripped the <webview> event forwarders', { hostId: 7, events: 1 })
  })

  it('A9, G-18: a kept guest is handed to onAttached after the strip, so its full-screen listeners stay; a refused one never is', () => {
    const onAttached = vi.fn((_hostId: number, g: HeldGuest) => {
      ;(g as unknown as EventEmitter).on('enter-html-full-screen', () => undefined)
    })
    deps = { ...deps, onAttached }
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    const { guest, raw } = makeGuest()
    onGuestCreated(deps, guest)
    expect(onDidAttach(deps, host, guest)).toBe(true)
    expect(onAttached).toHaveBeenCalledExactlyOnceWith(7, guest)
    expect(raw.listenerCount('enter-html-full-screen')).toBe(1)
    onAttached.mockClear()
    expect(onDidAttach(deps, host, makeGuest().guest)).toBe(false)
    expect(onAttached).not.toHaveBeenCalled()
  })

  it('G-10, G-11: a second attach closes the guest on the next turn, unless main armed a remount, once', () => {
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    const { guest, raw } = makeGuest()
    onGuestCreated(deps, guest)
    onDidAttach(deps, host, guest)
    raw.emit('did-attach')
    expect(deps.tickets.armRemount(7, raw.id)).toBe(true)
    raw.emit('did-attach')
    deferred.forEach((run) => run())
    expect(raw.close).not.toHaveBeenCalled()
    raw.emit('did-attach')
    expect(raw.close).not.toHaveBeenCalled()
    deferred.forEach((run) => run())
    expect(raw.close).toHaveBeenCalledOnce()
    expect(mockLogger.warn).toHaveBeenCalledWith('Closed a <webview> guest that attached a second time')
  })

  it('a destroyed guest leaves its window\'s live guests', () => {
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    const { guest, raw } = makeGuest()
    onGuestCreated(deps, guest)
    onDidAttach(deps, host, guest)
    raw.emit('destroyed')
    expect(deps.tickets.armRemount(7, raw.id)).toBe(false)
    expect(deps.tickets.closeHost(7)).toBe(0)
  })

  it('G-19: a committed host navigation, a renderer crash or its end closes its guests; a started (maybe cancelled) navigation does not', () => {
    let created: ((e: unknown, c: GuardedContents) => void) | undefined
    const app = { on: vi.fn((_e: 'web-contents-created', l: (e: unknown, c: GuardedContents) => void) => { created = l }) }
    installWebviewAttachGuard(app, deps)
    const hostEvents = new EventEmitter()
    created?.({}, Object.assign(hostEvents, { id: 7, getType: () => 'window' }) as unknown as GuardedContents)
    const open = (): ReturnType<typeof makeGuest> => {
      const t = deps.tickets.issue({ hostId: 7, windowId: 1, panelId: 'p', session, profile: 'p' })
      onWillAttach(deps, host, { preventDefault: vi.fn() }, {}, { ...UNSET_ATTRIBUTES, src: `${WEBVIEW_SRC_PREFIX}${t}` })
      const made = makeGuest()
      onGuestCreated(deps, made.guest)
      onDidAttach(deps, host, made.guest)
      return made
    }
    const a = open()
    // A navigation the window's guard cancels starts and never commits: the guests stay.
    hostEvents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    hostEvents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    expect(a.raw.close).not.toHaveBeenCalled()
    hostEvents.emit('did-navigate')
    expect(a.raw.close).toHaveBeenCalledOnce()
    const b = open()
    hostEvents.emit('render-process-gone')
    expect(b.raw.close).toHaveBeenCalledOnce()
    const c = open()
    hostEvents.emit('destroyed')
    expect(c.raw.close).toHaveBeenCalledOnce()
    expect(mockLogger.info).toHaveBeenCalledWith('Closed the <webview> guests of a window', { hostId: 7, why: 'destroyed', closed: 1 })
  })

  it('a guest whose creation the guard did not see is closed at attach, not stripped blind', () => {
    const t = deps.tickets.issue({ hostId: 7, windowId: 1, panelId: 'p', session, profile: 'p' })
    onWillAttach(deps, host, { preventDefault: vi.fn() }, {}, { ...UNSET_ATTRIBUTES, src: `${WEBVIEW_SRC_PREFIX}${t}` })
    const { guest, raw } = makeGuest()
    deps.tickets.created(guest, holdGuest(guest))
    const own = (): void => undefined
    raw.on('-run-dialog', own)
    expect(onDidAttach(deps, host, guest)).toBe(false)
    expect(raw.listeners('-run-dialog')).toContain(own)
    expect(raw.close).not.toHaveBeenCalled()
    deferred.forEach((run) => run())
    expect(raw.close).toHaveBeenCalledOnce()
    expect(mockLogger.error).toHaveBeenCalledWith('Closed a <webview> guest whose creation the guard did not see', undefined, { hostId: 7 })
  })

  it('the hold refuses navigation (logged) until released', () => {
    const { guest, listeners } = makeGuest()
    const release = holdGuest(guest)
    const event = { preventDefault: vi.fn() }
    listeners()[0]?.(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(mockLogger.warn).toHaveBeenCalledWith('Blocked a <webview> guest navigation before its tab took it')
    release()
    expect(listeners()).toHaveLength(0)
  })

  it('installs on every new webContents and revokes a destroyed host', () => {
    let created: ((e: unknown, c: GuardedContents) => void) | undefined
    const app = { on: vi.fn((_e: 'web-contents-created', l: (e: unknown, c: GuardedContents) => void) => { created = l }) }
    installWebviewAttachGuard(app, deps)
    const contents = { id: 9, getType: () => 'window', on: vi.fn(), once: vi.fn() }
    created?.({}, contents as unknown as GuardedContents)
    expect(contents.on.mock.calls.map((c) => c[0])).toEqual(['will-attach-webview', 'did-attach-webview', 'did-navigate', 'render-process-gone'])
    expect(contents.once.mock.calls[0]?.[0]).toBe('destroyed')
    const { raw } = makeGuest()
    created?.({}, Object.assign(raw, { getType: () => 'webview' }) as unknown as GuardedContents)
    expect(raw.setWindowOpenHandler).toHaveBeenCalledOnce()
  })
})
