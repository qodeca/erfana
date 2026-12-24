// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Hover-only elements, the freeze and the capture moment end to end (spec
 * 025): 025-AC-028 (a hover menu picked by the second Ctrl/Cmd+E and held
 * open, the freeze state and audio while the menu or dialog is open; the
 * click route) and 025-AC-067 (the capture is taken at the pick). Whether
 * the engine really pauses the page is `browser-pick-freeze-pause.e2e.ts`.
 *
 * Sends go to the app's terminal running `cat`. Capture files are read from
 * disk; PNGs are decoded by `nativeImage` in main. The double-click window
 * and the click guard are passed on main's test clock. Condition-based
 * waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { BROWSER_CHROMIUM_ARGS } from './fixtures/browser/serve'
import {
  AgentTerminal,
  captureBox,
  captureFiles,
  contextFiles,
  near,
  newCapture,
  PickFlow,
  PICK_WAIT_MS as WAIT_MS,
  readPng,
  selectLabel
} from './pages/browser-pick-flow.page'

const MENU_DARK: [number, number, number] = [38, 50, 56] // #263238, the fixture's hover-menu background
const STATE_2: [number, number, number] = [21, 101, 192] // #1565c0
const ACCENT: [number, number, number] = [160, 168, 255] // --color-accent-primary (#A0A8FF)

/** Open the fixture's script hover menu with the pointer and rest on Reports. */
async function openHoverMenu(flow: PickFlow): Promise<void> {
  const trigger = await flow.rect('#menu-trigger')
  await flow.move(trigger.x + trigger.width / 2, trigger.y + trigger.height / 2)
  await (await flow.panel.page()).waitFor(`window.__fixture.menuOpen()`, 'the hover menu opened')
  const item = await flow.rect('#item-reports')
  await flow.move(item.x + item.width / 2, item.y + item.height / 2)
}

