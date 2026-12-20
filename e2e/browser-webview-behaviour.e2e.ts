// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Behaviour checks for pages in the `<webview>` page host (engine plan A9, `03-app-migration.md` P9):
 * page dialogs, Erfana's own zoom against the page's, page full screen (fix 6, G-18), downloads,
 * permissions, drag types (G-27) and registered-view identity of a guest.
 *
 * - **Dialogs**: `alert` and `confirm` open Electron's message box and the page waits until it is
 *   answered (the spike saw them return at once – RG-10); `prompt` opens no box. The box is answered
 *   by a stub here, so no real one opens; whether a person sees it is the manual half (M8).
 * - **Zoom**: a guest follows its window's zoom in Electron; Erfana puts each page back on its site
 *   level (`BrowserPages.holdPageZooms`), so the View menu's zoom never moves a page.
 * - **G-18**: page full screen makes the `<webview>` element the window's full-screen element (owner
 *   decision: allowed); meanwhile the window gains no clipboard write and no `window.open`; Esc and the
 *   page's own exit both leave, and the window's full-screen grant ends with it.
 * - **Downloads, permissions**: the tab's session decides for a guest as for a native view (save
 *   dialog and notice; strip prompt; deny without a prompt).
 * - **G-27** (record): a tree drag and a tab drag over the page hand it no Erfana-internal type or path.
 *
 * Runs only on Erfana's own engine (`ERFANA_ENGINE=own`, where it must not skip); elsewhere the window
 * keeps the native view and the spec is skipped. Condition-based waits only.
 */
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BROWSER_CHROMIUM_ARGS } from './fixtures/browser/serve'
import { CLIPBOARD_TAG } from './fixtures/clipboardLock'
import { E2E_TEMP_DIR, removeDirWithRetry } from './fixtures/isolation'
import { DownloadsDriver } from './pages/browser-downloads.page'
import { BrowserPanelUi } from './pages/browser-tab-ui.page'
import { testHook, type BrowserPagePage } from './pages/browser-page.page'
import { mainHook } from './pages/browser-pick.page'
import type { BrowserTabPage } from './pages/browser-tab.page'
import { bringAppToFront } from './pages/html-preview.focus'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'

const WAIT_MS = 15_000

test.use({ appEnv: { ERFANA_BROWSER_ENGINE: 'webview' }, extraLaunchArgs: [...BROWSER_CHROMIUM_ARGS, '--use-fake-device-for-media-stream'] })

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Fail on the own-engine lane instead of skipping (a skip would count as a pass there). */
async function needWebviewEngine(window: Page): Promise<void> {
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  if (process.env.ERFANA_ENGINE === 'own') expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
  test.skip(engine !== 'webview', 'needs Erfana\'s own engine (ERFANA_ENGINE=own)')
}

interface Opened {
  readonly tabId: string
  readonly page: BrowserPagePage
  readonly panel: BrowserPanelUi
}

/** Open one browser panel (its `<webview>` mounted by the page host) on `url`. */
async function openPage(window: Page, browserTabs: BrowserTabPage, url: string): Promise<Opened> {
  await browserTabs.installRecorder()
  expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
  await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(1)
  const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
  await browserTabs.navigate(tabId, url)
  await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
  const page = browserTabs.page(tabId)
  await page.waitForLoaded(url)
  return { tabId, page, panel: new BrowserPanelUi(window, window.locator(`[data-browser-tab-id="${tabId}"]`), browserTabs) }
}

/** The guest's zoom factor and the main window's zoom level, read in main. */
const zooms = (app: ElectronApplication): Promise<{ guest: number | null; window: number }> =>
  app.evaluate(({ BrowserWindow, webContents }) => {
    const guest = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    return { guest: guest === undefined ? null : Math.round(guest.getZoomFactor() * 100) / 100, window: BrowserWindow.getAllWindows()[0]?.webContents.getZoomLevel() ?? 0 }
  })

/** Press a View-menu zoom item, the path Cmd/Ctrl +/-/0 takes (needs the window to be key). */
async function windowMenuZoom(app: ElectronApplication, label: 'Zoom In' | 'Zoom Out' | 'Actual Size'): Promise<void> {
  await bringAppToFront(app)
  await app.evaluate(({ Menu, BrowserWindow }, wanted) => {
    BrowserWindow.getAllWindows()[0]?.webContents.focus()
    type Item = { label: string; submenu?: { items: Item[] } | null; click: () => void }
    const find = (items: Item[]): Item | undefined => {
      for (const item of items) {
        if (item.label === wanted) return item
        const inner = item.submenu ? find(item.submenu.items) : undefined
        if (inner) return inner
      }
      return undefined
    }
    const item = find((Menu.getApplicationMenu()?.items ?? []) as unknown as Item[])
    if (item === undefined) throw new Error(`no ${wanted} menu item`)
    item.click()
  }, label)
}

