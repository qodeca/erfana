// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser toolbar (#508; Toolbar card, proposed; plan D14, D15,
 * D28; design UX-02, UX-03): the navigation row and the pick row are one
 * `role="toolbar"` – icons only, one Tab stop, ← / → between controls – and
 * the prompt dialog's keyboard path out: Tab past its last control goes to
 * the toolbar, F6 cycles toolbar → dialog → status bar, and Esc in the
 * toolbar returns to the dialog.
 *
 * Condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi } from './pages/browser-send.page'
import { MOD } from './pages/browser-pick-flow.page'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'

const WAIT_MS = 15_000

test.describe('built-in browser toolbar (#508)', () => {
  test.use({ needsOsFocus: true })

  test('one toolbar of icons: no visible words but the address, one Tab stop, ← and → wrap, Home and End', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const { panel, pick } = send
    await send.load(browserServers.sites.static.url('/events.html'))
    await panel.dismissHostRows()
    const toolbar = panel.root.getByTestId(BROWSER_TEST_IDS.TOOLBAR)
    await expect(toolbar).toHaveAttribute('role', 'toolbar')
    await expect(toolbar).toHaveAccessibleName('Browser toolbar')

    // Icons only: every button's text is empty, and its name and tooltip carry its words.
    const buttons = toolbar.getByRole('button')
    for (let i = 0; i < (await buttons.count()); i++) {
      const button = buttons.nth(i)
      if (!(await button.isVisible())) continue
      await expect(button).toHaveText('')
      expect(await button.getAttribute('data-tip')).toBeTruthy()
    }
    expect(await toolbar.evaluate((el) => [...el.querySelectorAll<HTMLElement>('button, input')].filter((c) => c.tabIndex === 0).length)).toBe(1)

    // ← from the first reachable control wraps to the last (the width preset); → wraps back.
    const page = await panel.page()
    await page.clickSelector('#text')
    await page.key('F6', ['shift'])
    await expect(pick.lastControl).toBeFocused()
    await windowWithTestProject.keyboard.press('ArrowRight')
    const first = panel.tool('Reload')
    await expect(first).toBeFocused()
    await windowWithTestProject.keyboard.press('ArrowLeft')
    await expect(pick.lastControl).toBeFocused()
    await windowWithTestProject.keyboard.press('Home')
    await expect(first).toBeFocused()
    await windowWithTestProject.keyboard.press('End')
    await expect(pick.lastControl).toBeFocused()
    await windowWithTestProject.keyboard.press('ArrowLeft')
    await expect(pick.pickButton).toBeFocused()
    // The arrows moved the one stop: Tab now leaves the toolbar in one press.
    await expect(pick.pickButton).toHaveAttribute('tabindex', '0')
    await windowWithTestProject.keyboard.press('Tab')
    await expect(toolbar.locator(':focus')).toHaveCount(0)
  })

  test('UX-02: Tab out of the prompt dialog goes to the toolbar, F6 cycles toolbar → dialog → status bar, Esc in the toolbar returns to the dialog', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const { panel, pick } = send
    await send.load(browserServers.sites.static.url('/elements.html'))
    await panel.dismissHostRows()
    const page = await panel.page()
    // A status-bar button to cycle to: zoom.
    await page.clickSelector('h1')
    await page.key('=', [MOD])
    await panel.waitForState({ zoomPercent: 110 })
    const zoom = pick.status.getByRole('button', { name: '110% zoom, reset to 100%' })
    await expect(zoom).toBeVisible()

    await pick.pickButton.click()
    await pick.confirm('#save-label', 'span#save-label ')
    await pick.action('Ask').click()
    await expect(pick.dialog).toBeVisible({ timeout: WAIT_MS })
    const field = pick.dialog.getByRole('textbox')
    await expect(field).toBeFocused()
    await expect(pick.statusItem('select')).toHaveText('Esc or Cancel closes the dialog')

    // Tab past the dialog's last control: the toolbar; the dialog stays open and is not inert.
    const last = pick.dialog.getByRole('button').last()
    await last.focus()
    await windowWithTestProject.keyboard.press('Tab')
    const toolbar = panel.root.getByTestId(BROWSER_TEST_IDS.TOOLBAR)
    await expect(toolbar.locator(':focus')).toHaveCount(1)
    await expect(pick.dialog).toBeVisible()
    await expect(pick.statusItem('select')).toHaveText('Esc returns to the dialog')

    // Esc in the toolbar: back to the dialog.
    await windowWithTestProject.keyboard.press('Escape')
    await expect(pick.dialog.locator(':focus')).toHaveCount(1)

    // F6 cycles: dialog → status bar → toolbar → dialog.
    await windowWithTestProject.keyboard.press('F6')
    await expect(zoom).toBeFocused()
    await windowWithTestProject.keyboard.press('F6')
    await expect(panel.addressBar).toBeFocused()
    await windowWithTestProject.keyboard.press('F6')
    await expect(pick.dialog.locator(':focus')).toHaveCount(1)
    await expect(pick.dialog).toBeVisible()
  })
})
