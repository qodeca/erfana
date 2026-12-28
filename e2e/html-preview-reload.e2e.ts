// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * E2E for reloading an HTML preview, and for what a preview tab shows while its
 * page is not on screen.
 *
 * - The reload key and **View > Reload** load the previewed page again and never
 *   Erfana's window – not when the page hangs, and not when "Run HTML files" is
 *   off. A window that reloads loses the mark {@link markWindow} leaves in it,
 *   and its project.
 * - **Reload** brings back a page that hangs.
 * - The list of tabs that do not fit opens above the page.
 * - "Run HTML files" off shows the message and leaves no page behind.
 *
 * These run in a development build. What the key does in a packaged one is
 * covered by `src/main/menu.packagedReload.test.ts`.
 *
 * Condition-based waits only — never a sleep.
 *
 * @see docs/html-preview/README.md#find-export-and-the-off-switch
 */
import type { ElectronApplication, Locator, Page } from '@playwright/test'

import { test, expect } from './fixtures/index'
import { setGlobalSetting } from './pages/html-preview.comments-ui'
import { bringAppToFront } from './pages/html-preview.focus'
import { clickLink } from './pages/html-preview.navigation'
import { HtmlPreviewPage, PREVIEW_BUDGET_MS } from './pages/html-preview.page'
import { layerMenuPage, MenuLayerPage } from './pages/menu-layer.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'
import { TAB_OVERFLOW_BUTTON } from '../src/renderer/src/components/DockLayout/tabStrip'

const PAGE = 'page.html'
const TITLE = '-RELOAD-1'
/** A page that runs normally until `#hang` is clicked; then its process never answers again. */
const PAGE_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Reload page ${TITLE}</title></head>
<body>
  <p>A page to load again.</p>
  <button id="hang" type="button" onclick="for (;;) {}">Hang</button>
</body>
</html>
`
/** Enough long names that their tabs cannot fit beside the preview's in a narrow window. */
const NOTES = Array.from({ length: 12 }, (_, i) => `a-note-with-a-rather-long-file-name-${i + 1}.md`)

const STOPPED = 'The preview stopped running.'
const SWITCHED_OFF = 'This page is not running because “Run HTML files” is off. Turn it on in Settings to see the page.'

test.use({
  testProjectFiles: { [PAGE]: PAGE_HTML, ...Object.fromEntries(NOTES.map((name) => [name, `# ${name}\n`])) }
})

type MarkedWindow = { __erfanaE2eReloadMark?: true }

/** Leave a mark in Erfana's window that a reload of the window wipes. */
async function markWindow(page: Page): Promise<void> {
  await page.evaluate(() => {
    ;(window as unknown as MarkedWindow).__erfanaE2eReloadMark = true
  })
}

/** Erfana's window was not reloaded since {@link markWindow}, and the project is still open in it. */
async function expectProjectOpen(page: Page): Promise<void> {
  expect(await page.evaluate(() => (window as unknown as MarkedWindow).__erfanaE2eReloadMark === true)).toBe(true)
  await expect(new ProjectTreePage(page).fileRow(PAGE)).toBeVisible()
}

/** When the page on screen began to load, or `null` while it does not answer. A reload changes it. */
function loadedAt(preview: HtmlPreviewPage): Promise<string | null> {
  return preview.eval(`document.title.includes('${TITLE}') ? String(performance.timeOrigin) : null`, HtmlPreviewPage.target(PAGE))
}

/** Open the page and return when it began to load. */
async function openPage(preview: HtmlPreviewPage): Promise<string> {
  await preview.open(PAGE)
  await preview.waitForTitled(TITLE)
  await preview.waitForReady(PAGE)
  const at = await loadedAt(preview)
  if (at === null) throw new Error('the page does not answer after it became ready')
  return at
}

/** Wait until the page has loaded again since `before`, and is on screen. */
async function expectReloaded(preview: HtmlPreviewPage, before: string): Promise<void> {
  await preview.withReadError(
    expect
      .poll(async () => ((await loadedAt(preview)) ?? before) !== before, {
        timeout: PREVIEW_BUDGET_MS,
        message: 'the previewed page was not loaded again'
      })
      .toBe(true)
  )
  await expect.poll(async () => (await preview.viewBounds())?.visible, { timeout: PREVIEW_BUDGET_MS }).toBe(true)
}

/** Choose **View > Reload**, as a reader does with the mouse. The menu acts on the window that has the focus. */
async function chooseReload(app: ElectronApplication): Promise<void> {
  await bringAppToFront(app)
  await app.evaluate(async ({ Menu }) => {
    await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
    const view = Menu.getApplicationMenu()?.items.find((item) => item.label === 'View')
    const reload = view?.submenu?.items.find((item) => item.label === 'Reload')
    if (!reload) throw new Error('no View > Reload menu item')
    reload.click()
  })
}

/**
 * Make the page hang and wait until Erfana says so in its place.
 *
 * The page really hangs, but the test fires Electron's `unresponsive` itself: Chromium reports no hung page while a
 * debugger is attached to it, and Playwright attaches one to every page. Measured on Electron 46 with the same
 * endless loop: the event after 16 s without a debugger, none in 20 s with one.
 */
