// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser send, end to end (spec 025; #509): select an element,
 * choose an action in the Select menu or the prompt dialog, and check what
 * reaches the terminal and the disk – and that nothing visible follows a
 * send (plan D24).
 *
 * The terminal panel runs the stub agent (`fixtures/browser/stub-agent.cjs`),
 * which records every byte it receives, so the tests assert the exact bytes
 * Erfana typed. Erfana's UI is driven by role and accessible name; the page's
 * pointer and keys go through main-side input hooks. Condition-based waits
 * only.
 */
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi, CAPTURES_REL, maskCaptureRefs, PASTE_END, PASTE_START, SEND_WAIT_MS, type StubAgent } from './pages/browser-send.page'

const GOLDEN_DIR = path.join(__dirname, 'fixtures', 'browser')
const IS_POSIX = process.platform !== 'win32'
const MOD = process.platform === 'darwin' ? 'meta' : 'control'

/**
 * What a sent prompt says, with what differs per run masked: the capture names, the per-send fence token, the test
 * server's origin and the element's box in the screenshot (window size and fonts). The box line's shape is checked
 * on its own ({@link expectPosition}) before it is masked.
 */
function maskPrompt(prompt: string, origin: string): string {
  return maskCaptureRefs(prompt)
    .replace(/ERFANA-UNTRUSTED-[0-9a-f]{32}/g, 'ERFANA-UNTRUSTED-{token}')
    .split(origin)
    .join('{origin}')
    .replace(/Position: [^\r\n]*/g, 'Position: {box}')
}

/** The where-to-look block places the element: its box in the screenshot, outlined there. */
function expectPosition(prompt: string): void {
  expect(prompt).toMatch(/Position: x [\d.]+, y [\d.]+, [\d.]+ × [\d.]+ CSS px in a \d+ × \d+ viewport – outlined in the screenshot/)
}

/**
 * Compare a masked prompt with its golden. What was typed is written next to the test's results as the golden file
 * would hold it (`prompt-<id>.actual.txt`), and a mismatch is soft – the test still fails, but every action's prompt
 * is compared and written – so a changed template's goldens can be read off one run.
 */
async function expectGolden(typed: string, origin: string, id: string): Promise<void> {
  expectPosition(typed)
  const masked = maskPrompt(typed, origin)
  await fs.writeFile(test.info().outputPath(`prompt-${id}.actual.txt`), `${masked.replace(/\r/g, '\n')}\n`, 'utf8')
  expect.soft(masked, `the ${id} prompt matches its golden`).toBe(await golden(id))
}

/** The golden rendering of one template, with capture names masked; line breaks as typed (`\r`). */

async function golden(id: string): Promise<string> {
  return (await fs.readFile(path.join(GOLDEN_DIR, `prompt-${id}.golden.txt`), 'utf8')).replace(/\r?\n/g, '\r').replace(/\r$/, '')
}

// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('built-in browser send through the template path', () => {
  test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')

  test('025-AC-032 each action types its rendered template as one bracketed paste and Enter; the deny-rule offer shows once', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()
    // The offer is read from the toast record, not from the screen: it shows as Select mode first turns on (M28) and
    // times out like any toast, so it may be gone again once the first send has been checked.
    const denyOfferTexts = async (): Promise<string[]> =>
      (await send.toastLog()).filter((t) => t.type === 'info' && t.text.includes('Keep your agent out of the browser profile')).map((t) => t.text)
    const denyOffers = async (): Promise<number> => (await denyOfferTexts()).length

    // Explain: no dialog. The deny rule was offered once, as Select mode first turned on.
    await send.pickElement('#save-label', 'span#save-label ')
    await send.pick.chooseAction('Explain')
    const explain = await agent.waitForSubmitted()
    const origin = new URL(browserServers.sites.static.url('/elements.html')).origin
    await expectGolden(explain, origin, 'browser-explain')
    await expect.poll(denyOffers, { message: 'the deny-rule offer showed once' }).toBe(1)
    const [denyOffer] = await denyOfferTexts()
    expect(denyOffer).toContain('.erfana/browser/profile/')
    expect(denyOffer).toContain('Read(./.erfana/browser/profile/**)')

    // Change: a multi-line instruction with a control character and a template token.
    for (const [action, id] of [
      ['Change', 'browser-change'],
      ['Ask', 'browser-ask'],
      ['Prompt', 'browser-prompt']
    ] as const) {
      await agent.reset()
      await send.pickElement('#save-label', 'span#save-label ')
      const field = await send.openDialog(action)
      // The bell (U+0007) reaches the field as typed text; the send must remove it.
      await field.evaluate((el: HTMLTextAreaElement, value: string) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
        setter.call(el, value)
        el.dispatchEvent(new Event('input', { bubbles: true }))
      }, 'label cut off\nkeep it on one line\u0007 {{x}}')
      await expect(field).toHaveValue('label cut off\nkeep it on one line\u0007 {{x}}')
      await send.dialogSend.click()
      const typed = await agent.waitForSubmitted()
      // One paste, one Enter: no marker inside, nothing after the Enter.
      const all = await agent.received()
      expect(all.split(PASTE_START)).toHaveLength(2)
      expect(all.split(PASTE_END)).toHaveLength(2)
      expect(all.endsWith(`${PASTE_END}\r`)).toBe(true)
      expect(typed).not.toContain('\u0007')
      expect(typed).toContain('label cut off\rkeep it on one line {{x}}')
      await expectGolden(typed, origin, id)
      await expect(send.pick.dialog).toHaveCount(0)
    }

    // The offer was made once: the later sends did not repeat it.
    expect(await denyOffers()).toBe(1)
    // Each send referenced files that exist.
    for (const ref of explain.match(/@(\.erfana\/browser\/captures\/\S+)/g) ?? []) {
      await expect(fs.stat(path.join(testProject.path, ref.slice(1)))).resolves.toBeTruthy()
    }
  })
})

