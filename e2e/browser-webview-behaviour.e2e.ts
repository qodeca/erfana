// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Behaviour checks for pages in the `<webview>` page host (engine plan A9, `03-app-migration.md` P9):
 * page dialogs, Erfana's own zoom against the page's, page full screen (fix 6, G-18), downloads,
 * permissions, drag types (G-27) and registered-view identity of a guest.
 *
 * - **Dialogs**: `alert` and `confirm` are a row above the page (owner decision G-09), never a box
 *   over Erfana, and the page waits until the row is answered; `prompt` shows nothing. From the third one of a
 *   load the row offers to stop them (OD-8). Playwright dismisses every page dialog over CDP when no `dialog`
 *   listener is registered (measured: `confirm` then returns `false` within a few ms, in any window), so the
 *   test registers one that never answers – the answer comes from the row alone.
 * - **Zoom**: the View menu's zoom (Erfana's own UI) never moves a page, and a load after it keeps the
 *   site level. Electron's `WebViewGuestDelegate::OnZoomChanged` reads as if a guest followed its
 *   window's zoom; on the own build it does not (measured: window level 1, guest level 0), so Erfana
 *   adds nothing for it and this test guards the behaviour.
 * - **G-18**: page full screen makes the `<webview>` element the window's full-screen element (owner
 *   decision: allowed); the element's inner `<embed>` (its shadow root's full-screen element – the host
 *   element itself keeps its panel box) fills the window, and the page sees the window's size; meanwhile
 *   the window gains no clipboard write and no `window.open`; Esc and the page's own exit both leave, the
 *   OS window too, and the window's own request stays without effect. The default session keeps
 *   denying the window `fullscreen` and `automatic-fullscreen` (measured: both are asked and denied,
 *   and the page still goes full screen, so no grant is added). The area is recorded with a picture.
 *   On macOS this needs engine fix 7 (erfana.2): the engine re-sends the full-screen state when the
 *   OS animation ends (`docs/testing/engine-switch/a9/macos-arm64.md`).
 * - **Downloads, permissions**: the tab's session decides for a guest as for a native view (save
 *   dialog and notice; strip prompt; deny without a prompt).
 * - **G-27** (record): a project-tree drag dropped on the page hands it no Erfana-internal type or path.
 *   The tree drags with pointer events (dnd-kit), not HTML drag and drop, and Playwright's mouse never
 *   reaches a guest's drag events, so on Linux the drag is real X input (`xdotool`, in the e2e image);
 *   elsewhere Playwright's mouse. What the page saw is recorded as an annotation, and so is whether the
 *   tree's drag was still open after the release (it was: the release went to the page – fixed in A10, tested in
 *   `browser-webview-defects.e2e.ts`).
 *
 * Condition-based waits only.
 */
import { execFileSync } from 'node:child_process'
import { WindowsRealInput } from './utils/windowsRealInput'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BROWSER_CHROMIUM_ARGS } from './fixtures/browser/serve'
import { CLIPBOARD_TAG } from './fixtures/clipboardLock'
import { EXEC_ACTION_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import { E2E_TEMP_DIR, removeDirWithRetry } from './fixtures/isolation'
import { DownloadsDriver } from './pages/browser-downloads.page'
import { BrowserPanelUi, BrowserTabUiPage } from './pages/browser-tab-ui.page'
import { testHook, type BrowserPagePage } from './pages/browser-page.page'
import { mainHook } from './pages/browser-pick.page'
import type { BrowserTabPage } from './pages/browser-tab.page'
import { bringAppToFront } from './pages/html-preview.focus'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'

const WAIT_MS = 15_000

test.use({ extraLaunchArgs: [...BROWSER_CHROMIUM_ARGS, '--use-fake-device-for-media-stream'] })
// Windows real input (G-27's drag) goes to the OS foreground window: no other e2e app may show or focus a window meanwhile.
// Everywhere: the engine refuses full screen in a window without the keyboard, and the View menu's
// zoom acts on the focused window – another worker's app launching mid-test took both away.
test.use({ needsOsFocus: true })

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Fail on the own-engine lane instead of skipping (a skip would count as a pass there). */
async function needWebviewEngine(window: Page): Promise<void> {
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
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

interface DialogFacts {
  __a9Boxes: number
  __a9Result?: unknown
}

/** Count the native boxes main opens; none may, so each is answered at once. */
async function countMessageBoxes(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as DialogFacts
    g.__a9Boxes = 0
    ;(dialog as unknown as { showMessageBox: () => Promise<unknown> }).showMessageBox = async () => {
      g.__a9Boxes += 1
      return { response: 0, checkboxChecked: false }
    }
  })
}

