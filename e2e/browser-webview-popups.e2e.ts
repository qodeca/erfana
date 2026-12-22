// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * 025-AC-011 on the `<webview>` page host (engine plan A8, owner decision A8-Q2): a guest page's
 * opens reach the tab's window-open handler (`popups/TabWindowOpen.ts`) exactly as on the native
 * view – the guest runs with `disablePopups: false` (`webview/attachGuard.ts`). An allowed open
 * without an opener becomes a tab that adopts the `webContents` Chromium created; one that keeps its
 * opener becomes a popup window; an open without a user action is blocked with "Pop-up blocked",
 * and **Allow once** opens it.
 *
 * The opener is a real guest (opened through the editor area, `dock` test hook). The adopted tab is
 * a native view inside the `<webview>` window, as the context menu's new tab already is: the spec
 * checks it is shown, takes input, runs script, and closes without taking its opener or the
 * window's guest with it.
 *
 * Runs only on Erfana's own engine (`ERFANA_ENGINE=own`); skipped on stock Electron, where
 * `browser-popups-dialogs.e2e.ts` covers the same criteria on the native view. The rate limit,
 * **Always allow for this site**, popup sizes and keys in a popup are the same main-side code on both
 * engines and are not repeated here. Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import type { BrowserTabPage } from './pages/browser-tab.page'
import type { BrowserPagePage } from './pages/browser-page.page'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'

const WAIT_MS = 15_000

test.use({ appEnv: { ERFANA_BROWSER_ENGINE: 'webview' } })

type Rec = Record<string, unknown>

interface Recorder {
  __popRec?: { strip: Rec[]; tabAdded: Rec[] }
  api: { browserTab: Record<string, (...args: unknown[]) => unknown> & { engine(): string } }
}

interface HookPopup {
  pageWebContentsId: number
  openerTabId: string
  title: string
  committedUrl: string | null
  contentWidth: number
  contentHeight: number
}

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

async function needWebviewEngine(window: Page): Promise<void> {
  const engine = await window.evaluate(() => (window as unknown as Recorder).api.browserTab.engine())
  if (process.env.ERFANA_ENGINE === 'own') expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
  test.skip(engine !== 'webview', 'needs Erfana\'s own engine (ERFANA_ENGINE=own)')
}

async function hook<T>(app: ElectronApplication, group: string, name: string, ...args: unknown[]): Promise<T> {
  return (await app.evaluate(
    async (_electron, [g, n, a]) => {
      const hooks = (globalThis as unknown as { __erfanaTestHooks?: Record<string, Record<string, (...x: unknown[]) => unknown>> }).__erfanaTestHooks
      if (!hooks?.[g as string]) throw new Error('Test hooks are not installed (build with npm run build:e2e)')
      return hooks[g as string]![n as string]!(...(a as unknown[]))
    },
    [group, name, args] as const
  )) as T
}

const popups = (app: ElectronApplication): Promise<HookPopup[]> => hook(app, 'popup', 'popups')

async function installRecorders(window: Page): Promise<void> {
  await window.evaluate(() => {
    const w = window as unknown as Recorder
    if (w.__popRec) return
    const rec = { strip: [] as Rec[], tabAdded: [] as Rec[] }
    w.__popRec = rec
    w.api.browserTab['onStrip']!((e: Rec) => rec.strip.push(e))
    w.api.browserTab['onTabAdded']!((e: Rec) => rec.tabAdded.push(e))
  })
}

const recorded = (window: Page, kind: 'strip' | 'tabAdded'): Promise<Rec[]> =>
  window.evaluate((k) => (window as unknown as Recorder).__popRec?.[k as 'strip'] ?? [], kind)