/**
 * What a failed send leaves: nothing typed, no capture file, pick mode on, and
 * one more error toast naming `reason`. The toast is left alone: a click on it
 * would move focus out of the browser tab, which closes the panel by design.
 */
async function expectNothingSent(send: BrowserSendUi, agent: StubAgent, reason: RegExp, toastsBefore: number): Promise<void> {
  const failures = async (): Promise<string[]> =>
    (await send.toastLog()).filter((t) => t.type === 'error' && t.text.includes("Couldn't send to your agent")).map((t) => t.text)
  await expect.poll(failures, { timeout: SEND_WAIT_MS }).toHaveLength(toastsBefore + 1)
  expect((await failures())[toastsBefore]).toMatch(reason)
  expect(await agent.received()).toBe('')
  expect(await send.captureFiles()).toEqual([])
  expect((await send.pickState()).active).toBe(true)
}

/**
 * What a failed send from the dialog leaves (#530 slice 6, #dialog-send-error): the reason under the field with the
 * retry words and no toast, the dialog open with its text, nothing typed, no capture file, pick mode on.
 */
async function expectNothingSentInDialog(send: BrowserSendUi, agent: StubAgent, reason: RegExp, text: string, toastsBefore: number): Promise<void> {
  await expect(send.pick.dialogSendError).toHaveText(reason, { timeout: SEND_WAIT_MS })
  await expect(send.pick.dialogSendError).toContainText('Press Send to try again.')
  await expect(send.pick.dialog).toBeVisible()
  await expect(send.dialogField).toHaveValue(text)
  // No new toast: the failure toasts are still the earlier ones.
  expect((await send.toastLog()).filter((t) => t.type === 'error' && t.text.includes("Couldn't send to your agent"))).toHaveLength(toastsBefore)
  expect(await agent.received()).toBe('')
  expect(await send.captureFiles()).toEqual([])
  expect((await send.pickState()).active).toBe(true)
}