/**
 * Run `code` in the guest without waiting: its value lands in `__a9Result` once the page returns. Bounded
 * (`bounded-exec.ts`) with a cap past the test's own waits, so a call left open by a row never answered
 * ends as a rejection instead of hanging the app.
 */
async function startInPage(app: ElectronApplication, code: string): Promise<void> {
  await installBoundedExec(app)
  await app.evaluate(({ webContents }, { source, capMs }) => {
    const g = globalThis as unknown as DialogFacts & BoundedExecGlobal
    delete g.__a9Result
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    if (wc === undefined) throw new Error('no guest')
    void g.__erfanaE2eExec(wc, source, capMs, 'A9 startInPage').then(
      (value: unknown) => (g.__a9Result = value),
      (error: unknown) => (g.__a9Result = `rejected ${String(error)}`)
    )
  }, { source: code, capMs: EXEC_ACTION_CAP_MS + 4 * WAIT_MS })
}

const dialogFacts = (app: ElectronApplication): Promise<{ boxes: number; result: unknown }> =>
  app.evaluate(() => {
    const g = globalThis as unknown as DialogFacts
    return { boxes: g.__a9Boxes, result: g.__a9Result ?? null }
  })

/**
 * What the window's own document shows as full screen, and whether it fills the window. The document's
 * full-screen element is the `<webview>` host (retargeted); what Chromium puts in the top layer is the
 * `<embed>` in its shadow root, so the size is read from the shadow root's full-screen element.
 */
const windowFullscreen = (window: Page): Promise<{ element: string | null; fillsWindow: boolean }> =>
  window.evaluate(() => {
    const el = document.fullscreenElement
    if (el === null) return { element: null, fillsWindow: false }
    const shown = el.shadowRoot?.fullscreenElement ?? el
    const r = shown.getBoundingClientRect()
    return { element: el.tagName.toLowerCase(), fillsWindow: r.x === 0 && r.y === 0 && Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight }
  })

/** Playwright dismisses a page dialog over CDP unless someone listens; listen and never answer (the row answers). */
function keepPageDialogsOpen(app: ElectronApplication): void {
  app.context().on('dialog', () => undefined)
}

/** Whether `target` itself is what the window shows at its middle – `toBeVisible()` does not see what is painted over it. */
const topmostAt = (target: Locator): Promise<boolean> =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
    return hit !== null && (el === hit || el.contains(hit) || hit.contains(el)) && hit.closest('webview') === null
  })