// 025-AC-028 with browser-pick-freeze-pause.e2e.ts, which proves the engine's pause, the DevTools resume and the
// same-site popup record (S-25). "No focus emulation remains" is read from Erfana's own session at the protocol:
// document.hasFocus() cannot show it in this lane (the control test at the end of this block).
// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('025-AC-028 hover-only element and the freeze', () => {
  test('the second Ctrl/Cmd+E picks a hover-menu item: the menu stays open and the page area (the still, or the live page in the menu layer) shows it, the page is held and muted while the menu or dialog is open, and a click while held is never delivered', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    expect(await flow.audioMuted()).toBe(false)
    // Every click the page receives is logged (test-owned listener).
    await flow.eval(`window.__fixture.clear(); document.addEventListener('click', (e) => window.__fixture.record('page-click', e.target.tagName), true); 0`)
    const heading = await flow.rect('h1')

    await openHoverMenu(flow)
    await flow.pickKey()
    await flow.waitForActive(true)
    expect(await flow.eval<boolean>('window.__fixture.menuOpen()'), 'pick mode starting keeps the menu open').toBe(true)
    await expect.poll(() => flow.highlightLabel(), { timeout: WAIT_MS }).toMatch(/^a#item-reports /)
    // The item's neighbour, read while the page runs: the click below lands on it.
    const billing = await flow.rect('#item-billing')
    const pageWidth = await flow.eval<number>('innerWidth')
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.pickKey())
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^a#item-reports, /)
    await flow.waitForFrozen(true)
    // #530: the menu's label is the one label – no "Page paused" beside it.
    await expect(flow.label).toHaveText(selectLabel({ place: 'menu', held: true }))
    expect(await flow.audioMuted()).toBe(true)

    // The page area shows the open hover menu: on the still image, or – in the menu layer (#530 D14) – on the frozen
    // page itself. Read from the still's or the page's own pixels: the Select menu opens at the picked item's edge,
    // over its neighbour. The frozen page runs no script, so its width was read before.
    const area = (await flow.panel.placeholder.boundingBox())!
    await flow.ui.expectPageAreaUnderMenu()
    const shown = (await flow.ui.pageStaysOnScreen()) ? await flow.livePaint(pageWidth) : await flow.stillPaint()
    expect(near(shown(billing.x + 4, billing.y + billing.height / 2), MENU_DARK, 12), 'the open menu on the page area').toBe(true)

    // A click on the page outside the panel while held – on the still image over the page, or on the page under the
    // menu layer – closes the menu (025-FR-049) and is never delivered to the page.
    const panel = (await flow.ui.menuBoxInWindow())!
    const at = { x: area.x + heading.x + 8, y: area.y + heading.y + heading.height / 2 }
    expect(at.x >= panel.x && at.x <= panel.x + panel.width && at.y >= panel.y && at.y <= panel.y + panel.height, 'the heading is outside the panel').toBe(false)
    await flow.clickPageWhileHeld(heading.x + 8, heading.y + heading.height / 2)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.audioMuted()).toBe(false)
    // Sentinel: the page runs again and answers; nothing was clicked in it. Over the still image the pointer never
    // reached the page, so its hover menu is still open. In the menu layer the pointer is over the live page – on
    // the heading – so once the page runs it sees the pointer there, as a user's page would, and may close it.
    const hoverMenuOpen = await flow.eval<boolean>('window.__fixture.menuOpen()')
    if (flow.ui.menuInLayer) expect(typeof hoverMenuOpen, 'the page answers').toBe('boolean')
    else expect(hoverMenuOpen).toBe(true)
    expect((await flow.pageLog()).filter((e) => e.type === 'page-click' || e.type === 'item-click')).toEqual([])
    expect((await flow.state()).active).toBe(true)

    // The dialog keeps the page held; Esc lets it go.
    await flow.waitForPageFocus()
    await openHoverMenu(flow)
    await expect.poll(() => flow.highlightLabel(), { timeout: WAIT_MS }).toMatch(/^a#item-reports /)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.pickKey())
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await flow.waitForFrozen(true)
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    // #530 QG M7: a dialog has no label; the page stays paused under it.
    await expect(flow.label).toHaveCount(0)
    expect((await flow.state()).frozen).toBe(true)
    expect(await flow.audioMuted()).toBe(true)
    await windowWithTestProject.keyboard.press('Escape')
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.audioMuted()).toBe(false)
  })


  test('a click confirm freezes after the screenshot and resumes when the menu and dialog are closed; the hover menu stays open and the page logs no blur or visibilitychange', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    await flow.eval('window.__fixture.clear(); 0')
    // The click on the Select mode toggle takes focus to the toolbar before the page gets it back.
    await flow.focusErfana()
    await flow.pickButton.click()
    await flow.waitForActive(true)
    await openHoverMenu(flow)
    await expect.poll(() => flow.highlightLabel(), { timeout: WAIT_MS }).toMatch(/^a#item-reports /)
    expect(await flow.eval<boolean>('window.__fixture.menuOpen()')).toBe(true)
    await flow.pickByClick('#item-reports', 'a#item-reports ')
    await expect(flow.actions).toHaveAccessibleName(/^a#item-reports, /)
    // The page area under the menu: the still image, or the frozen page itself in the menu layer (#530 D14).
    await flow.ui.expectPageAreaUnderMenu()
    // Every confirm freezes now (#509, plan D10), after the screenshot: the page area shows the open menu.
    await flow.waitForFrozen(true)
    expect(await flow.audioMuted()).toBe(true)
    // The menu closes: the page resumes, still with its hover menu open.
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect(await flow.eval<boolean>('window.__fixture.menuOpen()')).toBe(true)
    // The dialog keeps the freeze; Cancel resumes.
    await flow.waitForPageFocus()
    await flow.pickByClick('#item-reports', 'a#item-reports ')
    await flow.waitForFrozen(true)
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    expect((await flow.state()).frozen).toBe(true)
    await flow.dialogCancel.click()
    await expect(flow.dialog).toHaveCount(0)
    await flow.waitForFrozen(false)
    expect((await flow.state()).active, 'Select mode stays on').toBe(true)
    const log = (await flow.pageLog()).map((e) => e.type)
    expect(log.filter((t) => t === 'blur' || t === 'visibilitychange' || t === 'menu-close' || t === 'item-click')).toEqual([])
  })

  test('after pick mode ends no focus emulation remains: every document Erfana turned it on for, top and cross-origin frame, is turned off again', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    // document.hasFocus() cannot show it in this lane (the control below): Playwright's own session keeps focus
    // emulation on, and Chromium keeps it per DevTools session. So the check is Erfana's own session, at the protocol.
    const METHOD = 'Emulation.setFocusEmulationEnabled'
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const terminal = new AgentTerminal(windowWithTestProject, flow)
    await terminal.open()
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    await expect.poll(async () => flow.frameEval<string>('other.test', 'document.readyState').catch(() => ''), { timeout: WAIT_MS }).toBe('complete')
    await flow.watchCommands(METHOD)
    /** The last value Erfana sent per document session. */
    const lastBySession = async (): Promise<Map<string, boolean>> => {
      const out = new Map<string, boolean>()
      for (const c of await flow.commands(METHOD)) out.set(c.session, (c.params as { enabled: boolean }).enabled)
      return out
    }

    // The click route: the Select mode toggle, hover the menu open, click the item, close the menu, leave Select mode.
    await flow.focusErfana()
    await flow.pickButton.click()
    await flow.waitForActive(true)
    await expect.poll(async () => [...(await lastBySession()).values()], { timeout: WAIT_MS }).toEqual([true, true])
    const sessions = [...(await lastBySession()).keys()]
    expect(sessions, 'the top document and the cross-origin frame').toContain('')
    await openHoverMenu(flow)
    await flow.pickByClick('#item-reports', 'a#item-reports ')
    await flow.pressInMenu('Escape')
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    await flow.pickButton.click()
    await flow.waitForActive(false)
    await terminal.terminal.focus()

    await expect.poll(async () => Object.fromEntries(await lastBySession()), { timeout: WAIT_MS }).toEqual(Object.fromEntries(sessions.map((k) => [k, false])))
  })

  test('the lane cannot read leftover focus emulation: document.hasFocus() is already true with the terminal focused before any pick', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    // A control that documents why the focus-emulation clause of 025-AC-028 is read at the protocol, not by hasFocus().
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const terminal = new AgentTerminal(windowWithTestProject, flow)
    await terminal.open()
    await flow.load(browserServers.sites.static.url('/hover-menu.html'))
    await terminal.terminal.focus()
    expect(await flow.eval<boolean>('window.__fixture.hasFocus()')).toBe(true)
  })
})


