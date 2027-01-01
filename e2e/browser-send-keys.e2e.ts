// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser, keys while the prompt-actions menu or the instruction
 * dialog is open, and leaving the tab during a pick.
 *
 * The stub agent (`fixtures/browser/stub-agent.cjs`) runs in the terminal so
 * "nothing was sent" is a fact read from the bytes it received. Keys for
 * Erfana's window go through main-side `sendInputEvent` (`windowKey`), the
 * path `before-input-event` and the browser-key routing see; keys for the page
 * through the page's input hook. Condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage } from './pages/browser-tab-ui.page'
import { BrowserSendUi, SEND_WAIT_MS, type StubAgent } from './pages/browser-send.page'
import { mainHook, type Box } from './pages/browser-pick.page'
import { browserHook } from './pages/browser-page.page'
import type { ElectronApplication, Locator } from '@playwright/test'

type Modifier = 'shift' | 'control' | 'alt' | 'meta'

const IS_MAC = process.platform === 'darwin'
const MOD: Modifier = IS_MAC ? 'meta' : 'control'
const BACK: [string, Modifier[]] = IS_MAC ? ['[', ['meta']] : ['Left', ['alt']]
const FORWARD: [string, Modifier[]] = IS_MAC ? [']', ['meta']] : ['Right', ['alt']]

/** Nothing reached the agent and no capture file was written. */
async function expectNothingSent(send: BrowserSendUi, agent: StubAgent): Promise<void> {
  expect(await agent.received()).toBe('')
  expect(await send.captureFiles()).toEqual([])
}

// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('leaving the tab by key or by mouse ends the pick and sends nothing', () => {
  test.skip(process.platform === 'win32', 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')

  test('Ctrl/Cmd+W with the menu open closes the tab and sends nothing', async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(send.pick.action('Explain')).toBeFocused()
    await send.windowKey('w', [MOD])
    await expect(send.ui.editorTabs).toHaveCount(0, { timeout: SEND_WAIT_MS })
    await expect.poll(async () => (await send.ui.tabs.tabs()).length, { timeout: SEND_WAIT_MS }).toBe(0)
    await expectNothingSent(send, agent)
  })

  test('the Change dialog closes when the user clicks another editor tab; its text comes back in Change, not in Ask (a draft per action, #530 F11); Cancel keeps it, a send empties it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const other = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    await other.openWithButton()
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    const [otherTab, ownTab] = [send.ui.editorTabFor(0), send.ui.editorTabFor(1)]

    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Change', 'label cut off')
    // The modal dialog keeps the tab bar out of the pointer's reach (#530 slice 6): another editor tab becomes active
    // from outside it – as when an agent opens a file – so the tab gets dockview's own pointerdown, not a click.
    await otherTab.dispatchEvent('pointerdown')
    await ownTab.click()
    await expect(send.pick.dialog).toHaveCount(0, { timeout: SEND_WAIT_MS })
    await expect(send.pick.actions).toHaveCount(0)
    await expectNothingSent(send, agent)

    // A new pick: the text is Change's draft; Ask keeps its own, empty.
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(await send.openDialog('Change')).toHaveValue('label cut off')
    // There is no ← Actions (#509): hiding the tab closes the dialog and keeps the text for the next Change.
    await otherTab.dispatchEvent('pointerdown')
    await ownTab.click()
    await expect(send.pick.dialog).toHaveCount(0, { timeout: SEND_WAIT_MS })
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(await send.openDialog('Ask')).toHaveValue('')

    // Cancel keeps Change's draft.
    await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(send.pick.dialog).toHaveCount(0)
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(await send.openDialog('Change')).toHaveValue('label cut off')
    await expectNothingSent(send, agent)

    // A send empties it.
    await send.dialogSend.click()
    await agent.waitForSubmitted()
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(await send.openDialog('Change')).toHaveValue('')
  })

  test('back, forward, Ctrl/Cmd+R and F5 in pick mode navigate, end pick mode, send nothing and show no page-changed note', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    const pageA = browserServers.sites.static.url('/index.html')
    const pageB = browserServers.sites.static.url('/page-b.html')
    await send.load(pageA)
    await send.load(pageB)
    const driver = await send.driver()

    const cases: Array<[string, [string, Modifier[]], string]> = [
      ['back', BACK, pageA],
      ['forward', FORWARD, pageB],
      ['Ctrl/Cmd+R', ['r', [MOD]], pageB],
      ['F5', ['F5', []], pageB]
    ]
    for (const [name, [key, modifiers], landing] of cases) {
      const page = await send.panel.page()
      await page.eval(`window.__beforeKey = ${JSON.stringify(name)}; 0`)
      // Ctrl/Cmd+E from the page starts pick mode with page focus.
      await page.waitForInputReady()
      await driver.key('e', [MOD])
      await expect(send.pick.pickButton, name).toHaveAttribute('aria-pressed', 'true', { timeout: SEND_WAIT_MS })
      await driver.key(key, modifiers)
      // A new document: the marker is gone, at the expected address.
      await page.waitFor(`location.href === ${JSON.stringify(landing)} && document.readyState === 'complete' && window.__beforeKey === undefined`, `${name} navigated`)
      await expect(send.pick.pickButton, name).toHaveAttribute('aria-pressed', 'false', { timeout: SEND_WAIT_MS })
      await expect(send.pick.label, name).toHaveCount(0)
      await send.pick.expectNoStatusText('The page changed')
      expect((await send.pickState()).active, name).toBe(false)
    }
    await expectNothingSent(send, agent)
  })

  test('after a Ctrl/Cmd+E pick, switching editor tabs with the dialog open closes it: nothing sent or written, the page runs, pick mode is off', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const other = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    await other.openWithButton()
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    const driver = await send.driver()
    await driver.key('e', [MOD])
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.pick.settle()
    await driver.hoverSelector('#save-label', 'span#save-label ')
    // Owner decisions 2026-12-16: Ctrl/Cmd+E in Select mode selects the outlined element, and again opens the menu.
    await send.pick.selectAndOpenByKey((await driver.highlight())?.box ?? null, () => driver.key('e', [MOD]))
    await expect(send.pick.actions).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect.poll(async () => (await driver.state()).frozen, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.openDialog('Change', 'label cut off')

    // The modal dialog keeps the tab bar out of the pointer's reach (#530 slice 6): the other tab is activated from
    // outside it, by dockview's own pointerdown.
    await send.ui.editorTabFor(0).dispatchEvent('pointerdown')
    await send.ui.editorTabFor(1).click()
    await expect(send.pick.dialog).toHaveCount(0, { timeout: SEND_WAIT_MS })
    await expect.poll(async () => driver.state(), { timeout: SEND_WAIT_MS }).toMatchObject({ active: false, frozen: false, capture: null })
    await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'false')
    expect(await driver.page.eval<number>('1 + 1')).toBe(2)
    await expectNothingSent(send, agent)
  })

  test('Ctrl/Cmd+T with the menu open opens a new tab; on return the menu is closed, nothing was sent and pick mode is off', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    const tabId = await send.panel.tabId()
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(send.pick.action('Explain')).toBeFocused()
    await send.windowKey('t', [MOD])
    await expect(send.ui.editorTabs).toHaveCount(2, { timeout: SEND_WAIT_MS })
    await expect(send.panel.root).not.toHaveAttribute('data-browser-tab-id', tabId)

    await send.ui.editorTabFor(0).click()
    await expect(send.panel.root).toHaveAttribute('data-browser-tab-id', tabId)
    await expect(send.pick.actions).toHaveCount(0)
    await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'false')
    expect((await send.pickState()).active).toBe(false)
    await expectNothingSent(send, agent)
  })
})

/** The keydowns `events.html` logged, oldest first. */
async function pageKeydowns(send: BrowserSendUi): Promise<string[]> {
  return (await send.panel.page()).eval<string[]>(`window.__fixture.log.filter(e => e.type === 'keydown').map(e => e.detail)`)
}