test.describe('025-AC-060 a capture that cannot be saved sends nothing', () => {
  test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell; a read-only folder is a POSIX mode')

  for (const fault of ['read-only folder', 'forced write failure'] as const) {
    test(`with a ${fault}, Explain reopens the menu and Change keeps the dialog with its text and the reason under the field; the retry sends the capture held in memory`, async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
      const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
      await send.recordToasts()
      await send.load(browserServers.sites.static.url('/elements.html'))
      // A Linux host without a keyring adds its own row above the page after the load; its coming and going moves
      // the page under the pick and starts the click guard (025-FR-047). Gone first, as on a host with a keyring.
      await send.panel.dismissHostRows()
      const captures = path.join(testProject.path, CAPTURES_REL)
      const arm = async (): Promise<void> => {
        if (fault === 'read-only folder') {
          await fs.mkdir(captures, { recursive: true })
          await fs.chmod(captures, 0o555)
        } else {
          await send.fault('armWriteFailures', 1)
        }
      }
      const disarm = async (): Promise<void> => {
        if (fault === 'read-only folder') await fs.chmod(captures, 0o755).catch(() => undefined)
        else await send.fault('resetFaults')
      }
      const reason =
        fault === 'read-only folder'
          ? /The capture could not be saved: \.erfana\/browser\/captures is read-only/
          : /The capture could not be saved: forced write failure/
      try {
        // Explain: the menu opens again at the element, pick mode stays on.
        await send.pickElement('#save-label', 'span#save-label ')
        const explainCapture = (await send.pickState()).capture!.id
        await arm()
        await send.pick.chooseAction('Explain')
        await expectNothingSent(send, agent, reason, 0)
        await expect(send.pick.actions).toBeVisible()
        await expect(send.pick.actions).toHaveAccessibleName(/^span#save-label, /)
        // The folder is fixed: the retry sends the same capture, not a new one.
        await disarm()
        expect((await send.pickState()).capture?.id).toBe(explainCapture)
        await send.pick.chooseAction('Explain')
        expect(await agent.waitForSubmitted()).toContain('Explain the element the user picked')
        await expect(send.pick.actions).toHaveCount(0)
        expect(await send.captureFiles()).toHaveLength(3)
        await fs.rm(captures, { recursive: true })
        await agent.reset()

        // Change: the dialog stays open with the text.
        await send.pickElement('#save-label', 'span#save-label ')
        const changeCapture = (await send.pickState()).capture!.id
        await send.openDialog('Change', 'label cut off')
        await arm()
        await send.dialogSend.click()
        await expectNothingSentInDialog(send, agent, reason, 'label cut off', 1)
        await disarm()
        expect((await send.pickState()).capture?.id).toBe(changeCapture)
        await send.dialogSend.click()
        expect(await agent.waitForSubmitted()).toContain('<change>\rlabel cut off\r</change>')
        await expect(send.pick.dialog).toHaveCount(0)
      } finally {
        await disarm()
      }
    })
  }

  test('after a Ctrl/Cmd+E pick the page stays frozen through the failure; Esc closes the dialog and the page runs again', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
      await send.recordToasts()
    await send.load(browserServers.sites.static.url('/elements.html'))
    // A Linux host without a keyring adds its own row above the page after the load; its coming and going moves the
    // page under the pick and starts the click guard (025-FR-047). Gone first, as on a host with a keyring.
    await send.panel.dismissHostRows()
    const driver = await send.driver()
    // Ctrl/Cmd+E starts picking; with the pointer on the element, Ctrl/Cmd+E again picks it and freezes the page.
    await driver.key('e', [MOD])
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    // The Select label row takes room above the page as pick mode starts: the page moves under the pointer, and a
    // confirm inside the click guard is dropped (025-FR-047). On a busy machine that move came after the hover, and
    // after the guard was passed, so the key below was dropped (#720): wait for the move itself first.
    await send.pick.settle()
    await driver.hoverSelector('#save-label', 'span#save-label ')
    await send.passClickGuard()
    // Owner decisions 2026-12-16: in Select mode Ctrl/Cmd+E is a confirm key – it selects the outlined element, and
    // again on the selected element opens the menu.
    await send.pick.selectAndOpenByKey((await driver.highlight())?.box ?? null, () => driver.key('e', [MOD]))
    await expect(send.pick.actions).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect.poll(async () => (await send.pickState()).frozen, { timeout: SEND_WAIT_MS }).toBe(true)
    try {
      // The menu (Explain), then the dialog (Change): each failure leaves the page frozen.
      await send.fault('armWriteFailures', 1)
      await send.pick.chooseAction('Explain')
      await expectNothingSent(send, agent, /forced write failure/, 0)
      await expect(send.pick.actions).toBeVisible()
      expect((await send.pickState()).frozen).toBe(true)

      await send.openDialog('Change', 'label cut off')
      await send.fault('armWriteFailures', 1)
      await send.dialogSend.click()
      await expectNothingSentInDialog(send, agent, /forced write failure/, 'label cut off', 1)
      expect((await send.pickState()).frozen).toBe(true)
    } finally {
      await send.fault('resetFaults')
    }
    await send.dialogField.press('Escape')
    await expect(send.pick.dialog).toHaveCount(0)
    await expect.poll(async () => (await send.pickState()).frozen, { timeout: SEND_WAIT_MS }).toBe(false)
    // The page runs: it answers a script again.
    expect(await driver.page.eval<number>('1 + 1')).toBe(2)
    expect(await agent.received()).toBe('')
  })

  test('when the files were written and the terminal write fails, the files are deleted and the same toast shows', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
      await send.recordToasts()
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.pickElement('#save-label', 'span#save-label ')
    await send.failNextTerminalPaste()
    await send.pick.chooseAction('Explain')
    await expectNothingSent(send, agent, /Erfana couldn't type into Terminal/, 0)
    await expect(send.pick.actions).toBeVisible()
    // The retry goes through.
    await send.pick.chooseAction('Explain')
    expect(await agent.waitForSubmitted()).toContain('Explain the element the user picked')
    expect(await send.captureFiles()).toHaveLength(3)
  })

  test('a screenshot that fails at pick confirmation shows a toast naming the reason, opens no menu and keeps pick mode on', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.pick.pickButton.click()
    const driver = await send.driver()
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await send.pick.settle()
    try {
      // The first try and its retry both fail.
      await send.fault('armCaptureFailures', 2)
      const outlined = await driver.hoverSelector('#save-label', 'span#save-label ')
      // Return selects (no capture yet, owner decisions 2026-12-16); Return again on it takes the capture, which fails.
      await send.pick.selectByKey(outlined.box, () => driver.key('Return'))
      await driver.key('Return')
      const toast = send.errorToasts().filter({ hasText: "Couldn't capture this element" })
      await expect(toast).toHaveCount(1, { timeout: SEND_WAIT_MS })
      await expect(toast).toContainText(/\S\. Nothing was sent – pick it again\./)
      await expect(send.pick.actions).toHaveCount(0)
      await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'true')
      expect(await driver.state()).toMatchObject({ active: true, capture: null })
    } finally {
      await send.fault('resetFaults')
    }
  })
})