// Titled without the ID: "two browser tabs send at the same time" cannot be walked in the UI – the editor area never
// splits (dockview drag is off by design) and hiding a tab discards its capture (025-FR-052), so one window never has
// two captures held at once. The property is proven in main: BrowserPicks.test.ts writes two tabs' captures at once.
test.describe('the capture is taken at the pick', () => {
  // The camera request below needs a camera: a fake one, so a host without one (the Linux container) still asks.
  test.use({ extraLaunchArgs: [...BROWSER_CHROMIUM_ARGS, '--use-fake-device-for-media-stream'] })
  test('025-AC-067 picked by click in state 2, then advanced and removed under the Change dialog: the screenshot and HTML show state 2 and the console has only entries from before the pick', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/changing.html'))
    expect(await flow.eval<number>('window.__fixture.setState(2)')).toBe(2)
    // The capture keeps warnings and errors (025-FR-038): one before the pick, one after.
    await flow.eval(`console.warn('logged before the pick'); 0`)
    await flow.pickButton.click()
    await flow.pickByClick('#changing', 'div#changing ')
    await flow.chooseAction('Change')
    await expect(flow.dialog).toBeVisible()
    // Every confirm freezes the page under the menu and the dialog (ADR 0008, amended 2026-12-13): the log, the advance
    // and the removal sent now wait in the page and run only once it resumes, after the send.
    await flow.waitForFrozen(true)
    const after = flow.sendWhileFrozen(`console.warn('logged after the pick'); window.__fixture.advance(); window.__fixture.remove()`)
    const before = await contextFiles(testProject.path)
    await flow.dialogField.fill('make it state two forever')
    expect(after.ran(), 'the frozen page has not run them').toBe(false)
    await flow.dialogSend.click()
    const capture = await agent.waitForSend(testProject.path, before)
    await flow.waitForFrozen(false)
    await expect.poll(() => flow.eval<boolean>("document.getElementById('changing') === null"), { timeout: WAIT_MS }).toBe(true)
    expect(await flow.eval<number>('window.__fixture.state()')).toBe(3)

    expect(capture.text).toContain('data-state="2"')
    expect(capture.text).toContain('State 2')
    expect(capture.text).not.toContain('State 3')
    expect(capture.text).toMatch(/^- .* warning: logged before the pick$/m)
    expect(capture.text).not.toContain('logged after the pick')
    const { box, dpr } = captureBox(capture.text)
    const png = await readPng(appWithTestProject, capture.screenshot)
    expect(near(png.at((box.x + box.width / 2) * dpr, (box.y + box.height / 2) * dpr), STATE_2, 6), 'state 2 colour in the screenshot').toBe(true)
  })

  test('025-AC-067 Up before the confirm moves the outline to the parent and Enter captures it with its outline; quick Up and Down presses: the last wins; Up in the open menu never refines (plan D34)', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.static.url('/changing.html'))

    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.hover('#changing', 'div#changing ')
    // The first arrow selects the child (owner decision 2026-12-17); Up then moves the selection to its parent.
    await flow.selectByArrow()
    await flow.key('Up')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^section#changing-parent /)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^section#changing-parent, /)
    // Up in the open menu moves between its items; the capture stays the parent.
    await flow.pressInMenu('ArrowUp')
    await expect(flow.actions).toHaveAccessibleName(/^section#changing-parent, /)
    let before = await contextFiles(testProject.path)
    await flow.chooseAction('Explain')
    let capture = await newCapture(testProject.path, before)
    expect(capture.text).toMatch(/^- .*section#changing-parent$/m)
    const parent = await flow.rect('#changing-parent')
    const { box, dpr } = captureBox(capture.text)
    expect(Math.abs(box.width - parent.width)).toBeLessThanOrEqual(1)
    const png = await readPng(appWithTestProject, capture.screenshot)
    // The 2-device-px outline just outside the parent's box, on its left edge.
    const left = [1, 2].map((d) => png.at((box.x * dpr) - d, (box.y + box.height / 2) * dpr))
    expect(left.some((c) => near(c, ACCENT, 30)), `outline on the parent: ${JSON.stringify(left)}`).toBe(true)

    // Select mode stays on after the send (#509), and so does the selection – the parent section (owner decisions
    // 2026-12-16). A hover never moves the selection (owner decision 2026-12-17), so the arrows walk on from the
    // section: Up, Up, Down as fast as they can be pressed before the confirm – body, html, then html's first drawn
    // child, body – and they are taken one at a time.
    await flow.waitForActive(true)
    await flow.waitForPageFocus()
    await flow.hover('#changing', 'div#changing ')
    for (const key of ['Up', 'Up', 'Down']) await flow.key(key)
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^body /)
    // Enter after a move opens the menu for the selection with one press.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    await expect(flow.actions).toHaveAccessibleName(/^body, /)
    before = await contextFiles(testProject.path)
    await flow.chooseAction('Explain')
    capture = await newCapture(testProject.path, before)
    expect(capture.text).toMatch(/^- body$/m)
  })

  test('an element that moves after the pick: the capture keeps the box and outline as they were at the pick', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.static.url('/changing.html'))
    await flow.pickButton.click()
    await flow.waitForActive(true)
    const snapshot = await flow.rect('#changing-parent')
    await flow.hover('#changing', 'div#changing ')
    // The first arrow selects the child (owner decision 2026-12-17); Up then moves the selection to its parent.
    await flow.selectByArrow()
    await flow.key('Up')
    await expect.poll(async () => (await flow.highlightLabel()) ?? '', { timeout: WAIT_MS }).toMatch(/^section#changing-parent /)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
    await expect(flow.actions).toHaveAccessibleName(/^section#changing-parent, /, { timeout: WAIT_MS })
    // The page is frozen under the menu (ADR 0008, amended 2026-12-13): the move waits in it and lands once it resumes.
    await flow.waitForFrozen(true)
    const moved = flow.sendWhileFrozen(`document.getElementById('changing-parent').style.marginTop = '80px'; 0`)
    const before = await contextFiles(testProject.path)
    expect(moved.ran(), 'the frozen page has not moved it').toBe(false)
    await flow.chooseAction('Explain')
    const capture = await newCapture(testProject.path, before)
    await flow.waitForFrozen(false)
    await expect.poll(async () => (await flow.rect('#changing-parent')).y, { timeout: WAIT_MS }).toBeGreaterThan(snapshot.y + 40)
    // The outline in the screenshot sits on the parent's box as it was at the pick, not where it moved.
    const { dpr } = captureBox(capture.text)
    const png = await readPng(appWithTestProject, capture.screenshot)
    const atSnapshot = [1, 2].map((d) => png.at(snapshot.x * dpr - d, (snapshot.y + snapshot.height / 2) * dpr))
    expect(atSnapshot.some((c) => near(c, ACCENT, 30)), `outline at the snapshot box: ${JSON.stringify(atSnapshot)}`).toBe(true)
  })

  test('a strip prompt shifts the page under a resting pointer: a click after the click guard selects the element under the pointer at the click, and its bubble opens the menu for it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.trustTestCa(browserServers.tls.caPem)
    await flow.load(browserServers.sites.static.url('/permissions.html', { host: 'geo.test', secure: true }))
    await flow.pickButton.click()
    await flow.ui.settle()
    const button = await flow.hover('#request-notifications', 'button#request-notifications ')
    const point = { x: button.x + button.width / 2, y: button.y + button.height / 2 }
    // The guard may stand already, from Select mode's own label row: the strip row has to move it on.
    const armedBefore = (await flow.routing()).clickGuardUntil as number
    // A site request puts a row in the strip above the page; the page moves down under the pointer.
    await flow.eval(`window.__fixture.clear(); navigator.mediaDevices.getUserMedia({ video: true }).catch(() => {}); 0`)
    await expect(flow.panel.stripRow('permission')).toBeVisible({ timeout: WAIT_MS })
    // Main armed the click guard for the shift (025-FR-047) before the test moves its clock past it.
    await expect.poll(async () => (await flow.routing()).clickGuardUntil, { timeout: WAIT_MS }).toBeGreaterThan(armedBefore)
    const now = await flow.eval<string>(
      `(() => { const area = document.elementFromPoint(${point.x}, ${point.y}); return area ? area.tagName.toLowerCase() + (area.id ? '#' + area.id : '') : '' })()`
    )
    await flow.passClickWindows()
    await flow.click(point.x, point.y)
    // Owner decisions 2026-12-16: the click selects; the "…" bubble of what it selected opens the menu.
    await expect.poll(async () => ((await flow.highlightLabel()) ?? '').split(' ')[0], { timeout: WAIT_MS }).toBe(now)
    await flow.ui.openBubble((await flow.highlightBox())!)
    await expect(flow.actions).toHaveAccessibleName(new RegExp(`^${now.replace(/[.#]/g, '\\$&')}, `))
  })

  test('the page reloads under the Change dialog: the dialog keeps its text and says so, Send sends the held capture and the pick banner is gone; Cancel instead leaves pick mode off', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    const url = browserServers.sites.static.url('/changing.html')
    await flow.load(url)
    for (const finish of ['Send', 'Cancel'] as const) {
      await flow.pickButton.click()
      await flow.pickByClick('#changing', 'div#changing ')
      await flow.chooseAction('Change')
      await flow.dialogField.fill(`kept across the reload (${finish})`)
      // Frozen under the dialog (ADR 0008, amended 2026-12-13), the page runs no script of its own, and the modal
      // dialog keeps the toolbar out of reach (#530 slice 6): the reload comes from main, into the tab's own view.
      await flow.waitForFrozen(true)
      const { webContentsId } = await flow.panel.hookTab()
      await appWithTestProject.evaluate(async ({ webContents }, id) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        webContents.fromId(id)!.reload()
      }, webContentsId)
      await expect(flow.dialog).toContainText('The page reloaded – the capture shows the page as you selected it', { timeout: WAIT_MS })
      await expect(flow.dialogField).toHaveValue(`kept across the reload (${finish})`)
      await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'false')
      // Select mode is off and a dialog is open: no violet label (#530).
      await expect(flow.label).toHaveCount(0)
      const before = await contextFiles(testProject.path)
      if (finish === 'Send') {
        await flow.dialogSend.click()
        const capture = await agent.waitForSend(testProject.path, before)
        expect(capture.text).toContain('div#changing')
      } else {
        await flow.dialogCancel.click()
        await expect(flow.dialog).toHaveCount(0)
        expect(await contextFiles(testProject.path)).toEqual(before)
      }
      await flow.waitForActive(false)
      await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'false')
      await (await flow.panel.page()).waitForLoaded(url)
    }
  })

  test('the page navigates under the open menu: the menu closes, main ends the capture as a page change, nothing is sent and no capture file is written', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await flow.load(browserServers.sites.static.url('/changing.html'))
    await flow.pickButton.click()
    await flow.pickByClick('#changing', 'div#changing ')
    const driver = await flow.driver()
    await driver.recordEvents()
    const next = browserServers.sites.static.url('/plain.html')
    // Frozen under the menu (ADR 0008, amended 2026-12-13), the page runs no script of its own: the navigation comes
    // from outside the page: main loads the next document into the tab's view.
    await flow.waitForFrozen(true)
    const { webContentsId } = await flow.panel.hookTab()
    await appWithTestProject.evaluate(async ({ webContents }, [id, url]) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      return void webContents.fromId(id)!.loadURL(url).catch(() => undefined)
    }, [webContentsId, next] as const)
    await expect(flow.actions).toHaveCount(0, { timeout: WAIT_MS })
    // The new page ends Select mode, so the violet label goes with it (#530); main ends the capture as a page change.
    await driver.waitForEvent((e) => e.kind === 'ended' && e.reason === 'pageChanged')
    await expect(flow.label).toHaveCount(0)
    expect((await flow.state()).capture).toBeNull()
    expect(await captureFiles(testProject.path)).toEqual([])
  })
})
