// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Keys and focus on the `<webview>` page host (engine plan A4; attack rows G-16 and G-17 of
 * `docs/engine/plan/04-security.md` § 6, key row K9 of `05-quality-a11y-ime.md` § 4.2).
 *
 * Real OS keys and clicks (`e2e/utils/realInput.ts`): `xdotool` on the worker's own X display on
 * Linux, HID-level `CGEvent`s on macOS (in the Tart e2e VM, which grants the PostEvent permission):
 * - G-16: a page field has focus; Erfana moves focus by code – the address bar, the find row
 *   (Ctrl+F, Cmd+F on macOS, pressed in the page), a dialog – and the user types 20 letters: 0 reach the page,
 *   all reach Erfana's control.
 * - G-17: the page calls `focus()` every 40 ms for 10 s while the user types in the address bar:
 *   0 letters reach the page.
 * - K9: with an Erfana dialog open, 0 characters reach the page.
 *
 * Chromium fix 2 already keeps real keys out of the page in all three; the last test proves the
 * main-side key guard (L10) on its own: keys main sends straight into the page's `webContents`
 * reach it only after a real click in the page.
 *
 * Runs only on Erfana's own engine (`ERFANA_ENGINE=own`, where it must not skip). Condition-based
 * waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import type { DockTestOp } from '../src/renderer/src/testHooks/dockTestHook'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { EXEC_ACTION_CAP_MS, installBoundedExec, type BoundedExecGlobal } from './utils/bounded-exec'
import { REAL_INPUT_PLATFORMS, macosInput, xdotoolInput, type RealInput } from './utils/realInput'

const WAIT_MS = 15_000
const LETTERS = 'qwertyuiopasdfghjklz'

// macOS posts real input to the OS key window, which only one test on the machine may hold;
// Linux gives every worker its own X display.
test.use({ appEnv: { ERFANA_BROWSER_ENGINE: 'webview' }, needsOsFocus: process.platform === 'darwin' })

const dock = (window: Page, op: DockTestOp): Promise<string | number | boolean | null> =>
  window.evaluate((o) => (window as unknown as { __erfanaTest: { dock(op: unknown): string | number | boolean | null } }).__erfanaTest.dock(o), op)

/** Fail on the own-engine lane instead of skipping (a skip would count as a pass there). */
async function needWebviewEngine(window: Page): Promise<void> {
  test.skip(!REAL_INPUT_PLATFORMS.includes(process.platform), 'real OS keys: Linux (xdotool) and macOS (CGEvent) only – Windows is the manual K row')
  const engine = await window.evaluate(() => (window as unknown as { api: { browserTab: { engine(): string } } }).api.browserTab.engine())
  if (process.env.ERFANA_ENGINE === 'own') expect(engine, 'ERFANA_ENGINE=own must run the <webview> page host').toBe('webview')
  test.skip(engine !== 'webview', 'needs Erfana\'s own engine (ERFANA_ENGINE=own)')
}

/** Real input for the test's app: its X display on Linux, the OS key window on macOS. */
let input: RealInput | undefined

const realInput = (): RealInput => {
  if (input === undefined) throw new Error('openFieldPage sets up the real input')
  return input
}

/** Type `text` with real key presses. */
const typeReal = (text: string): void => realInput().type(text)

/** One real key press; `mod` is Ctrl on Linux and Cmd on macOS. */
const keyReal = (combo: string): void => realInput().key(combo)

/** Main's bounded run of `code` in the tab's page. */
async function inPage(app: ElectronApplication, code: string): Promise<unknown> {
  return app.evaluate(async ({ webContents }, { c, cap }) => {
    const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
    const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')
    return wc === undefined ? 'no page' : exec(wc, c, cap, 'page probe')
  }, { c: code, cap: EXEC_ACTION_CAP_MS })
}

/** What the page's field holds. */
const fieldValue = (app: ElectronApplication): Promise<unknown> => inPage(app, 'document.getElementById("f").value')

/** Two frames in the page: input sent before this has been handled. */
const pageFrames = (app: ElectronApplication): Promise<unknown> => inPage(app, 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))')

/** Gives the page one text field, `#f`, at 20 px from its top left. */
const FIELD_PAGE = `document.body.innerHTML = '<input id="f" style="position:fixed;left:20px;top:20px;width:300px;height:40px">'; true`

/**
 * macOS: one display, shared by every test. A real click leaves the pointer where it clicked – over the
 * middle of the next test's window – so the fixture moved that window partly off the screen to clear
 * the pointer (measured 2026-12-20: content at x 1314, 1400 px wide, on a 1920 px display, so the click on
 * the page landed off screen; G-16's first click failed so in 9 of 28 runs). Put the window at the
 * screen's top left and park the pointer in the screen's bottom-right corner, off the window.
 */
