// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Built-in browser Select mode by keyboard alone (#507 "Keys"; plan D29, D30;
 * QG-4a F3, F4; ac-map 507-3): with the mouse parked on Erfana's toolbar, so
 * the page never sees a pointer, the keys still reach every element.
 *
 * - Down with nothing outlined outlines the page's focused element; the next
 *   Up walks from it to its parent. The tab's polite region says each element
 *   the keys move to (D30) – a pointer hover is never said.
 * - With nothing focused in the page, Down outlines the first element in view
 *   (D29: 16 DIP in from the top-left, the centre when that is the body).
 * - Enter opens the Select menu for the outlined element (one confirm route,
 *   D11); with nothing outlined, Enter outlines the start target first and
 *   then opens the menu (`seedThenConfirm`).
 *
 * Input goes to the page through main's input hooks; the mouse stays over
 * Erfana's DOM. Condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { selectModeTab } from './pages/select-mode.page'

/** Load the elements page without a pointer, park the mouse on the toolbar, and turn Select mode on from the page. */
async function keyboardOnly(flow: PickFlow, url: string, focus: string | null): Promise<void> {
  await flow.load(url, { pointer: false })
  await flow.eval("window.__e2eMoves = 0; addEventListener('pointermove', () => { window.__e2eMoves += 1 }, true); 0")
  // The mouse rests on Erfana's toolbar: the page never gets a pointer move.
  await flow.pickButton.hover()
  await flow.eval(focus === null ? 'document.activeElement && document.activeElement.blur(); 0' : `document.querySelector(${JSON.stringify(focus)}).focus(); 0`)
  await flow.pickKey()
  await flow.waitForActive(true)
  expect(await flow.highlightLabel(), 'nothing is outlined before a key').toBeNull()
}

test.describe('built-in browser Select mode by keyboard alone (D29, D30)', () => {
  test.use({ needsOsFocus: true })

  test('Down outlines the focused element, Up walks to its parent, each is said, and Enter opens the menu for it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await keyboardOnly(flow, browserServers.sites.static.url('/elements.html'), '#save-button')

    // A label names the id or the classes, never both (025-FR-026): `button#save-button`, not its classes too.
    await flow.key('Down')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button /)
    await expect(tab.announcer()).toContainText('button#save-button', { timeout: PICK_WAIT_MS })

    await flow.key('Up')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^div#outer /)
    await expect(tab.announcer()).toContainText('div#outer', { timeout: PICK_WAIT_MS })

    await flow.key('Down')
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button/)
    // Back at the start: a further Down says so instead of moving.
    await flow.key('Down')
    await expect(tab.announcer()).toHaveText(/Back at the element you started from/, { timeout: PICK_WAIT_MS })

    await flow.key('Enter')
    await expect(tab.menu()).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.chip).toHaveText(/^button#save-button, /)
    // The page never saw a pointer: the mouse is still on the toolbar. Read once Esc has closed the menu and the
    // page runs again – frozen under the menu (ADR 0008, amended 2026-12-13) it answers no script.
    await windowWithTestProject.keyboard.press('Escape')
    await expect(tab.menu()).toHaveCount(0, { timeout: PICK_WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.eval<number>('window.__e2eMoves')).toBe(0)
  })

  test('with nothing focused in the page, Down outlines the first element in view and the live region says it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await keyboardOnly(flow, browserServers.sites.static.url('/elements.html'), null)

    await flow.key('Down')
    let label = ''
    await expect
      .poll(async () => (label = (await flow.highlightLabel()) ?? ''), { timeout: PICK_WAIT_MS, message: 'a start target is outlined' })
      .not.toBe('')
    // A real element of the page, never the document or the body itself.
    expect(label).not.toMatch(/^(html|body)\b/)
    const name = label.replace(/ \d+ × \d+$/, '')
    await expect(tab.announcer()).toContainText(name, { timeout: PICK_WAIT_MS })
  })

  test('Enter with nothing outlined outlines the start target, then opens the Select menu for it (seedThenConfirm)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tab = selectModeTab.browser(flow)
    await keyboardOnly(flow, browserServers.sites.static.url('/elements.html'), '#save-button')

    await flow.key('Enter')
    await expect(tab.menu()).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.chip).toHaveText(/^button#save-button, /)
    // Arrows inside the open menu move between its items and never refine the held capture (D34).
    await windowWithTestProject.keyboard.press('ArrowDown')
    await expect(flow.chip).toHaveText(/^button#save-button, /)
    await windowWithTestProject.keyboard.press('Escape')
    await expect(tab.menu()).toHaveCount(0, { timeout: PICK_WAIT_MS })
    // The same element stays outlined, so the next Enter reopens its menu (QG-4b M5).
    await expect.poll(() => flow.highlightLabel(), { timeout: PICK_WAIT_MS }).toMatch(/^button#save-button/)
  })
})
