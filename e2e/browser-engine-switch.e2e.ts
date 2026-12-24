// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Engine switch round trip (engine plan T9, 06-T13): a project's browser data survives
 * C1 → C2 → C1 – the `<webview>` page host, then the native page view on the same binary, then
 * the `<webview>` host again – with a restart at each switch. Checked at every step: the
 * cookie, the local-storage entry and the IndexedDB record a page wrote, the camera permission
 * answered with Allow, the site's zoom level, and tab restore (no tab comes back, 025-AC-006,
 * and a new tab on the site loads with all of the above).
 *
 * The zoom level and the permission are Erfana's own signed files. With no signing key (Linux
 * `basic_text`, S-26) they live in memory only and no restart keeps them, on any engine: then the
 * spec checks that no file was written and that each launch starts from the default, the same as
 * a restart without a switch. The C1 → C3 → C1 trip (stock Electron) needs the nightly stock lane
 * (engine plan T4).
 *
 * Runs only on Erfana's own engine (`ERFANA_ENGINE=own`): on stock Electron the `<webview>` host
 * is never chosen, and the spec is skipped. Condition-based waits only.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect, launchBrowserApp, type BrowserFixtureServers, type LaunchedBrowserApp } from './fixtures/browserHarness'
import { testHook, type BrowserPagePage } from './pages/browser-page.page'
import { BrowserTabUiPage, type BrowserPanelUi } from './pages/browser-tab-ui.page'

const WAIT_MS = 15_000
const C1 = { ERFANA_BROWSER_ENGINE: 'webview' }
const C2 = { ERFANA_BROWSER_ENGINE: 'view' }
const EXTRA_ARGS = ['--use-fake-device-for-media-stream']
const KEY = 'erfana_isolation_probe'
const VALUE = '7f3a'

interface Seen {
  cookie: boolean
  localStorage: string | null
  indexedDb: string | null
  camera: string
  zoomPercent: number | undefined
}

const engineOf = (window: Page): Promise<string> =>
  window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())

const erfanaFile = (projectPath: string, name: string): string => path.join(projectPath, '.erfana', 'browser', 'profile', 'Erfana', name)

/** Read the IndexedDB record `__probe.write()` stored, or `null` when the database or the record is gone. */
const READ_IDB = `new Promise((resolve) => {
  const open = indexedDB.open(${JSON.stringify(KEY)})
  open.onupgradeneeded = () => { open.transaction.abort(); resolve(null) }
  open.onerror = () => resolve(null)
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('probe')) { db.close(); resolve(null); return }
    const get = db.transaction('probe').objectStore('probe').get(${JSON.stringify(KEY)})
    get.onsuccess = () => { db.close(); resolve(get.result ?? null) }
    get.onerror = () => { db.close(); resolve(null) }
  }
})`

const CAMERA = `navigator.permissions.query({ name: 'camera' }).then((s) => s.state, (e) => e.name)`

/** Open the probe page in a new tab over HTTPS (a site permission is asked only in a secure context). */
async function openProbe(launched: LaunchedBrowserApp, servers: BrowserFixtureServers): Promise<{ panel: BrowserPanelUi; page: BrowserPagePage }> {
  const panel = await new BrowserTabUiPage(launched.app, launched.window).openWithButton()
  // Trusted per browser session, so only once the tab has its project's session.
  expect(await testHook<number>(launched.app, 'site', 'trustTestCa', servers.tls.caPem)).toBeGreaterThan(0)
  const url = servers.sites.hostile.url('/session-probe.html', { secure: true })
  await panel.load(url)
  await panel.waitForState({ committedUrl: url, loading: false })
  const page = await panel.page()
  await page.waitForLoaded(url)
  return { panel, page }
}

async function seen(launched: LaunchedBrowserApp, page: BrowserPagePage): Promise<Seen> {
  const probe = await page.eval<{ cookie: string; localStorage: string[] }>('window.__probe.read()')
  const entry = probe.localStorage.find((e) => e.startsWith(`${KEY}=`))
  return {
    cookie: probe.cookie.includes(`${KEY}=${VALUE}`),
    localStorage: entry === undefined ? null : entry.slice(KEY.length + 1),
    indexedDb: await page.eval<string | null>(READ_IDB),
    camera: await page.eval<string>(CAMERA),
    zoomPercent: (await launched.tabs.lastState(page.tabId))?.zoomPercent
  }
}

