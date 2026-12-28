// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The two-step open of a `<webview>` tab (engine plan A3): prepare issues a ticket, create takes the attached guest. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ webContents: { getFocusedWebContents: () => null } }))
vi.mock('../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import type { WebContents } from 'electron'
import { BrowserTabService, type BrowserTabServiceDeps, type WebviewTicketProfile } from './BrowserTabService'
import { fakeHost, fakeView, type FakeHost } from './__test-helpers__/fakeBrowserView'
import { AttachTickets, WEBVIEW_SRC_PREFIX } from './webview/attachTickets'

const SESSION = { name: 'browser' }
let project: { realRoot: string; caseSensitive: boolean } | null
let tickets: AttachTickets<WebviewTicketProfile, WebContents>
let deps: BrowserTabServiceDeps
let service: BrowserTabService
let a: FakeHost

beforeEach(() => {
  project = { realRoot: '/p', caseSensitive: true }
  let n = 0
  tickets = new AttachTickets({ newId: () => `0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c${n++}`, setTimer: () => 0 as never, clearTimer: () => undefined })
  deps = {
    openProfile: vi.fn(async () => ({ projectRoot: '/p', session: SESSION })),
    currentProject: () => project,
    prepareSession: vi.fn(),
    createView: vi.fn((session) => fakeView(session).view),
    expectDevTools: vi.fn(() => () => undefined),
    appAddresses: () => ({ rendererEntry: 'file:///r/index.html', resourcesDir: '/r', devServerOrigin: null }),
    resolveDomain: (h) => h,
    webviewTickets: tickets
  }
  service = new BrowserTabService(deps)
  a = fakeHost()
})

/** Step 1 and the guard's two events, as Electron would run them. */
async function attachGuest(host: FakeHost = a, panelId = 'panel'): Promise<{ ticket: string; guest: WebContents }> {
  const prepared = await service.prepareWebview(host.host, panelId)
  if (!('ticket' in prepared)) throw new Error(prepared.error)
  const hostId = host.host.webContents.id
  expect(tickets.approve(hostId, `${WEBVIEW_SRC_PREFIX}${prepared.ticket}`).ok).toBe(true)
  const guest = fakeView(SESSION).contents as unknown as WebContents
  expect(tickets.created(guest, () => undefined)).not.toBeNull()
  expect(tickets.attached(hostId, guest)).not.toBeNull()
  return { ticket: prepared.ticket, guest }
}

describe('BrowserTabService – the <webview> page host (engine plan A3)', () => {
  it('prepare opens the profile and prepares the session; create wraps the attached guest and builds no native view', async () => {
    const { ticket, guest } = await attachGuest()
    expect(deps.prepareSession).toHaveBeenCalledWith(SESSION)
    const response = await service.create(a.host, 'panel', ticket)
    expect(response).toHaveProperty('tabId')
    const tab = service.list()[0]
    expect(tab?.surface.engine).toBe('webview')
    expect(tab?.contents).toBe(guest)
    expect(deps.createView).not.toHaveBeenCalled()
  })

  it('a fresh tab is not loading while its guest loads the blank document; it is once a page starts', async () => {
    const { ticket, guest } = await attachGuest()
    const page = guest as unknown as { loading: boolean }
    page.loading = true
    await service.create(a.host, 'panel', ticket)
    const tab = service.list()[0]!
    expect(tab.state().loading).toBe(false)
    expect(tab.navigate('https://a.test/', 'address')).toEqual({ ok: true })
    expect(tab.state().loading).toBe(true)
    page.loading = false
    expect(tab.state().loading).toBe(false)
  })

  it('a ticket opens one tab only, and only for its window and panel', async () => {
    const { ticket } = await attachGuest()
    const other = fakeHost()
    expect(await service.create(other.host, 'panel', ticket)).toEqual({ error: 'The page could not attach' })
    expect(await service.create(a.host, 'panel-2', ticket)).toEqual({ error: 'The page could not attach' })
    expect(await service.create(a.host, 'panel', ticket)).toHaveProperty('tabId')
    expect(await service.create(a.host, 'panel', ticket)).toEqual({ error: 'The page could not attach' })
    expect(service.list()).toHaveLength(1)
  })

  it('closes the guest when the project changed between prepare and create', async () => {
    const { ticket, guest } = await attachGuest()
    project = { realRoot: '/q', caseSensitive: true }
    expect(await service.create(a.host, 'panel', ticket)).toEqual({ error: 'The project changed while the browser was starting' })
    expect((guest as unknown as { isDestroyed(): boolean }).isDestroyed()).toBe(true)
  })

  it('prepare passes a profile error through, and is off without tickets (the native-view engine)', async () => {
    project = null
    expect(await service.prepareWebview(a.host, 'panel')).toEqual({ error: 'The project changed while the browser was starting' })
    service = new BrowserTabService({ ...deps, webviewTickets: undefined })
    expect(await service.prepareWebview(a.host, 'panel')).toEqual({ error: 'The <webview> page host is off' })
  })

  it('the view engine refuses a create that carries a ticket, and builds nothing', async () => {
    service = new BrowserTabService({ ...deps, webviewTickets: undefined })
    expect(await service.create(a.host, 'panel', '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4')).toEqual({ error: 'The page could not attach' })
    expect(deps.openProfile).not.toHaveBeenCalled()
    expect(deps.createView).not.toHaveBeenCalled()
    expect(service.list()).toHaveLength(0)
  })

  it('closes the taken guest when building the tab throws', async () => {
    const { ticket, guest } = await attachGuest()
    vi.spyOn(service as unknown as { openTab(): never }, 'openTab').mockImplementation(() => {
      throw new Error('boom')
    })
    await expect(service.create(a.host, 'panel', ticket)).rejects.toThrow('boom')
    expect((guest as unknown as { isDestroyed(): boolean }).isDestroyed()).toBe(true)
  })

  it('engine plan S4: armRemount arms the tab\'s guest for its own window only, and never a native view', async () => {
    const { ticket, guest } = await attachGuest()
    const tabId = ((await service.create(a.host, 'panel', ticket)) as { tabId: string }).tabId
    expect(service.armRemount(fakeHost().host, tabId)).toBe(false)
    expect(service.armRemount(a.host, 'browser-tab-unknown')).toBe(false)
    expect(service.armRemount(a.host, tabId)).toBe(true)
    expect(tickets.takeRemount((guest as unknown as { id: number }).id)).toBe(true)
    const view = await service.create(a.host, 'panel-2')
    expect(service.armRemount(a.host, (view as { tabId: string }).tabId)).toBe(false)
  })

  it('engine plan A4: a <webview> window gets one key guard; claimFocus claims it, a click releases it, closing the tab unwatches the page', async () => {
    expect(service.keyGuardClaimed(a.host.id)).toBeNull()
    const { ticket, guest } = await attachGuest()
    const tabId = ((await service.create(a.host, 'panel', ticket)) as { tabId: string }).tabId
    expect(service.keyGuardClaimed(a.host.id)).toBe(true)
    const page = guest as unknown as NodeJS.EventEmitter
    const toPage = (): boolean => {
      const event = { preventDefault: vi.fn() }
      page.emit('before-input-event', event, { type: 'keyDown', key: 'a' })
      return event.preventDefault.mock.calls.length === 0
    }
    expect(toPage()).toBe(false)
    page.emit('before-mouse-event', {}, { type: 'mouseDown' })
    expect(service.keyGuardClaimed(a.host.id)).toBe(false)
    expect(toPage()).toBe(true)
    service.claimFocus(a.host)
    expect(service.keyGuardClaimed(a.host.id)).toBe(true)
    expect(toPage()).toBe(false)
    service.claimFocus(fakeHost().host)
    service.close(a.host.id, tabId)
    expect(page.listenerCount('before-mouse-event')).toBe(0)
  })

  it('engine plan A4: Erfana moving focus into the page itself – Select mode starting – lets the page have keys', async () => {
    service = new BrowserTabService({ ...deps, input: { platform: 'darwin', clock: { now: () => 0 }, macAppKeys: () => ({}) as never } })
    const { ticket, guest } = await attachGuest()
    Object.assign(guest, { setIgnoreMenuShortcuts: vi.fn() })
    Object.assign(a.host.webContents, { isFocused: () => true })
    const tab = ((await service.create(a.host, 'panel', ticket)) as { tabId: string }).tabId
    ;(guest as unknown as NodeJS.EventEmitter).emit('did-navigate', {}, 'https://a.test/')
    expect(service.keyGuardClaimed(a.host.id)).toBe(true)
    service.inputFor(service.list().find((t) => t.id === tab)!)!.dispatch({ type: 'pickButton' })
    expect(service.keyGuardClaimed(a.host.id)).toBe(false)
  })

  it('S4: a closed <webview> tab is reported closed only once its guest is destroyed, so the window removes the element after', async () => {
    const { ticket, guest } = await attachGuest()
    const page = guest as unknown as { type: string; close: { mockImplementation(f: () => void): void }; destroy(): void }
    page.type = 'webview'
    page.close.mockImplementation(() => undefined)
    const tabId = ((await service.create(a.host, 'panel', ticket)) as { tabId: string }).tabId
    const closedEvents = (): number => a.send.mock.calls.filter(([channel]) => String(channel).endsWith('tabClosed')).length
    service.close(a.host.id, tabId)
    expect(closedEvents()).toBe(0)
    page.destroy()
    expect(closedEvents()).toBe(1)
  })

  it('engine plan A4: the native view gets no key guard', async () => {
    await service.create(a.host, 'panel')
    expect(service.keyGuardClaimed(a.host.id)).toBeNull()
  })

  it('create without a ticket still builds the native view (the view engine is unchanged)', async () => {
    expect(await service.create(a.host, 'panel')).toHaveProperty('tabId')
    expect(deps.createView).toHaveBeenCalledWith(SESSION)
    expect(service.list()[0]?.surface.engine).toBe('view')
  })
})
