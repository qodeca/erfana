// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

const { mockLogger } = vi.hoisted(() => ({ mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../LoggingService', () => ({ logger: mockLogger }))

import { holdGuest, installWebviewAttachGuard, onDidAttach, onGuestCreated, onWillAttach, type AttachGuardDeps, type GuardedContents, type HeldGuest } from './attachGuard'
import { AttachTickets, WEBVIEW_SRC_PREFIX } from './attachTickets'
import { BROWSER_WEB_PREFERENCES_LINUX } from '../browserWebPreferences'

const session = { name: 'browser' }
const host = { id: 7, getType: () => 'window', on: vi.fn(), once: vi.fn() } as unknown as GuardedContents
let nextId = 100
/** A guest with the methods the hold uses, recording its will-navigate listeners. */
const makeGuest = () => {
  const listeners: Array<(e: { preventDefault(): void }) => void> = []
  const g = {
    id: nextId++,
    session,
    isDestroyed: () => false,
    close: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    on: vi.fn((_e: string, l: (e: { preventDefault(): void }) => void) => { listeners.push(l) }),
    removeListener: vi.fn((_e: string, l: (e: { preventDefault(): void }) => void) => { listeners.splice(listeners.indexOf(l), 1) })
  }
  return { guest: g as unknown as HeldGuest & { close: Mock }, raw: g, listeners }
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
    const allParams = { src, partition: 'persist:other', useragent: 'x', httpreferrer: 'y', ...params }
    const ok = onWillAttach(deps, host, event, prefs, allParams)
    return { ok, event, prefs, params: allParams }
  }

  it('approves its ticket and writes the frozen literal over every key the element asked for', () => {
    const { ok, event, prefs, params } = attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    expect(ok).toBe(true)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(prefs).toEqual({ ...BROWSER_WEB_PREFERENCES_LINUX, session, plugins: false, disablePopups: true })
    expect(prefs).not.toHaveProperty('preload')
    expect(params).toEqual({ src: 'about:blank' })
    expect(deps.expectWebview).toHaveBeenCalledExactlyOnceWith(session)
    expect(withdraw).not.toHaveBeenCalled()
    deferred.forEach((run) => run())
    expect(withdraw).toHaveBeenCalledOnce()
  })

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
    expect(listeners).toHaveLength(1)
    expect(onDidAttach(deps, host, guest)).toBe(true)
    expect(deps.tickets.take(ticket, 7, 'browser-panel-1')?.guest).toBe(guest)
    expect(listeners).toHaveLength(0)
  })

  it('an approval whose guest was never created is disarmed on the next turn', () => {
    attempt(`${WEBVIEW_SRC_PREFIX}${ticket}`)
    deferred.forEach((run) => run())
    expect(onGuestCreated(deps, makeGuest().guest)).toBe(false)
  })

  it('the hold refuses navigation (logged) until released', () => {
    const { guest, listeners } = makeGuest()
    const release = holdGuest(guest)
    const event = { preventDefault: vi.fn() }
    listeners[0]?.(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(mockLogger.warn).toHaveBeenCalledWith('Blocked a <webview> guest navigation before its tab took it')
    release()
    expect(listeners).toHaveLength(0)
  })

  it('installs on every new webContents and revokes a destroyed host', () => {
    let created: ((e: unknown, c: GuardedContents) => void) | undefined
    const app = { on: vi.fn((_e: 'web-contents-created', l: (e: unknown, c: GuardedContents) => void) => { created = l }) }
    installWebviewAttachGuard(app, deps)
    const contents = { id: 9, getType: () => 'window', on: vi.fn(), once: vi.fn() }
    created?.({}, contents as unknown as GuardedContents)
    expect(contents.on.mock.calls.map((c) => c[0])).toEqual(['will-attach-webview', 'did-attach-webview'])
    expect(contents.once.mock.calls[0]?.[0]).toBe('destroyed')
    const { raw } = makeGuest()
    created?.({}, { ...raw, getType: () => 'webview', once: vi.fn() } as unknown as GuardedContents)
    expect(raw.setWindowOpenHandler).toHaveBeenCalledOnce()
  })
})
