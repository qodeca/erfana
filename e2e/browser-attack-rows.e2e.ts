// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Attack rows of `docs/engine/plan/04-security.md` § 6 that need no `<webview>`-only setup (engine plan S6):
 *
 * - G-23 debugger teardown: 50 tab-close cycles, each tab with its tab-kind CDP session attached, end with
 *   no crashed process and Erfana still answering.
 * - G-32 untrusted text stays text: a page title made of markup shows in Erfana's editor tab as those
 *   characters, and a URL made of markup shows in the address bar as text; no element or script of
 *   either runs in Erfana's window.
 *
 * They run on the default engine of the binary under test – the native view on stock Electron and on the
 * own-engine lane today – so the `<webview>` path of both rows waits for the own engine's per-OS default
 * (listed in `docs/testing/engine-switch/attack-suite.md`). Condition-based waits only.
 */
import type { ElectronApplication } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage } from './pages/browser-tab-ui.page'

const WAIT_MS = 15_000
const TEARDOWN_CYCLES = 50

/** Count every renderer and child process that dies abnormally from now on. */
async function watchCrashes(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp }) => {
    const g = globalThis as unknown as { __g23Crashes: string[] }
    g.__g23Crashes = []
    electronApp.on('render-process-gone', (_e, _wc, details) => {
      if (details.reason !== 'clean-exit') g.__g23Crashes.push(`renderer ${details.reason}`)
    })
    electronApp.on('child-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit') g.__g23Crashes.push(`${details.type} ${details.reason}`)
    })
  })
}

const crashes = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(() => (globalThis as unknown as { __g23Crashes: string[] }).__g23Crashes)

test.describe('S6 attack rows on the default engine', () => {
  test('G-23: 50 tabs closed with their CDP session attached leave no crashed process', async ({ appWithTestProject: app, browserTabs, browserServers }) => {
    test.setTimeout(240_000)
    await watchCrashes(app)
    const url = browserServers.sites.static.url('/index.html')
    for (let n = 0; n < TEARDOWN_CYCLES; n += 1) {
      const page = await browserTabs.open()
      await browserTabs.navigate(page.tabId, url)
      await browserTabs.waitForState(page.tabId, { committedUrl: url, loading: false })
      await browserTabs.close(page.tabId)
      await expect.poll(async () => (await browserTabs.tabs()).some((t) => t.tabId === page.tabId), { timeout: WAIT_MS, message: `cycle ${n}` }).toBe(false)
    }
    expect(await crashes(app)).toEqual([])
    // Erfana still answers: a new tab opens and loads.
    const last = await browserTabs.open()
    await browserTabs.navigate(last.tabId, url)
    await browserTabs.waitForState(last.tabId, { committedUrl: url, loading: false })
    test.info().annotations.push({ type: 'G-23 cycles', description: String(TEARDOWN_CYCLES) })
  })

  test('G-32: a page title made of markup shows as text in the editor tab and runs nothing in Erfana\'s window', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(app, window)
    const panel = await ui.openWithButton()
    const key = `g32-${test.info().workerIndex}-${test.info().repeatEachIndex}-${test.info().retry}`
    const url = browserServers.sites.static.url(`/__hold/${key}`)
    // In <title> markup is text already (RCDATA): document.title is these exact characters.
    const title = '<img src=x onerror="top.__g32 = 1"><b>G32</b>'
    await panel.load(url)
    await browserServers.held.waitForRequest(key)
    browserServers.held.release(key, { body: `<!doctype html><meta charset="utf-8"><title>${title}</title><p>G-32</p>` })
    await panel.waitForState({ committedUrl: url, loading: false, title })

    await expect(ui.editorTabs.first()).toContainText(title, { timeout: WAIT_MS })
    const inWindow = await window.evaluate(() => ({
      ran: (window as unknown as { __g32?: unknown }).__g32 ?? null,
      tabImages: document.querySelectorAll('[data-testid] img[src="x"]').length,
      handlers: document.querySelectorAll('[onerror]').length,
      bold: [...document.querySelectorAll('b')].filter((b) => b.textContent === 'G32').length
    }))
    expect(inWindow).toEqual({ ran: null, tabImages: 0, handlers: 0, bold: 0 })
  })
  test('G-32: a URL made of markup shows as text in the address bar and runs nothing in Erfana\'s window', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(app, window)
    const panel = await ui.openWithButton()
    // The engine percent-encodes `<`, `>`, `"` and spaces in a query and a fragment, and the address bar shows
    // that committed form, so the guard here is against a display that ever decodes it into markup.
    const url = new URL(browserServers.sites.static.url('/blank.html?q=<img src=x onerror="top.__g32u=1"><b>G32U</b>#<i>G32F</i>')).href
    await panel.load(url)
    await panel.waitForState({ committedUrl: url, loading: false })
    await expect(panel.addressDisplay).toContainText('G32U', { timeout: WAIT_MS })
    test.info().annotations.push({ type: 'G-32 address shown', description: (await panel.addressDisplay.textContent()) ?? '' })
    const inWindow = await window.evaluate(() => ({
      ran: (window as unknown as { __g32u?: unknown }).__g32u ?? null,
      images: document.querySelectorAll('img[src="x"]').length,
      handlers: document.querySelectorAll('[onerror]').length,
      bold: [...document.querySelectorAll('b')].filter((b) => b.textContent === 'G32U').length,
      italic: [...document.querySelectorAll('i')].filter((i) => i.textContent === 'G32F').length
    }))
    expect(inWindow).toEqual({ ran: null, images: 0, handlers: 0, bold: 0, italic: 0 })
  })
})
