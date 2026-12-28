// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The `<webview>` page host (engine plan A3): the P-1 actions inside Erfana – tab switch, move to
 * another group, split, maximise and the hidden panel – never re-attach a page. Counted in main on
 * the window's `did-attach-webview`; the guest's `webContents` id and a mark set in its page must
 * survive every action, and the shown page must sit on its panel's placeholder.
 *
 * And a page that sets no background is white and opaque, as in every browser: a guest is see-through by default
 * (`attachGuard.ts`, `transparent: false`), and its black text would then show on Erfana's dark panel.
 *
 * Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { EXEC_ACTION_CAP_MS, EXEC_READ_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'

const WAIT_MS = 15_000
const RUNS = 20


const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Count `did-attach-webview` on every main window and guest destructions, from now on. */
async function installAttachCounter(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ BrowserWindow, app: electronApp }) => {
    const g = globalThis as unknown as { __a3: { attaches: number; destroyed: number } }
    g.__a3 = { attaches: 0, destroyed: 0 }
    for (const w of BrowserWindow.getAllWindows()) w.webContents.on('did-attach-webview', () => (g.__a3.attaches += 1))
    electronApp.on('web-contents-created', (_e, wc) => {
      if (wc.getType() === 'webview') wc.once('destroyed', () => (g.__a3.destroyed += 1))
    })
  })
}

const counts = (app: ElectronApplication): Promise<{ attaches: number; destroyed: number }> =>
  app.evaluate(() => (globalThis as unknown as { __a3: { attaches: number; destroyed: number } }).__a3)

/** Every guest: its id, and the mark its page holds. */
const guests = async (app: ElectronApplication): Promise<Array<{ id: number; mark: string }>> => {
  await installBoundedExec(app)
  return app.evaluate(async ({ webContents }, capMs) => {
    const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
    const all = await Promise.all(
      webContents
        .getAllWebContents()
        .filter((wc) => wc.getType() === 'webview')
        .map(async (wc) => ({ id: wc.id, mark: String(await exec(wc, 'window.__a3Mark ?? ""', capMs, 'read mark')) }))
    )
    return all.sort((a, b) => a.id - b.id)
  }, EXEC_READ_CAP_MS)
}

/**
 * `''` when exactly one page shows – the active panel's – and it sits on that panel's visible placeholder,
 * to the pixel; else what was seen. One: the guard shows the active editor tab's page only
 * (`OverlayGuardService.recompute`), in a split too.
 */
const activePageOnPlaceholder = (window: Page, activePanelId: string): Promise<string> =>
  window.evaluate(
    ({ placeholderId, panelId }) => {
      const rect = (e: Element): string => {
        const r = e.getBoundingClientRect()
        return [r.x, r.y, r.width, r.height].map(Math.round).join(',')
      }
      const tabId = document.querySelector<HTMLElement>(`#erf-page-host [data-panel-id="${panelId}"]`)?.dataset.tabId
      const holder = tabId === undefined ? undefined : document.querySelector(`[data-browser-tab-id="${tabId}"] [data-testid="${placeholderId}"]`) ?? undefined
      const shown = [...document.querySelectorAll<HTMLElement>('#erf-page-host [data-shown="true"]')].map((e) => ({ panel: e.dataset.panelId, rect: rect(e) }))
      const ok = shown.length === 1 && shown[0]?.panel === panelId && holder !== undefined && rect(holder) === shown[0]?.rect
      return ok ? '' : JSON.stringify({ panelId, holder: holder === undefined ? null : rect(holder), shown })
    },
    { placeholderId: BROWSER_TEST_IDS.PAGE_PLACEHOLDER, panelId: activePanelId }
  )

/**
 * The pixel at (`x`, `y`) of the guest's own picture, as red, green, blue and alpha: nothing behind the page is in it.
 * Empty when the engine had no frame to copy (`UnknownVizError`), so the caller's poll asks again, as the app does
 * (`PickCaptureReads.screenshot`); every other failure throws.
 */
const guestPixel = (app: ElectronApplication, x: number, y: number): Promise<number[]> =>
  app.evaluate(async ({ webContents }, at) => {
    const guest = webContents.getAllWebContents().find((wc) => wc.getType() === 'webview')!
    const image = await guest.capturePage().catch((error: unknown) => {
      if (String(error).includes('UnknownVizError')) return null
      throw error
    })
    if (image === null) return []
    const bitmap = image.toBitmap()
    const { width, height } = image.getSize()
    // The bitmap's own scale (Electron 46 gives getSize() in DIP).
    const scale = Math.sqrt(bitmap.length / 4 / (width * height))
    const i = (Math.round(at.y * scale) * Math.round(width * scale) + Math.round(at.x * scale)) * 4
    return [bitmap[i + 2], bitmap[i + 1], bitmap[i], bitmap[i + 3]]
  }, { x, y })

/** Two animation frames in the window: a layout change has been measured and pushed. */
const frames = (window: Page): Promise<void> =>
  window.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

