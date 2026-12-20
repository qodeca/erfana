// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gateway = vi.hoisted(() => ({
  create: vi.fn(),
  close: vi.fn(),
  engine: vi.fn(() => 'view'),
  prepareWebview: vi.fn()
}))
const pageHost = vi.hoisted(() => ({ mount: vi.fn(), adopt: vi.fn(), remove: vi.fn(), place: vi.fn(), gone: vi.fn() }))
vi.mock('./pageHost/pageHostLayer', () => ({ pageHostLayer: pageHost }))
const views = vi.hoisted(() => ({ register: vi.fn(), unregister: vi.fn() }))

vi.mock('../browserTabGateway', () => ({ browserTabGateway: gateway }))
vi.mock('./browserViewBounds', () => ({ browserViewBounds: views }))
vi.mock('../../utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }
}))

import {
  browserTabClosedByMain,
  closeBrowserTab,
  ensureBrowserTab,
  requestBrowserPanelClose,
  resetBrowserTabLifecycle
} from './browserTabLifecycle'
import { useBrowserChromeStore } from '../../stores/useBrowserChromeStore'
import { useBrowserTabStore } from '../../stores/useBrowserTabStore'
import { useBrowserStillStore } from '../../stores/useBrowserStillStore'
import { usePromptDraftStore } from '../../stores/usePromptDraftStore'
import { browserStill, PICK_STILL_HOLDER } from './browserStill'
import { logger } from '../../utils/logger'

const store = useBrowserTabStore.getState

beforeEach(() => {
  gateway.create.mockResolvedValue({ tabId: 'browser-tab-1' })
  gateway.close.mockResolvedValue(undefined)
  gateway.engine.mockReturnValue('view')
})

describe('the <webview> engine (engine plan A3)', () => {
  const TICKET = '0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4'
  beforeEach(() => {
    gateway.engine.mockReturnValue('webview')
    gateway.prepareWebview.mockResolvedValue({ ticket: TICKET })
    pageHost.mount.mockResolvedValue({ ok: true })
  })

  it('prepares, mounts the element, then creates the tab with the ticket and keys the element by tab', async () => {
    expect(await ensureBrowserTab('browser-panel-1')).toEqual({ tabId: 'browser-tab-1' })
    expect(pageHost.mount).toHaveBeenCalledExactlyOnceWith('browser-panel-1', TICKET)
    expect(gateway.create).toHaveBeenCalledExactlyOnceWith('browser-panel-1', TICKET)
    expect(pageHost.mount.mock.invocationCallOrder[0]).toBeLessThan(gateway.create.mock.invocationCallOrder[0])
    expect(pageHost.adopt).toHaveBeenCalledExactlyOnceWith('browser-panel-1', 'browser-tab-1')
    expect(views.register).toHaveBeenCalledExactlyOnceWith('browser-tab-1', 'browser-panel-1')
  })

  it('creates no tab when the page does not attach, and removes the element', async () => {
    pageHost.mount.mockResolvedValue({ error: 'The page did not attach' })
    expect(await ensureBrowserTab('browser-panel-1')).toEqual({ error: 'The page did not attach' })
    expect(gateway.create).not.toHaveBeenCalled()
    expect(pageHost.remove).toHaveBeenCalledWith('browser-panel-1')
  })

  it('removes the element when main refuses the ticket, and when the editor tab closes', async () => {
    gateway.create.mockResolvedValueOnce({ error: 'The page could not attach' })
    expect(await ensureBrowserTab('browser-panel-1')).toEqual({ error: 'The page could not attach' })
    expect(pageHost.remove).toHaveBeenCalledWith('browser-panel-1')
    resetBrowserTabLifecycle()
    pageHost.remove.mockClear()
    await ensureBrowserTab('browser-panel-2')
    closeBrowserTab('browser-panel-2')
    expect(pageHost.remove).toHaveBeenCalledExactlyOnceWith('browser-panel-2')
  })

  it('passes a prepare error through and mounts nothing', async () => {
    gateway.prepareWebview.mockResolvedValue({ error: 'No project' })
    expect(await ensureBrowserTab('browser-panel-1')).toEqual({ error: 'No project' })
    expect(pageHost.mount).not.toHaveBeenCalled()
    expect(gateway.create).not.toHaveBeenCalled()
  })

  it('mounts nothing when the editor tab closed while main prepared', async () => {
    let answer: (value: unknown) => void = () => undefined
    gateway.prepareWebview.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const result = ensureBrowserTab('browser-panel-1')
    closeBrowserTab('browser-panel-1')
    answer({ ticket: TICKET })
    expect(await result).toEqual({ error: 'The tab closed' })
    expect(pageHost.mount).not.toHaveBeenCalled()
  })

  it('removes the element and closes the tab when the editor tab closed while main created it', async () => {
    let answer: (value: unknown) => void = () => undefined
    gateway.create.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const result = ensureBrowserTab('browser-panel-1')
    await vi.waitFor(() => expect(gateway.create).toHaveBeenCalled())
    closeBrowserTab('browser-panel-1')
    pageHost.remove.mockClear()
    answer({ tabId: 'browser-tab-1' })
    expect(await result).toEqual({ error: 'The tab closed' })
    expect(pageHost.remove).toHaveBeenCalledExactlyOnceWith('browser-panel-1')
    expect(gateway.close).toHaveBeenCalledWith('browser-tab-1', false)
    expect(pageHost.adopt).not.toHaveBeenCalled()
  })

  it('mounts nothing on the native-view engine', async () => {
    gateway.engine.mockReturnValue('view')
    await ensureBrowserTab('browser-panel-1')
    expect(gateway.prepareWebview).not.toHaveBeenCalled()
    expect(pageHost.mount).not.toHaveBeenCalled()
    expect(gateway.create).toHaveBeenCalledExactlyOnceWith('browser-panel-1')
  })
})

