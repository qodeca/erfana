// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One browser tab (spec 025, 025-FR-002, 003, 005, 007, 013; § 3.4, S2, A4).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The page focus asks which contents hold focus (`TabPageFocus.focusInAnotherView`): none here.
vi.mock('electron', () => ({ webContents: { getFocusedWebContents: () => null } }))
vi.mock('../LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { TabStateEventSchema } from '../../../shared/ipc/browser-tab-schema'
import { BrowserTab, type BrowserTabDeps } from './BrowserTab'
import { nativeViewSurface } from './surface/NativeViewSurface'
import { RELOAD_START_TIMEOUT_MS, type PresetReloadOutcome } from './page/PageDeviceMode'
import { PENDING_FOCUS_LIMIT_MS } from './page/TabPageFocus'
import type { AppAddresses } from './browserNavigationPolicy'
import { fakeHost, fakeView, type FakeContents, type FakeHost } from './__test-helpers__/fakeBrowserView'

const APP: AppAddresses = { rendererEntry: 'file:///app/out/renderer/index.html', resourcesDir: '/app', devServerOrigin: 'http://localhost:5173' }

let host: FakeHost
let contents: FakeContents
let setBounds: ReturnType<typeof vi.fn>
let deps: BrowserTabDeps
let tab: BrowserTab
let onStateChange: ReturnType<typeof vi.fn<(tab: BrowserTab) => void>>
let withdraw: ReturnType<typeof vi.fn<() => void>>

function make(overrides: Partial<BrowserTabDeps> = {}): BrowserTab {
  host = fakeHost()
  const view = fakeView()
  contents = view.contents
  setBounds = view.setBounds
  onStateChange = vi.fn<(tab: BrowserTab) => void>()
  withdraw = vi.fn<() => void>()
  deps = {
    id: 'browser-tab-1',
    panelId: 'panel-1',
    host: host.host,
    surface: nativeViewSurface(host.host, view.view),
    projectRoot: '/p',
    caseSensitive: true,
    appAddresses: () => APP,
    resolveDomain: (h) => h,
    expectDevTools: vi.fn((_session: unknown) => withdraw),
    onStateChange,
    onDestroyed: vi.fn(),
    ...overrides
  }
  return new BrowserTab(deps)
}

const prevented = (): { preventDefault: ReturnType<typeof vi.fn> } => ({ preventDefault: vi.fn() })

beforeEach(() => {
  tab = make()
})

describe('from creation, before any page loads', () => {
  it('denies every window open (A4)', () => {
    expect(contents.setWindowOpenHandler).toHaveBeenCalledTimes(1)
    expect(contents.windowOpenHandler!({ url: 'https://a.test/' })).toEqual({ action: 'deny' })
  })

  it('cancels the Bluetooth chooser of the page', () => {
    const event = prevented()
    const callback = vi.fn()
    contents.emit('select-bluetooth-device', event, [], callback)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(callback).toHaveBeenCalledWith('')
  })

  it('attaches the CDP session once, tells it when the tab shows and hides, and detaches it on close', () => {
    const link = { detach: vi.fn(), setVisible: vi.fn() }
    const attachCdp = vi.fn(() => link)
    const withCdp = make({ attachCdp })
    expect(attachCdp).toHaveBeenCalledWith(contents)
    withCdp.applyBounds({ x: 0, y: 0, width: 10, height: 10 }, 1, true)
    withCdp.applyBounds({ x: 0, y: 0, width: 10, height: 10 }, 2, false)
    expect(link.setVisible.mock.calls).toEqual([[true], [false]])
    withCdp.close()
    expect(link.detach).toHaveBeenCalledTimes(1)
  })

  it('works without a CDP session when none could attach', () => {
    const withoutCdp = make({ attachCdp: () => null })
    withoutCdp.applyBounds({ x: 0, y: 0, width: 10, height: 10 }, 1, true)
    expect(() => withoutCdp.close()).not.toThrow()
  })

  it('025-FR-019 reports no camera, microphone or screen in use: the state has no in-use field', () => {
    expect(tab.state()).not.toHaveProperty('inUse')
  })

  it('025-FR-057 hands Open in system browser the whole committed address, without user info', () => {
    expect(tab.pageAddress()).toBeNull()
    const long = `https://a.test/${'x'.repeat(9000)}`
    contents.commit(long.replace('https://', 'https://user:secret@'))
    expect(tab.pageAddress()).toBe(long)
    expect(tab.state().committedUrl).toHaveLength(8192)
  })

  it('starts as an empty tab that cannot go back or forward', () => {
    const state = tab.state()
    expect(TabStateEventSchema.safeParse(state).success).toBe(true)
    expect(state).toMatchObject({ committedUrl: null, pendingUrl: null, canGoBack: false, canGoForward: false, erfanaPage: 'empty', origin: null })
  })
})

describe('navigate (user sources)', () => {
  it('loads an allowed address and shows it as pending until it commits', () => {
    expect(tab.navigate('https://a.test/x', 'address')).toEqual({ ok: true })
    expect(contents.loadURL).toHaveBeenCalledWith('https://a.test/x')
    expect(tab.state()).toMatchObject({ pendingUrl: 'https://a.test/x', committedUrl: null, erfanaPage: null, security: 'secure' })
    contents.commit('https://a.test/x')
    expect(tab.state()).toMatchObject({ pendingUrl: null, committedUrl: 'https://a.test/x' })
    expect(onStateChange).toHaveBeenCalled()
  })

  it.each([
    ['file:///app/out/renderer/index.html', 'app-entry'],
    ['http://localhost:5173/', 'app-entry'],
    ['file:///Users/me/a.html', 'local-file'],
    ['javascript:alert(1)', 'scheme']
  ] as const)('refuses %s with %s and loads nothing', (url, reason) => {
    expect(tab.navigate(url, 'terminalLink')).toEqual({ refused: reason })
    expect(contents.loadURL).not.toHaveBeenCalled()
  })

  it('swallows the abort rejection of a stopped load and logs any other', async () => {
    contents.loadURL.mockRejectedValueOnce(Object.assign(new Error('aborted'), { errno: -3 }))
    tab.navigate('https://a.test/', 'address')
    contents.loadURL.mockRejectedValueOnce(Object.assign(new Error('refused'), { errno: -102 }))
    tab.navigate('https://b.test/', 'address')
    await Promise.resolve()
    await Promise.resolve()
    const { logger } = await import('../LoggingService')
    expect(logger.debug).toHaveBeenCalledWith('Browser tab load ended without a commit', { errno: '-102' })
  })

  it('reverts the pending address on a main-frame failure, a load that ends without a commit, and Stop', () => {
    tab.navigate('https://a.test/', 'address')
    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://a.test/', false)
    expect(tab.state().pendingUrl).toBe('https://a.test/')
    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://a.test/', true)
    expect(tab.state().pendingUrl).toBeNull()

    tab.navigate('https://a.test/204', 'address')
    contents.emit('did-stop-loading')
    expect(tab.state().pendingUrl).toBeNull()

    tab.navigate('https://a.test/held', 'address')
    tab.history('stop')
    expect(contents.stop).toHaveBeenCalled()
    expect(tab.state().pendingUrl).toBeNull()
  })

  it('drops the pending address the moment the page starts its own navigation, not for its own start', () => {
    tab.navigate('https://a.test/', 'address')
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, initiator: null, url: 'https://a.test/' })
    expect(tab.state().pendingUrl).toBe('https://a.test/')
    contents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false, initiator: {}, url: 'https://f.test/' })
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, initiator: {}, url: 'https://a.test/#x' })
    expect(tab.state().pendingUrl).toBe('https://a.test/')
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, initiator: {}, url: 'https://evil.test/' })
    expect(tab.state().pendingUrl).toBeNull()
  })

  it('navigateForPage never shows a pending address and is checked under the page source', () => {
    expect(tab.navigateForPage('https://a.test/')).toEqual({ ok: true })
    expect(tab.state().pendingUrl).toBeNull()
    expect(tab.navigateForPage('file:///x.html')).toEqual({ refused: 'local-file' })
  })

  it('updates the committed address on a same-document move of the main frame only', () => {
    contents.commit('https://a.test/')
    contents.emit('did-navigate-in-page', {}, 'https://frame.test/#y', false)
    contents.emit('did-navigate-in-page', {}, 'https://a.test/#x', true)
    expect(tab.state().committedUrl).toBe('https://a.test/#x')
  })

  it('cleans the page title and cuts a very long address to the schema cap', () => {
    contents.commit(`https://a.test/?${'q'.repeat(9000)}`)
    contents.emit('page-title-updated', {}, 'Bad‮txt.exe\u0000 title', true)
    const state = tab.state()
    expect(state.title).toBe('Badtxt.exe title')
    expect(state.committedUrl!.length).toBe(8192)
    expect(TabStateEventSchema.safeParse(state).success).toBe(true)
  })
})

