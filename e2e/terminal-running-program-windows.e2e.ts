// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * E2E, Windows only: Erfana sees the program that runs in a terminal.
 *
 * - #723: in a Git Bash terminal a prompt reaches `tee` and a program an npm
 *   `sh` start script runs, whose parent process has already ended. A bare
 *   Git Bash prompt is still refused.
 * - #382: "Restart terminal" asks first while a silent program runs, and does
 *   not ask at an idle prompt. Nothing is sent through the panel here, so the
 *   prompt's other two signals (Claude Code, recent typing) stay out of it.
 * - #404: a terminal opens in a folder with `&` in its name, in every shell,
 *   and no part of the name runs as a command.
 */
import { test, expect, _electron as electron, type Page } from '@playwright/test'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import * as path from 'path'
import { appWindow } from './fixtures/appWindow'
import { E2E_CHROMIUM_ARGS } from './fixtures/isolation'
import { TerminalPage } from './pages/terminal.page'
import { clickToolbarAction } from './utils/toolbarAction'
import { TEST_IDS, closeApp, createTempUserDataDir, createTestProject, openProject, waitForAppReady } from './utils/helpers'
import type { Api } from '../src/preload/index'

const GIT_BASH = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe')
const CMD = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

/** What npm writes for a command-line tool: an `sh` script that execs node. */
const SEED = {
  'readme.md': '# Test\n',
  'agent.js': "process.stdin.resume(); console.log('AGENT-READY')\n",
  'start-agent': '#!/bin/sh\nexec node agent.js\n'
}

/** Runs `mkdir INJECTED` if any shell parses the name. */
const AMPERSAND_FOLDER = 'R&D & mkdir INJECTED &'

/** Open the seeded project with `shell` as the terminal and run `body` at its prompt. */
async function withTerminal(shell: string, body: (window: Page, terminal: TerminalPage, id: string, folder: string) => Promise<void>, subfolder = ''): Promise<void> {
  const project = await createTestProject(SEED)
  const folder = path.join(project.projectPath, subfolder)
  await mkdir(folder, { recursive: true })
  // openProject waits for a file row.
  await writeFile(path.join(folder, 'readme.md'), SEED['readme.md'])
  const userData = await createTempUserDataDir('running-program')
  const app = await electron.launch({
    args: [path.join(__dirname, '..'), `--user-data-dir=${userData.userDataDir}`, ...E2E_CHROMIUM_ARGS],
    env: { ...process.env, NODE_ENV: 'development', ERFANA_E2E_TEST_HOOKS: '1', SHELL: shell }
  })
  let window: Page | undefined
  try {
    window = await appWindow(app)
    await waitForAppReady(window)
    await openProject(window, folder)
    const terminal = new TerminalPage(window)
    await terminal.open()
    await terminal.waitForPrompt()
    const id = await window.evaluate(async () => {
      const listed = await (globalThis.window.api as Api).terminal.list()
      return listed.success ? listed.terminals[0].id : ''
    })
    await body(window, terminal, id, folder)
  } finally {
    await closeApp(app, window)
    await project.cleanup()
    await userData.cleanup()
  }
}

const sendPrompt = (window: Page, terminalId: string) =>
  window.evaluate((id) => (globalThis.window.api as Api).terminal.sendPrompt({ terminalId: id, text: 'HELLO-PROMPT', submit: true }), terminalId)

/** Type without the panel, so the restart prompt's "recent typing" signal stays off. */
const type = (window: Page, terminalId: string, text: string) =>
  window.evaluate(([id, data]) => (globalThis.window.api as Api).terminal.write(id, data), [terminalId, text] as const)

const restartDialog = (window: Page) => window.getByText('Restart terminal?')

test.describe('A program running in a Windows terminal', () => {
  test.skip(process.platform !== 'win32', 'Windows only')

  test('Git Bash: a prompt reaches tee and an npm-started agent, never the bare shell (#723)', async () => {
    test.skip(!existsSync(GIT_BASH), 'Git for Windows is not installed')
    test.setTimeout(120_000)
    await withTerminal(GIT_BASH, async (window, terminal, id) => {
      expect(await sendPrompt(window, id)).toMatchObject({ outcome: 'refusedShell' })

      await type(window, id, 'tee /dev/null\r')
      await expect(async () => expect(await sendPrompt(window, id)).toMatchObject({ outcome: 'sent', process: 'tee' })).toPass({ timeout: 30_000 })
      // The terminal echoes the prompt once and tee prints it again: it arrived.
      await expect.poll(async () => JSON.stringify(await terminal.readScreen()).split('HELLO-PROMPT').length - 1, { timeout: 15_000 }).toBeGreaterThanOrEqual(2)
      await type(window, id, '\u0003')
      await terminal.waitForPrompt()
      await expect(async () => expect(await sendPrompt(window, id)).toMatchObject({ outcome: 'refusedShell' })).toPass({ timeout: 30_000 })

      await type(window, id, 'sh ./start-agent\r')
      await terminal.waitForOutputLine('AGENT-READY', { timeout: 30_000 })
      expect(await sendPrompt(window, id)).toMatchObject({ outcome: 'sent', process: 'node' })
    })
  })

  for (const [name, shell] of [['PowerShell', POWERSHELL], ['cmd', CMD], ['Git Bash', GIT_BASH]] as const) {
    test(`${name}: opens in a folder with "&" in its name (#404)`, async () => {
      test.skip(!existsSync(shell), `${shell} is not installed`)
      test.setTimeout(120_000)
      await withTerminal(shell, async (window, _terminal, id, folder) => {
        // The shell itself makes a folder where it stands: that is the project folder, whatever its prompt shows.
        await type(window, id, 'mkdir made-here\r')
        await expect.poll(() => existsSync(path.join(folder, 'made-here')), { timeout: 20_000 }).toBe(true)
        expect(readdirSync(folder)).not.toContain('INJECTED')
        expect(readdirSync(path.dirname(folder))).not.toContain('INJECTED')
      }, AMPERSAND_FOLDER)
    })
  }

  for (const [name, shell, command] of [
    ['PowerShell', POWERSHELL, 'node agent.js\r'],
    ['Git Bash', GIT_BASH, 'sh ./start-agent\r']
  ] as const) {
    test(`${name}: Restart asks only while a program runs (#382)`, async () => {
      test.skip(!existsSync(shell), `${shell} is not installed`)
      test.setTimeout(120_000)
      await withTerminal(shell, async (window, terminal, id) => {
        await type(window, id, command)
        await terminal.waitForOutputLine('AGENT-READY', { timeout: 30_000 })
        await clickToolbarAction(window, terminal.header(), TEST_IDS.TERMINAL_BTN_RESTART)
        await expect(restartDialog(window)).toBeVisible({ timeout: 10_000 })
        await window.getByRole('button', { name: 'Cancel' }).click()

        await type(window, id, '\u0003')
        await terminal.waitForPrompt()
        await expect
          .poll(() => window.evaluate((t) => (globalThis.window.api as Api).terminal.getActivity(t), id), { timeout: 20_000 })
          .toMatchObject({ success: true, busy: false, known: true })
        await clickToolbarAction(window, terminal.header(), TEST_IDS.TERMINAL_BTN_RESTART)
        // An idle shell restarts at once: a new terminal id, and no question on the way.
        await expect
          .poll(async () => {
            expect(await restartDialog(window).count()).toBe(0)
            const listed = await window.evaluate(() => (globalThis.window.api as Api).terminal.list())
            return listed.success && listed.terminals.every((t) => t.id !== id) && listed.terminals.length > 0
          }, { timeout: 20_000 })
          .toBe(true)
      })
    })
  }
})
