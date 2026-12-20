// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The steps the real-input quality rows share (engine PLAN M4: K0, K8, K9): open a browser tab on the IME/keys fixture, record which `webContents`
 * sees each key in main (`before-input-event`), focus a page field with a
 * real OS click, and read the page's and the OS's focus.
 *
 * Every key and click goes through {@link osInput} to Erfana's own process id
 * (macOS `CGEventPostToPid`), so none can land in another application.
 */
import { expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import type { BrowserFixtureServers } from '../fixtures/browser/serve'
import type { BrowserPagePage } from '../pages/browser-page.page'
import { BrowserTabUiPage, type BrowserPanelUi } from '../pages/browser-tab-ui.page'
import { BROWSER_TEST_IDS } from '../../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import type { FocusedElement } from '../../scripts/quality/inject/index.mjs'
import { osInput, pageElementScreenPoint } from './qualityRun'

/** How long the page or main may take to show the effect of one injected input. */
export const INPUT_EFFECT_MS = 5_000

export interface FixtureTab {
  readonly ui: BrowserTabUiPage
  readonly panel: BrowserPanelUi
  readonly page: BrowserPagePage
  /** The element the page's view covers (window CSS px). */
  readonly pageArea: Locator
  /** Main's `webContents` id of the page. */
  readonly guestId: number
  /** Main's `webContents` id of Erfana's window. */
  readonly hostId: number
  /** Erfana's main process id – the target of every injected input. */
  readonly pid: number
}

/** Open a browser tab with **New browser tab** and load the IME/keys fixture. */
export async function openFixtureTab(app: ElectronApplication, window: Page, servers: BrowserFixtureServers): Promise<FixtureTab> {
  if (process.platform === 'win32') {
    // Windows cascades each new window to the right; one that runs off the screen takes clicks at the screen's edge
    // (measured in the Hyper-V VM: x 1320, 1400 wide). Put it on the primary display's work area first.
    await app.evaluate(({ BrowserWindow, screen }) => {
      const area = screen.getPrimaryDisplay().workArea
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
      if (win === undefined) return
      const { width, height } = win.getBounds()
      win.setBounds({ x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
    })
  }
  const ui = new BrowserTabUiPage(app, window)
  const panel = await ui.openWithButton()
  const url = servers.sites.quality.url('/ime-keys.html')
  await panel.load(url)
  const page = await panel.page()
  await page.waitForLoaded(url)
  await page.waitFor("document.documentElement.dataset.qualityReady === 'true'")
  const hook = await panel.hookTab()
  const hostId = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
    if (win === undefined) throw new Error('no visible window')
    return win.webContents.id
  })
  // Main's own id: on Windows the process Playwright started need not be the one that owns the window.
  const pid = await app.evaluate(() => process.pid)
  if (process.platform === 'win32') await bringToFront(pid)
  return { ui, panel, page, pageArea: panel.root.getByTestId(BROWSER_TEST_IDS.PAGE_PLACEHOLDER), guestId: hook.webContentsId, hostId, pid }
}

/**
 * Windows: make Erfana the foreground window before real input. Electron's `isFocused()` there only says the window
 * is active in its own app, not that it is in front of the desktop: in the Hyper-V VM the run's Windows Terminal
 * stayed in front while `isFocused()` was true, and the helper's guard refused every key (measured). The helper's
 * `activate` takes the front; the session check proves it.
 */
export async function bringToFront(pid: number): Promise<void> {
  await expect(async () => {
    await osInput().activate(pid)
    expect((await osInput().session()).frontPid, 'Erfana owns the foreground window').toBe(pid)
  }).toPass({ timeout: INPUT_EFFECT_MS * 3 })
}

/** One `before-input-event` main saw. */
export interface MainInput {
  id: number
  type: string
  key: string
  isComposing: boolean
}

/** Start recording `before-input-event` on every `webContents` (existing and new). Idempotent. */
export async function recordMainInput(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ app: electronApp, webContents }) => {
    const g = globalThis as unknown as { __qualityInput?: MainInput[] }
    if (g.__qualityInput !== undefined) return
    const log: MainInput[] = []
    g.__qualityInput = log
    const watch = (wc: Electron.WebContents): void => {
      wc.on('before-input-event', (_event, input) => {
        log.push({ id: wc.id, type: input.type, key: input.key, isComposing: input.isComposing === true })
      })
    }
    webContents.getAllWebContents().forEach(watch)
    electronApp.on('web-contents-created', (_event, wc) => watch(wc))
  })
}

/** The recorded main-side input, and an empty log after it. */
export async function takeMainInput(app: ElectronApplication): Promise<MainInput[]> {
  return app.evaluate(() => {
    // splice, not a new array: the listeners hold this one.
    return (globalThis as unknown as { __qualityInput?: MainInput[] }).__qualityInput?.splice(0) ?? []
  })
}

