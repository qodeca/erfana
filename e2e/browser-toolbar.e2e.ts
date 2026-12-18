// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser toolbar (#508; Toolbar card, proposed; plan D14, D15,
 * D28; design UX-02, UX-03): the navigation row and the second row are one
 * `role="toolbar"` – icons only (the zoom percent is the one word), one Tab
 * stop, ← / → between controls. #530 slice 10: row 2 holds every page action
 * with one gap between every pair, the zoom trio pinned at its end and a "…"
 * menu only when it is too narrow; the app tooltip opens above row 2, never
 * over the live page. The prompt dialog is the shared modal one (#530 slice
 * 6), so the toolbar is behind it: Tab stays in the dialog and F6 reaches
 * nothing.
 *
 * Condition-based waits only.
 */
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi } from './pages/browser-send.page'
import { BROWSER_TEST_IDS } from '../src/renderer/src/components/Panels/BrowserPanel/browserTestIds'

const WAIT_MS = 15_000
/** Sub-pixel slack for a measured gap (A19: equal gaps within half a pixel). */
const GAP_SLACK_PX = 0.5
/** The narrow tab of the design's #browser-narrow frame. */
const NARROW_PX = 400
/** A tab wide enough for row 2 to hold every action. */
const WIDE_PX = 900

interface Gap {
  readonly between: string
  readonly px: number
}

/**
 * Every gap on the second row, left to right, between neighbouring visible controls – and, where a separator sits
 * between two, the gap on each side of it (the row gap plus the separator's own --space-2 margin, the design's
 * .sm-sep). The flexible gap before the pinned zoom trio is left out.
 */
function rowGaps(row: Locator): Promise<Gap[]> {
  return row.evaluate((root) => {
    const visible = (el: Element): boolean => el.getClientRects().length > 0
    const controls = [...root.querySelectorAll<HTMLElement>('button')].filter(visible)
    const separators = [...root.querySelectorAll<HTMLElement>('.erf-toolbar-overflow__separator')].filter(visible).map((el) => el.getBoundingClientRect())
    const name = (el: HTMLElement): string => el.getAttribute('aria-label') ?? ''
    const gaps: Array<{ between: string; px: number }> = []
    for (let i = 1; i < controls.length; i++) {
      const a = controls[i - 1].getBoundingClientRect()
      const b = controls[i].getBoundingClientRect()
      const between = `${name(controls[i - 1])} | ${name(controls[i])}`
      if (controls[i].closest('[data-overflow-kind="pinned"]') !== null && controls[i - 1].closest('[data-overflow-kind="pinned"]') === null) continue
      const sep = separators.find((r) => r.left >= a.right - 0.5 && r.right <= b.left + 0.5)
      if (sep === undefined) gaps.push({ between, px: b.left - a.right })
      else gaps.push({ between: `${between} (before the separator)`, px: sep.left - a.right }, { between: `${between} (after the separator)`, px: b.left - sep.right })
    }
    return gaps
  })
}

const space2 = (row: Locator): Promise<number> =>
  row.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-2')))