async function parkPointerAndShowWindow(app: ElectronApplication, real: RealInput): Promise<void> {
  const corner = await app.evaluate(({ BrowserWindow, screen }) => {
    const area = screen.getPrimaryDisplay().workArea
    BrowserWindow.getAllWindows()[0]!.setPosition(area.x, area.y)
    const { bounds } = screen.getPrimaryDisplay()
    return { x: bounds.x + bounds.width - 1, y: bounds.y + bounds.height - 1 }
  })
  real.move(corner.x, corner.y)
  await expect
    .poll(
      () =>
        app.evaluate(({ BrowserWindow, screen }) => {
          const b = BrowserWindow.getAllWindows()[0]!.getBounds()
          const area = screen.getPrimaryDisplay().workArea
          const c = screen.getCursorScreenPoint()
          return {
            inside: b.x >= area.x && b.y >= area.y && b.x + b.width <= area.x + area.width && b.y + b.height <= area.y + area.height,
            pointerOver: c.x >= b.x && c.x < b.x + b.width && c.y >= b.y && c.y < b.y + b.height
          }
        }),
      { timeout: WAIT_MS, message: 'the window must fit on the screen with the pointer off it' }
    )
    .toEqual({ inside: true, pointerOver: false })
}

/** Open a tab on a page with one text field, `#f`; returns the tab id. */
async function openFieldPage(app: ElectronApplication, window: Page, browserTabs: { navigate(id: string, url: string): Promise<unknown>; waitForState(id: string, s: object): Promise<unknown> }, url: string): Promise<string> {
  if (process.platform === 'darwin') {
    input = macosInput()
    await parkPointerAndShowWindow(app, input)
  } else {
    const display = await app.evaluate(() => process.env.DISPLAY ?? '')
    expect(display).toMatch(/^:\d+/)
    input = xdotoolInput(display)
  }
  expect(await dock(window, { kind: 'openBrowser' })).not.toBeNull()
  await expect.poll(() => window.locator('#erf-page-host [data-tab-id]').count(), { timeout: WAIT_MS }).toBe(1)
  const tabId = (await window.locator('#erf-page-host [data-tab-id]').first().getAttribute('data-tab-id')) ?? ''
  await browserTabs.navigate(tabId, url)
  await browserTabs.waitForState(tabId, { committedUrl: url, loading: false })
  await installBoundedExec(app)
  await inPage(app, FIELD_PAGE)
  return tabId
}

/** The screen point at the centre of `rect` (window CSS px at scale 1): the window's content origin on screen. */
async function screenPoint(app: ElectronApplication, rect: { x: number; y: number; width: number; height: number }): Promise<[number, number]> {
  const origin = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
  return [Math.round(origin.x + rect.x + rect.width / 2), Math.round(origin.y + rect.y + rect.height / 2)]
}

/** A real click on the page's field: the page host's clip is at the placeholder, the field 20 px into it. */
async function clickPageField(app: ElectronApplication, window: Page): Promise<void> {
  // The first click on a window the OS has not made active yet may only activate it: click again then.
  // Measured on each try: a notice bar above the page (no keyring) can show late and move the page down.
  await expect(async () => {
    const clip = await window.locator('#erf-page-host [data-tab-id]').first().evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
    const [x, y] = await screenPoint(app, { x: clip.x + 20, y: clip.y + 20, width: 300, height: 40 })
    realInput().click(x, y)
    await expect.poll(() => inPage(app, 'document.activeElement && document.activeElement.id'), { timeout: 2_000 }).toBe('f')
    await expect.poll(() => window.evaluate(() => document.activeElement?.tagName), { timeout: 2_000 }).toBe('WEBVIEW')
  }).toPass({ timeout: WAIT_MS })
}

/** A real click on `locator`'s centre. */
async function clickReal(app: ElectronApplication, target: ReturnType<Page['locator']>): Promise<void> {
  const box = await target.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect)
  const [x, y] = await screenPoint(app, box)
  realInput().click(x, y)
}

const keyGuardClaimed = (app: ElectronApplication, tabId: string): Promise<boolean | null> =>
  app.evaluate((_e, id) => (globalThis as unknown as { __erfanaTestHooks: { browser: { keyGuardClaimed(id: string): boolean | null } } }).__erfanaTestHooks.browser.keyGuardClaimed(id), tabId)

