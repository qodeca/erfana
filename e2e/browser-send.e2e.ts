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
    const denyOffer = send.infoToasts().filter({ hasText: 'Keep your agent out of the browser profile' })
    const denyOffers = async (): Promise<number> =>
      (await send.toastLog()).filter((t) => t.type === 'info' && t.text.includes('Keep your agent out of the browser profile')).length

    // Explain: no dialog; the first send in the project offers the deny rule.
    await send.pickElement('#save-label', 'span#save-label ')
    await send.pick.action('Explain').click()
    const explain = await agent.waitForSubmitted()
    expect(maskCaptureRefs(explain)).toBe(await golden('browser-explain'))
    await expect(denyOffer).toHaveCount(1)
    expect(await denyOffers()).toBe(1)
    await expect(denyOffer).toContainText('.erfana/browser/profile/')
    await expect(denyOffer).toContainText('Read(./.erfana/browser/profile/**)')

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
      expect(maskCaptureRefs(typed)).toBe(await golden(id))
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

test.describe('025-AC-060 a capture that cannot be saved sends nothing', () => {
  test.skip(!IS_POSIX, 'The stub agent is a node program in front of a POSIX shell; a read-only folder is a POSIX mode')

  for (const fault of ['read-only folder', 'forced write failure'] as const) {
    test(`with a ${fault}, Explain reopens the menu and Change keeps the dialog with its text; the retry sends the capture held in memory`, async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
      const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
      await send.recordToasts()
      await send.load(browserServers.sites.static.url('/elements.html'))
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
        await send.pick.action('Explain').click()
        await expectNothingSent(send, agent, reason, 0)
        await expect(send.pick.actions).toBeVisible()
        await expect(send.pick.chip).toContainText('span#save-label, ')
        // The folder is fixed: the retry sends the same capture, not a new one.
        await disarm()
        expect((await send.pickState()).capture?.id).toBe(explainCapture)
        await send.pick.action('Explain').click()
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
        await expectNothingSent(send, agent, reason, 1)
        await expect(send.pick.dialog).toBeVisible()
        await expect(send.dialogField).toHaveValue('label cut off')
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
    const driver = await send.driver()
    // Ctrl/Cmd+E starts picking; with the pointer on the element, Ctrl/Cmd+E again picks it and freezes the page.
    await driver.key('e', [MOD])
    await expect.poll(async () => (await driver.state()).active, { timeout: SEND_WAIT_MS }).toBe(true)
    await driver.hoverSelector('#save-label', 'span#save-label ')
    await driver.key('e', [MOD])
    await expect(send.pick.actions).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect.poll(async () => (await send.pickState()).frozen, { timeout: SEND_WAIT_MS }).toBe(true)
    try {
      // The menu (Explain), then the dialog (Change): each failure leaves the page frozen.
      await send.fault('armWriteFailures', 1)
      await send.pick.action('Explain').click()
      await expectNothingSent(send, agent, /forced write failure/, 0)
      await expect(send.pick.actions).toBeVisible()
      expect((await send.pickState()).frozen).toBe(true)

      await send.openDialog('Change', 'label cut off')
      await send.fault('armWriteFailures', 1)
      await send.dialogSend.click()
      await expectNothingSent(send, agent, /forced write failure/, 1)
      await expect(send.pick.dialog).toBeVisible()
      await expect(send.dialogField).toHaveValue('label cut off')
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
    await send.pick.action('Explain').click()
    await expectNothingSent(send, agent, /Erfana couldn't type into Terminal/, 0)
    await expect(send.pick.actions).toBeVisible()
    // The retry goes through.
    await send.pick.action('Explain').click()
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
    try {
      // The first try and its retry both fail.
      await send.fault('armCaptureFailures', 2)
      await driver.hoverSelector('#save-label', 'span#save-label ')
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

  test('plan D24: after a send nothing visible appears or comes later – no notice, no toast, no buttons; the polite region says it once', async ({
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
    await window.keyboard.press('Enter')
    await agent.waitForSubmitted()
    await expect(send.announcer).toHaveText('Sent Explain to Terminal.', { timeout: SEND_WAIT_MS })
    // The renderer's timers on Playwright's clock: well past the old notice's 5 s, nothing turns up.
    await window.clock.install()
    await window.clock.runFor(10_000)
    await expect(send.pick.status).not.toContainText('Sent')
    for (const name of ['Show terminal', 'Open capture']) await expect(send.panel.root.getByRole('button', { name, exact: true })).toHaveCount(0)
    await expect(send.pick.actions).toHaveCount(0)
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
    // Select mode stays on after the send.
    await expect(send.pick.pickButton).toHaveAttribute('aria-pressed', 'true')
    await window.clock.resume()
  })

  test('a send with the terminal collapsed reveals it, keeps focus in the browser tab and draws no outline flash (plan D24); More › Open last capture opens the context file', async ({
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
    await windowWithTestProject.keyboard.press('Enter')
    await agent.waitForSubmitted()
    await expect(send.announcer).toHaveText('Sent Explain to Terminal.', { timeout: SEND_WAIT_MS })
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

    // There is no send notice (plan D24): the last capture opens from More (M16).
    const contextPath = (await send.captureFiles()).find((name) => name.endsWith('.md'))!
    await send.panel.chooseMore(/^Open last capture/)
    await expect(send.editorTab(contextPath)).toBeVisible({ timeout: SEND_WAIT_MS })
  })
})