interface DialogStub {
  __a9Boxes: Array<{ message: string; type: string | null; parentIsWindow: boolean }>
  __a9Answers: Array<(response: number) => void>
  __a9Result?: unknown
}

/** Replace `dialog.showMessageBox` with a stub that records each box and holds it until the test answers. */
async function stubMessageBoxes(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog, BrowserWindow }) => {
    const g = globalThis as unknown as DialogStub
    g.__a9Boxes = []
    g.__a9Answers = []
    ;(dialog as unknown as { showMessageBox: (...args: unknown[]) => Promise<unknown> }).showMessageBox = (...args: unknown[]) => {
      const options = args.find((a) => typeof a === 'object' && a !== null && 'message' in a) as { message: string; type?: string }
      const main = BrowserWindow.getAllWindows()[0]
      g.__a9Boxes.push({ message: options.message, type: options.type ?? null, parentIsWindow: main !== undefined && args[0] === main })
      return new Promise((resolve) => g.__a9Answers.push((response) => resolve({ response, checkboxChecked: false })))
    }
  })
}

/** Run `code` in the guest without waiting: its value lands in `__a9Result` once the page returns. */
async function startInPage(app: ElectronApplication, code: string): Promise<void> {
  await app.evaluate(({ webContents }, source) => {
    const g = globalThis as unknown as DialogStub
    delete g.__a9Result
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    if (wc === undefined) throw new Error('no guest')
    void wc.executeJavaScript(source).then(
      (value: unknown) => (g.__a9Result = value),
      (error: unknown) => (g.__a9Result = `rejected ${String(error)}`)
    )
  }, code)
}

const stubState = (app: ElectronApplication): Promise<{ boxes: DialogStub['__a9Boxes']; result: unknown; pending: number }> =>
  app.evaluate(() => {
    const g = globalThis as unknown as DialogStub
    return { boxes: g.__a9Boxes, result: g.__a9Result ?? null, pending: g.__a9Answers.length }
  })

/** What the window's own document shows as full screen, and whether it fills the window. */
const windowFullscreen = (window: Page): Promise<{ element: string | null; fillsWindow: boolean }> =>
  window.evaluate(() => {
    const el = document.fullscreenElement
    if (el === null) return { element: null, fillsWindow: false }
    const r = el.getBoundingClientRect()
    return { element: el.tagName.toLowerCase(), fillsWindow: Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight }
  })

