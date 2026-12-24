// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * #499 keys, the click guard and Select mode at Phone (plan § 6 rows; 025-AC-014,
 * 025-AC-061, 025-AC-028 under device mode):
 *
 * - Ctrl/Cmd+R, Ctrl/Cmd+L and F12 from page focus are forwarded and never reach the page.
 * - A page click within 500 ms of a row shift is not delivered; one at 500 ms is.
 * - The second Ctrl/Cmd+E picks a hover-menu item and freezes the page.
 * - A tap is a touch again after a send and after a frozen pick is cancelled, and the
 *   page's touch values equal the golden again.
 * - Ctrl/Cmd+R keeps the device values (the first-script and load readings equal the golden).
 * - While the Select menu is open (the modal dialog keeps the toolbar out of reach), the Page width dropdown – or its
 *   choices in the second row's "…" menu – is disabled with its reason (025-FR-012, #530).
 * - The right-click menu opens at plain Phone and **Select this element** works (025-FR-057).
 * - A `width=500` page lays out at 500, a page wider than the device is zoomed out to fit,
 *   and Ctrl/Cmd+Plus zooms: each send still records Phone (025-AC-012, 025-AC-033).
 * - After Phone → Full width the page, its frame and its worker show the desktop identity,
 *   touch is gone, a click is a mouse and a send records Full width (025-AC-024).
 *
 * Input is main-side `sendInputEvent` in view DIP: at Phone CSS px are converted
 * through the fit scale (`cssToDip`). Condition-based waits only.
 */
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabPage, PAGE_AREA } from './pages/browser-tab.page'
import { requestsSince, testHook, type BrowserPagePage, type DeviceProbeReading } from './pages/browser-page.page'
import { applyPreset, presetUserAgent, desktopIdentity, emulatesTouch, goldenWithTouch, expectDesktopReading, expectGoldenReading, expectGoldenTouch, readGolden } from './pages/browser-device.page'
import { AgentTerminal, contextFiles, PickFlow, PICK_WAIT_MS } from './pages/browser-pick-flow.page'
import { confirmPick, cssToDip, pickAndExplain, rectOf, sendMouse, tapDip } from './pages/browser-device-input.page'

type Modifier = 'shift' | 'control' | 'alt' | 'meta'
const IS_MAC = process.platform === 'darwin'
const MOD: Modifier = IS_MAC ? 'meta' : 'control'
const WAIT_MS = 15_000
/** `PICK_SURFACE_REASON` of `widthPreset.logic.ts` (a renderer module, not loaded here). */
const PICK_SURFACE_REASON = 'Close the menu to change the page width'
const IS_POSIX = process.platform !== 'win32'

interface Recorder {
  __deviceKeyActions?: Array<{ tabId: string; action: string }>
  api: { browserTab: { onForwardedKey(cb: (e: { tabId: string; action: string }) => void): () => void } }
}

async function mainHook<T>(app: ElectronApplication, hook: 'browserInput' | 'clock', name: string, ...args: unknown[]): Promise<T> {
  return (await app.evaluate(
    async (_electron, [hookName, fnName, fnArgs]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the hooks live on main's globalThis, untyped there
      const hooks = (globalThis as any).__erfanaTestHooks
      if (!hooks?.[hookName as string]) throw new Error('Test hooks are not installed (build with npm run build:e2e)')
      return hooks[hookName as string][fnName as string](...(fnArgs as unknown[]))
    },
    [hook, name, args] as const
  )) as T
}

async function recordForwarded(appWindow: Page): Promise<void> {
  await appWindow.evaluate(() => {
    const w = window as unknown as Recorder
    if (w.__deviceKeyActions) return
    const actions: Array<{ tabId: string; action: string }> = []
    w.__deviceKeyActions = actions
    w.api.browserTab.onForwardedKey((e) => actions.push({ tabId: e.tabId, action: e.action }))
  })
}

const forwarded = (appWindow: Page, tabId: string): Promise<string[]> =>
  appWindow.evaluate((id) => ((window as unknown as Recorder).__deviceKeyActions ?? []).filter((e) => e.tabId === id).map((e) => e.action), tabId)