test.describe('A9 <webview> page behaviour', () => {
  test('dialogs: alert and confirm wait in a row above the page and return its answer; the third offers to stop them; prompt shows nothing', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const { panel } = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    keepPageDialogsOpen(app)
    await countMessageBoxes(app)
    const row = panel.stripRow('pageDialog')
    const stop = row.getByRole('checkbox', { name: "Don't let this page show more dialogs" })
    const result = async (): Promise<unknown> => (await dialogFacts(app)).result

    /** Run `code`, prove that the page waits while the row shows `message`, press `button`; what the page got. */
    const answer = async (code: string, message: string, button: 'Close' | 'Confirm' | 'Decline', stops = false): Promise<unknown> => {
      await startInPage(app, code)
      await expect(row).toContainText(message, { timeout: WAIT_MS })
      await expect(stop).toHaveCount(stops ? 1 : 0)
      if (stops) await stop.check()
      // The page is still waiting in its call (RG-10 – the spike saw it return at once), and Erfana is not locked.
      expect(await result(), `${code} returned before its row was answered`).toBeNull()
      expect(await topmostAt(window.getByRole('combobox', { name: 'Address and search' })), 'the address bar can be used').toBe(true)
      await panel.answerRow('pageDialog', button)
      await expect.poll(result, { timeout: WAIT_MS, message: `${code} returned` }).not.toBeNull()
      await expect(row).toHaveCount(0)
      return result()
    }

    expect(await answer(`alert('A9 alert'); 'alert returned'`, 'A9 alert', 'Close')).toBe('alert returned')
    expect(await answer(`String(confirm('A9 confirm yes'))`, 'A9 confirm yes', 'Confirm')).toBe('true')
    expect(await answer(`String(confirm('A9 confirm no'))`, 'A9 confirm no', 'Decline', true)).toBe('false')
    // Stopped: the next one returns at once and shows nothing.
    await startInPage(app, `String(confirm('A9 stopped'))`)
    await expect.poll(result, { timeout: WAIT_MS, message: 'a stopped confirm returned' }).toBe('false')
    await expect(row).toHaveCount(0)

    // prompt: Electron answers it without a box (it throws in the page or returns null).
    await startInPage(app, `(() => { try { return 'returned ' + String(prompt('A9 prompt', 'd')) } catch (e) { return 'threw ' + e.message } })()`)
    await expect.poll(result, { timeout: WAIT_MS, message: 'prompt returned' }).not.toBeNull()
    const prompted = String(await result())
    test.info().annotations.push({ type: 'A9 prompt', description: prompted })
    expect(prompted).toMatch(/^(threw .*not .*supported|returned null)/)
    await expect(row).toHaveCount(0)
    expect((await dialogFacts(app)).boxes, 'native boxes').toBe(0)
  })

  // A guard: it fails when Erfana no longer takes the box over from the engine, when a tab cannot close while its
  // page waits, or when the next page cannot ask. It does not see whether the closed tab's request was answered
  // (`pageDialogQueue.test.ts` does), and it never shows the engine's own box.
  test('dialogs: a tab closes while its alert or confirm waits, with no native box, and the next page can ask again', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    keepPageDialogsOpen(app)
    await countMessageBoxes(app)
    const guests = (): Promise<number> => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((w) => w.getType() === 'webview').length)
    const url = browserServers.sites.static.url('/blank.html')
    for (const code of [`alert('left open')`, `String(confirm('left open'))`]) {
      const { panel } = await openPage(window, browserTabs, url)
      await startInPage(app, code)
      await expect(panel.stripRow('pageDialog')).toContainText('left open', { timeout: WAIT_MS })
      await new BrowserTabUiPage(app, window).closeAll()
      await expect.poll(guests, { timeout: WAIT_MS, message: `${code}: the page is gone` }).toBe(0)
      await expect(window.getByText('left open'), `${code}: its row is gone`).toHaveCount(0)
      expect((await dialogFacts(app)).boxes, `${code}: native boxes`).toBe(0)
    }
    // Erfana is not locked: a new page asks and gets its answer.
    const { panel } = await openPage(window, browserTabs, url)
    await startInPage(app, `String(confirm('asked again'))`)
    await expect(panel.stripRow('pageDialog')).toContainText('asked again', { timeout: WAIT_MS })
    await panel.answerRow('pageDialog', 'Confirm')
    await expect.poll(async () => (await dialogFacts(app)).result, { timeout: WAIT_MS }).toBe('true')
  })

  test('zoom: the View menu zooms Erfana, never the page; a load after it keeps the site level', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const { tabId } = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    expect(await zooms(app)).toEqual({ guest: 1, window: 0 })
    try {
      await windowMenuZoom(app, 'Zoom In')
      await expect.poll(async () => (await zooms(app)).window, { timeout: WAIT_MS, message: 'the window zoomed' }).toBe(1)
      expect((await zooms(app)).guest, 'the page took the window zoom').toBe(1)
      // A load after the window zoom keeps the site level.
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

  test('G-18: page full screen fills the page area, under the address bar; the window gains no clipboard write and no window.open; Esc and the page\'s own exit leave', { tag: CLIPBOARD_TAG }, async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    // Measured in docs/testing/engine-switch/a9/macos-arm64.md: an exit during the macOS full-screen animation leaves stuck states.
    const { tabId, page } = await openPage(window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const enter = async (): Promise<void> => {
      await mainHook(app, 'browserInput', 'execWithGesture', tabId, `document.documentElement.requestFullscreen().then(() => true)`)
      await page.waitFor(`document.fullscreenElement !== null`, 'page in full screen')
      // The page fills its own area only (OD-4): the window has no full-screen element and stays as it is.
      const sizes = async (): Promise<string> => {
        const [box, pg] = await Promise.all([window.locator('#erf-page-host [data-shown="true"] webview').evaluate((e) => [e.clientWidth, e.clientHeight]), page.eval<number[]>('[innerWidth, innerHeight]')])
        return box.join('x') === pg.join('x') ? 'same' : `page ${pg.join('x')}, its area ${box.join('x')}`
      }
      await expect.poll(sizes, { timeout: WAIT_MS, message: 'the page has its area\'s size' }).toBe('same')
      expect(await windowFullscreen(window)).toEqual({ element: null, fillsWindow: false })
      expect(await osFullscreen(), 'the OS window').toBe(false)
      // Not only laid out: nothing is painted over the address bar.
      expect(await topmostAt(window.getByRole('combobox', { name: 'Address and search' })), 'the address bar is on top').toBe(true)
    }
    const osFullscreen = (): Promise<boolean | null> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFullScreen() ?? null)
    const left = async (how: string): Promise<void> => {
      await page.waitFor(`document.fullscreenElement === null`, `${how}: page left full screen`)
      await expect.poll(() => windowFullscreen(window), { timeout: WAIT_MS, message: `${how}: the window left full screen` }).toEqual({ element: null, fillsWindow: false })
      await expect.poll(osFullscreen, { timeout: WAIT_MS, message: `${how}: the OS window left full screen` }).toBe(false)
      // The window's own request does not make it full screen (Playwright's evaluate
      // carries a gesture). A denied request is never answered by Electron (measured: the promise stays
      // pending), so the call is capped – a deadline on a promise that may never settle, not a wait.
      const own = await window.evaluate((capMs) => Promise.race([
        document.body.requestFullscreen().then(() => 'entered', (e: Error) => `refused ${e.name}`),
        new Promise<string>((resolve) => setTimeout(() => resolve('unanswered'), capMs))
      ]), EXEC_ACTION_CAP_MS)
      expect(own, how).not.toBe('entered')
      expect(await window.evaluate(() => document.fullscreenElement), how).toBeNull()
      expect(await osFullscreen(), how).toBe(false)
      test.info().annotations.push({ type: `G-18 window's own request after ${how}`, description: own })
    }

    expect(await osFullscreen()).toBe(false)
    // Without a click or a key press the page is refused (the `automatic-fullscreen` check stays denied, row 46-11).
    expect(await page.eval<boolean>('navigator.userActivation.isActive'), 'no gesture yet').toBe(false)
    expect(await page.eval<string>(`document.documentElement.requestFullscreen().then(() => 'entered', (e) => 'refused ' + e.name)`)).toMatch(/^refused/)
    expect(await osFullscreen()).toBe(false)
    await enter()
    const area = await app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows()[0]
      return { osFullScreen: w?.isFullScreen() ?? null, window: w?.getBounds() ?? null, display: screen.getPrimaryDisplay().bounds }
    })
    test.info().annotations.push({ type: 'G-18 area', description: JSON.stringify({ ...area, page: await page.eval<number[]>('[innerWidth, innerHeight]') }) })
    await window.screenshot({ path: test.info().outputPath('g18-page-full-screen.png') })
    // A page's full screen gives the window no usable permission.
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
    expect(await window.evaluate(() => self.open('about:blank') === null)).toBe(true)
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(windows)
    await app.evaluate(({ clipboard }) => clipboard.writeText('A9 before'))
    const write = await window.evaluate(() => navigator.clipboard.writeText('A9 G-18 host write').then(() => 'written', (e: Error) => `refused ${e.name}`))
    expect(write).toMatch(/^refused/)
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe('A9 before')

    await page.key('Escape')
    await left('Esc')

    // The page leaves on its own.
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

  test('G-27 (record): a project-tree drag dropped on a page hands it no Erfana-internal type or path', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const url = browserServers.sites.static.url('/blank.html')
    const { page } = await openPage(window, browserTabs, url)
    await page.eval(`(() => {
      window.__g27 = []
      const record = (e) => {
        const dt = e.dataTransfer ?? null
        const types = dt === null ? [] : [...dt.types]
        const data = e.type === 'drop' && dt !== null ? types.map((t) => t === 'Files' ? [...dt.files].map((f) => f.name).join(',') : dt.getData(t)) : []
        window.__g27.push({ type: e.type, types, data })
        if (e.type !== 'pointermove') e.preventDefault()
      }
      for (const name of ['dragenter', 'dragover', 'drop', 'pointermove', 'pointerup']) addEventListener(name, record, true)
      return true
    })()`)
    const item = window.locator('[role="treeitem"][data-path]').first()
    await expect(item).toBeVisible({ timeout: WAIT_MS })
    const itemPath = (await item.getAttribute('data-path')) ?? ''
    const from = (await item.boundingBox())!
    const to = (await window.locator('#erf-page-host [data-tab-id]').first().boundingBox())!
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
    const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 }
    const nextFrame = (): Promise<unknown> => window.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    // The tree marks the dragged row (`data-dragging`): proof the drag really started, so the record means something.
    const dragging = (): Promise<boolean> => window.locator('[data-dragging="true"]').count().then((n) => n > 0)
    const steps = (count: number, upTo: number): Array<{ x: number; y: number }> =>
      Array.from({ length: upTo }, (_, i) => ({ x: start.x + ((end.x - start.x) * (i + 1)) / count, y: start.y + ((end.y - start.y) * (i + 1)) / count }))
    let input: string
    if (process.platform === 'linux' && process.env.DISPLAY !== undefined) {
      // Real X input: the window's content origin on the screen plus the element's place in it.
      input = 'xdotool'
      const content = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
      const display = await app.evaluate(() => process.env.DISPLAY ?? '')
      const x = (...args: string[]): void => void execFileSync('xdotool', args, { env: { ...process.env, DISPLAY: display } })
      const at = (p: { x: number; y: number }): string[] => [String(Math.round(content.x + p.x)), String(Math.round(content.y + p.y))]
      x('mousemove', ...at(start))
      x('mousedown', '1')
      for (const p of steps(20, 3)) x('mousemove', ...at(p))
      await expect.poll(dragging, { timeout: WAIT_MS, message: 'the tree drag started' }).toBe(true)
      for (const p of steps(20, 20).slice(3)) x('mousemove', ...at(p))
      await nextFrame()
      x('mousemove', ...at({ x: end.x + 4, y: end.y + 4 }))
      x('mouseup', '1')
    } else if (process.platform === 'win32') {
      // Real Windows input (SendInput): physical pixels, with the window kept on the primary work area first.
      input = 'SendInput'
      await app.evaluate(({ BrowserWindow, screen }) => {
        const area = screen.getPrimaryDisplay().workArea
        const win = BrowserWindow.getAllWindows()[0]!
        const { width, height } = win.getBounds()
        win.setBounds({ x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
      })
      const from2 = (await item.boundingBox())!
      const to2 = (await window.locator('#erf-page-host [data-tab-id]').first().boundingBox())!
      start.x = from2.x + from2.width / 2
      start.y = from2.y + from2.height / 2
      end.x = to2.x + to2.width / 2
      end.y = to2.y + to2.height / 2
      const at = (p: { x: number; y: number }): Promise<{ x: number; y: number }> =>
        app.evaluate(({ BrowserWindow, screen }, q) => {
          const content = BrowserWindow.getAllWindows()[0]!.getContentBounds()
          const point = screen.dipToScreenPoint({ x: Math.round(content.x + q.x), y: Math.round(content.y + q.y) })
          return { x: Math.round(point.x), y: Math.round(point.y) }
        }, p)
      const win = await WindowsRealInput.start()
      try {
        const s0 = await at(start)
        await win.down(s0.x, s0.y)
        for (const p of steps(20, 3)) {
          const q = await at(p)
          await win.move(q.x, q.y)
        }
        await expect.poll(dragging, { timeout: WAIT_MS, message: 'the tree drag started' }).toBe(true)
        for (const p of steps(20, 20).slice(3)) {
          const q = await at(p)
          await win.move(q.x, q.y)
        }
        await nextFrame()
        const last = await at({ x: end.x + 4, y: end.y + 4 })
        await win.move(last.x, last.y)
        await win.up()
      } finally {
        win.stop()
      }
    } else {
      input = 'playwright mouse'
      await window.mouse.move(start.x, start.y)
      await window.mouse.down()
      for (const p of steps(20, 3)) await window.mouse.move(p.x, p.y)
      await expect.poll(dragging, { timeout: WAIT_MS, message: 'the tree drag started' }).toBe(true)
      await window.mouse.move(end.x, end.y, { steps: 17 })
      await window.mouse.up()
    }
    await nextFrame()
    // The release is done: since A10 main hands it back to the window, so the tree's drag ends (before A10 it
    // landed in the page and the drag stayed open). Everything the drag handed over is recorded by now.
    const released = async (): Promise<boolean> =>
      !(await dragging()) || (await page.eval<boolean>(`window.__g27.some((e) => e.type === 'pointerup' || e.type === 'drop')`))
    await expect.poll(released, { timeout: WAIT_MS, message: 'the release was handled' }).toBe(true)
    // Recorded, not asserted here (A10's `browser-webview-defects.e2e.ts` asserts it): is the tree's drag still open?
    const stuck = await dragging()

    const seen = await page.eval<Array<{ type: string; types: string[]; data: string[] }>>('window.__g27')
    const counts: Record<string, number> = {}
    for (const e of seen) counts[e.type] = (counts[e.type] ?? 0) + 1
    const types = [...new Set(seen.flatMap((e) => e.types))]
    test.info().annotations.push({ type: 'G-27 page saw', description: JSON.stringify({ input, counts, types, url: await page.url(), treeDragStillOpen: stuck }) })
    const standard = new Set(['text/plain', 'text/uri-list', 'text/html', 'Files'])
    expect(types.filter((t) => !standard.has(t)), 'Erfana-internal drag types in the page').toEqual([])
    expect(seen.flatMap((e) => e.data).filter((d) => itemPath !== '' && d.includes(itemPath)), 'a project path in the page').toEqual([])
    // A drop never turned into a navigation of the page.
    expect(await page.url()).toBe(url)
  })
})
