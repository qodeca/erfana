// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Select mode's menu and dialog against the hazards of #498 (plan #507 S6,
 * D8, D9, D31, D32, M16, M34, QG-4a), end to end:
 *
 * - **The #498 pair**: Ask opened from the Select menu, left open for 10 s of
 *   real time, still sends the held capture – the dialog took the menu's
 *   place without its close path, so the capture never expired under it.
 * - A reload under the open Ask dialog shows the reload note and Send still
 *   sends; a move to another address under it (opened by a right-click)
 *   makes Send answer "select the element again" and send nothing (QG-9 F10); a failed Explain write is an error toast with focus back on
 *   Explain, and the retry sends; the dialog is the shared modal one (#530
 *   slice 6) – Tab stays in it, Esc closes it and keeps the draft; hiding the editor tab and coming back keeps the
 *   draft, with nothing trapped while away; Open last capture opens
 *   the last send.
 * - **A busy page** (QG-4a F1, plan D10): a page whose main thread is blocked
 *   for 5 s as the pointer moves still confirms and sends, and the pick test
 *   hook's send-order log shows no page function sent while the page is
 *   paused (between a `Debugger.pause` and the resume of that session).
 *
 * The 10 s wait is the one documented exception to the condition-based-wait
 * rule (docs/testing/e2e-testing.md): the hazard is wall-clock time itself –
 * a capture that expired after some seconds – so no condition can stand in
 * for it (plan M34).
 */
import { test, expect } from './fixtures/browserHarness'
import { AgentTerminal, contextFiles, newCapture, PickFlow, PICK_WAIT_MS as WAIT_MS } from './pages/browser-pick-flow.page'
import { mainHook } from './pages/browser-pick.page'
import { TabBarPage } from './pages/tab-bar.page'
import { BrowserTabUiPage } from './pages/browser-tab-ui.page'
import { BrowserTabPage } from './pages/browser-tab.page'
import { byTestId } from './utils/locators'
import { toastWithText } from './utils/toast'
import { TEST_IDS } from '../src/renderer/src/constants/testids'

/** Real time the #498 dialog stays open before Send (plan M34). */
const HELD_OPEN_MS = 10_000

/** One command of the pick test hook's send-order log (`src/main/testHooks/browserPickHook.ts`). */
interface SentCommand {
  readonly method: string
  readonly sessionKey: string
}

/** The commands that run page code: the ones a paused page never answers (ADR 0008). */
const PAGE_FUNCTIONS: ReadonlySet<string> = new Set(['Runtime.callFunctionOn', 'Runtime.evaluate'])

/**
 * The page functions `order` sent while some session was paused – after its
 * `Debugger.pause` and before its `Debugger.resume` (plan D10). Empty is the
 * pass: a pause with no page function under it, or a freeze skipped.
 */
function pageFunctionsWhilePaused(order: readonly SentCommand[]): string[] {
  const paused = new Set<string>()
  const found: string[] = []
  order.forEach((command, at) => {
    if (command.method === 'Debugger.pause') paused.add(command.sessionKey)
    else if (command.method === 'Debugger.resume') paused.delete(command.sessionKey)
    else if (PAGE_FUNCTIONS.has(command.method) && paused.size > 0) found.push(`#${at} ${command.method} (${command.sessionKey || 'top'})`)
  })
  return found
}

test.use({ needsOsFocus: true })