test.describe('025-AC-070 the send notice and the terminal reveal', () => {
  test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell (macOS and Linux)')

  test('plan D24: after a send nothing visible appears or comes later – no notice, no toast, no buttons; only Open last capture turns on', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const window = windowWithTestProject
    const send = await BrowserSendUi.open(appWithTestProject, window, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()

    await agent.reset()
    await send.pickElement('#save-label', 'span#save-label ')
    await send.parkPointer()
    await expect(send.pick.action('Explain')).toBeFocused()
    await send.pick.pressInMenu('Enter')
    await agent.waitForSubmitted()
    // The send ended in the tab: the capture it wrote is the last one (M16).
    await expect(send.panel.rowButton('Open last capture')).not.toHaveAttribute('aria-disabled', 'true', { timeout: SEND_WAIT_MS })
    // The renderer's timers on Playwright's clock: well past the old notice's 5 s, nothing turns up.
    await window.clock.install()
    await window.clock.runFor(10_000)
    await send.pick.expectNoStatusText('Sent')
    for (const name of ['Show terminal', 'Open capture']) await expect(send.panel.root.getByRole('button', { name, exact: true })).toHaveCount(0)
    await expect(send.pick.actions).toHaveCount(0)
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
    // Select mode stays on after the send.
    await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'true')
    await window.clock.resume()
  })

  test('a send with the terminal collapsed reveals it, keeps focus in the browser tab and draws no outline flash (plan D24); Open last capture opens the context file', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    // Collapse the terminal before the load, so the page is laid out at its final width when picked.
    await send.terminal.close()
    await expect(send.terminalInstance).toBeHidden()
    await send.load(browserServers.sites.static.url('/elements.html'))

    await send.pickElement('#save-label', 'span#save-label ')
    const driver = await send.driver()
    await send.parkPointer()
    await expect(send.pick.action('Explain')).toBeFocused()
    await send.pick.pressInMenu('Enter')
    await agent.waitForSubmitted()
    // The send ended in the tab: the capture it wrote is the last one (M16).
    await expect(send.panel.rowButton('Open last capture')).not.toHaveAttribute('aria-disabled', 'true', { timeout: SEND_WAIT_MS })
    // No flash (plan D24: the post-send flash is gone): with the pointer parked off the page, the sent element is
    // not outlined on the live page, now or after the old flash's 1 s of main's clock.
    await expect(send.pick.actions).toHaveCount(0)
    expect(await driver.highlight()).toBeNull()
    await send.advanceMainClock(1000)
    expect(await driver.highlight()).toBeNull()
    await expect(send.terminalInstance).toBeVisible()
    // Keyboard focus stays in the browser tab: the page has it, not the revealed terminal.
    await expect.poll(() => send.routingFocus(), { timeout: SEND_WAIT_MS }).toBe('page')
    await expect(send.terminalInstance.locator('textarea')).not.toBeFocused()

    // There is no send notice (plan D24): the last capture opens from the second row (M16, #530).
    const contextPath = (await send.captureFiles()).find((name) => name.endsWith('.md'))!
    await send.panel.runAction('Open last capture')
    await expect(send.editorTab(contextPath)).toBeVisible({ timeout: SEND_WAIT_MS })
  })
})