test.describe('keys with the instruction dialog open', () => {
  test.skip(process.platform === 'win32', 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')

  test('typing goes to the dialog with no click (#530 QG A9), Ctrl/Cmd+R stays in it, Ctrl/Cmd+W keeps the tab, a click in the tab area does nothing, F6 and Shift+F6 leave focus in the modal dialog, an IME composition keeps Esc and Enter', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    const url = browserServers.sites.static.url('/events.html')
    await send.load(url)
    const page = await send.panel.page()
    await page.eval(`window.__notReloaded = true; window.__fixture.clear(); 0`)
    await send.pickElement('#target-label', 'span#target-label ')
    const field = await send.openDialog('Change')
    /** A dialog has no violet label (#530 QG M7), so no note either. */
    const expectSlot = async (): Promise<void> => {
      await expect(send.pick.label).toHaveCount(0)
    }
    await expectSlot()

    // "abc", then Ctrl/Cmd+R and Ctrl/Cmd+W through main's key routing: the text is in the dialog,
    // the tab did not reload or close.
    const keyboard = windowWithTestProject.keyboard
    await keyboard.type('abc')
    await expect(field).toHaveValue('abc')
    await send.windowKey('r', [MOD])
    await send.windowKey('w', [MOD])
    // A sentinel key typed after them: once it shows, the keys before it were handled.
    await keyboard.type('d')
    await expect(field).toHaveValue('abcd')
    await expect(send.ui.editorTabs).toHaveCount(1)
    await expect(send.pick.dialog).toBeVisible()
    // That the page did not reload is read once the dialog closes: the page is frozen under it (ADR 0008,
    // amended 2026-12-13), so it runs no script until then.

    // A click elsewhere in the tab's area (over the page, or its still image) does nothing: the modal dialog's scrim
    // takes it (#530 slice 6), so it is made where the user's pointer would land, not on the covered page.
    const pageArea = (await send.panel.placeholder.boundingBox())!
    await send.window.mouse.click(pageArea.x + 5, pageArea.y + 5)
    await expect(send.pick.dialog).toBeVisible()
    await expect(field).toHaveValue('abcd')

    // The dialog is modal (#530 slice 6): F6 and Shift+F6 reach nothing behind it, and focus stays in the field.
    await field.focus()
    for (const modifiers of [[], ['shift']] as Modifier[][]) {
      await send.windowKey('F6', modifiers)
      await keyboard.type('e')
      await expect(field).toBeFocused()
      await expect(send.pick.dialog).toBeVisible()
      await expect(field).toHaveValue(modifiers.length === 0 ? 'abcde' : 'abcdee')
      await expectSlot()
    }

    // While an input method composes, Esc and Enter belong to the composition.
    const cdp = await windowWithTestProject.context().newCDPSession(windowWithTestProject)
    await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 })
    await keyboard.press('Escape')
    await keyboard.press('Enter')
    await expect(send.pick.dialog).toBeVisible()
    await cdp.send('Input.insertText', { text: 'に' })
    // Erfana acted on neither: Esc closed nothing and Enter sent nothing. (The emulated Enter still
    // reaches the field as a line break; a real input method consumes it – not Erfana's part.)
    await expect(field).toHaveValue(/^abcdeeに/)
    await expect(send.pick.dialog).toBeVisible()
    await cdp.detach()
    // Positive control: with no composition, Esc closes the dialog.
    await keyboard.press('Escape')
    await expect(send.pick.dialog).toHaveCount(0)
    const driver = await send.driver()
    await expect.poll(async () => (await driver.state()).frozen, { timeout: SEND_WAIT_MS }).toBe(false)
    expect(await page.eval<boolean>('window.__notReloaded === true')).toBe(true)

    expect(await pageKeydowns(send)).toEqual([])
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })

  test('plan D8: after a Ctrl/Cmd+E pick, Change replaces the menu on the same frozen capture, and nothing is sent', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    const driver = await send.driver()
    await driver.key('e', [MOD])
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.pick.settle()
    await driver.hoverSelector('#save-label', 'span#save-label ')
    // Owner decisions 2026-12-16: Ctrl/Cmd+E in Select mode selects the outlined element, and again opens the menu.
    await send.pick.selectAndOpenByKey((await driver.highlight())?.box ?? null, () => driver.key('e', [MOD]))
    await expect(send.pick.actions).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect.poll(async () => (await driver.state()).frozen, { timeout: SEND_WAIT_MS }).toBe(true)
    const captureId = (await driver.state()).capture!.id

    await send.openDialog('Change', 'label cut off')
    // The dialog took the menu's place without the menu's close path (#498 cannot recur): the same capture, still frozen.
    await expect(send.pick.actions).toHaveCount(0)
    expect(await driver.state()).toMatchObject({ frozen: true, capture: { id: captureId } })
    await expect(send.pick.dialog.getByRole('button', { name: 'Back to actions' })).toHaveCount(0)
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })
})