/** Open a browser panel on `url`: the guest's tab, its panel id. */
async function openGuest(browserTabs: BrowserTabPage, url: string): Promise<{ panelId: string; page: BrowserPagePage }> {
  await installRecorders(browserTabs.window)
  const panelId = await dock(browserTabs.window, { kind: 'openBrowser' })
  expect(typeof panelId).toBe('string')
  await expect.poll(async () => (await browserTabs.tabs()).length, { timeout: WAIT_MS }).toBe(1)
  const page = browserTabs.page((await browserTabs.tabs())[0]!.tabId)
  expect(await browserTabs.navigate(page.tabId, url)).toEqual({ ok: true })
  await browserTabs.waitForState(page.tabId, { committedUrl: url, loading: false })
  await page.waitForLoaded(url)
  return { panelId: panelId as string, page }
}

/** The page's `webContents` type: the opener must be a `<webview>` guest. */
async function typeOf(app: ElectronApplication, browserTabs: BrowserTabPage, tabId: string): Promise<string> {
  const id = (await browserTabs.tabs()).find((t) => t.tabId === tabId)!.webContentsId
  return app.evaluate(({ webContents }, wcId) => webContents.fromId(wcId)?.getType() ?? 'gone', id)
}

async function waitForTabOn(browserTabs: BrowserTabPage, via: string): Promise<string> {
  await expect.poll(async () => (await browserTabs.tabs()).some((t) => t.url.includes(`via=${via}`)), { timeout: WAIT_MS, message: `a tab for ${via}` }).toBe(true)
  return (await browserTabs.tabs()).find((t) => t.url.includes(`via=${via}`))!.tabId
}

async function waitForPopupCount(app: ElectronApplication, count: number): Promise<HookPopup[]> {
  await expect.poll(async () => (await popups(app)).length, { timeout: WAIT_MS, message: `${count} popups` }).toBe(count)
  return popups(app)
}

async function backTo(window: Page, panelId: string): Promise<void> {
  expect(await dock(window, { kind: 'activate', panelId })).toBe(true)
  await expect.poll(() => dock(window, { kind: 'active' }), { timeout: WAIT_MS }).toBe(panelId)
}