describe('the page name after a load that tells none', () => {
  /** The engine keeps one history entry for a reload: its name stays, and no title event comes. */
  const reloadSamePage = (): void => {
    tab.history('reload')
    contents.emit('did-navigate', {}, contents.url)
  }

  it('keeps the name of a page that is reloaded', () => {
    contents.commit('https://a.test/')
    contents.entries[0].title = 'Page A'
    contents.emit('page-title-updated', {}, 'Page A', true)
    reloadSamePage()
    expect(tab.state().title).toBe('Page A')
  })

  it('takes the name back when the history has it only at the end of the load', () => {
    contents.commit('https://a.test/')
    contents.emit('page-title-updated', {}, 'Page A', true)
    contents.entries[0].title = ''
    reloadSamePage()
    expect(tab.state().title).toBe('')
    contents.entries[0].title = 'Page A'
    contents.emit('did-stop-loading')
    expect(tab.state().title).toBe('Page A')
  })

  it('cleans that name as any other one', () => {
    contents.commit('https://a.test/')
    contents.entries[0].title = 'Bad\u202etxt.exe'
    contents.emit('page-title-updated', {}, 'Bad\u202etxt.exe', true)
    reloadSamePage()
    expect(tab.state().title).toBe('Badtxt.exe')
  })

  it('never takes the address that the engine puts in the place of a missing name (#448)', () => {
    contents.commit('http://accounts.google.com.evil.test/')
    contents.entries[0].title = 'accounts.google.com.evil.test'
    contents.emit('did-stop-loading')
    reloadSamePage()
    contents.emit('did-stop-loading')
    expect(tab.state().title).toBe('')
  })

  it('remembers the newest names only, so a page that renames itself all the time costs no memory', () => {
    contents.commit('https://a.test/')
    for (let n = 0; n <= 100; n++) contents.emit('page-title-updated', {}, `Name ${n}`, true)
    contents.entries[0].title = 'Name 0'
    reloadSamePage()
    expect(tab.state().title).toBe('')
    contents.entries[0].title = 'Name 1'
    reloadSamePage()
    expect(tab.state().title).toBe('Name 1')
  })

  it('a new name told by the page wins', () => {
    contents.commit('https://a.test/')
    contents.entries[0].title = 'Old'
    contents.emit('page-title-updated', {}, 'New', true)
    contents.emit('did-stop-loading')
    expect(tab.state().title).toBe('New')
  })

  it('does not carry the name to another page', () => {
    contents.commit('https://a.test/')
    contents.entries[0].title = 'Page A'
    contents.emit('page-title-updated', {}, 'Page A', true)
    contents.commit('https://b.test/')
    contents.emit('did-stop-loading')
    expect(tab.state().title).toBe('')
  })
})

