// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Attach once and guest lifetime (engine plan S4, L9 and L11; attack rows G-10 and G-19 of
 * `docs/engine/plan/04-security.md` § 6). G-11 – 20 layout cycles with no re-attach – is
 * `browser-webview-host.e2e.ts`.
 *
 * G-10: script in the window copies a tab's Surface Embed token onto its own `<embed>`. On the own
 * engine that attaches the tab's page a second time (measured); the guard closes that guest, so no
 * foreign page shows there and no input reaches it. A forged token attaches nothing. A remount the
 * window armed through `browser-tab:armRemount` is let through once – the control that shows the
 * close comes from the rule. Not covered: another window's token (one window here).
 * G-19: a window reload or a dead window renderer leaves no guest of the old document alive.
 * G-02, G-04: `<webview>` elements the window makes with no ticket, a forged, a spent or a pre-reload
 * ticket create no guest. G-13: only the main window may host one.
 * G-01 (the e2e form, engine plan S6 – it runs on every Electron bump with G-06, G-09 and G-10): on the real
 * binary a guest's preferences read back as the browser literal, with the tag, preload and Node off, in a
 * project session, and the ticket never reaches its history; an element that asks for a preload, a
 * partition, `webpreferences` or `allowpopups` with a live ticket is refused by name and creates no guest.
 * The same test reads G-25's process half: the guest never shares an OS process with a window.
 * G-25, its profile half: a cookie a page sets in project A stays in A's profile; after a switch to
 * project B, B's page runs in another profile and sees none of it, and Erfana's own session never has it.
 * E14 – no-regression guard only, it cannot see the bug: on the own engine a guest attaches only once its
 * window is visible, but Playwright keeps a hidden window's page "visible", so here the guest attaches at once
 * and this test passes without the fix too. It guards that a tab opened while the window is hidden still opens
 * when the window shows. The check that can fail is `e2e/fixtures/webviewHiddenAttachDriver.cjs` (app as shipped).
 *
 * Runs only on Erfana's own engine (`ERFANA_ENGINE=own`, where it must not skip). Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from './fixtures/browserHarness'
import { appLogsDir, E2E_TEMP_DIR, removeDirWithRetry } from './fixtures/isolation'
import { LogTail } from './fixtures/logTail'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { browserWebPreferencesFor } from '../src/main/services/browser/browserWebPreferences'

const WAIT_MS = 15_000

test.use({ appEnv: { ERFANA_BROWSER_ENGINE: 'webview' } })

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

async function needWebviewEngine(window: Page): Promise<void> {
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  if (process.env.ERFANA_ENGINE === 'own') expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
  test.skip(engine !== 'webview', 'needs Erfana\'s own engine (ERFANA_ENGINE=own)')
}

/** Record every guest's attaches and destruction, from now on. */
async function watchGuests(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp, webContents }) => {
    const g = globalThis as unknown as { __s4: { attaches: Record<number, number>; destroyed: number[] } }
    g.__s4 = { attaches: {}, destroyed: [] }
    const watch = (wc: Electron.WebContents): void => {
      // `did-attach` is the guest's own attach event; Electron's typings list it on the <webview> tag only.
      ;(wc as unknown as NodeJS.EventEmitter).on('did-attach', () => (g.__s4.attaches[wc.id] = (g.__s4.attaches[wc.id] ?? 0) + 1))
      wc.once('destroyed', () => g.__s4.destroyed.push(wc.id))
    }
    for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'webview') watch(wc)
    electronApp.on('web-contents-created', (_e, wc) => {
      if (wc.getType() === 'webview') watch(wc)
    })
  })
}

const guestState = (app: ElectronApplication): Promise<{ attaches: Record<number, number>; destroyed: number[]; alive: number[] }> =>
  app.evaluate(({ webContents }) => {
    const g = globalThis as unknown as { __s4: { attaches: Record<number, number>; destroyed: number[] } }
    const alive = webContents.getAllWebContents().filter((wc) => wc.getType() === 'webview' && !wc.isDestroyed()).map((wc) => wc.id)
    return { attaches: g.__s4.attaches, destroyed: g.__s4.destroyed, alive: alive.sort((a, b) => a - b) }
  })