/** Count Erfana-window DOM keydowns from now on (the host side of K0). */
export async function recordHostKeydowns(window: Page): Promise<void> {
  await window.evaluate(() => {
    const w = window as unknown as { __qualityHostKeys?: string[] }
    if (w.__qualityHostKeys !== undefined) return
    w.__qualityHostKeys = []
    document.addEventListener('keydown', (e) => w.__qualityHostKeys!.push(e.key), true)
  })
}

export async function takeHostKeydowns(window: Page): Promise<string[]> {
  return window.evaluate(() => {
    const w = window as unknown as { __qualityHostKeys?: string[] }
    const out = w.__qualityHostKeys ?? []
    w.__qualityHostKeys = []
    return out
  })
}

export interface PageEvent {
  type: string
  target: string | null
  key?: string
  data?: string | null
  isComposing?: boolean
  trusted?: boolean
}

export function takePageEvents(page: BrowserPagePage): Promise<PageEvent[]> {
  return page.eval<PageEvent[]>('window.__quality.take()')
}

export function pageActive(page: BrowserPagePage): Promise<string | null> {
  return page.eval<string | null>('document.hasFocus() ? window.__quality.active() : null')
}

/** How a page field was focused, and where the real click went. */
export interface FocusResult {
  method: 'os-click' | 'element-focus'
  /** The click's screen point (macOS points, Windows physical pixels). */
  point: { x: number; y: number }
  /** Pointer-downs the click produced in Erfana's own window (it hit the host, not the page). */
  hostPointerdowns: number
}

/**
 * Focus page element `#id` with a real OS click at its centre. `method` is
 * `os-click` when that worked, or `element-focus` when the click did not give
 * the page focus and the run fell back to focusing the element through the
 * page – recorded in the result, never hidden.
 */
export async function focusPageField(app: ElectronApplication, window: Page, tab: FixtureTab, id: string): Promise<FocusResult> {
  const point = await pageElementScreenPoint(app, tab.pageArea, tab.page, id)
  await window.evaluate(() => {
    const w = window as unknown as { __qualityHostPointer?: number }
    if (w.__qualityHostPointer === undefined) document.addEventListener('pointerdown', () => { w.__qualityHostPointer! += 1 }, true)
    w.__qualityHostPointer = 0
  })
  await osInput().click(point.x, point.y, { pid: tab.pid })
  const reached = await expect
    .poll(() => pageActive(tab.page), { timeout: INPUT_EFFECT_MS })
    .toBe(`#${id}`)
    .then(() => true, () => false)
  const hostPointerdowns = await window.evaluate(() => (window as unknown as { __qualityHostPointer: number }).__qualityHostPointer)
  if (reached) return { method: 'os-click', point, hostPointerdowns }
  await app.evaluate(({ webContents }, guestId) => webContents.fromId(guestId)?.focus(), tab.guestId)
  await tab.page.eval(`document.getElementById(${JSON.stringify(id)}).focus()`)
  await expect.poll(() => pageActive(tab.page), { timeout: INPUT_EFFECT_MS }).toBe(`#${id}`)
  return { method: 'element-focus', point, hostPointerdowns }
}

/**
 * Turn on Chromium's accessibility tree, which the OS focus reader needs:
 * from outside, `AXManualAccessibility` alone left the app with no focused
 * element (AXError -25212 on every read – measured on macOS 27.2, Electron
 * 44.9.3). A result that reads OS focus records that this was on.
 */
export async function enableOsFocusReading(app: ElectronApplication): Promise<boolean> {
  return app.evaluate(({ app: electronApp }) => {
    electronApp.setAccessibilitySupportEnabled(true)
    return electronApp.isAccessibilitySupportEnabled()
  })
}

/** The OS's focused element in Erfana, compact for a result file. */
export async function osFocus(pid: number): Promise<Pick<FocusedElement, 'found' | 'role' | 'domId' | 'title' | 'axReadError'>> {
  const focused = await osInput().focused(pid)
  return { found: focused.found, role: focused.role, domId: focused.domId, title: focused.title, axReadError: focused.axReadError }
}

/** Wait until main has seen `count` key-down events since the last take (keys may land anywhere). */
export async function waitForMainKeyDowns(app: ElectronApplication, count: number): Promise<boolean> {
  return expect
    .poll(
      () => app.evaluate(() => ((globalThis as unknown as { __qualityInput?: MainInput[] }).__qualityInput ?? []).filter((i) => i.type === 'keyDown').length),
      { timeout: INPUT_EFFECT_MS }
    )
    .toBeGreaterThanOrEqual(count)
    .then(() => true, () => false)
}
