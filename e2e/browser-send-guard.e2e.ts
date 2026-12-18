// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser send, the shell guard as the user meets it (spec 025,
 * 025-FR-061, 025-AC-077; #530 slice 4): no terminal, a bare shell,
 * `nu.exe`, a wrapper (`ssh`, `sudo`, `tmux`, `screen`), an agent in front of
 * the target terminal, and the dialog at a narrow width.
 *
 * One guard rule (#530, owner decision; SEC-2 accepted): only a bare shell or
 * no terminal refuses – words T1 and T2. A wrapper or an unknown program is
 * typed into like an agent, paste and Enter. There is no "Send anyway".
 *
 * 025-AC-077 covers one terminal session (owner decision, 2026-11-05):
 * Erfana has one terminal – the terminal panel's single session, named
 * "Terminal" as its panel header names it. There is no target chooser (#509).
 * Since #530 slice 6 the guard answers where the send was made: in the modal
 * prompt dialog under the field, the words kept (#dialog-send-error), or –
 * after Explain from the Select menu – as the "Prompt not sent" toast.
 *
 * The app opens a terminal at start, so "no terminal open" is reached
 * through a terminal whose shell exited. An unreadable foreground is not set
 * up here: it is unit-tested in
 * `src/main/services/browser/capture/BrowserTargetStatus.test.ts`, and the
 * 10-second start-up window in `src/main/services/terminalForegroundRead.test.ts`.
 *
 * The stand-ins (`nu.exe`, `ssh`, `sudo`, …) are links of those names to node
 * running the stub agent, so the foreground reads by that name; the stub agent
 * itself runs as `node`, the documented limit (a `node` foreground is typed
 * into). Condition-based waits only.
 */
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi, PASTE_END, PASTE_START } from './pages/browser-send.page'

const IS_POSIX = process.platform !== 'win32'
const SHELL_REFUSAL = 'Terminal shows a shell with nothing running. Start your agent there, then send again.'
const NO_TERMINAL_REFUSAL = 'No terminal is open. Open one, start your agent, then send again.'

// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('built-in browser send, the shell guard', () => {
  test.skip(!IS_POSIX, 'The foreground is read by name on macOS and Linux; the stand-ins are POSIX links')

  test('025-AC-077 when the target terminal is gone, Change answers under the field, keeps the dialog and its text, and writes nothing', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    // The app opens a terminal on start; its shell exits, so no terminal is left to type into.
    await send.startShell()
    await send.run('exit')
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()
    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Change', 'label cut off')
    await send.dialogSend.click()

    await expect(send.pick.dialogSendError).toHaveText(`Prompt not sent. ${NO_TERMINAL_REFUSAL}`)
    await expect(send.pick.dialog.getByRole('button', { name: 'Open terminal' })).toHaveCount(0)
    await expect(send.dialogField).toHaveValue('label cut off')
    expect(await send.captureFiles()).toEqual([])
    expect(await send.toastsBesidesProfileOffer()).toEqual([])

    // Cancel keeps the words as the element's draft: the next Change on it opens on them.
    await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(send.pick.dialog).toHaveCount(0)
    await send.passClickGuard()
    await send.pickElement('#save-label', 'span#save-label ')
    await send.pick.chooseAction('Change')
    await expect(send.dialogField).toHaveValue('label cut off')
  })

  test('025-AC-077 with a bare shell in front, Change answers in the dialog and Explain with the toast; nothing is typed', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()

    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Change', 'label cut off')
    // The context box warns before Send.
    await expect(send.pick.dialogContext).toContainText('not an agent')
    await send.dialogSend.click()
    await expect(send.pick.dialogSendError).toHaveText(`Prompt not sent. ${SHELL_REFUSAL}`)
    await expect(send.dialogField).toHaveValue('label cut off')
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
    await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(send.pick.dialog).toHaveCount(0)

    // Explain from the menu: no dialog, the "Prompt not sent" toast with T1's words.
    await send.passClickGuard()
    await send.pickElement('#save-label', 'span#save-label ')
    await send.pick.chooseAction('Explain')
    await expect
      .poll(async () => (await send.toastsBesidesProfileOffer()).filter((t) => t.type === 'error').map((t) => t.text).join('\n'))
      .toContain(SHELL_REFUSAL)
    await expect(send.pick.dialog).toHaveCount(0)

    expect(await send.captureFiles()).toEqual([])
    // Nothing reached the shell: the screen shows neither the instruction nor a capture reference.
    const screen = (await send.terminal.readScreen()).lines.join('\n')
    expect(screen).not.toContain('label cut off')
    expect(screen).not.toContain('.erfana/browser/captures')
  })

  test('#530 with ssh, sudo, tmux or screen in front, Explain types the prompt as one paste and Enter – no banner, no Send anyway', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()
    const links = test.info().outputPath('wrappers')
    for (const wrapper of ['ssh', 'sudo', 'tmux', 'screen']) {
      const agent = await send.startStubAs(wrapper, links, test.info().outputPath(`${wrapper}.bin`), new RegExp(`· ${wrapper}, target terminal$`))
      await send.pickElement('#save-label', 'span#save-label ')
      await send.pick.chooseAction('Explain')
      const all = (await agent.waitForSubmitted(), await agent.received())
      expect(all.startsWith(PASTE_START)).toBe(true)
      expect(all.indexOf(PASTE_START, 1)).toBe(-1)
      expect(all.endsWith(`${PASTE_END}\r`)).toBe(true)
      expect(all).toContain('Explain the element the user picked')
      await expect(send.pick.dialog).toHaveCount(0)
      await expect(send.pick.actions).toHaveCount(0)
      await send.stopStub()
    }
    await expect(send.window.getByRole('button', { name: 'Send anyway' })).toHaveCount(0)
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
  })

  test('025-AC-077 with an agent (a stub node process) in front, the prompt arrives as one bracketed paste followed by Enter; the dialog shows no warning', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    const agent = await send.startStubAgent(test.info().outputPath('agent-input.bin'))
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Change', 'label cut off')
    await expect(send.pick.dialogContext).toContainText(/Sends to Terminal · /)
    await expect(send.pick.dialogContext).not.toContainText('not an agent')
    await send.dialogSend.click()
    const all = (await agent.waitForSubmitted(), await agent.received())
    expect(all.startsWith('\x1b[200~')).toBe(true)
    expect(all.indexOf('\x1b[200~', 1)).toBe(-1)
    expect(all.endsWith('\x1b[201~\r')).toBe(true)
    expect(all).toContain('<change>\rlabel cut off\r</change>')
  })

  test('025-AC-077 with nu.exe in front, Explain types nothing and shows the shell refusal', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()
    // nu is a shell: with nu.exe in front the target names it as nu (the name compared drops `.exe`) and reads "no agent running".
    const nu = await send.startStubAs('nu.exe', test.info().outputPath('shells'), test.info().outputPath('nu.bin'), /· nu, target terminal, no agent running$/)
    await send.pickElement('#save-label', 'span#save-label ')
    await send.pick.chooseAction('Explain')
    await expect
      .poll(async () => (await send.toastsBesidesProfileOffer()).filter((t) => t.type === 'error').map((t) => t.text).join('\n'))
      .toContain(SHELL_REFUSAL)
    await expect(send.pick.dialog).toHaveCount(0)
    expect(await send.captureFiles()).toEqual([])
    expect(await nu.received()).toBe('')
  })

  test('025-AC-077 in a narrow browser tab the pick row holds no target, and the modal Ask dialog and its warning fit inside the window', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    await send.ui.setPanelWidth(send.panel, 360)
    await send.load(browserServers.sites.static.url('/elements.html'))
    await expect(send.pick.row.getByRole('button', { name: /target terminal/ })).toHaveCount(0)

    // The first Select-mode turn-on shows the deny-rule offer; in a tab this narrow its toast reaches into the page
    // area, and the page shows its still picture until the toast is gone – close it before the pick.
    await send.pick.pickButton.click()
    await send.dismissProfileOffer()
    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Ask')
    await expect(send.pick.dialogContext).toContainText('not an agent')
    // The dialog is the window's, centred over it (#530 slice 6), not the tab's.
    const viewport = await send.window.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    const dialog = (await send.window.getByRole('dialog', { name: 'Ask' }).boundingBox())!
    expect(dialog.x).toBeGreaterThanOrEqual(-0.5)
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(viewport.width + 0.5)
    expect(dialog.y + dialog.height).toBeLessThanOrEqual(viewport.height + 0.5)
  })
})