describe('page-started navigations (the page source, S2)', () => {
  it('cancels a main-frame navigation to a refused scheme or an app address, lets http(s) through', () => {
    for (const url of ['vscode://file/x', 'file:///etc/passwd', 'http://localhost:5173/', 'chrome://gpu']) {
      const event = { ...prevented(), url }
      contents.emit('will-navigate', event, url)
      expect(event.preventDefault).toHaveBeenCalled()
    }
    const ok = { ...prevented(), url: 'https://b.test/' }
    contents.emit('will-navigate', ok, ok.url)
    expect(ok.preventDefault).not.toHaveBeenCalled()
  })

  it('checks frames under the frame rules, own-origin blob: included, and leaves the main frame to will-navigate', () => {
    contents.commit('https://a.test/')
    const blob = { ...prevented(), url: 'blob:https://a.test/1', isMainFrame: false }
    const foreignBlob = { ...prevented(), url: 'blob:https://b.test/1', isMainFrame: false }
    const main = { ...prevented(), url: 'about:blank', isMainFrame: true }
    contents.emit('will-frame-navigate', blob)
    contents.emit('will-frame-navigate', foreignBlob)
    contents.emit('will-frame-navigate', main)
    expect(blob.preventDefault).not.toHaveBeenCalled()
    expect(foreignBlob.preventDefault).toHaveBeenCalled()
    expect(main.preventDefault).not.toHaveBeenCalled()
  })

  it('refuses blob: frames before any page committed', () => {
    const blob = { ...prevented(), url: 'blob:https://a.test/1', isMainFrame: false }
    contents.emit('will-frame-navigate', blob)
    expect(blob.preventDefault).toHaveBeenCalled()
  })

  it('checks redirects of the main frame and of frames', () => {
    const main = { ...prevented(), url: 'file:///etc/passwd', isMainFrame: true }
    const frame = { ...prevented(), url: 'data:text/html,x', isMainFrame: false }
    contents.emit('will-redirect', main, main.url)
    contents.emit('will-redirect', frame, frame.url)
    expect(main.preventDefault).toHaveBeenCalled()
    expect(frame.preventDefault).not.toHaveBeenCalled()
  })
})

describe('history (025-FR-003)', () => {
  beforeEach(() => {
    contents.commit('https://a.test/')
    contents.commit('https://b.test/')
  })

  it('goes back and forward with the target as pending, and does nothing at either end', () => {
    tab.history('back')
    expect(contents.navigationHistory.goBack).toHaveBeenCalled()
    expect(tab.state().pendingUrl).toBe('https://a.test/')
    contents.commit('https://a.test/')
    contents.index = 0
    contents.entries = [{ url: 'https://a.test/' }, { url: 'https://b.test/' }]
    expect(tab.state()).toMatchObject({ canGoBack: false, canGoForward: true })
    tab.history('back')
    expect(contents.navigationHistory.goBack).toHaveBeenCalledTimes(1)
    tab.history('forward')
    expect(contents.navigationHistory.goForward).toHaveBeenCalled()
    expect(tab.state().pendingUrl).toBe('https://b.test/')
    contents.index = 1
    contents.navigationHistory.goForward.mockClear()
    tab.history('forward')
    expect(contents.navigationHistory.goForward).not.toHaveBeenCalled()
  })

  it('reloads with the committed address as pending', () => {
    tab.history('reload')
    expect(contents.reload).toHaveBeenCalled()
    expect(tab.state().pendingUrl).toBe('https://b.test/')
  })

  it('reports loading while the page loads', () => {
    contents.loading = true
    contents.emit('did-start-loading')
    expect(tab.state().loading).toBe(true)
  })
})