async function hang(preview: HtmlPreviewPage, page: Page): Promise<Locator> {
  const app = preview.electronApp
  expect(await clickLink(app, 'hang', HtmlPreviewPage.target(PAGE))).toBe(true)
  await expect.poll(() => loadedAt(preview), { timeout: PREVIEW_BUDGET_MS, message: 'the page stops answering' }).toBeNull()
  await app.evaluate(({ webContents }) => {
    const hung = webContents.getAllWebContents().find((contents) => contents.getURL().startsWith('erfana-preview://'))
    if (!hung) throw new Error('no previewed page')
    hung.emit('unresponsive')
  })
  const banner = page.getByRole('alert').filter({ hasText: STOPPED })
  await expect(banner).toBeVisible()
  return banner
}

test.describe('HTML preview – reload', () => {
  test('the reload key loads the page again and keeps the project', async ({ windowWithTestProject: page, appWithTestProject: app }) => {
    const preview = new HtmlPreviewPage(page, app)
    const before = await openPage(preview)
    await markWindow(page)
    await page.keyboard.press('ControlOrMeta+r')
    await expectReloaded(preview, before)
    await expectProjectOpen(page)
  })

  test('View > Reload loads the page again and keeps the project', async ({ windowWithTestProject: page, appWithTestProject: app }) => {
    const preview = new HtmlPreviewPage(page, app)
    const before = await openPage(preview)
    await markWindow(page)
    await chooseReload(app)
    await expectReloaded(preview, before)
    await expectProjectOpen(page)
  })

  const WAYS: ReadonlyArray<[string, (page: Page, app: ElectronApplication, banner: Locator) => Promise<void>]> = [
    ['the Reload button', (_page, _app, banner) => banner.getByRole('button', { name: 'Reload', exact: true }).click()],
    ['the reload key', (page) => page.keyboard.press('ControlOrMeta+r')],
    ['View > Reload', (_page, app) => chooseReload(app)]
  ]
  for (const [name, reload] of WAYS) {
    test(`${name} brings back a page that hangs, and keeps the project`, async ({ windowWithTestProject: page, appWithTestProject: app }) => {
      const preview = new HtmlPreviewPage(page, app)
      const before = await openPage(preview)
      await markWindow(page)
      const banner = await hang(preview, page)
      await reload(page, app, banner)
      await expectReloaded(preview, before)
      await expect(banner).toHaveCount(0)
      await expectProjectOpen(page)
    })
  }
})

test.describe('HTML preview – what is drawn over the page', () => {
  test('the list of tabs that do not fit opens above the page, and picks a tab', async ({ windowWithTestProject: page, appWithTestProject: app }) => {
    const preview = new HtmlPreviewPage(page, app)
    const tree = new ProjectTreePage(page)
    const tabs = new TabBarPage(page)
    await (await app.browserWindow(page)).evaluate((win) => win.setSize(1000, 750))
    for (const name of NOTES) {
      await tree.fileRow(name).click()
      await tabs.waitForTab(name)
    }
    await openPage(preview)
    await expect.poll(async () => (await preview.viewBounds())?.visible, { timeout: PREVIEW_BUDGET_MS }).toBe(true)

    await page.locator(TAB_OVERFLOW_BUTTON).click()

    // The page is a native view, above all of Erfana's own drawing: a list in the window shows only once the page is
    // hidden. The menu layer is above the page, which stays on screen.
    const layer = layerMenuPage(app)
    const list = (layer ?? page).getByRole('menu', { name: 'Hidden tabs', exact: true })
    await expect(list).toBeVisible()
    await expect.poll(async () => (await preview.viewBounds())?.visible).toBe(layer !== null)
    const hidden = list.getByRole('menuitem', { name: NOTES[0], exact: true })
    await expect(hidden).toBeVisible()
    if (layer === null) await hidden.click()
    else await new MenuLayerPage(app).chooseItem(hidden, NOTES[0])
    await expect(list).toHaveCount(0)
    await tabs.expectActive(NOTES[0])

    // Back on the preview's tab the page is on screen again.
    await tree.fileRow(PAGE).click()
    await expect.poll(async () => (await preview.viewBounds())?.visible, { timeout: PREVIEW_BUDGET_MS }).toBe(true)
  })
})

test.describe('HTML preview – "Run HTML files" off', () => {
  test('the open tab says so with no page behind, does not reload the window, and runs again once it is on', async ({
    windowWithTestProject: page,
    appWithTestProject: app
  }) => {
    const preview = new HtmlPreviewPage(page, app)
    await openPage(preview)
    await markWindow(page)
    const message = page.getByRole('alert').filter({ hasText: SWITCHED_OFF })
    try {
      await setGlobalSetting(page, 'htmlPreview', { enabled: false, comments: { enabled: true } })
      await expect(message).toBeVisible()
      await expect(message.getByRole('button', { name: 'Open settings', exact: true })).toBeVisible()
      await expect(message.getByRole('button', { name: 'Open as source', exact: true })).toBeVisible()
      // The white page was the view left on screen: none may stay in the window.
      await expect.poll(() => preview.viewBounds(), { timeout: PREVIEW_BUDGET_MS }).toBeNull()
      await expect.poll(async () => (await preview.livePreviews()).length, { timeout: PREVIEW_BUDGET_MS }).toBe(0)

      await page.keyboard.press('ControlOrMeta+r')
      await chooseReload(app)
      await expect(message).toBeVisible()
    } finally {
      // The worker's settings outlive this test.
      await setGlobalSetting(page, 'htmlPreview', { enabled: true, comments: { enabled: true } })
    }
    await expect(message).toHaveCount(0)
    await preview.waitForTitled(TITLE)
    // Checked only now: a window reload starts a moment after the menu item, and the page's return proves that moment is over.
    await expectProjectOpen(page)
  })
})