afterEach(() => {
  resetBrowserTabLifecycle()
  vi.clearAllMocks()
  useBrowserTabStore.setState({
    byTab: new Map(),
    tabByPanel: new Map(),
    unhosted: new Map(),
    closing: new Set()
  })
})

describe('ensureBrowserTab', () => {
  it('creates the tab once per panel, hosts it and registers its view', async () => {
    const first = ensureBrowserTab('browser-panel-1')
    const second = ensureBrowserTab('browser-panel-1')
    expect(second).toBe(first)
    await expect(first).resolves.toEqual({ tabId: 'browser-tab-1' })
    expect(gateway.create).toHaveBeenCalledExactlyOnceWith('browser-panel-1')
    expect(store().tabOf('browser-panel-1')).toBe('browser-tab-1')
    expect(views.register).toHaveBeenCalledWith('browser-tab-1', 'browser-panel-1')
  })

  it('adopts a tab main already made without asking for one', async () => {
    await expect(ensureBrowserTab('browser-panel-2', 'browser-tab-7')).resolves.toEqual({
      tabId: 'browser-tab-7'
    })
    expect(gateway.create).not.toHaveBeenCalled()
    expect(store().tabOf('browser-panel-2')).toBe('browser-tab-7')
  })

  it('passes main’s refusal through and hosts nothing', async () => {
    gateway.create.mockResolvedValue({ error: 'No project' })
    await expect(ensureBrowserTab('browser-panel-1')).resolves.toEqual({ error: 'No project' })
    expect(views.register).not.toHaveBeenCalled()
  })

  it('turns a rejected create into an error and logs it', async () => {
    gateway.create.mockRejectedValue(new Error('ipc gone'))
    await expect(ensureBrowserTab('browser-panel-1')).resolves.toEqual({
      error: 'The browser tab could not open'
    })
    expect(logger.error).toHaveBeenCalled()
  })

  it('closes a tab whose editor tab went before main answered', async () => {
    let answer: (value: { tabId: string }) => void = () => {}
    gateway.create.mockReturnValue(new Promise(resolve => (answer = resolve)))
    const pending = ensureBrowserTab('browser-panel-1')
    closeBrowserTab('browser-panel-1')
    answer({ tabId: 'browser-tab-3' })
    await expect(pending).resolves.toEqual({ error: 'The tab closed' })
    expect(gateway.close).toHaveBeenCalledWith('browser-tab-3', false)
    expect(views.register).not.toHaveBeenCalled()
    expect(store().closing.size).toBe(0)
  })
})