const pageKeydowns = (page: BrowserPagePage): Promise<string[]> =>
  page.eval<string[]>(`window.__fixture.log.filter(e => e.type === 'keydown').map(e => e.detail)`)

async function sentinel(page: BrowserPagePage): Promise<void> {
  const before = (await pageKeydowns(page)).filter((k) => k.startsWith('x ')).length
  await page.key('x')
  await page.waitFor(`window.__fixture.log.filter(e => e.type === 'keydown' && e.detail.startsWith('x ')).length > ${before}`, 'sentinel logged')
}

/** Tap until the page logs the pointerdown its tab's input makes: a touch again, or a mouse where the tab emulates no touch. */
async function expectTouch(app: ElectronApplication, page: BrowserPagePage, selector: string, where: string): Promise<void> {
  const touch = await emulatesTouch(app, page.tabId)
  await page.eval(`window.__e2eTouch = null; document.addEventListener('pointerdown', (e) => { window.__e2eTouch = e.pointerType }, { capture: true, once: true }); 0`)
  await expect
    .poll(async () => {
      const box = await rectOf(page, selector)
      await tapDip(app, page.tabId, await cssToDip(app, page, { x: box.x + Math.min(box.width / 2, 40), y: box.y + Math.min(box.height / 2, 10) }))
      return page.eval<string | null>('window.__e2eTouch')
    }, { timeout: WAIT_MS, message: `${where}: a tap is a ${touch ? 'touch' : 'mouse'}` })
    .toBe(touch ? 'touch' : 'mouse')
}

test.use({ needsOsFocus: true })

