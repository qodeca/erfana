// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser Select mode and send, renderer UI (spec 025; #509): the
 * pick row and its toggle, the Select menu over the page's still image, Esc,
 * the shared modal prompt dialog (#530 slice 6), the shell guard's toast
 * after Explain, More's Open last
 * capture, and the still image under More and the address suggestions
 * (ADR 0011).
 *
 * Driven through Erfana's DOM (`BrowserPickUi`); the page's pointer and keys
 * through the main-side input hooks. Condition-based waits only. Each surface
 * is saved under `test-results/browser-tab-ui/` for the visual check (not
 * committed).
 *
 * Titles carry no AC id: these prove the renderer half only; the main-side
 * halves stay in browser-pick and browser-capture.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage, type BrowserPanelUi } from './pages/browser-tab-ui.page'
import { BrowserPickUi } from './pages/browser-pick-ui.page'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'
import { TEST_IDS } from '../src/renderer/src/constants/testids'

const SCREENSHOT_DIR = path.join(__dirname, '..', 'test-results', 'browser-tab-ui')
const WAIT_MS = 15_000

async function shot(window: Page, name: string): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  await window.screenshot({ path: path.join(SCREENSHOT_DIR, `${name}.png`) })
}

/** Load `url` through the address bar and wait until the page takes input. */
async function loadPage(panel: BrowserPanelUi, url: string): Promise<void> {
  await panel.load(url)
  await panel.waitForState({ committedUrl: url, loading: false })
  const page = await panel.page()
  await page.waitForLoaded(url)
  await page.waitForInputReady()
}

