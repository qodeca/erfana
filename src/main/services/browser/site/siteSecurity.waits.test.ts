// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * G-26: which page events start and end a wait (025-FR-022, 025-FR-056). The
 * rules of a wait are `pageWaits.test.ts`; here is the wiring from Electron's
 * events to them. A lost end would pause the hang probe for good: a page that
 * hangs would never be reported again.
 */
import { rmSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))
vi.mock('../../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { createManualClock } from '../../../../shared/clock'
import { StripEventSchema, type StripEvent } from '../../../../shared/ipc/browser-tab-schema'
import { FakeContents } from '../__test-helpers__/fakeBrowserView'
import { TabStrip } from '../permissions/tabStrip'
import { installSiteRequestHooks } from './siteRequestHooks'
import { SiteSecurity } from './siteSecurity'
import { tempHome, tempProject, testCrypto, testSigner } from './__test-helpers__/siteFakes'

const PAGE = 'https://intranet.test/private'

let root: string
let home: string
let security: SiteSecurity

beforeEach(() => {
  root = tempProject('erfana-waits-')
  home = tempHome()
  security = new SiteSecurity({
    clock: createManualClock(0),
    signer: testSigner('k'),
    homeDir: home,
    credentialCrypto: testCrypto(),
    storageBackend: () => 'keychain',
    display: { text: (o) => o, parts: () => null }
  })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

function attach(n: number) {
  const contents = new FakeContents()
  const rows: StripEvent[] = []
  const setLoading = vi.fn()
  const strip = new TabStrip({ tabId: `browser-tab-${n}`, clock: createManualClock(0), emit: () => undefined })
  const link = security.attachTab({ projectRoot: root, contents: contents as never }, strip, {
    tabId: `browser-tab-${n}`,
    projectRoot: root,
    emit: (e) => rows.push(StripEventSchema.parse(e)),
    setLoading
  })
  const start = (details: object = {}): void => void contents.emit('did-start-navigation', { url: PAGE, isMainFrame: true, isSameDocument: false, ...details })
  /** The server asks for a sign-in; the callback answers it. */
  const askSignIn = (): void =>
    void contents.emit('login', { preventDefault: vi.fn() }, { url: PAGE, firstAuthAttempt: true, isRequestForNavigation: true }, { isProxy: false, scheme: 'basic', host: 'intranet.test', port: 443, realm: 'R' }, vi.fn())
  return { contents, rows, setLoading, link, start, askSignIn, strip }
}

describe('page events and the wait for a response (G-26)', () => {
  it('a main page load pauses the hang probe', () => {
    const tab = attach(1)
    tab.start()
    expect(tab.setLoading.mock.calls).toEqual([[true]])
  })

  it.each([
    ['a frame', { isMainFrame: false }],
    ['a step inside the page', { isSameDocument: true }]
  ])('%s starts no wait', (_name, details) => {
    const tab = attach(1)
    tab.start(details)
    tab.contents.emit('did-redirect-navigation', { url: PAGE, isMainFrame: false })
    expect(tab.setLoading).not.toHaveBeenCalled()
  })

  it.each([
    ['the commit', (t: ReturnType<typeof attach>) => t.contents.emit('did-navigate', {}, PAGE)],
    ['a load that failed, stopped or became a download', (t: ReturnType<typeof attach>) => t.contents.emit('did-stop-loading')],
    ['the first byte of the response', (t: ReturnType<typeof attach>) => t.link.mainResponseStarted()]
  ])('%s ends the wait', (_name, end) => {
    const tab = attach(1)
    tab.start()
    end(tab)
    expect(tab.setLoading.mock.calls.at(-1)).toEqual([false])
  })

  it('a second tab on the same page shows its waiting row while the first one asks for the sign-in', async () => {
    const first = attach(1)
    const second = attach(2)
    first.start()
    second.start()
    first.askSignIn()
    await vi.waitFor(() => expect(second.rows).toMatchObject([{ op: 'add', row: { kind: 'signInWait' } }]))
    expect(first.rows).toEqual([])
    first.strip.withdrawAll()
    await vi.waitFor(() => expect(second.rows.at(-1)?.op).toBe('withdraw'))
  })

  it('the asking tab closing takes the waiting row away, and a closed tab’s late response changes nothing', async () => {
    const first = attach(1)
    const second = attach(2)
    first.start()
    second.start()
    first.askSignIn()
    await vi.waitFor(() => expect(second.rows).toHaveLength(1))
    first.link.detach()
    expect(second.rows.at(-1)?.op).toBe('withdraw')
    first.setLoading.mockClear()
    first.link.mainResponseStarted()
    expect(first.setLoading).not.toHaveBeenCalled()
  })

  it('a redirect moves the wait to the new address', async () => {
    const first = attach(1)
    const second = attach(2)
    second.start({ url: 'https://intranet.test/old' })
    second.contents.emit('did-redirect-navigation', { url: PAGE, isMainFrame: true })
    first.start()
    first.askSignIn()
    await vi.waitFor(() => expect(second.rows).toHaveLength(1))
  })
})

describe('the session’s response hook (G-26)', () => {
  it('tells the site only about the main page of a tab', () => {
    let started: ((details: object) => void) | undefined
    const session = {
      webRequest: { onBeforeSendHeaders: vi.fn(), onCompleted: vi.fn(), onErrorOccurred: vi.fn(), onResponseStarted: vi.fn((listener) => (started = listener)) }
    }
    const mainResponseStarted = vi.fn()
    installSiteRequestHooks(session as never, { requestCompleted: vi.fn(), mainResponseStarted })
    started?.({ resourceType: 'image', webContentsId: 7 })
    started?.({ resourceType: 'mainFrame' })
    expect(mainResponseStarted).not.toHaveBeenCalled()
    started?.({ resourceType: 'mainFrame', webContentsId: 7 })
    expect(mainResponseStarted).toHaveBeenCalledExactlyOnceWith(7)
  })
})