function overlaps(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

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

    // Icons only: every button's text is empty but the zoom percent's, and its name and tooltip carry its words.
    const buttons = toolbar.getByRole('button')
    for (let i = 0; i < (await buttons.count()); i++) {
      const button = buttons.nth(i)
      if (!(await button.isVisible())) continue
      const name = (await button.getAttribute('aria-label')) ?? ''
      if (/% zoom, reset to 100%$/.test(name)) await expect(button, name).toHaveText(/^\d+%$/)
      else await expect(button, name).toHaveText('')
      expect(await button.getAttribute('data-tip'), name).toBeTruthy()
      await expect(button, name).not.toHaveAttribute('title')
    }
    expect(await toolbar.evaluate((el) => [...el.querySelectorAll<HTMLElement>('button, input')].filter((c) => c.tabIndex === 0).length)).toBe(1)

    // Shift+F6 from the page lands on the toolbar's one stop (#530): with no history the first control, Back –
    // aria-disabled, so it keeps focus (QG-9 D-d). End goes to the last control (Zoom in, pinned at row 2's end),
    // and ← / → wrap.
    const page = await panel.page()
    await page.clickSelector('#text')
    await page.key('F6', ['shift'])
    const first = panel.tool('Back')
    await expect(first).toBeFocused()
    await expect(first).toHaveAttribute('aria-disabled', 'true')
    await windowWithTestProject.keyboard.press('ArrowLeft')
    await expect(pick.lastControl).toBeFocused()
    await windowWithTestProject.keyboard.press('ArrowRight')
    await expect(first).toBeFocused()
    await windowWithTestProject.keyboard.press('End')
    await expect(pick.lastControl).toBeFocused()
    await windowWithTestProject.keyboard.press('Home')
    await expect(first).toBeFocused()
    await windowWithTestProject.keyboard.press('End')
    await windowWithTestProject.keyboard.press('ArrowLeft')
    await expect(panel.zoomPercent).toBeFocused()
    // The arrows moved the one stop: Tab now leaves the toolbar in one press.
    await expect(panel.zoomPercent).toHaveAttribute('tabindex', '0')
    await windowWithTestProject.keyboard.press('Tab')
    await expect(toolbar.locator(':focus')).toHaveCount(0)
  })

  test('#530 A19: row 2 keeps one --space-2 gap between every pair – Find to Page width, inside the zoom trio – and a separator centred in an equal gap on each side', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const { panel } = send
    await send.load(browserServers.sites.static.url('/events.html'))
    // Wide enough for every action, so every pair is measured on the row.
    await send.ui.setPanelWidth(panel, WIDE_PX)
    await expect(panel.overflowButton).toHaveCount(0)
    const gap = await space2(panel.rowTwo)
    expect(gap).toBeGreaterThan(0)
    const gaps = await rowGaps(panel.rowTwo)
    await test.info().attach('row-two-gaps', { body: JSON.stringify(gaps, null, 2), contentType: 'application/json' })
    // Every pair is measured: Find | Page width and the zoom trio among them, three separators with two gaps each.
    expect(gaps.map((g) => g.between)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Find in page \| Page width: /),
        'Zoom out | 100% zoom, reset to 100%',
        '100% zoom, reset to 100% | Zoom in'
      ])
    )
    expect(gaps.filter((g) => g.between.endsWith('(before the separator)'))).toHaveLength(3)
    // Between two controls: one --space-2. Either side of a separator: the row gap and the separator's --space-2
    // margin, the same on both sides, so the line sits in the middle.
    for (const { between, px } of gaps) {
      const want = between.endsWith('separator)') ? gap * 2 : gap
      expect(Math.abs(px - want), `${between}: ${px}px, want ${want}px`).toBeLessThanOrEqual(GAP_SLACK_PX)
    }
  })

  test('#530: the app tooltip opens above row 2 on keyboard focus – for both rows – and never over the live page', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const { panel } = send
    await send.load(browserServers.sites.static.url('/events.html'))
    await panel.dismissHostRows()
    const page = await panel.page()
    await page.clickSelector('#text')
    await page.key('F6', ['shift'])
    // With no history the stop is Back, aria-disabled (QG-9 D-d); Reload is two to its right.
    await expect(panel.tool('Back')).toBeFocused()
    await windowWithTestProject.keyboard.press('ArrowRight')
    await windowWithTestProject.keyboard.press('ArrowRight')
    await expect(panel.tool('Reload')).toBeFocused()
    const tooltip = windowWithTestProject.getByRole('tooltip')
    for (const name of ['Reload', 'DevTools', 'Zoom in']) {
      // Walked to by the arrow keys back from the toolbar's end, so each tooltip is a keyboard-focus one.
      if (name !== 'Reload') await windowWithTestProject.keyboard.press('End')
      for (let presses = 0; presses < 12 && !(await panel.tool(name).evaluate((el) => el === document.activeElement)); presses++) {
        await windowWithTestProject.keyboard.press('ArrowLeft')
      }
      await expect(panel.tool(name)).toBeFocused()
      await expect(tooltip).toBeVisible({ timeout: WAIT_MS })
      await expect(tooltip).toContainText(name)
      const [tip, row, area] = await Promise.all([tooltip.boundingBox(), panel.rowTwo.boundingBox(), panel.placeholder.boundingBox()])
      if (tip === null || row === null || area === null) throw new Error('the tooltip, row 2 or the page area has no box')
      const where = JSON.stringify({ name, tip, row, area })
      expect(tip.y + tip.height, where).toBeLessThanOrEqual(row.y + GAP_SLACK_PX)
      expect(overlaps(tip, area), where).toBe(false)
    }
  })

  test('#530 at 400 px the row shows "…" after its last action, the zoom trio stays whole at the end, and every action is still reachable', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const { panel } = send
    await send.load(browserServers.sites.static.url('/events.html'))
    await send.ui.setPanelWidth(panel, NARROW_PX)
    await expect(panel.overflowButton).toBeVisible({ timeout: WAIT_MS })
    const row = await panel.rowTwo.boundingBox()
    if (row === null) throw new Error('row 2 has no box')
    // The zoom trio is whole on the row, after "…".
    const more = await panel.overflowButton.boundingBox()
    for (const name of ['Zoom out', 'Zoom in']) {
      const box = await panel.rowButton(name).boundingBox()
      if (box === null || more === null) throw new Error(`${name} or "…" has no box`)
      expect(box.x, name).toBeGreaterThan(more.x + more.width)
      expect(box.x + box.width, name).toBeLessThanOrEqual(row.x + row.width + GAP_SLACK_PX)
    }
    await expect(panel.zoomPercent).toBeVisible()
    // Every action not on the row is in "…".
    await panel.overflowButton.click()
    const menu = panel.menu('Page tools')
    await expect(menu).toBeVisible({ timeout: WAIT_MS })
    for (const name of ['Select mode', 'Find in page', 'Open last capture', 'DevTools', 'Open in system browser', 'Clear browsing data', "Forget this project's browser data"]) {
      const onRow = name.startsWith('Clear') || name.startsWith('Forget') ? panel.rowButton('Clear data') : panel.rowButton(name)
      if (await onRow.isVisible()) continue
      await expect(menu.getByRole('menuitem', { name, exact: true }), name).toHaveCount(1)
    }
    await windowWithTestProject.keyboard.press('Escape')
    await expect(menu).toHaveCount(0, { timeout: WAIT_MS })
  })

  test('#530 slice 6: the prompt dialog is modal – Tab stays inside it, F6 reaches nothing behind it, Esc closes it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const { panel, pick } = send
    await send.load(browserServers.sites.static.url('/elements.html'))
    await panel.dismissHostRows()

    await pick.pickButton.click()
    await pick.confirm('#save-label', 'span#save-label ')
    await pick.chooseAction('Ask')
    await expect(pick.dialog).toBeVisible({ timeout: WAIT_MS })
    const field = pick.dialog.getByRole('textbox')
    await expect(field).toBeFocused()
    // #530 QG M7: a dialog shows no Select label.
    await expect(pick.label).toHaveCount(0)

    // Tab past the dialog's last control wraps to its first: the toolbar is behind the modal.
    const last = pick.dialog.getByRole('button').last()
    await last.focus()
    await windowWithTestProject.keyboard.press('Tab')
    await expect(pick.dialog.locator(':focus')).toHaveCount(1)
    const toolbar = panel.root.getByTestId(BROWSER_TEST_IDS.TOOLBAR)
    await expect(toolbar.locator(':focus')).toHaveCount(0)

    // F6 moves nothing behind the dialog.
    await field.focus()
    await windowWithTestProject.keyboard.press('F6')
    await expect(field).toBeFocused()
    await expect(panel.addressBar).not.toBeFocused()

    // Esc closes it.
    await windowWithTestProject.keyboard.press('Escape')
    await expect(pick.dialog).toBeHidden({ timeout: WAIT_MS })
  })
})