describe('closeBrowserTab', () => {
  it('covers the page before unregistering, then closes it in main and forgets it', async () => {
    await ensureBrowserTab('browser-panel-1')
    const order: string[] = []
    const unsubscribe = useBrowserTabStore.subscribe(s => {
      if (s.closing.has('browser-panel-1')) order.push('covered')
    })
    views.unregister.mockImplementation(() => order.push('unregister'))
    closeBrowserTab('browser-panel-1')
    unsubscribe()
    expect(order).toEqual(['covered', 'unregister'])
    // The editor tab is already gone: Erfana's close, which never asks (S-31).
    expect(gateway.close).toHaveBeenCalledWith('browser-tab-1', false)
    expect(store().tabOf('browser-panel-1')).toBeNull()
  })

  it('releases every still holder and drops the tab\'s still image (perf review: no leaked bitmap)', async () => {
    await ensureBrowserTab('browser-panel-1')
    useBrowserStillStore.getState().set('browser-tab-1', { image: { data: new Uint8Array(4), width: 1, height: 1 }, source: 'pick' })
    void browserStill.showPick('browser-tab-1', PICK_STILL_HOLDER, { data: new Uint8Array(4), width: 1, height: 1 })
    expect(browserStill.holds('browser-tab-1', PICK_STILL_HOLDER)).toBe(true)
    closeBrowserTab('browser-panel-1')
    expect(browserStill.holds('browser-tab-1', PICK_STILL_HOLDER)).toBe(false)
    expect(useBrowserStillStore.getState().byTab.has('browser-tab-1')).toBe(false)
  })

  it('#530 F11: forgets the tab\'s prompt drafts, and no other tab\'s', async () => {
    await ensureBrowserTab('browser-panel-1')
    usePromptDraftStore.getState().set('browser-tab-1|html > body|browser-ask', 'why?')
    usePromptDraftStore.getState().set('browser-tab-2|html > body|browser-ask', 'kept')
    closeBrowserTab('browser-panel-1')
    expect([...usePromptDraftStore.getState().drafts.keys()]).toEqual(['browser-tab-2|html > body|browser-ask'])
    usePromptDraftStore.setState({ drafts: new Map() })
  })

  it('ignores a panel that hosts nothing', () => {
    closeBrowserTab('browser-panel-404')
    expect(gateway.close).not.toHaveBeenCalled()
  })

  it('logs a close main rejects', async () => {
    await ensureBrowserTab('browser-panel-1')
    gateway.close.mockRejectedValue(new Error('gone'))
    closeBrowserTab('browser-panel-1')
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalled())
  })
})

describe('requestBrowserPanelClose (commit 18)', () => {
  it('asks main and keeps the editor tab until main reports the tab gone', async () => {
    await ensureBrowserTab('browser-panel-1')
    gateway.close.mockResolvedValue(true)
    const remove = vi.fn()
    requestBrowserPanelClose('browser-panel-1', remove)
    expect(gateway.close).toHaveBeenCalledWith('browser-tab-1')
    await Promise.resolve()
    await Promise.resolve()
    expect(remove).not.toHaveBeenCalled()
    expect(store().closing.has('browser-panel-1')).toBe(false)
  })

  it('removes the editor tab at once when main holds no tab, the request fails, or nothing is hosted', async () => {
    await ensureBrowserTab('browser-panel-1')
    gateway.close.mockResolvedValue(false)
    const remove = vi.fn()
    requestBrowserPanelClose('browser-panel-1', remove)
    await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(1))
    gateway.close.mockRejectedValue(new Error('gone'))
    requestBrowserPanelClose('browser-panel-1', remove)
    await vi.waitFor(() => expect(remove).toHaveBeenCalledTimes(2))
    requestBrowserPanelClose('browser-panel-404', remove)
    expect(remove).toHaveBeenCalledTimes(3)
  })
})

describe('browserTabClosedByMain (commit 18)', () => {
  it('covers the page first, removes the editor tab and does not close the tab again', async () => {
    await ensureBrowserTab('browser-panel-1')
    useBrowserChromeStore.getState().applyFind({ tabId: 'browser-tab-1', active: 1, total: 1 })
    const order: string[] = []
    const removePanel = vi.fn((panelId: string) => {
      order.push(store().closing.has(panelId) ? 'covered-then-removed' : 'removed')
      closeBrowserTab(panelId) // dockview's onDidRemovePanel
    })
    browserTabClosedByMain('browser-tab-1', removePanel)
    expect(order).toEqual(['covered-then-removed'])
    expect(gateway.close).not.toHaveBeenCalled()
    expect(store().tabOf('browser-panel-1')).toBeNull()
    expect(useBrowserChromeStore.getState().find.has('browser-tab-1')).toBe(false)
  })

  it('forgets the panel itself when dockview no longer had it, and ignores an unhosted tab', async () => {
    await ensureBrowserTab('browser-panel-1')
    browserTabClosedByMain('browser-tab-1', vi.fn())
    expect(store().tabOf('browser-panel-1')).toBeNull()
    expect(views.unregister).toHaveBeenCalledWith('browser-tab-1')
    const removePanel = vi.fn()
    browserTabClosedByMain('browser-tab-99', removePanel)
    // S4: main's report frees a page element waiting for its guest to go, also for a panel already removed.
    expect(pageHost.gone).toHaveBeenCalledWith('browser-tab-99')
    expect(removePanel).not.toHaveBeenCalled()
  })
})
