// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Pick and prompt with the pointer alone (spec 025, 025-AC-083, 025-NFR-011),
 * end to end.
 *
 * Every test arms {@link NoKeyTrap} once its setup is done (starting the stub
 * agent types `cat` into the terminal): from then on a Playwright keyboard
 * call or a keyboard `sendInputEvent` to the page fails the test at once, and
 * each test ends by checking that no key reached the page. The walk uses
 * `locator.click`, pointer moves and clicks to the page through main-side
 * `sendInputEvent` (S-27), Playwright's mouse on Erfana's own window, and
 * `fill` for the instruction. Main's test clock passes the click windows
 * (025-FR-047, 025-FR-049) – a hook, not a key. Condition-based waits only.
 *
 * The manual pointer-only pass per platform that 025-AC-083 also asks for is
 * outside this lane.
 */
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { AgentTerminal, captureFiles, contextFiles, NoKeyTrap, PickFlow, PICK_WAIT_MS as WAIT_MS } from './pages/browser-pick-flow.page'
import { TabBarPage } from './pages/tab-bar.page'
import type { Box } from './pages/browser-pick.page'
import { ECHO_AGENT } from './fixtures/browser/echoAgent'

/** The first item row's Save label: span.save-label › button.save-button › div.item-actions › li.item-row. */
const REACT_ITEM = '.save-label'
const REACT_ITEM_LABEL = 'span.save-label '

/** How often one prompt's text shows in the terminal: once with `cat` (echo off), twice with Windows' `node` (see ECHO_AGENT). */
const PER_PROMPT = ECHO_AGENT.copiesPerLine

/** A unique instruction per test run, so the terminal count reads this send alone. */
const instruction = (what: string): string => `Make the ${what} blue ${Date.now().toString(36)}`

/** Press on `control`, slide the pointer off it onto `off`, and release there: a press given up (025-NFR-011). */
async function pressAndSlideOff(control: Locator, off: Locator): Promise<void> {
  const box = (await control.boundingBox())!
  const away = (await off.boundingBox())!
  // The mouse of the page the menu is drawn in: the window, or the menu layer's page (#530 D14).
  const window = control.page()
  await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await window.mouse.down()
  await window.mouse.move(away.x + 2, away.y + 2, { steps: 4 })
  await window.mouse.up()
}

/** At least 24 × 24 CSS px (025-NFR-011). */
async function expectTarget24(control: Locator, name: string): Promise<void> {
  await expect(control, name).toBeVisible()
  const box = (await control.boundingBox())!
  expect(box.width, `${name} width`).toBeGreaterThanOrEqual(24)
  expect(box.height, `${name} height`).toBeGreaterThanOrEqual(24)
}

/**
 * A point in the page area outside the menu, on `target`, in the page's CSS px (for `PickFlow.clickPageWhileHeld`):
 * a box read from the page before the confirm, because the page is frozen under the menu and answers no script
 * (ADR 0008, amended 2026-12-13). The page area – the still image, or the frozen page itself in the menu layer
 * (#530 D14) – shows the page as it was at the confirm, so that box is where it is drawn.
 */
async function pageOutsideMenu(flow: PickFlow, selector: string, target: Box): Promise<{ x: number; y: number }> {
  const area = (await flow.panel.placeholder.boundingBox())!
  const point = { x: target.x + 6, y: target.y + target.height / 2 }
  const at = { x: area.x + point.x, y: area.y + point.y }
  // The menu's box in the window's CSS px, also where the menu layer draws it (#530 D14).
  const menu = (await flow.ui.menuBoxInWindow())!
  const inside = at.x >= menu.x && at.x <= menu.x + menu.width && at.y >= menu.y && at.y <= menu.y + menu.height
  expect(inside, `${selector} lies outside the menu`).toBe(false)
  return point
}

// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('025-AC-083 pick and prompt with the pointer alone', () => {
  test('the whole walk – Select mode, hover, click, Change, the instruction, Send – sends one prompt, shows nothing after it, and Open last capture opens it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)
    await trap.expectArmed()

    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    await expect(flow.actions).toHaveAccessibleName(/^span\.save-label, /)

    await flow.chooseAction('Change')
    await expect(flow.dialog).toBeVisible()
    const text = instruction('row')
    await flow.dialogField.fill(text)
    const before = await contextFiles(testProject.path)
    await flow.dialogSend.click()
    const capture = await agent.waitForSend(testProject.path, before)
    expect(capture.text).toContain('span.save-label')
    // Nothing visible after the send (plan D24): no notice, no buttons; Select mode stays on.
    await flow.expectNoStatusText('Sent')
    await expect(flow.dialog).toHaveCount(0)
    expect((await flow.state()).active).toBe(true)

    // One submission shows PER_PROMPT times: `cat`'s copy (the tty's echo is off); on Windows also the console's echo.
    await expect.poll(() => agent.count(text), { timeout: WAIT_MS }).toBe(PER_PROMPT)
    // Open last capture on the second row (M16, #530): the context file opens in an editor tab.
    await flow.panel.runAction('Open last capture')
    await new TabBarPage(windowWithTestProject).waitForTab(capture.name)
    expect(await contextFiles(testProject.path)).toHaveLength(before.length + 1)
    expect(await agent.count(text)).toBe(PER_PROMPT)
    await trap.expectNoKeys()
  })

  test('the same walk with Explain sends with no dialog', async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)

    await flow.pickButton.click()
    // The element under the pointer: with Parent, Child and the path names gone (#509, plan D34) the pointer alone
    // selects what it clicks, here the row's Save label, as in the walk above.
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    await expect(flow.actions).toHaveAccessibleName(/^span\.save-label, /)
    const before = await contextFiles(testProject.path)
    await flow.chooseAction('Explain')
    expect((await agent.waitForSend(testProject.path, before)).text).toContain('span.save-label')
    await expect(flow.dialog).toHaveCount(0)
    await expect(flow.actions).toHaveCount(0)
    await trap.expectNoKeys()
  })

  test('Pick this element from a right-click opens the menu at once on that element, and the send completes', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)

    const item = await flow.rect(REACT_ITEM)
    const at = await flow.aim(item)
    const pageMenu = flow.panel.menu('Page actions')
    await expect(async () => {
      // The first click into a page that does not hold focus may only focus it: right-click until the menu opens.
      if ((await pageMenu.count()) === 0) await flow.click(at.x, at.y, 'right')
      await expect(pageMenu).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: WAIT_MS })
    const pickThis = pageMenu.getByRole('menuitem', { name: 'Select this element' })
    await expectTarget24(pickThis, 'Select this element')
    // Pressed, then given up by sliding onto another part of the menu before release: nothing is picked.
    // A real press: past the menu layer's pointer guard, which would drop it unseen.
    await flow.panel.waitOutMenuGuard(pickThis)
    await pressAndSlideOff(pickThis, pageMenu.getByRole('menuitem').first())
    await expect(pageMenu).toBeVisible()
    expect((await flow.state()).active).toBe(false)
    await expect(flow.actions).toHaveCount(0)
    await flow.panel.chooseMenuItem(pickThis)
    // At once: no further click.
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^span\.save-label, /)
    const before = await contextFiles(testProject.path)
    await flow.chooseAction('Explain')
    expect((await agent.waitForSend(testProject.path, before)).text).toContain('span.save-label')
    await trap.expectNoKeys()
  })

  test('Select this element keeps the element selected after its menu closes (owner decision 2026-12-25)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.react18.url('/'))
    const item = await flow.rect(REACT_ITEM)
    const at = await flow.aim(item)
    const pageMenu = flow.panel.menu('Page actions')
    await expect(async () => {
      // The first click into a page that does not hold focus may only focus it: right-click until the menu opens.
      if ((await pageMenu.count()) === 0) await flow.click(at.x, at.y, 'right')
      await expect(pageMenu).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: WAIT_MS })
    const pickThis = pageMenu.getByRole('menuitem', { name: 'Select this element' })
    await flow.panel.waitOutMenuGuard(pickThis)
    await flow.panel.chooseMenuItem(pickThis)
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0)
    await flow.ui.waitForBubble(item)
    expect((await flow.state()).active).toBe(true)
  })

  test('in Select mode a right press on an element that is not selected does nothing: no Select menu, no selection, and the page receives no press or context menu (owner decisions 2026-12-16)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    // Every press and context menu the page receives is logged (test-owned listeners).
    await flow.eval(
      `window.__fixture.clear(); for (const t of ['mousedown', 'mouseup', 'contextmenu', 'click']) document.addEventListener(t, (e) => window.__fixture.record('page-' + t, e.target.tagName), true); 0`
    )
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)
    await flow.pickButton.click()
    await flow.waitForActive(true)
    const box = await flow.hover('h1', 'h1 ')
    const at = await flow.aim(box)
    await flow.passClickWindows()
    await flow.click(at.x, at.y, 'right')
    // Then a left click on the same element: it selects, and its bubble opens the menu – the one menu of this test.
    // Input is handled in order, so by the time it shows the right press has long been decided.
    await flow.pickByClick('h1', 'h1 ')
    await expect(flow.actions).toHaveAccessibleName(/^h1, /)
    await flow.waitForFrozen(true)
    // No page menu of its own opened, now or for the right press.
    await expect(flow.panel.menu('Page actions')).toHaveCount(0)
    await flow.ui.clickInWindow(flow.panel.addressBar)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect((await flow.state()).active, 'Select mode stays on').toBe(true)
    // Read once the page runs again: neither press reached it.
    expect((await flow.pageLog()).filter((e) => e.type.startsWith('page-'))).toEqual([])
    await trap.expectNoKeys()
  })

  test('in Select mode a left press with Ctrl held selects like a left click: the bubble opens the menu on that element and the page receives no press or context menu', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    await flow.eval(
      `window.__fixture.clear(); for (const t of ['mousedown', 'mouseup', 'contextmenu', 'click']) document.addEventListener(t, (e) => window.__fixture.record('page-' + t, e.target.tagName), true); 0`
    )
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)
    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.pickByClick('h1', 'h1 ', { modifiers: ['control'] })
    await expect(flow.actions).toHaveAccessibleName(/^h1, /)
    await flow.waitForFrozen(true)
    await expect(flow.panel.menu('Page actions')).toHaveCount(0)
    await flow.ui.clickInWindow(flow.panel.addressBar)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect((await flow.state()).active, 'Select mode stays on').toBe(true)
    expect((await flow.pageLog()).filter((e) => e.type.startsWith('page-'))).toEqual([])
    await trap.expectNoKeys()
  })

  test('a hover-only menu item: click Select mode, hover the menu open, click the item – the menu stays open and the item is picked', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)

    await flow.pickButton.click()
    await flow.waitForActive(true)
    const trigger = await flow.rect('#menu-trigger')
    await flow.move(trigger.x + trigger.width / 2, trigger.y + trigger.height / 2)
    await (await flow.panel.page()).waitFor(`window.__fixture.menuOpen()`, 'the hover menu opened')
    // Read while the page runs: the click that closes the menu below lands on it.
    const heading = await flow.rect('h1')
    await flow.pickByClick('#item-reports', 'a#item-reports ')
    await expect(flow.actions).toHaveAccessibleName(/^a#item-reports, /)
    // The page is frozen under the menu (ADR 0008, amended 2026-12-13) and answers no script: read it once a click
    // outside the menu – on the still image over the page, never delivered to it (025-FR-049) – closed the menu and
    // the page runs again.
    await flow.waitForFrozen(true)
    // On the still image, or – in the menu layer (#530 D14) – on the page itself.
    await flow.clickPageWhileHeld(heading.x + 8, heading.y + heading.height / 2)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    // Over the still image the pointer never reached the page, so its hover menu is still open. In the menu layer the
    // pointer is over the live page – on the heading – so once the page runs it sees the pointer there, as a user's
    // page would, and may close it; the page still answers.
    const hoverMenuOpen = await flow.eval<boolean>('window.__fixture.menuOpen()')
    if (flow.ui.menuInLayer) expect(typeof hoverMenuOpen, 'the page answers').toBe('boolean')
    else expect(hoverMenuOpen, 'the hover menu stayed open').toBe(true)
    expect((await flow.pageLog()).filter((e) => e.type === 'item-click')).toEqual([])
    await trap.expectNoKeys()
  })

  test('toward a shell, the Ask dialog warns before the send in its context box; Send answers under the field, and the dialog stays with the pick', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.open()
    await agent.terminal.close()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)

    await flow.pickButton.click()
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    await flow.chooseAction('Ask')
    await expect(flow.dialogContext).toContainText('not an agent')
    const capture = (await flow.state()).capture
    const typed = instruction('shell')
    await flow.dialogField.fill(typed)
    await flow.dialogSend.click()
    await expect(flow.ui.dialogSendError).toContainText('shows a shell with nothing running', { timeout: WAIT_MS })
    // No terminal buttons in the dialog (#530 slice 6): the words say what to do.
    await expect(flow.dialog.getByRole('button', { name: /terminal/i })).toHaveCount(0)
    await expect(flow.dialog).toBeVisible()
    await expect(flow.dialogField).toHaveValue(typed)
    expect((await flow.state()).capture).toEqual(capture)
    expect(await captureFiles(testProject.path)).toEqual([])
    await trap.expectNoKeys()
  })

  test('with no terminal open, the send guard answers under the field and the dialog stays open with the pick', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    // The app opens a terminal as it starts, and the pick row's "No terminal open" comes only from a terminal session
    // torn down (useXtermSession); so the terminal's process is ended and the send guard (main, 025-FR-061) is what
    // finds no terminal.
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.open()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the preload bridge, untyped in e2e
    await windowWithTestProject.evaluate((id) => (window as any).api.terminal.kill(id), agent.id)
    await agent.terminal.close()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)

    await flow.pickButton.click()
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    const typed = instruction('guard')
    await flow.dialogField.fill(typed)
    const capture = (await flow.state()).capture
    expect(capture).not.toBeNull()
    await flow.dialogSend.click()
    await expect(flow.ui.dialogSendError).toContainText('No terminal is open', { timeout: WAIT_MS })
    await expect(flow.dialog).toBeVisible()
    await expect(flow.dialogField).toHaveValue(typed)
    expect((await flow.state()).capture?.id, 'the same pick').toBe(capture!.id)
    await trap.expectNoKeys()
  })

  test('a click on the page outside the menu, and separately on the toolbar, closes it with nothing sent', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)
    const terminalBefore = await agent.text()

    await flow.pickButton.click()
    const heading = await flow.rect('h2')
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    const at = await pageOutsideMenu(flow, 'h2', heading)
    await flow.clickPageWhileHeld(at.x, at.y)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    expect((await flow.state()).capture).toBeNull()

    await flow.waitForPageFocus()
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    await flow.ui.clickInWindow(flow.panel.addressBar)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    expect((await flow.state()).capture).toBeNull()

    expect(await captureFiles(testProject.path)).toEqual([])
    expect(await agent.text()).toBe(terminalBefore)
    await trap.expectNoKeys()
  })

  test('in the dialog, Cancel closes it with nothing sent; there is no ← Actions (#509)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)

    await flow.pickButton.click()
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    await flow.chooseAction('Prompt')
    await expect(flow.dialog).toBeVisible()
    // The header's Close (X, the comment dialog's header – #530 QG-9 D-a), then Cancel and Send; the keys are a
    // footer hint, not a button (#530 slice 6); no ← Actions.
    const buttons = flow.dialog.getByRole('button')
    await expect(buttons).toHaveCount(3)
    await expect(buttons.nth(0)).toHaveAccessibleName('Close')
    await expect(buttons.nth(1)).toHaveText('Cancel')
    await expect(buttons.nth(2)).toHaveText('Send')
    await expect(flow.dialog.locator('.dialog-hint')).toHaveText(/Enter to send · Esc to close$/)
    await expect(flow.dialog.getByRole('button', { name: /Actions/ })).toHaveCount(0)
    await flow.dialogField.fill(instruction('cancel'))
    await flow.dialogCancel.click()
    await expect(flow.dialog).toHaveCount(0)
    await expect(flow.actions).toHaveCount(0)
    expect((await flow.state()).capture).toBeNull()
    expect(await captureFiles(testProject.path)).toEqual([])
    await trap.expectNoKeys()
  })

  test('every control of the walk is at least 24 × 24 px, and pressing one then sliding off before release does nothing', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.react18.url('/'))
    const trap = await NoKeyTrap.arm(appWithTestProject, windowWithTestProject, flow)
    const terminalBefore = await agent.text()
    const nothingSent = async (): Promise<void> => {
      expect(await captureFiles(testProject.path)).toEqual([])
      expect(await agent.text()).toBe(terminalBefore)
    }

    // Select mode: given up, it stays off.
    await expectTarget24(flow.pickButton, 'Select mode')
    await pressAndSlideOff(flow.pickButton, flow.panel.addressBar)
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'false')
    expect((await flow.state()).active).toBe(false)

    await flow.pickButton.click()
    await flow.pickByClick(REACT_ITEM, REACT_ITEM_LABEL)
    const named = await flow.actions.getAttribute('aria-label')
    // Off-control spot inside the menu: the menu has no header (#530), so the slide ends 2 px inside its top-left
    // corner – on the menu's top padding, above the first item.
    const menuSpot = flow.actions
    const controls: Array<[string, Locator]> = [
      ['Explain', flow.action('Explain')],
      ['Ask', flow.action('Ask')],
      ['Change', flow.action('Change')],
      ['Prompt', flow.action('Prompt')]
    ]
    for (const [name, control] of controls) {
      await expectTarget24(control, name)
      // A real press: past the menu layer's pointer guard, which would drop it unseen.
      await flow.panel.waitOutMenuGuard(control)
      await pressAndSlideOff(control, menuSpot)
      await expect(flow.actions, `${name}: the menu stays`).toBeVisible()
      await expect(flow.dialog, `${name}: no dialog`).toHaveCount(0)
      await expect(flow.actions, `${name}: the pick is unchanged`).toHaveAccessibleName(named!)
      // Where the Select menu is drawn – the window or the menu layer's page – it is the only menu.
      await expect(flow.actions.page().getByRole('menu'), `${name}: only the Select menu`).toHaveCount(1)
    }
    await nothingSent()

    // The dialog's controls: Send and Cancel.
    await flow.chooseAction('Change')
    await expect(flow.dialog).toBeVisible()
    await flow.dialogField.fill(instruction('slide'))
    const dialogSpot = flow.dialog.getByRole('heading').first()
    for (const [name, control] of [
      ['Send', flow.dialogSend],
      ['Cancel', flow.dialogCancel]
    ] as const) {
      await expectTarget24(control, name)
      await pressAndSlideOff(control, dialogSpot)
      await expect(flow.dialog, `${name}: the dialog stays`).toBeVisible()
    }
    await nothingSent()

    // Open last capture after the send (M16, #530 on the second row): given up, nothing opens.
    const before = await contextFiles(testProject.path)
    await flow.dialogSend.click()
    const capture = await agent.waitForSend(testProject.path, before)
    const openLast = flow.panel.rowButton('Open last capture')
    await expect(openLast).not.toHaveAttribute('aria-disabled', 'true', { timeout: WAIT_MS })
    await expectTarget24(openLast, 'Open last capture')
    await pressAndSlideOff(openLast, flow.panel.addressBar)
    await expect(new TabBarPage(windowWithTestProject).tab(capture.name)).toHaveCount(0)
    await trap.expectNoKeys()
  })
})