describe('applyBounds (025-FR-007)', () => {
  const RECT = { x: 10, y: 20, width: 300, height: 200 }

  it('#499 without a CDP session Tablet is width only (#497 shrink to fit) with the note, re-applied at each commit', () => {
    // An empty tab is dormant: the choice applies at once, no reload.
    tab.deviceMode.choose('tablet')
    expect(contents.reloadIgnoringCache).not.toHaveBeenCalled()
    tab.applyBounds(RECT, 1, true)
    expect(setBounds).toHaveBeenLastCalledWith(RECT)
    const scale = 300 / 768
    expect(contents.enableDeviceEmulation).toHaveBeenCalledTimes(1)
    expect(contents.enableDeviceEmulation).toHaveBeenLastCalledWith(
      expect.objectContaining({ screenPosition: 'desktop', viewSize: { width: 768, height: 512 }, deviceScaleFactor: 0, scale })
    )
    expect(onStateChange).toHaveBeenCalledWith(tab)
    const state = TabStateEventSchema.parse(tab.state())
    expect(state.fitScale).toBeCloseTo(scale, 10)
    expect(state).toMatchObject({ widthPreset: 'tablet', deviceNote: 'widthOnly' })
    contents.commit('https://b.test/')
    expect(contents.enableDeviceEmulation).toHaveBeenCalledTimes(2)
    // A document now: Full width reloads, and applies at the reload's navigation start.
    tab.deviceMode.choose('full')
    expect(contents.reloadIgnoringCache).toHaveBeenCalledTimes(1)
    expect(tab.state().widthPreset).toBe('full')
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'https://b.test/' })
    expect(contents.disableDeviceEmulation).toHaveBeenCalled()
    expect(tab.state()).not.toHaveProperty('fitScale')
    expect(tab.state()).not.toHaveProperty('deviceNote')
    contents.commit('https://c.test/')
    expect(contents.enableDeviceEmulation).toHaveBeenCalledTimes(2)
  })

  it('attaches the view once at zoom-corrected bounds, and drops stale pushes', () => {
    host.zoom = 1.5
    tab.applyBounds(RECT, 1, true)
    tab.applyBounds(RECT, 2, true)
    expect(host.addChildView).toHaveBeenCalledTimes(1)
    expect(setBounds).toHaveBeenLastCalledWith({ x: 15, y: 30, width: 450, height: 300 })
    tab.applyBounds({ ...RECT, x: 0 }, 2, true)
    tab.applyBounds({ ...RECT, x: 0 }, 1, true)
    expect(setBounds).toHaveBeenCalledTimes(2)
    expect(tab.isAttached()).toBe(true)
  })

  it('detaches a hidden tab without touching its page, and shows it again', () => {
    tab.applyBounds(RECT, 1, true)
    tab.applyBounds(RECT, 2, false)
    expect(host.removeChildView).toHaveBeenCalledTimes(1)
    expect(tab.isAttached()).toBe(false)
    expect(contents.close).not.toHaveBeenCalled()
    expect(contents.reload).not.toHaveBeenCalled()
    tab.applyBounds(RECT, 3, true)
    expect(host.addChildView).toHaveBeenCalledTimes(2)
  })

  it('hands keyboard focus to the window when a page that held it is hidden, and only then (ADR 0011)', () => {
    tab.applyBounds(RECT, 1, true)
    tab.applyBounds(RECT, 2, false)
    expect(host.focus).not.toHaveBeenCalled()
    tab.applyBounds(RECT, 3, true)
    contents.focused = true
    tab.applyBounds(RECT, 4, false)
    expect(host.focus).toHaveBeenCalledOnce()
    tab.applyBounds(RECT, 5, true)
    host.destroy()
    tab.applyBounds(RECT, 6, false)
    expect(host.focus).toHaveBeenCalledOnce()
  })

  it('detaches when the rectangle clamps to nothing, and ignores pushes once the window is gone', () => {
    tab.applyBounds(RECT, 1, true)
    tab.applyBounds({ x: 5000, y: 0, width: 10, height: 10 }, 2, true)
    expect(tab.isAttached()).toBe(false)
    host.destroy()
    tab.applyBounds(RECT, 3, true)
    expect(host.addChildView).toHaveBeenCalledTimes(1)
  })

  it('answers what it did: shown, hidden, or null for a dropped push (the ack answer)', () => {
    expect(tab.applyBounds(RECT, 1, true)).toBe(true)
    expect(tab.applyBounds(RECT, 1, false)).toBeNull()
    expect(tab.applyBounds(RECT, 2, false)).toBe(false)
    expect(tab.applyBounds({ x: 5000, y: 0, width: 10, height: 10 }, 3, true)).toBe(false)
    host.destroy()
    expect(tab.applyBounds(RECT, 4, true)).toBeNull()
  })

  it('025-AC-061 reports a shown page whose top edge moved (a row above it appeared or went), and nothing else', () => {
    const onPageMoved = vi.fn()
    const moving = make({ onPageMoved })
    moving.applyBounds(RECT, 1, true)
    moving.applyBounds({ ...RECT, width: 280 }, 2, true)
    expect(onPageMoved).not.toHaveBeenCalled()
    moving.applyBounds({ ...RECT, y: 60, height: 160 }, 3, true)
    expect(onPageMoved).toHaveBeenCalledTimes(1)
    // Shown again after being hidden: a fresh placement, not a shift.
    moving.applyBounds(RECT, 4, false)
    moving.applyBounds(RECT, 5, true)
    expect(onPageMoved).toHaveBeenCalledTimes(1)
    // Without the hook a move is harmless.
    tab.applyBounds(RECT, 1, true)
    expect(() => tab.applyBounds({ ...RECT, y: 60 }, 2, true)).not.toThrow()
  })

  it('focuses a shown page at once', () => {
    tab.applyBounds(RECT, 1, true)
    tab.focusPage()
    expect(contents.focus).toHaveBeenCalledTimes(1)
  })

  it('keeps a page focus asked for while the page is out of its window and gives it when the page is shown again, once', () => {
    tab.applyBounds(RECT, 1, true)
    // An Erfana surface's still image covers the page area: the view is out of its window.
    tab.applyBounds(RECT, 2, false)
    tab.focusPage()
    expect(contents.focus).not.toHaveBeenCalled()
    tab.applyBounds(RECT, 3, true)
    expect(contents.focus).toHaveBeenCalledTimes(1)
    // Fulfilled: the next hide and show give no focus of their own.
    tab.applyBounds(RECT, 4, false)
    tab.applyBounds(RECT, 5, true)
    expect(contents.focus).toHaveBeenCalledTimes(1)
  })

  it('drops a waiting page focus when focus moves elsewhere first', () => {
    tab.focusPage()
    tab.cancelPendingFocus()
    tab.applyBounds(RECT, 1, true)
    expect(contents.focus).not.toHaveBeenCalled()
  })

  it('drops a waiting page focus when the user goes to the terminal with no toolbar report, so the page takes no focus when shown (F-01)', () => {
    tab.applyBounds(RECT, 1, true)
    tab.applyBounds(RECT, 2, false)
    tab.focusPage()
    host.windowEvents.emit('before-input-event', {}, { type: 'keyDown', key: 'l' })
    tab.applyBounds(RECT, 3, true)
    expect(contents.focus).not.toHaveBeenCalled()
  })

  it('a closing tab drops its waiting page focus and leaves no listener on the window', () => {
    tab.focusPage()
    expect(host.windowEvents.listenerCount('blur')).toBe(1)
    tab.close()
    expect(host.windowEvents.listenerCount('blur')).toBe(0)
    expect(host.windowEvents.listenerCount('before-input-event')).toBe(0)
    expect(host.windowEvents.listenerCount('before-mouse-event')).toBe(0)
  })

  it('a page focus given while shown ends an older waiting one', () => {
    tab.focusPage()
    tab.applyBounds(RECT, 1, true)
    expect(contents.focus).toHaveBeenCalledTimes(1)
    tab.focusPage()
    tab.applyBounds(RECT, 2, false)
    tab.applyBounds(RECT, 3, true)
    expect(contents.focus).toHaveBeenCalledTimes(2)
  })

  describe('a focus request that comes to nothing leaves one line (ids and flags only)', () => {
    const DROPPED = 'Browser tab page focus request dropped'

    it('logs a request that waited for a detached view until its time limit at info', async () => {
      const { logger } = await import('../LoggingService')
      vi.mocked(logger.info).mockClear()
      vi.useFakeTimers()
      try {
        tab.focusPage()
        expect(logger.info).not.toHaveBeenCalledWith(DROPPED, expect.anything())
        vi.advanceTimersByTime(PENDING_FOCUS_LIMIT_MS)
        expect(logger.info).toHaveBeenCalledWith(DROPPED, { tabId: 'browser-tab-1', reason: 'detached' })
      } finally {
        vi.useRealTimers()
      }
    })

    it('logs a destroyed page at info, without focusing it', async () => {
      const { logger } = await import('../LoggingService')
      vi.mocked(logger.info).mockClear()
      tab.applyBounds(RECT, 1, true)
      contents.destroyed = true
      tab.focusPage()
      expect(contents.focus).not.toHaveBeenCalled()
      expect(logger.info).toHaveBeenCalledWith(DROPPED, { tabId: 'browser-tab-1', reason: 'destroyed' })
    })

    it('warns when focus() ran and the page still does not hold focus, naming whether the window does', async () => {
      const { logger } = await import('../LoggingService')
      vi.mocked(logger.warn).mockClear()
      tab.applyBounds(RECT, 1, true)
      tab.focusPage()
      expect(contents.focus).toHaveBeenCalledTimes(1)
      expect(logger.warn).toHaveBeenCalledWith(DROPPED, { tabId: 'browser-tab-1', reason: 'not-taken', windowFocused: true })
    })

    it('#530 does not focus the page while the window is not the active one (that would raise it), but once it is', () => {
      tab.applyBounds(RECT, 1, true)
      host.windowFocused = false
      tab.focusPage()
      expect(contents.focus).not.toHaveBeenCalled()
      host.windowFocused = true
      host.appEvents.emit('focus')
      expect(contents.focus).toHaveBeenCalledTimes(1)
    })

    it('logs no drop when the page takes focus, only which call moved it there (focusSourceLog)', async () => {
      const { logger } = await import('../LoggingService')
      vi.mocked(logger.info).mockClear()
      vi.mocked(logger.warn).mockClear()
      tab.applyBounds(RECT, 1, true)
      contents.focus.mockImplementation(() => {
        contents.focused = true
      })
      tab.focusPage()
      expect(vi.mocked(logger.info).mock.calls).toEqual([['Browser tab page focus moved', { tabId: 'browser-tab-1', source: 'request' }]])
      expect(logger.warn).not.toHaveBeenCalled()
    })
  })
})