test.describe('built-in browser pick and send (renderer UI)', () => {
  test('the pick row toggles Select mode; a pick opens the Select menu over the still image; Esc closes it and Select mode goes on', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const pick = new BrowserPickUi(panel, appWithTestProject)
    await expect(pick.row).toBeVisible()
    await expect(pick.pickButton).toHaveAttribute('aria-disabled', 'true')

    await loadPage(panel, browserServers.sites.static.url('/elements.html'))
    await expect(pick.pickButton).not.toHaveAttribute('aria-disabled', 'true')
    await pick.pickButton.click()
    await expect(pick.pickButton).toHaveAttribute('aria-pressed', 'true')
    await expect(pick.label).toHaveText(/^Select mode · (.+ · )?Esc to leave$/)
    await shot(windowWithTestProject, 'pick-row-on')

    await pick.confirm('#save-label', 'span#save-label ')
    // Under the menu: the page's still image, or – in the menu layer (#530 D14) – the frozen page itself.
    await pick.expectPageAreaUnderMenu()
    await expect(pick.actions).toHaveAccessibleName(/^span#save-label, /)
    await expect(pick.action('Explain')).toBeFocused()
    await shot(windowWithTestProject, 'select-menu-over-still')

    await pick.pressInMenu('Escape')
    await expect(pick.actions).toHaveCount(0, { timeout: WAIT_MS })
    await expect(pick.still).toHaveCount(0, { timeout: WAIT_MS })
    await expect(pick.pickButton).toHaveAttribute('aria-pressed', 'true')
    await pick.pickButton.click()
    await expect(pick.pickButton).toHaveAttribute('aria-pressed', 'false')
  })

  test('Ask opens the dialog in place of the menu; Open last capture on the second row is disabled with its reason before a send; Explain toward a non-agent is the "Prompt not sent" toast, with no dialog', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const pick = new BrowserPickUi(panel, appWithTestProject)
    await loadPage(panel, browserServers.sites.static.url('/elements.html'))

    // Reached by the keyboard, it says why it waits (aria-disabled, its reason in the tooltip), and a press does nothing.
    const lastCapture = panel.rowButton('Open last capture')
    await expect(lastCapture).toHaveAttribute('aria-disabled', 'true')
    await expect(lastCapture).toHaveAttribute('data-tip', /Nothing sent from this browser tab yet$/)
    await lastCapture.focus()
    await expect(windowWithTestProject.getByRole('tooltip')).toContainText('Nothing sent from this browser tab yet')
    // aria-disabled, not disabled: the press lands (force skips Playwright's enabled check) and opens nothing.
    await lastCapture.click({ force: true })
    await expect(ui.editorTabs).toHaveCount(1)
    await expect(pick.still).toHaveCount(0, { timeout: WAIT_MS })

    await pick.pickButton.click()
    await pick.confirm('#save-label', 'span#save-label ')
    await pick.chooseAction('Ask')
    await expect(pick.dialog).toBeVisible()
    await expect(pick.actions).toHaveCount(0)
    // The shared modal prompt dialog (#530 slice 6): aria-modal, the action as its title, the element in its context box.
    await expect(windowWithTestProject.getByRole('dialog', { name: 'Ask' })).toHaveAttribute('aria-modal', 'true')
    await expect(pick.dialogContext).toContainText('span#save-label')
    const field = pick.dialog.getByRole('textbox', { name: 'Your question' })
    await expect(field).toBeFocused()
    await pick.dialog.getByRole('button', { name: 'Send' }).click()
    await expect(pick.dialog.locator('.erf-field__error')).toHaveText('Type an instruction first.')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await shot(windowWithTestProject, 'select-dialog-empty')
    await pick.dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(pick.dialog).toHaveCount(0)

    // The app's terminal (or none) runs no agent: main's guard refuses, and the "Prompt not sent" toast says so in
    // slice 4's words (T1 a bare shell, T2 no terminal); no dialog opens and the menu stays (#530 slice 6).
    await pick.confirm('#save-label', 'span#save-label ')
    await pick.chooseAction('Explain')
    await expect(windowWithTestProject.getByTestId(`${TEST_IDS.TOAST}-error`).filter({ hasText: 'Prompt not sent' })).toContainText(
      /Terminal shows a shell with nothing running|No terminal is open/,
      { timeout: WAIT_MS }
    )
    await expect(pick.dialog).toHaveCount(0)
    await shot(windowWithTestProject, 'select-guard')
    await pick.pressInMenu('Escape')
    await expect(pick.actions).toHaveCount(0, { timeout: WAIT_MS })
  })

  test('the Page width and Clear data dropdowns (over the page\'s still image, or the live page in the menu layer) and the address suggestions (over the still image) open, and the still image goes when they close', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const pick = new BrowserPickUi(panel, appWithTestProject)
    await loadPage(panel, browserServers.sites.static.url('/elements.html'))

    for (const [button, name] of [
      [pick.widthButton, 'Page width'],
      [panel.rowButton('Clear data'), 'Clear data']
    ] as const) {
      await button.click()
      // Drawn in the menu layer where it crosses the live page, else in the window (#530 D14).
      const menu = await panel.openMenu(name)
      pick.follow(menu)
      // Under the dropdown: the page's still image, or – in the menu layer (#530 D14) – the live page itself.
      await pick.expectPageAreaUnderMenu()
      await expect(menu).toHaveCSS('opacity', '1')
      await shot(windowWithTestProject, `${await menu.getAttribute('aria-label')}-over-still`.replace(/\s+/g, '-').toLowerCase())
      await pick.pressInMenu('Escape')
      await expect(menu).toHaveCount(0)
      await expect(pick.still).toHaveCount(0, { timeout: WAIT_MS })
    }

    await panel.addressBar.click()
    await panel.addressBar.fill('how to pick an element')
    const list = panel.suggestions
    await expect(list).toBeVisible({ timeout: WAIT_MS })
    await expect(list.getByRole('option', { name: 'Search DuckDuckGo for "how to pick an element"' })).toBeVisible()
    await expect(panel.addressBar).toHaveAttribute('aria-expanded', 'true')
    // The list is drawn above a `<webview>` page itself: no picture is taken there (engine plan A7).
    if (!(await panel.pageInDom())) await expect(pick.still).toBeVisible()
    await shot(windowWithTestProject, 'suggestions-over-still')
    await panel.addressBar.press('Escape')
    await expect(list).toHaveCount(0)
    await expect(pick.still).toHaveCount(0, { timeout: WAIT_MS })
  })

  test('the address suggestions and their still image stay up across keystrokes (UAT: the list blinked while typing)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const pick = new BrowserPickUi(panel, appWithTestProject)
    await loadPage(panel, browserServers.sites.static.url('/elements.html'))

    await panel.addressBar.click()
    await panel.addressBar.fill('how')
    const list = panel.suggestions
    await expect(list).toBeVisible({ timeout: WAIT_MS })
    // The list is drawn above a `<webview>` page itself: no picture is taken there (engine plan A7).
    const overStill = !(await panel.pageInDom())
    if (overStill) await expect(pick.still).toBeVisible()
    else await expect(pick.still).toHaveCount(0)

    // Record every DOM change that leaves the window without the list or the picture under it.
    await windowWithTestProject.evaluate((stillId) => {
      const gaps: string[] = []
      const check = (): void => {
        if (document.querySelector('[role="listbox"][aria-label="Suggestions"]') === null) gaps.push('list')
        if (stillId !== null && document.querySelector(`[data-testid="${stillId}"]`) === null) gaps.push('still')
      }
      const observer = new MutationObserver(check)
      observer.observe(document.body, { childList: true, subtree: true })
      Object.assign(window, { __suggestGaps: gaps, __suggestObserver: observer })
    }, overStill ? BROWSER_TEST_IDS.STILL : null)

    await panel.addressBar.pressSequentially(' to pick an element', { delay: 40 })
    await expect(list.getByRole('option', { name: 'Search DuckDuckGo for "how to pick an element"' })).toBeVisible({ timeout: WAIT_MS })
    const gaps = await windowWithTestProject.evaluate(() => {
      const w = window as unknown as { __suggestGaps: string[]; __suggestObserver: MutationObserver }
      w.__suggestObserver.disconnect()
      return w.__suggestGaps
    })
    expect(gaps).toEqual([])
    await expect(panel.addressBar).toHaveAttribute('aria-expanded', 'true')

    await panel.addressBar.press('Escape')
    await expect(list).toHaveCount(0)
    await expect(pick.still).toHaveCount(0, { timeout: WAIT_MS })
  })
})
