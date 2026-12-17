// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A prompt reaches an agent that is running, however it was started (#530
 * slice 4, N2): the wrong "no agent running" refusal is gone, and every send
 * is one bracketed paste followed by Enter – from the built-in browser and
 * from the HTML preview alike (D9; D33 retired).
 *
 * The agent is the stub agent (`fixtures/browser/stub-agent.cjs`, run by
 * node), which records every byte it receives, so the test reads exactly what
 * Erfana typed. It is started in three shapes:
 *
 * - **direct** – `node stub-agent.cjs`, the program in front by its own name;
 * - **a launcher script** – a `#!/bin/sh` script that runs node without
 *   `exec`, so the terminal's foreground process group is led by `sh` and
 *   node-pty names the shell. This is the shape that was refused (N2,
 *   h1-launcher); main now walks to the program the launcher started;
 * - **a fresh terminal** – Restart, then the agent typed in at once. Typed
 *   input ends the 10-second start-up window, so the read is the program. An
 *   agent started by the shell's rc file inside that window is unit-tested
 *   (`src/main/services/terminalForegroundRead.launcher.test.ts`).
 *
 * POSIX only: the launcher shape and the foreground-by-name read are macOS
 * and Linux. Condition-based waits only.
 */
import * as fs from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import * as path from 'node:path'
import { test, expect } from './fixtures/browserHarness'
import { BrowserSendUi, PASTE_END, PASTE_START, SEND_WAIT_MS, StubAgent } from './pages/browser-send.page'
import { CommentChrome, clickElement, openCommentPage } from './pages/html-preview.comments-ui'
import { HtmlPreviewPage, PREVIEW_BUDGET_MS } from './pages/html-preview.page'
import { selectModeTab } from './pages/select-mode.page'

const IS_POSIX = process.platform !== 'win32'
const STUB_AGENT = path.join(__dirname, 'fixtures', 'browser', 'stub-agent.cjs')
const CORPUS = path.join(__dirname, 'fixtures', 'html-preview-corpus', 'comments')
const STATIC = 'comments/static-design/index.html'
const STATIC_TITLE = '-HPC-STATIC-'
const STATIC_TARGET = HtmlPreviewPage.target(STATIC)

type Shape = 'direct' | 'launcher' | 'fresh terminal'
const SHAPES: readonly Shape[] = ['direct', 'launcher', 'fresh terminal']

test.use({ needsOsFocus: true })

/** Write a non-exec `#!/bin/sh` launcher for the stub agent: `sh` stays the group leader, node its child. */
async function writeLauncher(dir: string): Promise<string> {
  await fs.mkdir(dir, { recursive: true })
  const launcher = path.join(dir, 'agent-launcher.sh')
  // No `exec`: the shell waits for node, as npm-style launchers do.
  await fs.writeFile(launcher, `#!/bin/sh\n"${process.execPath}" "${STUB_AGENT}" "$1"\nstatus=$?\nexit $status\n`, { mode: 0o755 })
  return launcher
}

/** Start the stub agent in the terminal panel in `shape` and wait until main reads node in front. */
async function startAgent(send: BrowserSendUi, shape: Shape, recordFile: string): Promise<StubAgent> {
  if (shape === 'direct') return send.startStubAgent(recordFile)
  await send.terminal.open()
  if (shape === 'fresh terminal') await send.terminal.restart()
  const command =
    shape === 'launcher'
      ? `"${await writeLauncher(test.info().outputPath('launcher'))}" "${recordFile}"`
      : `"${process.execPath}" "${STUB_AGENT}" "${recordFile}"`
  await send.terminal.sendCommand(command)
  await send.terminal.waitForOutputLine(`STUB-AGENT-READY ${path.basename(recordFile)}`, { timeout: SEND_WAIT_MS })
  // The launcher's group leader is `sh`: before #530 this read "no agent running".
  await send.waitForTarget(/· node, target terminal$/)
  return new StubAgent(recordFile)
}

/** One bracketed paste, then exactly one Enter, nothing else. */
async function expectPasteAndEnter(agent: StubAgent, text: RegExp): Promise<void> {
  await agent.waitForSubmitted()
  const all = await agent.received()
  expect(all.startsWith(PASTE_START)).toBe(true)
  expect(all.indexOf(PASTE_START, 1)).toBe(-1)
  expect(all.endsWith(`${PASTE_END}\r`)).toBe(true)
  expect(all).toMatch(text)
}

test.describe('#530 a prompt reaches a running agent: paste and Enter', () => {
  test.skip(!IS_POSIX, 'The launcher shape and the foreground read by name are macOS and Linux')

  for (const shape of SHAPES) {
    test(`browser Explain to an agent started ${shape === 'fresh terminal' ? 'in a fresh terminal' : shape === 'launcher' ? 'by a launcher script' : 'directly'}`, async ({
      appWithTestProject,
      windowWithTestProject,
      browserServers,
      testProject
    }) => {
      const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
      const agent = await startAgent(send, shape, test.info().outputPath('agent-input.bin'))
      await send.load(browserServers.sites.static.url('/elements.html'))
      await send.recordToasts()
      await send.pickElement('#save-label', 'span#save-label ')
      await send.pick.chooseAction('Explain')

      await expectPasteAndEnter(agent, /Explain the element the user picked/)
      await expect(send.pick.dialog).toHaveCount(0)
      expect(await send.toastsBesidesProfileOffer()).toEqual([])
    })
  }
})

test.describe('#530 HTML preview Explain reaches a running agent: paste and Enter', () => {
  test.skip(!IS_POSIX, 'The launcher shape and the foreground read by name are macOS and Linux')
  test.use({ testProjectFiles: { [STATIC]: readFileSync(path.join(CORPUS, 'static-design', 'index.html'), 'utf-8'), 'notes.md': '# Notes\n' } })

  for (const shape of ['direct', 'launcher'] as const) {
    test(`Explain to an agent started ${shape === 'launcher' ? 'by a launcher script' : 'directly'}`, async ({
      appWithTestProject,
      windowWithTestProject,
      testProject
    }) => {
      const send = await BrowserSendUi.open(appWithTestProject, windowWithTestProject, testProject.path)
      const agent = await startAgent(send, shape, test.info().outputPath('agent-input.bin'))
      await send.recordToasts()

      const preview = new HtmlPreviewPage(windowWithTestProject, appWithTestProject)
      const chrome = new CommentChrome(windowWithTestProject, preview, 'index.html')
      const panelId = await openCommentPage(preview, appWithTestProject, STATIC, STATIC_TITLE)
      const tab = selectModeTab.html(chrome, appWithTestProject, panelId, STATIC_TARGET)
      await tab.on()
      await clickElement(appWithTestProject, 'team-copy', 'left', STATIC_TARGET)
      await expect(tab.menu()).toBeVisible({ timeout: PREVIEW_BUDGET_MS })
      await tab.choose('Explain')

      await expect(tab.announcer()).toHaveText(/^Sent Explain to /, { timeout: PREVIEW_BUDGET_MS })
      await expectPasteAndEnter(agent, /p#team-copy/)
      expect(await send.toastsBesidesProfileOffer()).toEqual([])
    })
  }
})