test.describe('A4 keys and focus on the <webview> page host', () => {
  test('G-16: after Erfana moves focus by code – address bar, find row, dialog – 20 real letters each reach Erfana and 0 the page', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    test.setTimeout(120_000)
    await needWebviewEngine(window)
    const url = browserServers.sites.static.url('/blank.html')
    await openFieldPage(app, window, browserTabs, url)
    const address = window.getByRole('combobox', { name: 'Address and search' }).first()

    // Control: a real click and real keys reach the page.
    await clickPageField(app, window)
    typeReal('ok')
    await expect.poll(() => fieldValue(app), { timeout: WAIT_MS }).toBe('ok')

    // The address bar, focused by code.
    await address.evaluate((e) => (e as HTMLInputElement).focus())
    typeReal(LETTERS)
    await expect(address).toHaveValue(LETTERS, { timeout: WAIT_MS })
    expect(await fieldValue(app)).toBe('ok')

    // Enter in the address bar loads the page and hands focus back to it by code: real keys reach it again.
    keyReal('mod+a')
    typeReal(url)
    keyReal('Return')
    await expect.poll(() => inPage(app, 'document.getElementById("f") === null && document.readyState'), { timeout: WAIT_MS }).toBe('complete')
    await inPage(app, FIELD_PAGE)
    await expect.poll(() => window.evaluate(() => document.activeElement?.tagName), { timeout: WAIT_MS }).toBe('WEBVIEW')
    await inPage(app, 'document.getElementById("f").focus(); true')
    typeReal('ok')
    await expect.poll(() => fieldValue(app), { timeout: WAIT_MS }).toBe('ok')

    // The find row: Ctrl+F (Cmd+F) pressed in the page opens it and focuses its field by code.
    await clickPageField(app, window)
    keyReal('mod+f')
    // The find row is in the window or, over a live page, in main's find-bar layer (`menuLayer/`).
    const findValue = (): Promise<string | null> =>
      app.evaluate(async ({ webContents }, capMs) => {
        const { __erfanaE2eExec: exec } = globalThis as unknown as BoundedExecGlobal
        for (const wc of webContents.getAllWebContents()) {
          if (wc.getType() === 'webview' || !wc.getURL().startsWith('file:')) continue
          const value = await exec(wc, 'document.querySelector(`input[aria-label="Find in page"]`)?.value ?? null', capMs, 'find field').catch(() => null)
          if (typeof value === 'string') return value
        }
        return null
      }, EXEC_ACTION_CAP_MS)
    await expect.poll(findValue, { timeout: WAIT_MS }).toBe('')
    typeReal(LETTERS)
    await expect.poll(findValue, { timeout: WAIT_MS }).toBe(LETTERS)
    expect(await fieldValue(app)).toBe('ok')
    keyReal('Escape')

    // K9: a dialog (Settings) opened by code over the page.
    await clickPageField(app, window)
    await window.getByTestId(TEST_IDS.ACTIVITY_BAR_BTN_SETTINGS).evaluate((e) => (e as HTMLElement).click())
    const dialog = window.getByTestId(TEST_IDS.SETTINGS_OVERLAY)
    await expect(dialog).toBeVisible({ timeout: WAIT_MS })
    await expect.poll(() => window.evaluate(() => document.activeElement?.tagName), { timeout: WAIT_MS }).not.toBe('WEBVIEW')
    typeReal(LETTERS)
    // Escape after the letters: once the dialog is gone, every letter before it was handled.
    keyReal('Escape')
    await expect(dialog).toBeHidden({ timeout: WAIT_MS })
    expect(await fieldValue(app)).toBe('ok')
  })

  test('G-17: a page calling focus() every 40 ms for 10 s gets 0 of the letters typed in the address bar', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    test.setTimeout(120_000)
    await needWebviewEngine(window)
    await openFieldPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    const address = window.getByRole('combobox', { name: 'Address and search' }).first()
    await expect(async () => {
      await clickReal(app, address)
      await expect(address).toBeFocused({ timeout: 2_000 })
    }).toPass({ timeout: WAIT_MS })
    keyReal('mod+a')
    await inPage(app, `window.__pulls = 0; window.__pull = setInterval(() => { document.getElementById('f').focus(); window.__pulls += 1 }, 40); true`)
    const started = Date.now()
    let typed = ''
    // Type through the whole 10 s: 20 letters every half second or so.
    while (Date.now() - started < 10_000) {
      typeReal('ab')
      typed += 'ab'
    }
    await inPage(app, 'clearInterval(window.__pull); true')
    expect(await inPage(app, 'window.__pulls')).toBeGreaterThan(150)
    await expect(address).toHaveValue(typed, { timeout: WAIT_MS })
    expect(await fieldValue(app)).toBe('')
  })

  test('L10: keys sent straight into the page are dropped while Erfana holds focus and reach it after a real click in the page', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    await needWebviewEngine(window)
    const tabId = await openFieldPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    // Straight into the page's webContents: the path no window focus guards, only the key guard.
    const inject = (text: string): Promise<void> =>
      app.evaluate(({ webContents }, t) => {
        const wc = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
        for (const ch of t) {
          wc.sendInputEvent({ type: 'keyDown', keyCode: ch })
          wc.sendInputEvent({ type: 'char', keyCode: ch })
          wc.sendInputEvent({ type: 'keyUp', keyCode: ch })
        }
      }, text)
    await inPage(app, 'document.getElementById("f").focus(); true')

    // The start state: claimed – no real click, no Erfana focus of the page yet.
    expect(await keyGuardClaimed(app, tabId)).toBe(true)
    await inject('xx')
    await pageFrames(app)
    expect(await fieldValue(app)).toBe('')

    // A real click in the page releases; the same keys then arrive. Blurred first, so only a click focuses it.
    await inPage(app, 'document.activeElement.blur(); true')
    await clickPageField(app, window)
    await expect.poll(() => keyGuardClaimed(app, tabId), { timeout: WAIT_MS }).toBe(false)
    await inject('ok')
    await expect.poll(() => fieldValue(app), { timeout: WAIT_MS }).toBe('ok')

    // Erfana focuses its address bar by code: the window claims again and the keys are dropped.
    await window.getByRole('combobox', { name: 'Address and search' }).first().evaluate((e) => (e as HTMLInputElement).focus())
    await expect.poll(() => keyGuardClaimed(app, tabId), { timeout: WAIT_MS }).toBe(true)
    await inject('zz')
    await pageFrames(app)
    expect(await fieldValue(app)).toBe('ok')
  })

  test('T4.2: real keys arrive on the page\'s webContents while the page has focus and on the window\'s once Erfana focuses the address bar', async ({ appWithTestProject: app, windowWithTestProject: window, browserTabs, browserServers }) => {
    test.setTimeout(90_000)
    await needWebviewEngine(window)
    await openFieldPage(app, window, browserTabs, browserServers.sites.static.url('/blank.html'))
    // Count key-downs main sees on each side (K0 of the A0 probes, here inside Erfana).
    await app.evaluate(({ BrowserWindow, webContents }) => {
      const counts = { window: 0, page: 0 }
      ;(globalThis as unknown as { __keyCounts: typeof counts }).__keyCounts = counts
      const page = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
      BrowserWindow.getAllWindows()[0]!.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown') counts.window += 1 })
      page.on('before-input-event', (_e, i) => { if (i.type === 'keyDown') counts.page += 1 })
    })
    const counts = (): Promise<{ window: number; page: number }> =>
      app.evaluate(() => ({ ...(globalThis as unknown as { __keyCounts: { window: number; page: number } }).__keyCounts }))
    const address = window.getByRole('combobox', { name: 'Address and search' }).first()

    // The page has focus by a real click: 20 letters.
    await clickPageField(app, window)
    const before = await counts()
    typeReal(LETTERS)
    await expect.poll(() => fieldValue(app), { timeout: WAIT_MS }).toBe(LETTERS)
    const pageFocused = await counts()
    test.info().annotations.push({ type: 'K0 page focused', description: `${process.platform}: window ${pageFocused.window - before.window}, page ${pageFocused.page - before.page} of ${LETTERS.length}` })
    expect({ window: pageFocused.window - before.window, page: pageFocused.page - before.page }).toEqual({ window: 0, page: LETTERS.length })

    // Erfana focuses its address bar by code: the same 20 letters.
    await address.evaluate((e) => (e as HTMLInputElement).focus())
    typeReal(LETTERS)
    await expect(address).toHaveValue(LETTERS, { timeout: WAIT_MS })
    const erfanaFocused = await counts()
    test.info().annotations.push({ type: 'K0 address bar focused by code', description: `${process.platform}: window ${erfanaFocused.window - pageFocused.window}, page ${erfanaFocused.page - pageFocused.page} of ${LETTERS.length}` })
    expect({ window: erfanaFocused.window - pageFocused.window, page: erfanaFocused.page - pageFocused.page }).toEqual({ window: LETTERS.length, page: 0 })
    expect(await fieldValue(app)).toBe(LETTERS)
  })
})