describe('DevTools (025-FR-013)', () => {
  it('expects the front end in the tab session, opens it detached, and withdraws the expectation once open', () => {
    tab.devTools()
    expect(deps.expectDevTools).toHaveBeenCalledWith(contents.session)
    expect(contents.openDevTools).toHaveBeenCalledWith({ mode: 'detach', activate: true })
    contents.emit('devtools-opened')
    expect(withdraw).toHaveBeenCalled()
    expect(tab.state().devToolsOpen).toBe(true)
  })

  it('closes DevTools on the second toggle', () => {
    tab.devTools()
    tab.devTools()
    expect(contents.closeDevTools).toHaveBeenCalled()
    contents.emit('devtools-closed')
    expect(tab.state().devToolsOpen).toBe(false)
  })

  it('inspects an element, opening DevTools first only when it is closed', () => {
    tab.devTools({ x: 10.4, y: 20.6 })
    expect(contents.openDevTools).toHaveBeenCalledTimes(1)
    expect(contents.inspectElement).toHaveBeenCalledWith(10, 21)
    tab.devTools({ x: 1, y: 2 })
    expect(contents.openDevTools).toHaveBeenCalledTimes(1)
    expect(contents.inspectElement).toHaveBeenCalledTimes(2)
  })

  it('closes DevTools with the tab', () => {
    tab.applyBounds({ x: 0, y: 0, width: 10, height: 10 }, 1, true)
    tab.devTools()
    tab.close()
    expect(contents.closeDevTools).toHaveBeenCalled()
    expect(contents.close).toHaveBeenCalledWith({ waitForBeforeUnload: false })
    expect(host.removeChildView).toHaveBeenCalled()
    expect(withdraw).toHaveBeenCalled()
    tab.close()
    expect(contents.close).toHaveBeenCalledTimes(1)
  })
})