/** One left-button event to the page (`pageMouse`) or to Erfana's window (`windowMouse`), sent main-side. */
async function mouse(send: BrowserSendUi, where: 'pageMouse' | 'windowMouse', type: 'mouseDown' | 'mouseUp', at: { x: number; y: number }, clickCount = 1): Promise<void> {
  await mainHook(send.app, 'browserInput', where, await send.panel.tabId(), type, at.x, at.y, clickCount)
}

const centre = (box: Box): { x: number; y: number } => ({ x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) })

/**
 * A right-button press or release, raw: to the page at its view DIP (`page`), or to Erfana's window at its CSS px
 * (`window`). The `browserInput` hooks send the left button only.
 */
async function rightMouse(send: BrowserSendUi, where: 'page' | 'window', type: 'mouseDown' | 'mouseUp', at: { x: number; y: number }): Promise<void> {
  const pageId = where === 'page' ? (await send.panel.hookTab()).webContentsId : null
  await send.app.evaluate(
    async ({ BrowserWindow, webContents }, [id, kind, x, y]) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      const contents = id === null ? BrowserWindow.getAllWindows()[0]?.webContents : webContents.fromId(id as number)
      if (contents === undefined || contents === null) throw new Error('No contents to send the press to')
      contents.sendInputEvent({ type: 'mouseMove', x: x as number, y: y as number })
      contents.sendInputEvent({ type: kind as 'mouseDown' | 'mouseUp', x: x as number, y: y as number, button: 'right', clickCount: 1 })
    },
    [pageId, type, at.x, at.y] as const
  )
}

/** **Select mode** at any width: an icon with the same accessible name at every width (#508). */
const pickToggle = (send: BrowserSendUi): Locator => send.pick.pickButton

/** {@link BrowserSendUi.pickElement} at any width: pick mode on, hover `selector`, Return, the panel open. */
async function pickAtAnyWidth(send: BrowserSendUi, selector: string, labelPrefix: string): Promise<void> {
  if ((await pickToggle(send).getAttribute('aria-pressed')) !== 'true') await pickToggle(send).click()
  await expect(pickToggle(send)).toHaveAttribute('aria-pressed', 'true')
  await send.pick.confirm(selector, labelPrefix)
}

/**
 * Resize Erfana's window until the browser panel is `width` CSS px wide (the sidebars keep theirs). The window takes its
 * new size a moment after the call, so each try first waits for it: a panel measured too early gives a wrong next step.
 */
async function setPanelWidth(app: ElectronApplication, panel: Locator, width: number): Promise<void> {
  await expect(async () => {
    const box = await panel.boundingBox()
    if (box === null) throw new Error('The browser panel is not drawn')
    const delta = Math.round(box.width - width)
    if (delta !== 0) {
      const wanted = await app.evaluate(async ({ BrowserWindow }, d) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
        if (win === undefined) throw new Error('No visible window')
        const [w, h] = win.getContentSize()
        // A narrow panel comes from wide sidebars too; here only the window changes, below its own smallest size
        win.setMinimumSize(1, 1)
        win.setContentSize(w - d, h)
        return w - d
      }, delta)
      await expect.poll(() => panel.evaluate(() => window.innerWidth), { timeout: 2_000 }).toBe(wanted)
    }
    expect(Math.abs(((await panel.boundingBox())?.width ?? 0) - width)).toBeLessThanOrEqual(1)
  }).toPass({ timeout: SEND_WAIT_MS })
}