test.describe('#499 keys and Select mode at Phone', () => {
  test('Ctrl/Cmd+R, Ctrl/Cmd+L and F12 from page focus at Phone are forwarded and never reach the page', async ({ browserTabs, browserServers }) => {
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/events.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    await recordForwarded(browserTabs.window)
    // Under touch emulation a mouse move reaches no page listener: focus the field with a tap.
    await expect
      .poll(async () => {
        const box = await rectOf(page, '#text')
        await tapDip(browserTabs.app, page.tabId, await cssToDip(browserTabs.app, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }))
        return page.eval<boolean>(`document.activeElement === document.getElementById('text')`)
      }, { timeout: WAIT_MS, message: 'text field focused' })
      .toBe(true)
    await page.eval('window.__fixture.clear(); 0')
    const expected: string[] = []
    for (const [key, modifiers, action] of [
      ['l', [MOD], 'focusAddress'],
      ['F12', [], 'devTools'],
      ['r', [MOD], 'reload']
    ] as Array<[string, Modifier[], string]>) {
      await page.key(key, modifiers)
      expected.push(action)
      await expect.poll(() => forwarded(browserTabs.window, page.tabId), { timeout: WAIT_MS }).toEqual(expected)
      if (action === 'reload') await page.waitForLoaded(url)
      else await sentinel(page)
    }
    // Only sentinels reached the page (the reload starts a fresh log).
    expect((await pageKeydowns(page)).every((k) => k.startsWith('x '))).toBe(true)
  })

  test('at Phone a page click within 500 ms of a row shift is not delivered; one at 500 ms on the test clock is', async ({
    browserTabs,
    browserServers,
    appWithTestProject
  }) => {
    const page = await browserTabs.open()
    const url = browserServers.sites.static.url('/events.html')
    await browserTabs.navigate(page.tabId, url)
    await page.waitForLoaded(url)
    await applyPreset(browserTabs, page, 'phone')
    const centre = async (): Promise<{ x: number; y: number }> => {
      const box = await rectOf(page, '#text')
      return cssToDip(appWithTestProject, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
    }
    const clickNow = async (): Promise<{ sentAt: number; guardUntil: number }> => {
      const at = await centre()
      return mainHook(appWithTestProject, 'browserInput', 'clickNow', page.tabId, at.x, at.y)
    }
    const guardUntil = (): Promise<number> =>
      mainHook<{ clickGuardUntil: number }>(appWithTestProject, 'browserInput', 'routingState', page.tabId).then((s) => s.clickGuardUntil)
    let dropped = false
    for (let attempt = 0; attempt < 5 && !dropped; attempt += 1) {
      const previous = await guardUntil()
      // The guard is for a pointer resting over the page.
      await sendMouse(appWithTestProject, page.tabId, 'mouseMove', await centre())
      await browserTabs.moveTo(page.tabId, { ...PAGE_AREA, y: PAGE_AREA.y + (attempt % 2 === 0 ? 40 : 0), height: PAGE_AREA.height - 40 })
      await expect.poll(guardUntil, { timeout: WAIT_MS }).toBeGreaterThan(previous)
      await page.eval('window.__fixture.clear(); 0')
      const click = await clickNow()
      await sentinel(page)
      if (click.sentAt < click.guardUntil) dropped = true
    }
    expect(dropped, 'a click inside the guard was sent').toBe(true)
    expect(await page.eval<number>(`window.__fixture.count('mousedown') + window.__fixture.count('click')`)).toBe(0)
    await mainHook(appWithTestProject, 'clock', 'advance', 500)
    const late = await clickNow()
    expect(late.sentAt).toBeGreaterThanOrEqual(late.guardUntil)
    await page.waitFor(`window.__fixture.count('click') === 1`, 'late click delivered')
  })

  test('at Phone the second Ctrl/Cmd+E picks a hover-menu item and freezes the page; cancelling the frozen pick gives touch back', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    const page = await flow.panel.page()
    const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
    await tabs.installRecorder()
    await applyPreset(tabs, page, 'phone')
    // Under touch emulation a mouse move hovers nothing: Select mode turns it off, so the menu opens by hover.
    await flow.pickKey()
    await flow.waitForActive(true)
    const moveOver = async (selector: string): Promise<void> => {
      const box = await rectOf(page, selector)
      const at = await cssToDip(appWithTestProject, page, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
      await flow.move(at.x, at.y)
    }
    await expect
      .poll(async () => {
        await moveOver('#menu-trigger')
        return page.eval<boolean>('window.__fixture.menuOpen()')
      }, { timeout: WAIT_MS, message: 'the hover menu opened' })
      .toBe(true)
    await expect
      .poll(async () => {
        await moveOver('#item-reports')
        return flow.highlightLabel()
      }, { timeout: PICK_WAIT_MS })
      .toMatch(/^a#item-reports /)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.pickKey())
    await flow.waitForFrozen(true)
    await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^a#item-reports, /)
    // Cancel the frozen pick: the page runs again and a tap is a touch.
    // The Select menu holds the keys (in the menu layer where it is drawn there): Esc there closes it, a second Esc from the page ends Select mode.
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: PICK_WAIT_MS })
    await flow.waitForFrozen(false)
    // The page runs again with the hover menu the pick held still open. Checked before the selection is cleared: taking the mark out of the page makes the engine work out the hover again, and this test's pointer is not a real one.
    expect(await page.eval<boolean>('window.__fixture.menuOpen()'), 'the menu the pick held').toBe(true)
    // Select mode stays on for the next pick: Esc from the page clears the selection, and Esc again ends it.
    await expect
      .poll(async () => {
        if ((await flow.state()).active) await flow.key('Escape')
        return (await flow.state()).active
      }, { timeout: PICK_WAIT_MS, message: 'pick mode ended' })
      .toBe(false)
    await expectTouch(appWithTestProject, page, 'h1', 'after the frozen pick was cancelled')
    await expectGoldenTouch(appWithTestProject, page, 'phone', 'after the frozen pick was cancelled')
  })

  test('at Phone a tap is a touch again once Select mode ends after a send', async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
    test.skip(process.platform === 'win32', 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/device/touch-log.html'))
    const page = await flow.panel.page()
    const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
    await tabs.installRecorder()
    await applyPreset(tabs, page, 'phone')
    await flow.pickKey()
    await flow.waitForActive(true)
    const box = await rectOf(page, '#target')
    await expect
      .poll(async () => {
        const at = await cssToDip(appWithTestProject, page, { x: box.x + 20, y: box.y + box.height / 2 })
        await flow.move(at.x, at.y)
        return flow.highlightLabel()
      }, { timeout: PICK_WAIT_MS })
      .toMatch(/#target/)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Enter'))
    await expect(flow.actions).toBeVisible({ timeout: PICK_WAIT_MS })
    const before = await contextFiles(testProject.path)
    await flow.chooseAction('Explain')
    await agent.waitForSend(testProject.path, before)
    // Select mode stays on after a send (plan D24); the page resumes. Touch stays off while Select mode is on, so a
    // mouse move still hovers for the next pick (#499); it returns as Select mode ends.
    await flow.waitForFrozen(false)
    await flow.waitForActive(true)
    await endPick(flow)
    await expectTouch(appWithTestProject, page, '#target', 'after a send')
    await expectGoldenTouch(appWithTestProject, page, 'phone', 'after a send')
  })
})