describe('destruction', () => {
  it('reports a page destroyed by someone else once, and sends no state after', () => {
    contents.destroy()
    expect(deps.onDestroyed).toHaveBeenCalledWith(tab)
    onStateChange.mockClear()
    contents.emit('did-start-loading')
    expect(onStateChange).not.toHaveBeenCalled()
    tab.close()
    expect(contents.close).not.toHaveBeenCalled()
  })
})

describe('certificate page and sign-in hooks (025-FR-021, 025-FR-022)', () => {
  const WARNING = { decisionId: 'd1', host: 'selfsigned.test', code: -202, shownAt: 5 }

  it('025-AC-021 shows the certificate page with its parts and the warning-up badge, then the page again', () => {
    onStateChange.mockClear()
    tab.setCertificateState({ warning: WARNING, sign: null })
    expect(onStateChange).toHaveBeenCalledTimes(1)
    const state = tab.state()
    expect(TabStateEventSchema.safeParse(state).success).toBe(true)
    expect(state).toMatchObject({ erfanaPage: 'certificate', security: 'warningUp', certificate: WARNING })
    tab.setCertificateState({ warning: null, sign: null })
    expect(tab.state().erfanaPage).toBe('empty')
    expect(tab.state()).not.toHaveProperty('certificate')
  })

  it('025-AC-021 names the failed address in the bar and the tab after its host while the warning is up', () => {
    contents.commit('https://a.test/x')
    contents.emit('page-title-updated', {}, 'Page A', true)
    tab.setCertificateState({ warning: WARNING, sign: null, failedUrl: 'https://selfsigned.test/login' })
    const state = tab.state()
    expect(TabStateEventSchema.safeParse(state).success).toBe(true)
    expect(state).toMatchObject({
      committedUrl: 'https://a.test/x',
      pendingUrl: 'https://selfsigned.test/login',
      title: '',
      origin: { kind: 'web', registrableDomain: 'selfsigned.test' },
      erfanaPage: 'certificate'
    })
    // Back to safety: the committed page, its title and its address return.
    tab.setCertificateState({ warning: null, sign: null })
    expect(tab.state()).toMatchObject({ committedUrl: 'https://a.test/x', pendingUrl: null, title: 'Page A', erfanaPage: null })
  })

  it('025-AC-021 shows the warning sign for a proceeded host or a failed subresource', () => {
    contents.commit('https://selfsigned.test/')
    tab.setCertificateState({ warning: null, sign: 'proceeded' })
    expect(tab.state()).toMatchObject({ security: 'proceeded', erfanaPage: null })
    tab.setCertificateState({ warning: null, sign: 'subresourceFailed' })
    expect(tab.state().security).toBe('subresourceFailed')
    tab.setCertificateState({ warning: null, sign: null })
    expect(tab.state().security).toBe('secure')
  })

  it('reports a pending user navigation, reloads after Proceed anyway and goes back for Back to safety', () => {
    expect(tab.hasPendingUserNavigation()).toBe(false)
    tab.reloadAt('https://selfsigned.test/page')
    expect(contents.loadURL).toHaveBeenCalledWith('https://selfsigned.test/page')
    expect(tab.hasPendingUserNavigation()).toBe(true)
    contents.commit('https://a.test/')
    contents.commit('https://b.test/')
    tab.goBack()
    expect(contents.navigationHistory.goBack).toHaveBeenCalledTimes(1)
  })
})