test.describe('025-AC-011 on the <webview> page host', { tag: '@engine:webview-only' }, () => {
  test('025-AC-011 _blank link, middle-click and noopener open adopted tabs; the opener-keeping opens are popups', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const window = browserTabs.window
    await needWebviewEngine(window)
    const url = browserServers.sites.static.url('/popups.html', { host: 'staging.test' })
    const { panelId, page } = await openGuest(browserTabs, url)
    expect(await typeOf(app, browserTabs, page.tabId)).toBe('webview')

    await page.clickSelector('#blank-link')
    const blankTab = await waitForTabOn(browserTabs, 'blank-link')
    // The foreground tab's editor tab became the active panel.
    await expect.poll(() => dock(window, { kind: 'active' }), { timeout: WAIT_MS }).not.toBe(panelId)

    // The adopted tab works as a tab: Chromium's webContents (a native view in this window), shown
    // while its editor tab is active, taking input and running script.
    expect(await typeOf(app, browserTabs, blankTab)).toBe('window')
    await expect.poll(async () => (await browserTabs.tabs()).find((t) => t.tabId === blankTab)?.attached, { timeout: WAIT_MS, message: 'the adopted tab is shown' }).toBe(true)
    const adopted = browserTabs.page(blankTab)
    await adopted.waitFor(`document.readyState === 'complete'`, 'the adopted page loaded')
    await adopted.eval(`window.__clicked = false; document.body.style.minHeight = '400px'; document.body.addEventListener('click', () => { window.__clicked = true }); 0`)
    await adopted.clickSelector('body')
    await adopted.waitFor('window.__clicked === true', 'the adopted tab takes a click')
    await backTo(window, panelId)
    const plain = await page.eval<{ x: number; y: number }>(
      `(() => { const r = document.getElementById('plain-link').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`
    )
    await page.waitForInputReady()
    await hook(app, 'popup', 'clickButton', page.tabId, plain.x, plain.y, 'middle')
    await waitForTabOn(browserTabs, 'plain-link')
    await backTo(window, panelId)
    await page.clickSelector('#open-noopener')
    await waitForTabOn(browserTabs, 'noopener')
    await backTo(window, panelId)
    // Each is a page-opened tab announced to the owning window, never a popup window.
    await expect.poll(async () => (await recorded(window, 'tabAdded')).filter((e) => e['openerTabId'] === page.tabId).length).toBe(3)
    expect((await recorded(window, 'tabAdded')).find((e) => e['tabId'] === blankTab)).toMatchObject({ background: false })
    expect(await popups(app)).toHaveLength(0)

    // A sign-in popup: its own window, 500 × 600, opener kept; it posts to its opener and closes.
    await page.clickSelector('#open-auth')
    const [auth] = await waitForPopupCount(app, 1)
    await expect.poll(async () => (await popups(app))[0]?.committedUrl ?? '').toContain('via=auth')
    const shown = (await popups(app))[0]!
    expect(Math.abs(shown.contentWidth - 500)).toBeLessThanOrEqual(1)
    expect(Math.abs(shown.contentHeight - 600)).toBeLessThanOrEqual(1)
    expect(shown.title).toMatch(/^staging\.test(:\d+)? – Erfana$/)
    expect(shown.openerTabId).toBe(page.tabId)
    expect(await hook(app, 'popup', 'popupExec', auth!.pageWebContentsId, 'window.opener !== null')).toBe(true)
    await hook(app, 'popup', 'popupExec', auth!.pageWebContentsId, `document.getElementById('send-ok').click()`)
    await page.waitFor(`document.getElementById('opener-message').textContent === 'ok'`, 'the opener got "ok"')
    expect(await page.eval<string>(`document.getElementById('opener-cookie').textContent`)).toContain('popup_cookie=set-in-popup')
    await waitForPopupCount(app, 0)

    // window.open(url) with no features keeps its opener: an 800 × 600 popup.
    await page.clickSelector('#open-default')
    const [plainPopup] = await waitForPopupCount(app, 1)
    expect(Math.abs(plainPopup!.contentWidth - 800)).toBeLessThanOrEqual(1)
    expect(Math.abs(plainPopup!.contentHeight - 600)).toBeLessThanOrEqual(1)

    // Close order: the adopted tab closes alone; the opener's guest stays. Closing the opener closes its popup.
    await browserTabs.close(blankTab)
    await expect.poll(async () => (await browserTabs.tabs()).some((t) => t.tabId === blankTab), { timeout: WAIT_MS }).toBe(false)
    expect(await typeOf(app, browserTabs, page.tabId)).toBe('webview')
    expect(await page.eval('document.readyState')).toBe('complete')
    await browserTabs.close(page.tabId)
    await waitForPopupCount(app, 0)
  })

  test('025-AC-011 opens without a user action are blocked with "Pop-up blocked"; Allow once opens one after the guard', async ({ browserTabs, browserServers }) => {
    const app = browserTabs.app
    const window = browserTabs.window
    await needWebviewEngine(window)
    const { page } = await openGuest(browserTabs, browserServers.sites.static.url('/popups.html'))

    expect(await page.eval<boolean[]>('window.__fixture.openMany(6)')).toEqual([false, false, false, false, false, false])
    await expect
      .poll(async () => (await recorded(window, 'strip')).some((e) => e['tabId'] === page.tabId && e['op'] === 'add' && (e['row'] as Rec)['kind'] === 'popupBlocked'), { timeout: WAIT_MS })
      .toBe(true)
    const row = (await recorded(window, 'strip')).filter((e) => e['tabId'] === page.tabId && e['op'] === 'add').at(-1)!['row'] as Rec
    expect(row['text']).toBe('Pop-up blocked')
    expect(await popups(app)).toHaveLength(0)
    expect((await browserTabs.tabs()).length).toBe(1)

    await hook(app, 'clock', 'advance', 500)
    await window.evaluate(
      (r) => (window as unknown as Recorder).api.browserTab['answerStrip']!(r),
      { tabId: page.tabId, requestId: row['requestId'], answer: 'allowOnce' }
    )
    await waitForTabOn(browserTabs, 'auto-5')
    expect(await popups(app)).toHaveLength(0)
  })
})