test.describe('A3 <webview> page host', () => {
  test('tab switch, group move, split, maximise and a hidden panel never re-attach the page', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
    expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
    await installAttachCounter(app)

    const first = String(await dock(window, { kind: 'openBrowser' }))
    const second = String(await dock(window, { kind: 'openBrowser' }))
    await expect.poll(async () => (await counts(app)).attaches, { timeout: WAIT_MS }).toBe(2)
    // A clip gets its tab id when the tab is created, a moment after its page attached.
    await expect(window.locator('#erf-page-host [data-tab-id]')).toHaveCount(2, { timeout: WAIT_MS })
    const tabIds = await window.locator('#erf-page-host [data-tab-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tabId ?? ''))
    const url = browserServers.sites.static.url('/blank.html')
    for (const tabId of tabIds) {
      await browserTabs.navigate(tabId, url)
      await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
    }
    await installBoundedExec(app)
    await app.evaluate(async ({ webContents }, capMs) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'webview') await exec(wc, `window.__a3Mark = 'mark-${wc.id}'`, capMs, 'set mark')
    }, EXEC_ACTION_CAP_MS)
    const before = await guests(app)
    expect(before.map((g) => g.mark)).toEqual(before.map((g) => `mark-${g.id}`))

    const fullWidth = await window.evaluate(() => (document.querySelector('#erf-page-host [data-shown="true"]') as HTMLElement | null)?.getBoundingClientRect().width ?? 0)
    expect(fullWidth).toBeGreaterThan(0)
    // Each action, the layout it must reach (group count, active panel), and whether the shown page is narrower (a split).
    const actions: Array<[string, (n: number) => DockTestOp, (n: number) => { groups: number; active: string; narrow: boolean }]> = [
      ['tab switch', (n) => ({ kind: 'activate', panelId: n % 2 === 0 ? first : second }), (n) => ({ groups: 1, active: n % 2 === 0 ? first : second, narrow: false })],
      ['split', (n) => ({ kind: 'split', panelId: n % 2 === 0 ? second : first }), (n) => ({ groups: 2, active: n % 2 === 0 ? second : first, narrow: true })],
      ['tab switch across groups', (n) => ({ kind: 'activate', panelId: n % 2 === 0 ? first : second }), (n) => ({ groups: 2, active: n % 2 === 0 ? first : second, narrow: true })],
      ['maximise', (n) => ({ kind: 'maximize', panelId: n % 2 === 0 ? first : second }), (n) => ({ groups: 2, active: n % 2 === 0 ? first : second, narrow: false })],
      ['restore', () => ({ kind: 'restore' }), (n) => ({ groups: 2, active: n % 2 === 0 ? first : second, narrow: true })],
      ['move to another group', (n) => ({ kind: 'moveToGroupOf', panelId: n % 2 === 0 ? second : first, otherPanelId: n % 2 === 0 ? first : second }), (n) => ({ groups: 1, active: n % 2 === 0 ? second : first, narrow: false })]
    ]
    for (let n = 0; n < RUNS; n += 1) {
      for (const [name, op, expected] of actions) {
        const want = expected(n)
        expect(await dock(window, op(n)), `${name} ${n}`).not.toBeNull()
        await expect.poll(async () => ({ groups: await dock(window, { kind: 'groups' }), active: await dock(window, { kind: 'active' }) }), { timeout: WAIT_MS, message: `${name} ${n}: layout` }).toEqual({ groups: want.groups, active: want.active })
        await frames(window)
        expect(await counts(app), `${name} ${n}`).toEqual({ attaches: 2, destroyed: 0 })
        await expect.poll(() => activePageOnPlaceholder(window, want.active), { timeout: WAIT_MS, message: `${name} ${n}: the active page on its placeholder` }).toBe('')
        const width = await window.evaluate(() => (document.querySelector('#erf-page-host [data-shown="true"]') as HTMLElement).getBoundingClientRect().width)
        expect(width < fullWidth * 0.75, `${name} ${n}: page width ${width} of ${fullWidth}`).toBe(want.narrow)
      }
    }
    // The hidden panel: each tab was hidden behind the other (switch, maximise) and kept its page.
    expect(await guests(app)).toEqual(before)
    test.info().annotations.push({ type: 'A3 P-1 actions', description: `${RUNS} runs × ${actions.length} actions: 0 re-attach, 0 guests lost, marks kept` })
  })

  test('a page that sets no background is white, not see-through to Erfana\'s dark panel', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
    expect(engine, 'Erfana runs on its own engine, with the <webview> page host').toBe('webview')
    expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
    await expect(window.locator('#erf-page-host [data-tab-id]')).toHaveCount(1, { timeout: WAIT_MS })
    const tabId = (await window.locator('#erf-page-host [data-tab-id]').getAttribute('data-tab-id')) ?? ''
    const url = browserServers.sites.static.url('/blank.html')
    await browserTabs.navigate(tabId, url)
    await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
    await expect.poll(() => guestPixel(app, 40, 40), { timeout: WAIT_MS, message: 'white and opaque' }).toEqual([255, 255, 255, 255])

    // Control: the pixel is the page's, not a default of the picture.
    await installBoundedExec(app)
    await app.evaluate(async ({ webContents }, capMs) => {
      const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
      const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
      await exec(wc, `document.body.style.background = 'rgb(0, 0, 255)'; true`, capMs, 'set a background')
    }, EXEC_ACTION_CAP_MS)
    await expect
      .poll(async () => {
        const [red, green, blue, alpha] = await guestPixel(app, 40, 40)
        return red < 80 && green < 80 && blue > 200 && alpha === 255
      }, { timeout: WAIT_MS, message: 'the page\'s own blue' })
      .toBe(true)
  })
})
