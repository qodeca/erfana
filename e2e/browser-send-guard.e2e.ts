// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Built-in browser send, the shell guard as the user meets it (spec 025,
 * 025-FR-061, S-23, 025-AC-077): no terminal, a bare shell, `nu.exe`, a
 * wrapper (`ssh`, `sudo`, `tmux`, `screen`), an agent in front of the target
 * terminal, and the dialog at a narrow width.
 *
 * 025-AC-077 covers one terminal session (owner decision, 2026-11-05):
 * Erfana has one terminal – the terminal panel's single session, named
 * "Terminal" as its panel header names it. There is no target chooser (#509):
 * the guard's answers show in the prompt dialog – its field-less form after
 * Explain (plan D31) – with Show terminal or Open terminal.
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
import { BrowserSendUi, SEND_WAIT_MS } from './pages/browser-send.page'

const IS_POSIX = process.platform !== 'win32'

// Pick, key routing and focus moving into the page all follow the page's
// native focus, which ends when the window stops being the OS key window: run
// with the OS-focus lock held exclusive (e2e/fixtures/osFocusLock.ts).
test.use({ needsOsFocus: true })

test.describe('built-in browser send, the shell guard', () => {
  test.skip(!IS_POSIX, 'The foreground is read by name on macOS and Linux; the stand-ins are POSIX links')

  test('025-AC-077 when the target terminal is gone, Change shows Open terminal with focus on it, keeps the dialog and its text and writes nothing', async ({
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

    const banner = send.pick.dialog.getByRole('alert')
    await expect(banner).toContainText('No agent is running in a terminal – no terminal is open. Open one, start your agent there, then send again.')
    const open = send.pick.dialog.getByRole('button', { name: 'Open terminal', exact: true })
    await expect(open).toBeFocused()
    await expect(send.dialogField).toHaveValue('label cut off')
    expect(await send.captureFiles()).toEqual([])
    expect(await send.toastsBesidesProfileOffer()).toEqual([])

    // Open terminal shows the terminal panel and starts a new terminal there; the dialog stays with its text.
    await send.terminal.close()
    await open.click()
    await expect(send.terminalInstance).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect(send.pick.dialog).toBeVisible()
    await expect(send.dialogField).toHaveValue('label cut off')
    // The new terminal runs a shell: main reads it, and the next send meets the shell guard, not "no terminal".
    await send.waitForTarget(/no agent running$/)
    await send.dialogSend.click()
    await expect(send.pick.dialog.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(
      /^No agent is running in Terminal – start your agent there, then send again\.$/
    )
    await expect(send.dialogField).toHaveValue('label cut off')
    expect(await send.captureFiles()).toEqual([])
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
    // And it takes input: the exited shell never could.
    await send.run('echo ERFANA_$((40+2))')
    await send.terminal.waitForOutputLine('ERFANA_42')
  })

  test('025-AC-077 with a bare shell in front, Change and Explain type nothing and show Show terminal with focus on it', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    await send.load(browserServers.sites.static.url('/elements.html'))
    await send.recordToasts()
    const refusal = /^No agent is running in Terminal – start your agent there, then send again\.$/

    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Change', 'label cut off')
    await send.dialogSend.click()
    await expect(send.pick.dialog.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(refusal)
    const show = send.pick.dialog.getByRole('button', { name: 'Show terminal', exact: true })
    await expect(show).toBeFocused()
    await expect(send.dialogField).toHaveValue('label cut off')

    // Show terminal shows the terminal panel; the dialog keeps its text and the refusal.
    await send.terminal.close()
    await show.click()
    await expect(send.terminalInstance).toBeVisible({ timeout: SEND_WAIT_MS })
    await expect(send.pick.dialog).toBeVisible()
    await expect(send.dialogField).toHaveValue('label cut off')
    await expect(send.pick.dialog.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(refusal)
    await send.pick.dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(send.pick.dialog).toHaveCount(0)

    // Explain from the menu: the field-less dialog opens with the refusal, its Show terminal focused (plan D31).
    await send.passClickGuard()
    await send.pickElement('#save-label', 'span#save-label ')
    await send.pick.action('Explain').click()
    await expect(send.pick.dialog.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(refusal)
    await expect(send.pick.dialog.getByRole('textbox')).toHaveCount(0)
    await expect(send.pick.dialog.getByRole('button', { name: 'Show terminal', exact: true })).toBeFocused()

    expect(await send.captureFiles()).toEqual([])
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
    // Nothing reached the shell: the screen shows neither the instruction nor a capture reference.
    const screen = (await send.terminal.readScreen()).lines.join('\n')
    expect(screen).not.toContain('label cut off')
    expect(screen).not.toContain('.erfana/browser/captures')
  })

  test('025-AC-077 with ssh, sudo, tmux or screen in front, a banner offers Send anyway, which types the prompt as one paste and Enter', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers,
    testProject
  }) => {
    const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
    await send.startShell()
    await send.load(browserServers.sites.static.url('/elements.html'))
    const links = test.info().outputPath('wrappers')
    for (const wrapper of ['ssh', 'sudo', 'tmux', 'screen']) {
      const agent = await send.startStubAs(wrapper, links, test.info().outputPath(`${wrapper}.bin`), new RegExp(`· ${wrapper}, target terminal$`))
      await send.pickElement('#save-label', 'span#save-label ')
      const files = await send.captureFiles()
      await send.pick.action('Explain').click()
      // The field-less dialog after Explain (plan D31): the question, and Send anyway as its primary button.
      const banner = send.pick.dialog.getByRole('alert').filter({ hasText: 'Send anyway?' })
      await expect(banner).toContainText(`Terminal is running ${wrapper} – it may not be your agent. Send anyway?`)
      expect(await send.captureFiles()).toEqual(files)
      expect(await agent.received()).toBe('')
      await send.pick.dialog.getByRole('button', { name: 'Send anyway', exact: true }).click()
      expect(await agent.waitForSubmitted()).toContain('Explain the element the user picked')
      await expect(send.pick.dialog).toHaveCount(0)
      await expect(send.pick.actions).toHaveCount(0)
      await send.stopStub()
    }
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
    await expect(send.pick.dialog.locator('.erf-brw-banner')).toHaveCount(0)
    await send.dialogSend.click()
    const all = (await agent.waitForSubmitted(), await agent.received())
    expect(all.startsWith('\x1b[200~')).toBe(true)
    expect(all.indexOf('\x1b[200~', 1)).toBe(-1)
    expect(all.endsWith('\x1b[201~\r')).toBe(true)
    expect(all).toContain('<change>\rlabel cut off\r</change>')
  })

  test('025-AC-077 with nu.exe in front, Explain types nothing and shows Show terminal', async ({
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
    await send.pick.action('Explain').click()
    await expect(send.pick.dialog.getByRole('alert').locator('.erf-brw-banner__text')).toHaveText(
      /^No agent is running in Terminal – start your agent there, then send again\.$/
    )
    await expect(send.pick.dialog.getByRole('button', { name: 'Show terminal', exact: true })).toBeFocused()
    expect(await send.captureFiles()).toEqual([])
    expect(await send.toastsBesidesProfileOffer()).toEqual([])
    expect(await nu.received()).toBe('')
  })

  test('025-AC-077 in a narrow browser tab the pick row holds no target, and the Ask… dialog and its warning fit inside the tab', async ({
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

    await send.pickElement('#save-label', 'span#save-label ')
    await send.openDialog('Ask')
    await expect(send.pick.dialog.locator('.erf-brw-banner')).toContainText('not an agent')
    const tab = (await send.panel.root.boundingBox())!
    const dialog = (await send.pick.dialog.boundingBox())!
    expect(dialog.x).toBeGreaterThanOrEqual(tab.x - 0.5)
    expect(dialog.x + dialog.width).toBeLessThanOrEqual(tab.x + tab.width + 0.5)
  })
})