test.describe('A9 <webview> page behaviour', () => {
  test('dialogs: alert and confirm wait for the answer of a box on the window; confirm returns it; prompt opens no box', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    await stubMessageBoxes(app)

    const answer = async (code: string, response: number): Promise<{ result: unknown; box: DialogStub['__a9Boxes'][number] | undefined }> => {
      const before = (await stubState(app)).boxes.length
      await startInPage(app, code)
      await expect.poll(async () => (await stubState(app)).boxes.length, { timeout: WAIT_MS, message: `a box for ${code}` }).toBe(before + 1)
      // The box is open: the page is still waiting in its call (RG-10 – the spike saw it return at once).
      expect((await stubState(app)).result, `${code} returned before its box was answered`).toBeNull()
      await app.evaluate(() => new Promise<void>((resolve) => setImmediate(resolve)))
      expect((await stubState(app)).result, `${code} returned before its box was answered`).toBeNull()
      await app.evaluate((r) => (globalThis as unknown as DialogStub).__a9Answers.shift()?.(r), response)
      await expect.poll(async () => (await stubState(app)).result, { timeout: WAIT_MS, message: `${code} returned` }).not.toBeNull()
      const state = await stubState(app)
      return { result: state.result, box: state.boxes.at(-1) }
    }

    const alerted = await answer(`alert('A9 alert'); 'alert returned'`, 0)
    expect(alerted.result).toBe('alert returned')
    expect(alerted.box?.message).toBe('A9 alert')
    expect(await answer(`String(confirm('A9 confirm OK'))`, 0).then((a) => a.result)).toBe('true')
    expect(await answer(`String(confirm('A9 confirm Cancel'))`, 1).then((a) => a.result)).toBe('false')
    const parents = (await stubState(app)).boxes.map((b) => b.parentIsWindow)
    test.info().annotations.push({ type: 'A9 dialog parent', description: `box parented to Erfana's window: ${JSON.stringify(parents)}` })

    // prompt: Electron answers it without a box (it throws in the page or returns null).
    const boxes = (await stubState(app)).boxes.length
    await startInPage(app, `(() => { try { return 'returned ' + String(prompt('A9 prompt', 'd')) } catch (e) { return 'threw ' + e.message } })()`)
    await expect.poll(async () => (await stubState(app)).result, { timeout: WAIT_MS, message: 'prompt returned' }).not.toBeNull()
    const prompted = String((await stubState(app)).result)
    test.info().annotations.push({ type: 'A9 prompt', description: prompted })
    expect(prompted).toMatch(/^(threw .*not .*supported|returned null)/)
    expect((await stubState(app)).boxes.length).toBe(boxes)
  })

  test('zoom: the View menu zooms Erfana, never the page; a load after it keeps the site level', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const { tabId } = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    expect(await zooms(app)).toEqual({ guest: 1, window: 0 })
    try {
      await windowMenuZoom(app, 'Zoom In')
      await expect.poll(async () => (await zooms(app)).window, { timeout: WAIT_MS, message: 'the window zoomed' }).toBe(1)
      expect((await zooms(app)).guest, 'the page took the window zoom').toBe(1)
      // A load after the window zoom: the guest's default now is the window's; the commit applies the site level.
      const next = browserServers.sites.static.url('/dialogs.html')
      await browserTabs.navigate(tabId, next)
      await browserTabs.waitForState(tabId, { committedUrl: next, loading: false })
      await expect.poll(async () => (await zooms(app)).guest, { timeout: WAIT_MS, message: 'the next page at the site level' }).toBe(1)
      expect((await browserTabs.waitForState(tabId, { committedUrl: next })).zoomPercent ?? 100).toBe(100)
    } finally {
      await windowMenuZoom(app, 'Actual Size')
    }
    await expect.poll(async () => await zooms(app), { timeout: WAIT_MS }).toEqual({ guest: 1, window: 0 })
  })

  test('G-18: page full screen fills the window; the window gains no clipboard write and no window.open; Esc and the page\'s own exit leave', { tag: CLIPBOARD_TAG }, async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const { tabId, page } = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const enter = async (): Promise<void> => {
      await mainHook(app, 'browserInput', 'execWithGesture', tabId, `document.documentElement.requestFullscreen().then(() => true)`)
      await page.waitFor(`document.fullscreenElement !== null`, 'page in full screen')
      await expect.poll(() => windowFullscreen(window), { timeout: WAIT_MS, message: 'the <webview> element is the window\'s full-screen element' }).toEqual({ element: 'webview', fillsWindow: true })
    }
    const left = async (how: string): Promise<void> => {
      await page.waitFor(`document.fullscreenElement === null`, `${how}: page left full screen`)
      await expect.poll(() => windowFullscreen(window), { timeout: WAIT_MS, message: `${how}: the window left full screen` }).toEqual({ element: null, fillsWindow: false })
      // The grant ended with it: the window's own request is refused again (Playwright's evaluate carries a gesture).
      expect(await window.evaluate(() => document.body.requestFullscreen().then(() => 'entered', (e: Error) => `refused ${e.name}`)), how).toMatch(/^refused/)
    }

    await enter()
    test.info().annotations.push({ type: 'G-18 OS full screen', description: String(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFullScreen() ?? null)) })
    // The window holds user activation now (fix 6): it still gets no usable permission.
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    expect(await window.evaluate(() => window.open('about:blank') === null)).toBe(true)
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(windows)
    await app.evaluate(({ clipboard }) => clipboard.writeText('A9 before'))
    const write = await window.evaluate(() => navigator.clipboard.writeText('A9 G-18 host write').then(() => 'written', (e: Error) => `refused ${e.name}`))
    expect(write).toMatch(/^refused/)
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A9 before')

    await page.key('Escape')
    await left('Esc')

    // The page leaves on its own: the element follows (Electron's `leave-html-full-screen`, kept by the strip).
    await enter()
    await page.eval(`document.exitFullscreen().then(() => true)`)
    await left('page exit')
  })

  test('downloads: a guest\'s download asks where to save, writes the file and names it in a notice for its tab', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    await fs.mkdir(E2E_TEMP_DIR, { recursive: true })
    const out = await fs.mkdtemp(path.join(E2E_TEMP_DIR, 'a9-download-'))
    try {
      const downloads = new DownloadsDriver(app, window)
      await downloads.recordNotices()
      const { tabId, page } = await openPage(window, browserTabs, browserServers.sites.static.url('/downloads.html'))
      const name = `a9-${test.info().workerIndex}-${Date.now()}.txt`
      await downloads.answerSaveDialog(path.join(out, name))
      await page.eval(`(() => {
        const a = document.createElement('a')
        a.id = 'a9-download'
        a.href = ${JSON.stringify(`/__download/${name}?bytes=4096`)}
        a.textContent = 'download'
        a.style.cssText = 'position:fixed;left:10px;top:10px;padding:20px;background:#fff'
        document.body.appendChild(a)
        return true
      })()`)
      await page.clickSelector('#a9-download')
      const notice = await downloads.waitForNotice('downloadDone', name)
      expect(notice.tabId).toBe(tabId)
      expect((await fs.stat(path.join(out, name))).size).toBe(4096)
    } finally {
      await removeDirWithRetry(out)
    }
  })

  test('permissions: a guest\'s "ask" request is a strip prompt in its panel, a "deny" one is refused without one; the guest is a registered view', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const { tabId, page, panel } = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    expect(await testHook<number>(app, 'site', 'trustTestCa', browserServers.tls.caPem)).toBeGreaterThan(0)
    const url = browserServers.sites.static.url('/permissions.html', { host: 'camera.test', secure: true })
    await browserTabs.navigate(tabId, url)
    await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
    await page.waitForLoaded(url)

    // `isRegisteredView` counts the guest (clipboard marks, pop-up adoption and the baseline exemption rely on it).
    const guestId = await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((w) => w.getType() === 'webview')?.id ?? -1)
    expect((await browserTabs.browserSessionContents()).find((c) => c.id === guestId)).toMatchObject({ registeredView: true, devToolsFrontEnd: false })

    await page.eval(`document.getElementById('request-midi').click(); 0`)
    await page.waitFor(`document.getElementById('result-midi').textContent === 'denied'`, 'midi denied')
    await expect(panel.stripRow('permission')).toHaveCount(0)

    await page.eval(`document.getElementById('request-camera').click(); 0`)
    await expect(panel.stripRow('permission')).toBeVisible({ timeout: WAIT_MS })
    await panel.answerRow('permission', 'Allow')
    await page.waitFor(`document.getElementById('result-camera').textContent === 'granted'`, 'camera granted')
    await expect(panel.stripRow('permission')).toHaveCount(0)
  })

  test('G-27 (record): a tree drag and a tab drag over a page hand it no Erfana-internal type or path', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const url = browserServers.sites.static.url('/blank.html')
    const { page } = await openPage(window, browserTabs, url)
    await page.eval(`(() => {
      window.__g27 = []
      const record = (e) => {
        const dt = e.dataTransfer
        const types = dt === null ? [] : [...dt.types]
        const data = e.type === 'drop' && dt !== null ? types.map((t) => t === 'Files' ? [...dt.files].map((f) => f.name).join(',') : dt.getData(t)) : []
        window.__g27.push({ type: e.type, types, data })
        e.preventDefault()
      }
      for (const name of ['dragenter', 'dragover', 'drop']) addEventListener(name, record, true)
      return true
    })()`)
    const target = await window.locator('#erf-page-host [data-shown="true"]').boundingBox()
    expect(target).not.toBeNull()
    const centre = { x: target!.x + target!.width / 2, y: target!.y + target!.height / 2 }
    const dragOver = async (from: { x: number; y: number }): Promise<void> => {
      await window.mouse.move(from.x, from.y)
      await window.mouse.down()
      await window.mouse.move(from.x + 12, from.y + 12, { steps: 4 })
      await window.mouse.move(centre.x, centre.y, { steps: 12 })
      await window.mouse.up()
    }

    const item = window.locator('[role="treeitem"][data-path]').first()
    await expect(item).toBeVisible({ timeout: WAIT_MS })
    const itemPath = (await item.getAttribute('data-path')) ?? ''
    const itemBox = (await item.boundingBox())!
    await dragOver({ x: itemBox.x + itemBox.width / 2, y: itemBox.y + itemBox.height / 2 })
    const tab = window.getByRole('tab').filter({ hasText: /./ }).first()
    const tabBox = await tab.boundingBox()
    if (tabBox !== null) await dragOver({ x: tabBox.x + tabBox.width / 2, y: tabBox.y + tabBox.height / 2 })

    const seen = await page.eval<Array<{ type: string; types: string[]; data: string[] }>>('window.__g27')
    test.info().annotations.push({ type: 'G-27 drag events seen by the page', description: JSON.stringify(seen.map((e) => ({ type: e.type, types: e.types }))) })
    const standard = new Set(['text/plain', 'text/uri-list', 'text/html', 'Files'])
    expect(seen.flatMap((e) => e.types).filter((t) => !standard.has(t)), 'Erfana-internal drag types in the page').toEqual([])
    expect(seen.flatMap((e) => e.data).filter((d) => itemPath !== '' && d.includes(itemPath)), 'a project path in the page').toEqual([])
    // A drop never turned into a navigation of the page.
    expect(await page.url()).toBe(url)
  })
})