/*
 * every key, the clicks outside the menu, the double-click, a press
 * that began before the menu opened, a press released off its action, and
 * Shift+F6 with and without a strip prompt at 1280 px and at 400 px. Pointer
 * input to the page, and a press or release that lands on Erfana's window,
 * go main-side through `sendInputEvent`.
 */
test.describe('keys and clicks with the Select menu open', () => {
  test.skip(process.platform === 'win32', 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')

  test('plan D34: Down, Up, a letter and Space are the menu\'s; Ctrl/Cmd+E, Ctrl/Cmd+F and a zoom key do nothing; Tab closes it; the page logs none', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/events.html'))
    const page = await send.panel.page()
    const zoom = await page.eval<number>('devicePixelRatio')
    await page.eval(`window.__fixture.clear(); 0`)
    await send.pickElement('#target-label', 'span#target-label ')

    await expect(send.pick.action('Explain')).toBeFocused()
    const captureId = (await send.pickState()).capture!.id
    await send.menuKey('Down')
    await expect(send.pick.action('Ask')).toBeFocused()
    await send.menuKey('Up')
    await expect(send.pick.action('Explain')).toBeFocused()
    // A letter is type-ahead: "p" goes to Prompt.
    await send.menuKey('p')
    await expect(send.pick.action('Prompt')).toBeFocused()
    // Up and Down never refined the held capture.
    expect((await send.pickState()).capture?.id).toBe(captureId)
    await expect(send.pick.actions).toHaveAccessibleName(/^span#target-label, /)

    for (const [key, modifiers] of [
      ['e', [MOD]],
      ['f', [MOD]],
      ['=', [MOD]]
    ] as Array<[string, Modifier[]]>) {
      await send.menuKey(key, modifiers)
    }
    // Down as a sentinel: once focus moves on, the keys before it were handled.
    await send.menuKey('Down')
    await expect(send.pick.action('Explain')).toBeFocused()
    await expect(send.pick.actions).toBeVisible()
    // Space on Ask opens its dialog.
    await send.menuKey('Down')
    await send.pick.pressInMenu('Space')
    await expect(send.pick.dialog).toBeVisible()
    await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(send.pick.dialog).toHaveCount(0)
    // Tab closes a menu without sending (Menu card).
    await send.pickElement('#target-label', 'span#target-label ')
    await send.menuKey('Tab')
    await expect(send.pick.actions).toHaveCount(0, { timeout: SEND_WAIT_MS })
    await expect(send.panel.findRow).toHaveCount(0)
    expect(await page.eval<number>('devicePixelRatio')).toBe(zoom)
    expect(await pageKeydowns(send)).toEqual([])
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })

  test('Ctrl+Tab selects the next editor tab and closes the menu without sending', async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    const tabId = await send.panel.tabId()
    await send.ui.openWithButton()
    await send.ui.editorTabFor(0).click()
    await expect(send.panel.root).toHaveAttribute('data-browser-tab-id', tabId)
    await send.pickElement('#save-label', 'span#save-label ')
    await expect(send.pick.action('Explain')).toBeFocused()
    await send.windowKey('Tab', ['control'])
    await expect(send.panel.root).not.toHaveAttribute('data-browser-tab-id', tabId)
    await send.ui.editorTabFor(0).click()
    await expect(send.panel.root).toHaveAttribute('data-browser-tab-id', tabId)
    await expect(send.pick.actions).toHaveCount(0)
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })

  test('Ctrl/Cmd+L, and a click on the address bar, close the menu without sending, unfreeze a Ctrl/Cmd+E pick and type into the address bar', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    const driver = await send.driver()
    // The first Ctrl/Cmd+E starts pick mode. Closing the menu leaves pick mode on, so in the next round a
    // Ctrl/Cmd+E would confirm whatever is outlined at once – each round therefore hovers, then picks.
    await (await send.panel.page()).waitForInputReady()
    await driver.key('e', [MOD])
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.pick.settle()
    for (const how of ['Ctrl/Cmd+L', 'click'] as const) {
      await (await send.panel.page()).waitForInputReady()
      await driver.hoverSelector('#save-label', 'span#save-label ')
      // A row that appears late (the Linux "No keyring" row) moves the page under the pointer and arms the click
      // guard, which drops a key confirm too: pass it on main's test clock before confirming.
      await send.passClickGuard()
      // Owner decisions 2026-12-16: Ctrl/Cmd+E selects the outlined element, and again opens its menu; the label stays
      // selected after the first round, so there one press opens it.
      await send.pick.selectAndOpenByKey((await driver.highlight())?.box ?? null, () => driver.key('e', [MOD]))
      await expect(send.pick.actions, how).toBeVisible({ timeout: SEND_WAIT_MS })
      // The menu is this round's own capture of the hovered label. Read from main's held capture: the Select menu has
      // no element path, and the UAT spec drops its header too (2026-12-13-select-mode-uat.html, "no menu header").
      expect((await driver.state()).capture?.summary.name, how).toBe('span#save-label')
      await expect.poll(async () => (await driver.state()).frozen, { timeout: SEND_WAIT_MS }).toBe(true)
      if (how === 'Ctrl/Cmd+L') await send.menuKey('l', [MOD])
      else await send.pick.clickInWindow(send.panel.addressBar)
      await expect(send.pick.actions, how).toHaveCount(0)
      await expect.poll(async () => (await driver.state()).frozen, { timeout: SEND_WAIT_MS }).toBe(false)
      await expect(send.panel.addressBar, how).toBeFocused()
      await send.panel.addressBar.selectText()
      await windowWithTestProject.keyboard.type('typed-here')
      await expect(send.panel.addressBar, how).toHaveValue('typed-here')
      await send.panel.addressBar.press('Escape')
      expect((await driver.state()).active, how).toBe(true)
    }
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })

  test('a click on the page outside the menu closes it: nothing sent, nothing picked, pick mode still on', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.pickElement('#save-label', 'span#save-label ')
    // On the still image over the page, or – in the menu layer (#530 D14) – on the page itself.
    await send.pick.clickPageWhileHeld(5, 5)
    await expect(send.pick.actions).toHaveCount(0)
    await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'true')
    expect(await send.pickState()).toMatchObject({ active: true, capture: null })
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })

  for (const width of [1280, 400]) {
    test(`at ${width} px, F6 closes the menu with focus on Select mode; Shift+F6 closes it with focus on the toolbar's current stop`, async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
      const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
      await send.load(browserServers.sites.static.url('/elements.html'))
      // With no strip row Shift+F6 goes to the toolbar; a Linux host without a keyring adds a row of its own.
      await send.panel.dismissHostRows()
      await setPanelWidth(appWithTestProject, send.panel.root, width)
      // #530: Shift+F6 from the menu goes back to the toolbar's current roving stop – the control the
      // user was last on (Find in page, set below), not a fixed last control. More is gone.
      const find = send.panel.rowButton('Find in page')
      await expect(send.panel.root.getByRole('button', { name: 'More', exact: true })).toHaveCount(0)
      for (const [modifiers, focused] of [
        [[], pickToggle(send)],
        [['shift'], find]
      ] as const) {
        if (modifiers.length > 0) {
          await find.focus()
          await expect(find).toHaveAttribute('tabindex', '0')
        }
        await pickAtAnyWidth(send, '#save-label', 'span#save-label ')
        await expect(send.pick.action('Explain')).toBeFocused()
        // F6 is not a browser key: it reaches the renderer on any focus path.
        await windowWithTestProject.keyboard.press(modifiers.length === 0 ? 'F6' : 'Shift+F6')
        await expect(send.pick.actions).toHaveCount(0)
        await expect(focused).toBeFocused()
      }
      expect(await agent.received()).toBe('')
      expect(await send.captureFiles()).toEqual([])
    })
  }

  test('with a strip prompt showing, Shift+F6 closes the menu with nothing sent and focus on the last control of the strip', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/popups.html'))
    // The strip's last control must be the pop-up row's: no host row ("No keyring" on Linux) beside it.
    await send.panel.dismissHostRows()
    // The pointer rests on the page, so the strip row below arms the click guard – a known moment to pass it.
    await (await send.pick.driver()).move(4, 4)
    const tabId = await send.panel.tabId()
    const guardUntil = async (): Promise<number> =>
      (await mainHook<{ clickGuardUntil: number }>(send.app, 'browserInput', 'routingState', tabId)).clickGuardUntil
    // On Linux the "No keyring" row's going armed a guard already, which dismissHostRows passed: only a guard
    // later than that one is the strip row's.
    const guardBefore = await guardUntil()
    // The page opens pop-ups without user activation: the strip prompt shows above the page. Before the pick,
    // because every confirm freezes the page under the menu (ADR 0008, amended 2026-12-13) – a frozen page runs
    // no script.
    await (await send.panel.page()).eval('window.__fixture.openMany(6)')
    const row = send.panel.stripRow('popupBlocked')
    await expect(row).toBeVisible({ timeout: SEND_WAIT_MS })
    // The row moved the page under the pointer: confirms are dropped for the click guard's span. Main arms
    // the guard when the page view moves, which can land after the row is drawn: wait for it, then pass it, or a
    // guard armed after the pass would drop the Return below on main's test clock.
    await expect.poll(guardUntil, { timeout: SEND_WAIT_MS, message: "the strip row's click guard" }).toBeGreaterThan(guardBefore)
    await send.passClickGuard()
    await pickAtAnyWidth(send, 'h1', 'h1 ')
    await expect(row).toBeVisible()
    await expect(send.pick.actions).toBeVisible()
    await expect(send.pick.action('Explain')).toBeFocused()
    await windowWithTestProject.keyboard.press('Shift+F6')
    await expect(send.pick.actions).toHaveCount(0)
    await expect(row.getByRole('button').last()).toBeFocused()
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])
  })

  test('a double-click in pick mode only selects; a double-click on the bubble opens the menu with its first press, and the second – on the page or on its still image – is ignored', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await pickToggle(send).click()
    const driver = await send.driver()
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.pick.settle()
    const box = await driver.rect('#save-label')
    await driver.hover(box, 'span#save-label ')
    const outlined = (await driver.highlight())?.box ?? null
    const at = centre(box)

    // A double-click as the system sends it: the second press carries click count 2. Owner decisions 2026-12-16: a
    // click only selects – the "…" bubble shows – and the second click of the pair changes nothing; no menu opens.
    await mouse(send, 'pageMouse', 'mouseDown', at, 1)
    await mouse(send, 'pageMouse', 'mouseUp', at, 1)
    await mouse(send, 'pageMouse', 'mouseDown', at, 2)
    await mouse(send, 'pageMouse', 'mouseUp', at, 2)
    expect(outlined, 'an element is outlined').not.toBeNull()
    const bubble = await send.pick.waitForBubble(outlined!)
    await expect(send.pick.actions).toHaveCount(0)
    expect(await send.pickState()).toMatchObject({ active: true, capture: null })

    // A double-click on the bubble: its first press opens the Select menu.
    await send.pick.passClickWindows()
    await send.pick.pageInput([
      { type: 'mouseMove', x: bubble.x, y: bubble.y },
      { type: 'mouseDown', x: bubble.x, y: bubble.y, button: 'left', clickCount: 1 },
      { type: 'mouseUp', x: bubble.x, y: bubble.y, button: 'left', clickCount: 1 }
    ])
    await expect(send.pick.actions).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect(send.pick.action('Explain')).toBeFocused()
    const first = (await send.pickState()).capture
    expect(first).not.toBeNull()

    // Its second press, landing once the menu is shown: on the still image that covers the page, in Erfana's window
    // – or, in the menu layer (#530 D14), where the page stays on screen, on the page itself.
    if (send.pick.menuInLayer) {
      await send.pick.pageInput([
        { type: 'mouseDown', x: bubble.x, y: bubble.y, button: 'left', clickCount: 2 },
        { type: 'mouseUp', x: bubble.x, y: bubble.y, button: 'left', clickCount: 2 }
      ])
    } else {
      // A `<webview>` page has no still image: the press lands on the page itself, where the image would be.
      const inDom = await send.panel.pageInDom()
      const still = await (inDom ? send.panel.placeholder : send.pick.still).boundingBox()
      if (still === null) throw new Error('The page area is not drawn')
      // The page view's DIP are the page's CSS px at zoom 100%, as the still image draws them.
      const onStill = { x: still.x + bubble.x, y: still.y + bubble.y }
      if (inDom) {
        // The window's own input, which finds the page's process under the pointer as the real mouse does
        // (`sendInputEvent` on the window would hand the press to Erfana's document).
        await send.window.mouse.move(onStill.x, onStill.y)
        await send.window.mouse.down({ clickCount: 2 })
        await send.window.mouse.up({ clickCount: 2 })
      } else {
        await mouse(send, 'windowMouse', 'mouseDown', onStill, 2)
        await mouse(send, 'windowMouse', 'mouseUp', onStill, 2)
      }
    }

    // Sentinel: Down after the clicks is handled by the same menu, on the same capture. The bubble click gave the page
    // focus (routingState `openMenu`), so Down goes to the menu wherever it is drawn.
    await send.pick.pressInMenu('ArrowDown')
    await expect(send.pick.action('Ask')).toBeFocused()
    await expect(send.pick.actions).toBeVisible()
    expect(await send.pickState()).toMatchObject({ active: true, capture: { id: first!.id } })
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])

    // The positive control: a single click on the page area (the still image, or the page under the menu layer),
    // outside the menu, closes it.
    await send.pick.clickPageWhileHeld(5, 5)
    await expect(send.pick.actions).toHaveCount(0)
    expect(await send.pickState()).toMatchObject({ active: true, capture: null })
  })

  test('in Select mode a right press and release on the page does nothing; a press on an action released off it runs nothing', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await pickToggle(send).click()
    const driver = await send.driver()
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.pick.settle()
    const box = await driver.rect('#save-label')
    await driver.hover(box, 'span#save-label ')
    const outlined = (await driver.highlight())?.box ?? null

    // Owner decisions 2026-12-16: in Select mode a right click on an element not selected does nothing – no menu, no selection, no capture.
    const at = centre(box)
    const view = await browserHook<{ x: number; y: number }>(send.app, 'toView', await send.panel.tabId(), at.x, at.y)
    await rightMouse(send, 'page', 'mouseDown', view)
    await rightMouse(send, 'page', 'mouseUp', view)
    // Sentinel: Return, sent after, selects the outlined element – its bubble shows, so the right press and release
    // were handled before it – and opens nothing.
    await send.pick.selectByKey(outlined, () => driver.key('Return'))
    await expect(send.pick.actions).toHaveCount(0)
    expect(await send.pickState()).toMatchObject({ active: true, capture: null })
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])

    // Return again on the selected element opens its Select menu.
    await driver.key('Return')
    await send.pick.waitForMenu()
    const explain = send.pick.action('Explain')

    // A press on Explain released off it, on Ask: nothing runs. The mouse of the page the menu is drawn in – the
    // window or the menu layer's page (#530 D14) – past the layer's pointer guard, so the press is a real one.
    const window = explain.page()
    await send.panel.waitOutMenuGuard(explain)
    await explain.hover()
    await window.mouse.down()
    const ask = await send.pick.action('Ask').boundingBox()
    if (ask === null) throw new Error('Ask is not drawn')
    await window.mouse.move(ask.x + ask.width / 2, ask.y + ask.height / 2, { steps: 4 })
    await window.mouse.up()
    await send.menuKey('Up')
    await expect(send.pick.actions).toBeVisible()
    await expect(send.pick.dialog).toHaveCount(0)
    expect(await agent.received()).toBe('')
    expect(await send.captureFiles()).toEqual([])

    // The positive control: a whole click on Explain sends.
    await send.pick.chooseAction('Explain')
    expect(await agent.waitForSubmitted()).toContain('Explain the element the user picked')
  })
})