/** Open a browser panel and wait for its page: its tab id and guest id. */
async function openTab(app: ElectronApplication, window: Page): Promise<{ tabId: string; guestId: number }> {
  const before = (await guestState(app)).alive
  const count = await window.locator('#erf-page-host [data-tab-id]').count()
  expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
  await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(count + 1)
  const tabId = (await window.locator('#erf-page-host [data-tab-id]').last().getAttribute('data-tab-id')) ?? ''
  let guestId = -1
  await expect
    .poll(async () => {
      guestId = (await guestState(app)).alive.find((id) => !before.includes(id)) ?? -1
      return guestId
    }, { timeout: WAIT_MS })
    .toBeGreaterThan(0)
  return { tabId, guestId }
}

/** Put a raw Surface Embed `<embed>` in the window with `token` (a tab's, read from its open shadow root, or forged). */
const rogueEmbed = (window: Page, tabId: string | null, forged = ''): Promise<string> =>
  window.evaluate(
    ({ id, fake }) => {
      const page = id === null ? null : document.querySelector(`#erf-page-host [data-tab-id="${id}"] webview`)
      const token = page?.shadowRoot?.querySelector('embed')?.getAttribute('data-content-id') ?? fake
      const rogue = document.createElement('embed')
      rogue.setAttribute('data-content-id', token)
      rogue.style.cssText = 'position: fixed; left: 0; top: 0; width: 320px; height: 240px'
      rogue.setAttribute('type', 'application/x-chromium-surface-embed')
      document.body.append(rogue)
      return token
    },
    { id: tabId, fake: forged }
  )