describe('user info (attacker pass F7, issue #448)', () => {
  it('never sends user info to the renderer, pending or committed, and still loads the full address', () => {
    expect(tab.navigate('https://accounts.example.com:pw@evil.test/login', 'address')).toEqual({ ok: true })
    expect(contents.loadURL).toHaveBeenCalledWith('https://accounts.example.com:pw@evil.test/login')
    expect(tab.state()).toMatchObject({ pendingUrl: 'https://evil.test/login', committedUrl: null })
    contents.commit('https://u@evil.test/login')
    const state = tab.state()
    expect(state.committedUrl).toBe('https://evil.test/login')
    expect(JSON.stringify(state)).not.toContain('@')
    expect(state.origin).toMatchObject({ kind: 'web', registrableDomain: 'evil.test' })
  })
})

describe('#499 device mode', () => {
  function devicePort() {
    const calls: string[] = []
    const op = (name: string) => (): Promise<void> => {
      calls.push(name)
      return Promise.resolve()
    }
    const port = {
      attached: true,
      probe: { isRunning: true, isHung: false },
      resetPageScale: op('reset'),
      setMetrics: (p: string) => op(`metrics ${p}`)(),
      clearMetrics: op('clear'),
      setSafeArea: op('safeArea'),
      setIdentity: (id: string) => op(`identity ${id}`)(),
      setTouch: (on: boolean) => op(`touch ${on}`)(),
      readFacts: () => Promise.resolve(null),
      captureScreenshot: () => Promise.resolve(null),
      setStartPayload: vi.fn(),
      onDetached: () => () => undefined,
      detachForTest: vi.fn()
    }
    return { port, calls }
  }

  it('the empty tab at Phone commits about:blank, sends the device values, then loads – unseen by the bar and the history', async () => {
    const { port, calls } = devicePort()
    const t = make({ attachCdp: () => ({ detach: vi.fn(), setVisible: vi.fn(), device: port }) })
    t.deviceMode.choose('phone')
    expect(t.navigate('https://a.test/', 'address')).toEqual({ ok: true })
    expect(contents.loadURL).toHaveBeenCalledWith('about:blank')
    // The blank document's own events are not the page's.
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'about:blank' })
    contents.commit('about:blank')
    contents.emit('did-stop-loading')
    expect(t.state()).toMatchObject({ committedUrl: null, pendingUrl: 'https://a.test/' })
    await vi.waitFor(() => expect(contents.loadURL).toHaveBeenLastCalledWith('https://a.test/'))
    expect(calls).toEqual(['reset', 'metrics phone', 'identity phone', 'touch true', 'safeArea'])
    contents.commit('https://a.test/')
    // The blank document's history entry went with the commit: Back does not lead to it.
    expect(t.state()).toMatchObject({ committedUrl: 'https://a.test/', widthPreset: 'phone', canGoBack: false })
    expect(contents.entries).toEqual([{ url: 'https://a.test/' }])
    // A second load has a document: no blank first.
    contents.loadURL.mockClear()
    t.navigate('https://b.test/', 'address')
    expect(contents.loadURL.mock.calls).toEqual([['https://b.test/']])
  })

  it('a newer load drops a prime that is still waiting', async () => {
    const { port } = devicePort()
    const t = make({ attachCdp: () => ({ detach: vi.fn(), setVisible: vi.fn(), device: port }) })
    t.deviceMode.choose('tablet')
    let finish: () => void = () => undefined
    contents.loadURL.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
    t.navigate('https://a.test/', 'address')
    t.navigate('https://b.test/', 'address')
    finish()
    await vi.waitFor(() => expect(contents.loadURL.mock.calls.map((c) => c[0])).toContain('https://b.test/'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(contents.loadURL.mock.calls.map((c) => c[0])).not.toContain('https://a.test/')
  })

  it('a preset change on a page reloads through the Reload path, bypassing the cache, armed with its outcome', async () => {
    const armLeave = vi.fn()
    const { port, calls } = devicePort()
    const t = make({ armLeave, attachCdp: () => ({ detach: vi.fn(), setVisible: vi.fn(), device: port }) })
    contents.commit('https://a.test/')
    t.deviceMode.choose('phone')
    // Touch and the identity go first; the reload once they answered (#499 plan § 1.8, 025-FR-012).
    expect(calls).toEqual(['touch true', 'identity phone'])
    await vi.waitFor(() => expect(contents.reloadIgnoringCache).toHaveBeenCalledTimes(1))
    expect(t.state()).toMatchObject({ widthPreset: 'phone', pendingUrl: 'https://a.test/', presetReloading: true })
    expect(TabStateEventSchema.parse(t.state()).presetReloading).toBe(true)
    const [repeat, outcome] = armLeave.mock.calls.at(-1)!
    expect(typeof outcome.shown).toBe('function')
    expect(calls).toEqual(['touch true', 'identity phone'])
    // Leave repeats the same reload.
    repeat()
    expect(contents.reloadIgnoringCache).toHaveBeenCalledTimes(2)
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'https://a.test/' })
    expect(calls.slice(2, 4)).toEqual(['reset', 'metrics phone'])
    // Its navigation started: no reload is in flight any more.
    expect(t.state()).not.toHaveProperty('presetReloading')
  })

  it('a preset reload that never starts (a POST result) is abandoned when it applies in place: leave arm, pending address and local arm go', async () => {
    vi.useFakeTimers()
    try {
      const disarm = vi.fn()
      const armLeave = vi.fn(() => disarm)
      const local = { isLocalAddress: () => true, arm: vi.fn(), disarm: vi.fn(), displayAddress: () => null, allowsRequest: () => true, setPendingLoad: vi.fn(), endPendingLoad: vi.fn() }
      const { port } = devicePort()
      const t = make({ armLeave, local, attachCdp: () => ({ detach: vi.fn(), setVisible: vi.fn(), device: port }) })
      contents.commit('http://127.0.0.1:4000/a.html')
      t.deviceMode.choose('phone')
      // The reload goes out once the touch sent before it answered.
      await vi.advanceTimersByTimeAsync(0)
      expect(t.state()).toMatchObject({ pendingUrl: 'http://127.0.0.1:4000/a.html' })
      expect(local.arm).toHaveBeenCalledWith('http://127.0.0.1:4000/a.html')
      await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS)
      expect(t.deviceMode.applied).toBe('phone')
      expect(disarm).toHaveBeenCalledTimes(1)
      expect(local.disarm).toHaveBeenCalledWith('http://127.0.0.1:4000/a.html')
      expect(local.endPendingLoad).toHaveBeenCalled()
      expect(t.state().pendingUrl).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('QG11-2 a Leave-repeated preset reload that never starts leaves no leave guard armed', async () => {
    vi.useFakeTimers()
    try {
      const disarms: ReturnType<typeof vi.fn>[] = []
      const armLeave = vi.fn(() => {
        const disarm = vi.fn()
        disarms.push(disarm)
        return disarm
      })
      const { port } = devicePort()
      const t = make({ armLeave, attachCdp: () => ({ detach: vi.fn(), setVisible: vi.fn(), device: port }) })
      contents.commit('https://a.test/')
      t.deviceMode.choose('phone')
      // The reload goes out once the touch sent before it answered.
      await vi.advanceTimersByTimeAsync(0)
      // A POST page asks before it unloads; Leave repeats the reload, which never starts either.
      const [repeat, outcome] = armLeave.mock.calls.at(-1)! as unknown as [() => void, PresetReloadOutcome]
      outcome.shown()
      repeat()
      expect(armLeave).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(RELOAD_START_TIMEOUT_MS)
      expect(t.deviceMode.applied).toBe('phone')
      expect(disarms[1]).toHaveBeenCalledTimes(1)
      expect(t.state().pendingUrl).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('tells the device mode when DevTools opens and closes', () => {
    const { port, calls } = devicePort()
    const t = make({ attachCdp: () => ({ detach: vi.fn(), setVisible: vi.fn(), device: port }) })
    contents.commit('https://a.test/')
    t.deviceMode.choose('phone')
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: 'https://a.test/' })
    contents.emit('devtools-opened')
    expect(t.deviceMode.snapshot().devToolsOpen).toBe(true)
    contents.emit('devtools-closed')
    expect(t.deviceMode.snapshot().devToolsOpen).toBe(false)
    expect(calls).toContain('clear')
  })
})