test.describe('engine plan T9: engine switch round trip', () => {
  let launched: LaunchedBrowserApp | null = null

  test.afterEach(async () => {
    await launched?.close()
    launched = null
  })

  test('C1 → C2 → C1 keeps cookies, local storage, IndexedDB, the camera permission, the site zoom and tab restore', async ({
    userDataDir,
    homeDir,
    testProject,
    browserServers
  }) => {
    test.setTimeout(240_000)
    const launch = async (appEnv: Record<string, string>): Promise<LaunchedBrowserApp> => {
      launched = await launchBrowserApp({ userDataDir, homeDir, projectPath: testProject.path, appEnv, extraArgs: EXTRA_ARGS })
      return launched
    }
    const restart = async (appEnv: Record<string, string>, engine: string): Promise<LaunchedBrowserApp> => {
      await launched?.close()
      launched = null
      const next = await launch(appEnv)
      expect(await engineOf(next.window), 'the engine this launch was switched to').toBe(engine)
      // Tab restore: no browser tab comes back after a restart (025-AC-006), on either engine.
      expect(await next.tabs.tabs()).toEqual([])
      return next
    }

    // C1: the <webview> host. The page writes its data, the camera is allowed, the site is zoomed to 125%.
    const first = await launch(C1)
    test.skip((await engineOf(first.window)) !== 'webview', 'the <webview> page host runs only on Erfana\'s own engine (ERFANA_ENGINE=own)')
    const { panel, page } = await openProbe(first, browserServers)
    // What the page reads before it asks: the state of a site with no saved decision.
    const unasked = await page.eval<string>(CAMERA)
    await page.eval('window.__probe.write().then((p) => { window.__written = p }); 0')
    await page.waitFor('window.__written !== undefined', 'probe written')
    await testHook(first.app, 'browserInput', 'execWithGesture', page.tabId, 'navigator.mediaDevices.getUserMedia({ video: true }).then((s) => { window.__camera = s }, () => {}); 0')
    await panel.answerRow('permission', 'Allow')
    await page.waitFor(`navigator.permissions.query({ name: 'camera' }).then((s) => s.state === 'granted')`, 'camera granted')
    for (const step of ['in', 'in'] as const) {
      await first.window.evaluate((s) => (window as unknown as { api: { browserTab: { zoom(tab: string, step: string): unknown } } }).api.browserTab.zoom(...s), [page.tabId, step] as [string, string])
    }
    await expect.poll(async () => (await first.tabs.lastState(page.tabId))?.zoomPercent, { timeout: WAIT_MS }).toBe(125)
    const written: Seen = { cookie: true, localStorage: VALUE, indexedDb: VALUE, camera: 'granted', zoomPercent: 125 }
    expect(await seen(first, page), 'C1 before the switch').toEqual(written)

    // Signed files only with a signing key; without one (Linux basic_text) both last until quit, whatever the engine.
    // macOS and Windows always have a key, and each file lands a moment after its value changed: wait for both, or a
    // read before the write takes a saved value for a lost one.
    if (process.platform !== 'linux') {
      await expect
        .poll(() => ['zoom.json', 'permissions.json'].filter((name) => !fs.existsSync(erfanaFile(testProject.path, name))), { timeout: WAIT_MS })
        .toEqual([])
    }
    const saved = { zoom: fs.existsSync(erfanaFile(testProject.path, 'zoom.json')), permissions: fs.existsSync(erfanaFile(testProject.path, 'permissions.json')) }
    test.info().annotations.push({ type: 'signed files', description: JSON.stringify(saved) })
    const expected: Seen = {
      ...written,
      camera: saved.permissions ? 'granted' : unasked,
      zoomPercent: saved.zoom ? 125 : 100
    }

    // C2: the native view on the same binary, then C1 again.
    for (const [env, engine] of [
      [C2, 'view'],
      [C1, 'webview']
    ] as const) {
      const next = await restart(env, engine)
      const again = await openProbe(next, browserServers)
      await expect
        .poll(async () => (await next.tabs.lastState(again.page.tabId))?.zoomPercent, { timeout: WAIT_MS })
        .toBe(expected.zoomPercent)
      expect(await seen(next, again.page), `${engine} after the switch`).toEqual(expected)
    }
  })
})