test.describe('S4 attach once and guest lifetime', { tag: '@engine:webview-only' }, () => {
  test('G-10: a tab\'s token on the window\'s own <embed> closes that page; a forged token attaches nothing; an armed remount is let through once', async ({ appWithTestProject: app, windowWithTestProject: window }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const a = await openTab(app, window)
    const b = await openTab(app, window)
    await expect.poll(async () => (await guestState(app)).attaches, { timeout: WAIT_MS }).toEqual({ [a.guestId]: 1, [b.guestId]: 1 })

    // Forged: nothing attaches, nothing closes.
    expect(await rogueEmbed(window, null, '0123456789ABCDEF0123456789ABCDEF')).toHaveLength(32)
    // Stolen without an arm: tab A's page attaches a second time and is closed.
    const token = await rogueEmbed(window, a.tabId)
    expect(token).toMatch(/^[0-9A-F]{32}$/)
    await expect.poll(async () => (await guestState(app)).destroyed, { timeout: WAIT_MS }).toEqual([a.guestId])
    const afterTheft = await guestState(app)
    expect(afterTheft.attaches[a.guestId]).toBe(2)
    expect(afterTheft.alive).toEqual([b.guestId])

    // Control: main arms a remount of tab B first (a test hook: no app path arms one yet) – that re-attach is let through, once.
    expect(await app.evaluate((_e, id) => (globalThis as unknown as { __erfanaTestHooks: { browser: { armRemount(id: string): boolean } } }).__erfanaTestHooks.browser.armRemount(id), b.tabId)).toBe(true)
    await rogueEmbed(window, b.tabId)
    await expect.poll(async () => (await guestState(app)).attaches[b.guestId], { timeout: WAIT_MS }).toBe(2)
    expect((await guestState(app)).alive).toEqual([b.guestId])
    // The arm is spent: the next theft closes B.
    await rogueEmbed(window, b.tabId)
    await expect.poll(async () => (await guestState(app)).destroyed, { timeout: WAIT_MS }).toEqual([a.guestId, b.guestId])
  })

  test('G-19: three window reloads leave no guest of the old document alive', async ({ appWithTestProject: app, windowWithTestProject: window, homeDir }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const log = new LogTail(path.join(appLogsDir(homeDir), 'main.log'))
    for (let n = 0; n < 3; n += 1) {
      const { guestId } = await openTab(app, window)
      await log.mark()
      await app.evaluate(({ BrowserWindow }) => {
        for (const w of BrowserWindow.getAllWindows()) if (!w.webContents.getURL().startsWith('devtools:')) w.webContents.reload()
      })
      await expect.poll(async () => (await guestState(app)).destroyed.includes(guestId), { timeout: WAIT_MS, message: `reload ${n}` }).toBe(true)
      // The guard's own close (L9), not only the engine's: the engine also destroys a reloaded window's guests.
      await log.waitFor(/Closed the <webview> guests of a window.*navigation/, { timeout: WAIT_MS, message: `L9 close on reload ${n}` })
      // The new document: its test hook answers once it is up (a call into the old one fails while it goes).
      const hookReady = (): Promise<string> =>
        window.evaluate(() => typeof (window as unknown as { __erfanaTest?: { dock?: unknown } }).__erfanaTest?.dock).catch(() => 'reloading')
      await expect.poll(hookReady, { timeout: WAIT_MS }).toBe('function')
      await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(0)
      // A reload leaves the window on the Welcome tab with no project open: open it again from Recent Projects.
      const recent = window.locator(`[data-testid^="${TEST_IDS.WELCOME_RECENT_PROJECT}-"]`).filter({ has: window.locator('.recent-project-name') }).first()
      await expect(recent).toBeVisible({ timeout: WAIT_MS })
      await recent.click()
      await expect(window.locator('[title="No project open"]')).toHaveCount(0, { timeout: WAIT_MS })
      // The next open needs the project's editor area: wait for its tree, as a project open does (CI saw one
      // reopened window add no page in 15 s, run 50939610277 – not seen locally in 20 runs).
      await expect(window.getByTestId(TEST_IDS.PROJECT_TREE)).toBeVisible({ timeout: WAIT_MS })
      expect((await guestState(app)).alive).not.toContain(guestId)
    }
  })

  test('G-19: a dead window renderer leaves no guest alive', async ({ appWithTestProject: app, windowWithTestProject: window, homeDir }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const { guestId } = await openTab(app, window)
    const log = new LogTail(path.join(appLogsDir(homeDir), 'main.log'))
    await log.mark()
    await app.evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) if (w.webContents.getURL().includes('index.html') || w.webContents.getURL().startsWith('http')) w.webContents.forcefullyCrashRenderer()
    })
    await expect.poll(async () => (await guestState(app)).destroyed.includes(guestId), { timeout: WAIT_MS }).toBe(true)
    expect((await guestState(app)).alive).toEqual([])
    await log.waitFor(/Closed the <webview> guests of a window.*renderer gone/, { timeout: WAIT_MS, message: 'L9 close on a dead renderer' })
  })

  test('G-19: a window navigation the window\'s guard cancels keeps every page alive', async ({ appWithTestProject: app, windowWithTestProject: window, homeDir }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const a = await openTab(app, window)
    const b = await openTab(app, window)
    const log = new LogTail(path.join(appLogsDir(homeDir), 'main.log'))
    await log.mark()
    // A hostile `location.href =` in the window: the baseline guard cancels it at `will-navigate`.
    await window.evaluate(() => { location.href = 'https://example.invalid/s4' })
    await log.waitFor(/Blocked webContents navigation/, { timeout: WAIT_MS })
    // The window is still the app: a dock call answers, and no page was closed.
    expect(await dock(window, { kind: 'groups' })).toBeGreaterThan(0)
    expect((await guestState(app)).alive.sort()).toEqual([a.guestId, b.guestId].sort())
    expect(await log.appended()).not.toMatch(/Closed the <webview> guests of a window/)
  })

  test('G-02, G-04: no ticket, a forged, a spent or a pre-reload ticket: each attach is refused and no guest is created', async ({ appWithTestProject: app, windowWithTestProject: window }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const { tabId } = await openTab(app, window)
    const panelId = await window.locator(`#erf-page-host [data-tab-id="${tabId}"]`).getAttribute('data-panel-id')
    const created = (): Promise<number> => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((wc) => wc.getType() === 'webview').length)
    expect(await created()).toBe(1)
    // A fresh ticket, issued now and kept for after the reload.
    const kept = await window.evaluate((id) => (window as unknown as { api: { browserTab: { prepareWebview(id: string): Promise<{ ticket?: string }> } } }).api.browserTab.prepareWebview(id), panelId ?? '')
    expect(kept.ticket).toMatch(/^[0-9a-f-]{36}$/)
    const mount = (src: string): Promise<void> =>
      window.evaluate((value) => {
        const el = document.createElement('webview')
        // A refused attach answers the element with guest id -1, which it reports as `destroyed`.
        el.addEventListener('destroyed', () => el.setAttribute('data-refused', ''))
        if (value !== '') el.setAttribute('src', value)
        el.style.cssText = 'position: fixed; left: 0; top: 0; width: 200px; height: 100px'
        document.body.append(el)
      }, src)
    const spent = await window.locator(`#erf-page-host [data-tab-id="${tabId}"] webview`).getAttribute('src')
    const refused = (): Promise<number> => window.evaluate(() => document.querySelectorAll('body > webview[data-refused]').length)
    for (const src of ['about:blank', 'about:blank#erfana-ticket=0b7c1d4e-2f3a-4b5c-8d6e-7f8091a2b3c4', spent ?? '']) await mount(src)
    await expect.poll(refused, { timeout: WAIT_MS }).toBe(3)
    expect(await created()).toBe(1)

    await app.evaluate(({ BrowserWindow }) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.reload()
    })
    const hookReady = (): Promise<string> =>
      window.evaluate(() => typeof (window as unknown as { __erfanaTest?: { dock?: unknown } }).__erfanaTest?.dock).catch(() => 'reloading')
    await expect.poll(hookReady, { timeout: WAIT_MS }).toBe('function')
    await expect.poll(created, { timeout: WAIT_MS }).toBe(0)
    await mount(`about:blank#erfana-ticket=${kept.ticket ?? ''}`)
    await expect.poll(refused, { timeout: WAIT_MS }).toBe(1)
    expect(await created()).toBe(0)
    expect((await guestState(app)).attaches).not.toHaveProperty('undefined')
  })

  test('G-01: a guest reads back the browser literal in a project session with no ticket in its history; hostile attributes with a live ticket are refused by name', async ({ appWithTestProject: app, windowWithTestProject: window, homeDir }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const { tabId, guestId } = await openTab(app, window)
    const seen = await app.evaluate(({ webContents, session, BrowserWindow }, id) => {
      const wc = webContents.fromId(id)
      if (wc === undefined) return null
      const hostPids = BrowserWindow.getAllWindows().map((w) => w.webContents.getOSProcessId())
      const prefs = (wc as unknown as { getLastWebPreferences(): Record<string, unknown> }).getLastWebPreferences()
      const plain: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(prefs)) if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) plain[k] = v
      return {
        prefs: plain,
        defaultSession: wc.session === session.defaultSession,
        sharesHostProcess: hostPids.includes(wc.getOSProcessId()),
        history: wc.navigationHistory.getAllEntries().map((e) => e.url)
      }
    }, guestId)
    expect(seen).not.toBeNull()
    const expected: Record<string, unknown> = { ...browserWebPreferencesFor(process.platform), plugins: false }
    const reported = Object.keys(expected).filter((k) => seen!.prefs[k] !== undefined)
    expect(reported.length, 'keys read back').toBeGreaterThan(0)
    expect(Object.fromEntries(reported.map((k) => [k, seen!.prefs[k]]))).toEqual(Object.fromEntries(reported.map((k) => [k, expected[k]])))
    expect(seen!.prefs['webviewTag']).toBe(false)
    expect(seen!.prefs['nodeIntegration']).toBe(false)
    expect(seen!.prefs['sandbox']).toBe(true)
    expect(seen!.prefs['contextIsolation']).toBe(true)
    expect(seen!.prefs['preload'] ?? null).toBeNull()
    expect(seen!.prefs['partition']).toBeUndefined()
    expect(seen!.defaultSession, 'the guest runs in a project browser session, not Erfana\'s').toBe(false)
    // G-25, its process half: the window and the page never share an OS process.
    expect(seen!.sharesHostProcess, 'the guest runs in a renderer process of its own').toBe(false)
    expect(seen!.history.filter((url) => url.includes('erfana-ticket')), 'the ticket never loads').toEqual([])

    // Hostile elements, each with a live ticket: refused by name before the ticket is spent, no guest created.
    const panelId = (await window.locator(`#erf-page-host [data-tab-id="${tabId}"]`).getAttribute('data-panel-id')) ?? ''
    const log = new LogTail(path.join(appLogsDir(homeDir), 'main.log'))
    await log.mark()
    const hostile: Array<[string, string]> = [
      ['preload', 'file:///tmp/evil.js'],
      ['partition', 'persist:other'],
      ['webpreferences', 'webviewTag=yes, nodeIntegration=yes'],
      ['allowpopups', '']
    ]
    const refused = await window.evaluate(
      async ({ id, attrs }) => {
        const api = (window as unknown as { api: { browserTab: { prepareWebview(id: string): Promise<{ ticket?: string }> } } }).api.browserTab
        const { ticket } = await api.prepareWebview(id)
        for (const [name, value] of attrs) {
          const el = document.createElement('webview')
          el.addEventListener('destroyed', () => el.setAttribute('data-g01-refused', ''))
          el.setAttribute(name, value)
          el.setAttribute('src', `about:blank#erfana-ticket=${ticket ?? ''}`)
          el.style.cssText = 'position: fixed; left: 0; top: 0; width: 200px; height: 100px'
          document.body.append(el)
        }
        return ticket ?? ''
      },
      { id: panelId, attrs: hostile }
    )
    expect(refused).toMatch(/^[0-9a-f-]{36}$/)
    await expect.poll(() => window.evaluate(() => document.querySelectorAll('body > webview[data-g01-refused]').length), { timeout: WAIT_MS }).toBe(hostile.length)
    for (const [name] of hostile) await log.waitFor(new RegExp(`Refused a <webview> attach.*attribute ${name} set`), { timeout: WAIT_MS, message: `refused ${name} by name` })
    expect((await guestState(app)).alive).toEqual([guestId])
  })

  test('G-25: a cookie a page sets in project A is in A\'s session only; project B\'s page and Erfana\'s own session never see it', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const url = browserServers.sites.static.url('/blank.html')
    const name = `g25_${test.info().workerIndex}_${test.info().retry}`
    const a = await openTab(app, window)
    await browserTabs.navigate(a.tabId, url)
    await browserTabs.waitForState(a.tabId, { committedUrl: url, loading: false })
    const pageA = browserTabs.page(a.tabId)
    await pageA.eval(`document.cookie = '${name}=from-a; max-age=3600; path=/'`)
    await expect.poll(async () => (await pageA.cookies(url)).filter((c) => c.name === name).map((c) => c.value), { timeout: WAIT_MS }).toEqual(['from-a'])
    const where = (guestId: number): Promise<{ storagePath: string | null; defaultSession: boolean; inErfanaSession: number } | null> =>
      app.evaluate(async ({ webContents, session }, { id, cookie }) => {
        const wc = webContents.fromId(id)
        if (wc === undefined) return null
        const own = await session.defaultSession.cookies.get({ name: cookie })
        return { storagePath: wc.session.storagePath, defaultSession: wc.session === session.defaultSession, inErfanaSession: own.length }
      }, { id: guestId, cookie: name })
    const inA = await where(a.guestId)
    expect(inA).toMatchObject({ defaultSession: false, inErfanaSession: 0 })
    expect(inA!.storagePath, 'project A has a persistent profile of its own').not.toBeNull()

    // Project B in the same window: its page runs in another profile and has no cookie of A's.
    await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })
    const projectB = await fs.promises.mkdtemp(path.join(E2E_TEMP_DIR, 'g25-b-'))
    try {
      await fs.promises.writeFile(path.join(projectB, 'b.md'), '# B\n', 'utf-8')
      await window.evaluate(async (p) => {
        await (window as unknown as { api: { file: { openProjectByPath(a: { projectPath: string }): Promise<unknown> } } }).api.file.openProjectByPath({ projectPath: p })
      }, projectB)
      await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(0)
      const b = await openTab(app, window)
      await browserTabs.navigate(b.tabId, url)
      await browserTabs.waitForState(b.tabId, { committedUrl: url, loading: false })
      const pageB = browserTabs.page(b.tabId)
      expect(await pageB.cookies(url)).toEqual([])
      expect(await pageB.eval<string>('document.cookie')).toBe('')
      const inB = await where(b.guestId)
      expect(inB).toMatchObject({ defaultSession: false, inErfanaSession: 0 })
      expect(inB!.storagePath).not.toBeNull()
      expect(inB!.storagePath, 'project B has its own profile').not.toBe(inA!.storagePath)
    } finally {
      await removeDirWithRetry(projectB)
    }
  })

  test('S4: a closed tab and a project switch take the page element out with no window error (the shield refuses Electron\'s own detach of a live guest)', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    const errors: string[] = []
    window.on('pageerror', (error) => errors.push(error.message))
    const url = browserServers.sites.static.url('/blank.html')
    const pages = window.locator('#erf-page-host webview')

    // A closed tab.
    const closed = await openTab(app, window)
    await browserTabs.navigate(closed.tabId, url)
    await browserTabs.waitForState(closed.tabId, { committedUrl: url, loading: false })
    await browserTabs.close(closed.tabId)
    await expect.poll(async () => (await guestState(app)).alive.includes(closed.guestId), { timeout: WAIT_MS }).toBe(false)
    await expect(pages).toHaveCount(0, { timeout: WAIT_MS })

    // A project switch with a tab open.
    const kept = await openTab(app, window)
    await browserTabs.navigate(kept.tabId, url)
    await browserTabs.waitForState(kept.tabId, { committedUrl: url, loading: false })
    await fs.promises.mkdir(E2E_TEMP_DIR, { recursive: true })
    const other = await fs.promises.mkdtemp(path.join(E2E_TEMP_DIR, 's4-leave-'))
    try {
      await fs.promises.writeFile(path.join(other, 'b.md'), '# B\n', 'utf-8')
      await window.evaluate(async (p) => {
        await (window as unknown as { api: { file: { openProjectByPath(a: { projectPath: string }): Promise<unknown> } } }).api.file.openProjectByPath({ projectPath: p })
      }, other)
      await expect.poll(async () => (await guestState(app)).alive.includes(kept.guestId), { timeout: WAIT_MS }).toBe(false)
      await expect(pages).toHaveCount(0, { timeout: WAIT_MS })
      // A frame later any error of the removal has been thrown.
      await window.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      expect(errors.filter((m) => m.includes('guestInstanceId'))).toEqual([])
    } finally {
      await removeDirWithRetry(other)
    }
  })

  test('E14: a tab opened while the window is hidden opens when the window shows, however long it was hidden', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    // Hidden past both earlier limits: the window's 5 s attach wait and main's 15 s claim window.
    const HIDDEN_MS = 20_000
    test.setTimeout(HIDDEN_MS + 6 * WAIT_MS)
    await needWebviewEngine(window)
    await watchGuests(app)
    const url = browserServers.sites.static.url('/blank.html')
    const before = (await guestState(app)).alive
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.hide())
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible()), { timeout: WAIT_MS }).toBe(false)
    // Recorded, not required: the document reads hidden on Linux; in the macOS VM it stayed visible (measured).
    test.info().annotations.push({ type: 'E14 document while hidden', description: await window.evaluate(() => document.visibilityState) })
    try {
      expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
      let guestId = -1
      await expect
        .poll(async () => {
          guestId = (await guestState(app)).alive.find((id) => !before.includes(id)) ?? -1
          return guestId
        }, { timeout: WAIT_MS })
        .toBeGreaterThan(0)
      // The time hidden is what this test is about, so it is a fixed hold in main, not a wait for a condition.
      await app.evaluate((_e, ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)), HIDDEN_MS)
      const hidden = await guestState(app)
      test.info().annotations.push({ type: 'E14 attached while hidden', description: String(hidden.attaches[guestId] ?? 0) })
      expect(hidden.alive, 'the guest outlives the hidden time').toContain(guestId)
    } finally {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.show())
    }
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible()), { timeout: WAIT_MS }).toBe(true)
    await expect(window.locator('#erf-page-host [data-tab-id]')).toHaveCount(1, { timeout: WAIT_MS })
    const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
    await browserTabs.navigate(tabId, url)
    await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
  })

  test('G-13: only the main window allows <webview>; every other webContents has the tag off', async ({ appWithTestProject: app, windowWithTestProject: window }) => {
    await needWebviewEngine(window)
    await watchGuests(app)
    await openTab(app, window)
    const tags = await app.evaluate(({ BrowserWindow, webContents }) => {
      const mains = new Set(BrowserWindow.getAllWindows().map((w) => w.webContents.id))
      return webContents.getAllWebContents().map((wc) => ({ main: mains.has(wc.id), type: wc.getType(), webviewTag: (wc as unknown as { getLastWebPreferences(): { webviewTag?: boolean } | null }).getLastWebPreferences()?.webviewTag === true }))
    })
    expect(tags.filter((t) => t.main).every((t) => t.webviewTag)).toBe(true)
    const others = tags.filter((t) => !t.main)
    expect(others.length).toBeGreaterThan(0)
    expect(others.filter((t) => t.webviewTag)).toEqual([])
  })
})