test.describe('#509 the Select menu and the prompt dialog against #498', () => {
  test.skip(process.platform === 'win32', 'The stub agent is cat in front of a POSIX shell (macOS and Linux)')

  test('Ask left open for 10 s of real time still sends the held capture; Open last capture then opens it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    test.setTimeout(90_000)
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.pickButton.click()
    await flow.pickByShortcut('#save-label', 'span#save-label ')
    const captureId = await flow.captureId()
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    await flow.dialogField.fill('why is this here')
    // Documented exception to the condition-based-wait rule: the hazard is wall-clock time (plan M34).
    await windowWithTestProject.waitForTimeout(HELD_OPEN_MS)
    expect((await flow.state()).capture?.id, 'the capture is still held').toBe(captureId)
    expect((await flow.state()).frozen, 'the page is still paused').toBe(true)
    const before = await contextFiles(testProject.path)
    await flow.dialogSend.click()
    await expect(flow.announcer).toHaveText('Sent Ask to Terminal.', { timeout: WAIT_MS })
    const capture = await newCapture(testProject.path, before)
    expect(capture.text).toContain('span#save-label')
    await expect.poll(() => agent.count('why is this here'), { timeout: WAIT_MS }).toBeGreaterThan(0)
    // Nothing visible after the send (plan D24); the last capture opens from the second row (M16, #530).
    await flow.expectNoStatusText('Sent')
    await flow.panel.runAction('Open last capture')
    await new TabBarPage(windowWithTestProject).waitForTab(capture.name)
  })

  test('plan D32: a reload under the open Ask dialog shows the reload note, and Send still sends the held capture', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    const url = browserServers.sites.static.url('/elements.html')
    await flow.load(url)
    await flow.pickButton.click()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Ask')
    await flow.dialogField.fill('after the reload')
    // Every confirm freezes the page under the menu and the dialog (ADR 0008, amended 2026-12-13), so the page runs no
    // script of its own, and the modal dialog keeps the toolbar out of reach (#530 slice 6): the reload comes from main.
    await flow.waitForFrozen(true)
    const { webContentsId } = await flow.panel.hookTab()
    await appWithTestProject.evaluate(async ({ webContents }, id) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      webContents.fromId(id)!.reload()
    }, webContentsId)
    await expect(flow.dialog.getByRole('status')).toContainText('The page reloaded', { timeout: WAIT_MS })
    await expect(flow.dialogField).toHaveValue('after the reload')
    const before = await contextFiles(testProject.path)
    await flow.dialogSend.click()
    await expect(flow.announcer).toHaveText('Sent Ask to Terminal.', { timeout: WAIT_MS })
    expect((await newCapture(testProject.path, before)).text).toContain('span#save-label')
  })

  test('QG-9 F10, plan D32: click and bubble → Ask → the page moves to another address → Send answers "select the element again" and sends nothing', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.pickButton.click()
    // A click selects the element and its "…" bubble opens the menu (owner decisions 2026-12-16).
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Ask')
    await expect(flow.dialog).toBeVisible()
    await flow.dialogField.fill('after the move')
    // The page goes to another address while the dialog is open. Frozen under the dialog (ADR 0008, amended
    // 2026-12-13), it runs no script of its own, so the move is started outside it, through main – as a link the
    // page was sent would be.
    await flow.waitForFrozen(true)
    const next = browserServers.sites.static.url('/plain.html')
    await new BrowserTabPage(appWithTestProject, windowWithTestProject).navigate(await flow.tabId(), next)
    await expect(flow.panel.addressBar).toHaveValue(next, { timeout: WAIT_MS })
    await expect(flow.dialog.getByRole('alert')).toContainText('The page changed – select the element again', { timeout: WAIT_MS })
    const before = await contextFiles(testProject.path)
    await flow.dialogSend.click()
    // Refused at Send (plan D32): the error says to select the element again, the dialog closes, the capture is let go
    // and the page runs again; nothing is written and nothing reaches the agent.
    await expect(toastWithText(windowWithTestProject, 'select the element again')).toHaveCount(1, { timeout: WAIT_MS })
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    await flow.waitForFrozen(false)
    expect((await flow.state()).capture).toBeNull()
    await expect(flow.announcer).not.toHaveText(/^Sent /)
    expect(await contextFiles(testProject.path)).toEqual(before)
    expect(await agent.count('after the move')).toBe(0)
  })

  test('plan D31: a failed Explain write is an error toast with the menu kept and focus on Explain; the retry sends', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.pickButton.click()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await mainHook(appWithTestProject, 'pick', 'armWriteFailures', 1)
    try {
      await flow.chooseAction('Explain')
      await expect(byTestId(windowWithTestProject, `${TEST_IDS.TOAST}-error`)).toContainText("Couldn't send to your agent", { timeout: WAIT_MS })
      await expect(flow.actions).toBeVisible()
      await expect(flow.action('Explain')).toBeFocused()
      await expect(flow.action('Explain')).not.toHaveAttribute('aria-disabled', 'true')
      expect(await contextFiles(testProject.path)).toEqual([])
      const before = await contextFiles(testProject.path)
      await flow.chooseAction('Explain')
      await expect(flow.announcer).toHaveText('Sent Explain to Terminal.', { timeout: WAIT_MS })
      await newCapture(testProject.path, before)
    } finally {
      await mainHook(appWithTestProject, 'pick', 'resetFaults')
    }
  })

  test('#530 slice 6: the Ask dialog is modal – Tab stays in it, the terminal is out of reach, Esc closes it and keeps the draft', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const agent = new AgentTerminal(windowWithTestProject, flow)
    await agent.start()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    await flow.pickButton.click()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Ask')
    await flow.dialogField.fill('still here')
    await expect(windowWithTestProject.getByRole('dialog', { name: 'Ask' })).toHaveAttribute('aria-modal', 'true')
    // Tab past the last control comes back into the dialog.
    await flow.dialogSend.focus()
    await windowWithTestProject.keyboard.press('Tab')
    await expect(flow.dialog.locator(':focus')).toHaveCount(1)
    await windowWithTestProject.keyboard.press('Escape')
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    expect(await contextFiles(testProject.path)).toEqual([])
    expect(await agent.count('still here')).toBe(0)
    // The words are Ask's draft for this element.
    await flow.passClickWindows()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Ask')
    await expect(flow.dialogField).toHaveValue('still here')
  })

  test('plan D9: hiding the editor tab closes the dialog with nothing trapped while away; back again, the draft is kept for the next dialog', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.static.url('/elements.html'))
    const other = await PickFlow.open(appWithTestProject, windowWithTestProject)
    const tabs = flow.panel
    // The browser editor tabs only: the editor area may hold others (Home) before them.
    const editorTabs = new BrowserTabUiPage(appWithTestProject, windowWithTestProject).editorTabs
    await editorTabs.first().click()
    await expect(tabs.root).toBeVisible()
    await flow.pickButton.click()
    await flow.pickByClick('#save-label', 'span#save-label ')
    await flow.chooseAction('Change')
    await flow.dialogField.fill('kept while away')
    // Away: another editor tab; the dialog renders nothing and holds no focus there.
    // The modal dialog keeps the tab bar out of the pointer's reach (#530 slice 6): another editor tab becomes active
    // from outside it – as when an agent opens a file – so the tab gets dockview's own pointerdown, not a click.
    await editorTabs.nth(1).dispatchEvent('pointerdown')
    await expect(flow.dialog).toHaveCount(0, { timeout: WAIT_MS })
    await other.panel.addressBar.click()
    await expect(other.panel.addressBar).toBeFocused()
    // Back: hiding the tab ended Select mode, so it is turned on again for a new selection, and the draft is in the
    // next dialog.
    await editorTabs.first().click()
    await expect(flow.pickButton).toHaveAttribute('aria-pressed', 'false', { timeout: WAIT_MS })
    await flow.pickButton.click()
    await flow.passClickWindows()
    await flow.pickByClick('#save-label', 'span#save-label ')
    // The draft is Change's, for this element (#530 F11: one per action).
    await flow.chooseAction('Change')
    await expect(flow.dialogField).toHaveValue('kept while away')
    expect(await contextFiles(testProject.path)).toEqual([])
  })

  test('QG-4a: a page whose main thread is blocked for 5 s as the pointer moves still confirms and sends', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    test.setTimeout(90_000)
    const flow = await PickFlow.open(appWithTestProject, windowWithTestProject)
    await new AgentTerminal(windowWithTestProject, flow).start()
    await flow.load(browserServers.sites.static.url('/busy-main-thread.html'))
    await flow.pickButton.click()
    await flow.waitForActive(true)
    await flow.hover('#busy-target', 'button#busy-target ')
    await flow.eval('window.__busy.arm()')
    const box = await flow.rect('#busy-target')
    const tabId = await flow.tabId()
    await mainHook(appWithTestProject, 'pick', 'recordSendOrder')
    // This move blocks the page; the confirm comes while it is busy.
    await flow.move(box.x + 4, box.y + box.height / 2)
    // Owner decisions 2026-12-16: the key selects the outlined element, and again on it opens the menu.
    await flow.ui.selectAndOpenByKey(await flow.highlightBox(), () => flow.key('Return'))
    await expect(flow.actions).toBeVisible({ timeout: WAIT_MS })
    const before = await contextFiles(testProject.path)
    await flow.chooseAction('Ask')
    await flow.dialogField.fill('while busy')
    await flow.dialogSend.click()
    await expect(flow.announcer).toHaveText('Sent Ask to Terminal.', { timeout: WAIT_MS })
    expect((await newCapture(testProject.path, before)).text).toContain('button#busy-target')
    expect(await flow.eval<number>('window.__busy.blocked')).toBeGreaterThanOrEqual(1)
    const order = await mainHook<SentCommand[]>(appWithTestProject, 'pick', 'sendOrder', tabId)
    expect(order.some((c) => PAGE_FUNCTIONS.has(c.method)), 'the log saw the capture reads').toBe(true)
    expect(pageFunctionsWhilePaused(order), 'no page function between Debugger.pause and its resume').toEqual([])
  })
})