/** End Select mode with Esc, however many presses it takes: the open Select menu holds the keys (in the menu layer where it is drawn there), so Esc there closes it first. */
async function endPick(flow: PickFlow): Promise<void> {
  await expect
    .poll(async () => {
      if ((await flow.actions.count()) > 0) await flow.pressInMenu('Escape')
      else if ((await flow.state()).active) await flow.key('Escape')
      return (await flow.state()).active
    }, { timeout: PICK_WAIT_MS, message: 'pick mode ended' })
    .toBe(false)
}

/** Open a browser tab on `path` of the static site and set it to Phone; the page and the tab driver. */
async function phoneTab(
  app: ElectronApplication,
  window: Page,
  url: string
): Promise<{ flow: PickFlow; page: BrowserPagePage; tabs: BrowserTabPage }> {
  const flow = await PickFlow.open(app, window)
  await flow.load(url)
  const page = await flow.panel.page()
  const tabs = new BrowserTabPage(app, window)
  await tabs.installRecorder()
  await applyPreset(tabs, page, 'phone')
  return { flow, page, tabs }
}

test.describe('#499 the preset menu, the page menu, layouts and zoom at Phone', () => {
  test("while the Select menu is open, the Page width dropdown – or its choices in \"…\" – is disabled with its reason; the modal dialog keeps it out of reach", async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const { flow, page } = await phoneTab(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/device/touch-log.html'))
    await confirmPick(flow, page, '#target', /#target/)
    // #530: the width dropdown sits on the second row – or its choices in the row's "…" menu when the tab is narrow.
    const widthButton = flow.panel.rowTwo.getByRole('button', { name: /^Page width: / })
    const overflowMenu = flow.panel.menu('Page tools')
    const onRow = await widthButton.isVisible()
    if (onRow) {
      // Reached by the keyboard while the menu is open, it says why it waits and opens nothing (the menu stays).
      await expect(widthButton).toHaveAttribute('aria-disabled', 'true')
      await expect(widthButton).toHaveAccessibleName(new RegExp(`${PICK_SURFACE_REASON}$`))
      await widthButton.focus()
      await widthButton.press('ArrowDown')
      await expect(widthButton).toHaveAttribute('aria-expanded', 'false')
      await expect(flow.panel.menu('Page width')).toHaveCount(0)
      await expect(flow.actions).toBeVisible()
      await widthButton.press('Enter')
      await expect(flow.panel.menu('Page width')).toHaveCount(0)
    } else {
      await flow.panel.overflowButton.focus()
      await flow.panel.overflowButton.press('ArrowDown')
      await expect(overflowMenu).toBeVisible({ timeout: WAIT_MS })
      await expect(flow.actions).toBeVisible()
      await expect(overflowMenu.getByRole('menuitemradio')).toHaveCount(5)
      for (const name of [/^Full width/, /^Phone width/, /^Phone landscape/, /^Tablet width/, /^Tablet landscape/]) {
        const item = overflowMenu.getByRole('menuitemradio', { name })
        await expect(item).toHaveAttribute('aria-disabled', 'true')
        await expect(item).toHaveAccessibleDescription(PICK_SURFACE_REASON)
      }
      await overflowMenu.getByRole('menuitemradio', { name: /^Tablet width/ }).press('Enter')
      await flow.panel.overflowButton.press('Escape')
      await expect(overflowMenu).toHaveCount(0, { timeout: WAIT_MS })
    }
    expect(await testHook<{ chosen: string; pending: string | null }>(appWithTestProject, 'device', 'deviceState', page.tabId)).toMatchObject({
      chosen: 'phone',
      pending: null
    })
    // With the dialog open the toolbar is behind it: the prompt dialog is the shared modal one (#530 slice 6), so
    // the width choices cannot be reached and no width change can start under it.
    if ((await flow.actions.count()) === 0) await confirmPick(flow, page, '#target', /#target/)
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible({ timeout: WAIT_MS })
    await expect(windowWithTestProject.getByRole('dialog', { name: 'Ask' })).toHaveAttribute('aria-modal', 'true')
    await expect(flow.dialog.getByRole('textbox')).toBeFocused()
    await flow.dialogCancel.click()
    await endPick(flow)
    const choices = onRow ? flow.panel.menu('Page width') : overflowMenu
    if (onRow) {
      await expect(widthButton).not.toHaveAttribute('aria-disabled', 'true', { timeout: WAIT_MS })
      await widthButton.click()
    } else {
      await flow.panel.overflowButton.click()
    }
    await expect(choices.getByRole('menuitemradio', { name: /^Tablet width/ })).not.toHaveAttribute('aria-disabled', 'true')
    // Unlocked, each reason line says what choosing it does now (#499 addition, presetChange): at Phone its
    // partner turns the device in place, the other device reloads.
    await expect(choices.getByRole('menuitemradio', { name: /^Phone width/ })).toHaveAccessibleDescription('iPhone 12 Pro – mobile, touch')
    await expect(choices.getByRole('menuitemradio', { name: /^Phone landscape/ })).toHaveAccessibleDescription('iPhone 12 Pro – turns the device, no reload')
    await expect(choices.getByRole('menuitemradio', { name: /^Tablet landscape/ })).toHaveAccessibleDescription('iPad Mini – mobile, touch, reloads the page')
    // The current width is the checked one (#530 menu card, checked choice).
    await expect(choices.getByRole('menuitemradio', { name: /^Phone width/ })).toHaveAttribute('aria-checked', 'true')
    await flow.pressInMenu('Escape')
    await expect(choices).toHaveCount(0, { timeout: WAIT_MS })
  })

  test('at plain Phone the right-click menu opens and Select this element works', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const { flow, page } = await phoneTab(appWithTestProject, windowWithTestProject, browserServers.sites.static.url('/device/touch-log.html'))
    const box = await rectOf(page, '#target')
    const pageMenu = flow.panel.menu('Page actions')
    await expect(async () => {
      if ((await pageMenu.count()) === 0) {
        const at = await cssToDip(appWithTestProject, page, { x: box.x + 20, y: box.y + box.height / 2 })
        await sendMouse(appWithTestProject, page.tabId, 'mouseDown', at, 'right')
        await sendMouse(appWithTestProject, page.tabId, 'mouseUp', at, 'right')
      }
      await expect(pageMenu).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: WAIT_MS })
    await flow.panel.chooseMenuItem(pageMenu.getByRole('menuitem', { name: 'Select this element' }))
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^div#target, /)
    await endPick(flow)
    await expectGoldenTouch(appWithTestProject, page, 'phone', 'after the pick from the page menu')
  })

  test('at Phone Ctrl/Cmd+R reloads and the first-script and load values still equal the golden', async ({ appWithTestProject, windowWithTestProject, browserServers }) => {
    const run = `kp-reload-${Date.now()}`
    const { page } = await phoneTab(appWithTestProject, windowWithTestProject, browserServers.sites.static.url(`/device/probe.html?run=${run}`))
    await recordForwarded(windowWithTestProject)
    const platform = await page.eval<string>('navigator.platform')
    await expect
      .poll(async () => {
        const box = await rectOf(page, 'h1')
        await tapDip(appWithTestProject, page.tabId, await cssToDip(appWithTestProject, page, { x: box.x + 10, y: box.y + box.height / 2 }))
        return page.eval<boolean>('document.hasFocus()')
      }, { timeout: WAIT_MS, message: 'the page has focus' })
      .toBe(true)
    await page.eval('window.__beforeReload = true; 0')
    const since = Date.now()
    await page.key('r', [MOD])
    await expect.poll(() => forwarded(windowWithTestProject, page.tabId), { timeout: WAIT_MS }).toContain('reload')
    await page.waitFor('window.__beforeReload === undefined && window.__probe && window.__probe.done === true', 'reloaded')
    const documents = requestsSince(browserServers.requests, since).filter((r) => r.path === `/device/probe.html?run=${run}`)
    expect(documents, 'one reload').toHaveLength(1)
    expect(documents[0]!.headers['user-agent']).toBe(await presetUserAgent(appWithTestProject, 'phone'))
    // Over plain http there are no client hints: the golden's userAgentData row is the https one.
    const withoutHints = (r: DeviceProbeReading): DeviceProbeReading => ({ ...r, userAgentData: null }) as DeviceProbeReading
    const touch = await emulatesTouch(appWithTestProject, page.tabId)
    const recorded = readGolden().devices.phone.probe
    const golden = { first: goldenWithTouch(recorded.first, touch), load: goldenWithTouch(recorded.load, touch) }
    const probe = await page.readProbe()
    expectGoldenReading('first script after Ctrl/Cmd+R', withoutHints(probe.first), withoutHints(golden.first), platform)
    expectGoldenReading('load after Ctrl/Cmd+R', withoutHints(probe.load), withoutHints(golden.load), platform)
  })

  test.describe('sends', () => {
    test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')

    test('at Phone a width=500 page lays out at 500 and a page wider than the device is zoomed out to fit; a send on each records Phone', async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
      const agent = new AgentTerminal(windowWithTestProject, flow)
      await agent.start()
      await flow.load(browserServers.sites.static.url('/device/width-500.html'))
      const page = await flow.panel.page()
      const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
      await tabs.installRecorder()
      await applyPreset(tabs, page, 'phone')
      const layout = (): Promise<{ clientWidth: number; scrollWidth: number; scale: number }> =>
        page.eval('({ clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth, scale: visualViewport.scale })')
      await expect.poll(async () => (await layout()).clientWidth, { timeout: WAIT_MS, message: 'laid out at 500' }).toBe(500)
      let sent = await pickAndExplain(flow, agent, page, testProject.path, 'h1', /^h1 /)
      expect(sent.facts['Width preset']).toBe('Phone width')

      const wide = browserServers.sites.static.url('/device/wide-content.html')
      await flow.load(wide, { pointer: false })
      await page.waitFor(`location.pathname === '/device/wide-content.html' && document.readyState === 'complete'`, 'the wide page')
      // Wider than the device: the layout stays at the device's 390 px and the page is zoomed out until its content
      // fits – `innerWidth` (CSS px across the device) covers the 1200 px element, as under Chrome DevTools' own
      // device mode in this Chromium (measured: innerWidth 1560, the 0.25 limit, with visualViewport.scale 1).
      await expect
        .poll(async () => {
          const shown = await page.eval<{ right: number; innerWidth: number; clientWidth: number }>(
            "({ right: document.getElementById('wide').getBoundingClientRect().right, innerWidth: innerWidth, clientWidth: document.documentElement.clientWidth })"
          )
          return shown.clientWidth === 390 && shown.innerWidth >= shown.right
        }, { timeout: WAIT_MS, message: 'zoomed out to fit the content' })
        .toBe(true)
      test.info().annotations.push({ type: 'wide-content layout', description: JSON.stringify(await layout()) })
      sent = await pickAndExplain(flow, agent, page, testProject.path, '#wide', /^div#wide /)
      expect(sent.facts['Width preset']).toBe('Phone width')
    })

    test('at Phone Ctrl/Cmd+Plus zooms the page and a send still records Phone', async ({ appWithTestProject, windowWithTestProject, browserServers, testProject }) => {
      const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
      const agent = new AgentTerminal(windowWithTestProject, flow)
      await agent.start()
      await flow.load(browserServers.sites.static.url('/device/touch-log.html'))
      const page = await flow.panel.page()
      const tabs = new BrowserTabPage(appWithTestProject, windowWithTestProject)
      await tabs.installRecorder()
      await applyPreset(tabs, page, 'phone')
      await expectTouch(appWithTestProject, page, '#target', 'before the zoom key')
      await page.key('=', [MOD])
      await tabs.waitForState(page.tabId, { zoomPercent: 110 })
      const sent = await pickAndExplain(flow, agent, page, testProject.path, '#target', /#target/)
      expect(sent.facts['Width preset']).toBe('Phone width')
      expect(sent.facts['Device']).toMatch(/^iPhone 12 Pro, portrait, 390 × 844/)
    })

    test('after Phone → Full width: page, frame and worker show the desktop identity, touch is gone, a click is a mouse, and a send records Full width', async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const app = appWithTestProject
      const flow = await PickFlow.open(app, windowWithTestProject)
      const agent = new AgentTerminal(windowWithTestProject, flow)
      await agent.start()
      await flow.trustTestCa(browserServers.tls.caPem)
      const url = browserServers.sites.static.url(`/device/probe.html?run=kp-full-${Date.now()}`, { secure: true })
      await flow.load(url)
      const page = await flow.panel.page()
      const tabs = new BrowserTabPage(app, windowWithTestProject)
      await tabs.installRecorder()
      const host = (await page.readProbe()).first
      await applyPreset(tabs, page, 'phone')
      await applyPreset(tabs, page, 'full')
      const desktop = await desktopIdentity(app)
      const probe = await page.readProbe()
      expectDesktopReading('page, first script', probe.first, desktop)
      expectDesktopReading('page, after load', probe.load, desktop)
      expectDesktopReading('frame, first script', probe.kinds!.frame!.first, desktop)
      expectDesktopReading('frame, after load', probe.kinds!.frame!.load, desktop)
      expect(probe.kinds!.worker!.userAgent, 'dedicated worker').toBe(desktop.userAgent)
      expect(probe.kinds!.worker!.userAgentData).toMatchObject({ mobile: false, platform: desktop.userAgentMetadata.platform })
      for (const reading of [probe.first, probe.load]) {
        expect({ maxTouchPoints: reading.maxTouchPoints, ontouchstart: reading.ontouchstart, pointer: reading.media.pointer, hover: reading.media.hover }).toEqual({
          maxTouchPoints: 0,
          ontouchstart: false,
          pointer: 'fine',
          hover: 'hover'
        })
        // The real screen and no fit: what the page reported at Full width before Phone.
        expect({ dpr: reading.devicePixelRatio, screenWidth: reading.screenWidth }).toEqual({ dpr: host.devicePixelRatio, screenWidth: host.screenWidth })
      }
      const placed = await testHook<{ view: { width: number }; fit: unknown }>(app, 'page', 'placement', page.tabId)
      expect(placed.fit, 'no fit scale').toBeNull()
      expect(probe.load.innerWidth, 'innerWidth is the panel width').toBe(placed.view.width)
      // A click arrives as a mouse.
      await page.eval(`(() => { const b = document.createElement('button'); b.id = 'kp-click'; b.style.cssText = 'position:fixed;left:40px;top:120px;width:200px;height:80px'; b.addEventListener('pointerdown', (e) => { window.__kpPointer = e.pointerType }); document.body.append(b); return true })()`)
      await page.waitForInputReady()
      const button = await rectOf(page, '#kp-click')
      await expect
        .poll(async () => {
          await tapDip(app, page.tabId, await cssToDip(app, page, { x: button.x + button.width / 2, y: button.y + button.height / 2 }))
          return page.eval<string | null>('window.__kpPointer ?? null')
        }, { timeout: WAIT_MS, message: 'a click reached the button' })
        .toBe('mouse')
      const sent = await pickAndExplain(flow, agent, page, testProject.path, 'h1', /^h1 /)
      expect(sent.facts['Width preset']).toBe('Full width')
    })
  })
})
