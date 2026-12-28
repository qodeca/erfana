// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The quit sequence runs to its end (#305).
 *
 * Electron emits a second `before-quit` when the quit-confirm handler destroys the
 * window (`window-all-closed` -> `app.quit()`). If that one is not prevented, the
 * app quits a millisecond after the shutdown started and the disposers never
 * finish. Both ways of quitting must therefore reach the last log line the
 * shutdown writes before `app.exit(0)`, with the terminal service disposed first.
 */

import * as fs from 'fs'
import * as path from 'path'
import type { ElectronApplication, Page } from '@playwright/test'
import { test, expect } from './fixtures/index'
import { DialogPage } from './pages/dialog.page'
import { KeyboardHelper } from './pages/keyboard.helper'
import { MonacoPage } from './pages/monaco.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'
import { TerminalPage } from './pages/terminal.page'
import { appMainLogPath, LogTail } from './fixtures/logTail'
import { APP_EXIT_TIMEOUT_MS } from './fixtures/isolation'

const TERMINAL_DISPOSED = /TerminalService disposed/
const DISPOSERS_DONE = /App quit: disposers done, exiting/

/** Resolves once the app's process has exited. */
function whenExited(app: ElectronApplication): Promise<void> {
  const child = app.process()
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve()
  return new Promise<void>((resolve) => child.once('exit', () => resolve()))
}

const BEFORE_QUIT_MARK = 'prevented='

/**
 * Records, in a file, whether each `before-quit` was prevented by the time every
 * listener ran. The listener is registered after the app's own, so it sees the
 * verdict. A file (written synchronously) survives the exit that follows.
 */
async function watchBeforeQuit(app: ElectronApplication, homeDir: string): Promise<() => string[]> {
  const file = path.join(homeDir, 'before-quit-events.log')
  await app.evaluate(
    ({ app: electronApp }, { target, mark }) => {
      const fs = process.getBuiltinModule('fs')
      electronApp.on('before-quit', (event) => {
        fs.appendFileSync(target, `${mark}${String(event.defaultPrevented)}\n`)
      })
    },
    { target: file, mark: BEFORE_QUIT_MARK }
  )
  return () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf-8').split('\n').filter(Boolean) : [])
}

async function expectShutdownRanToTheEnd(log: LogTail, exited: Promise<void>): Promise<void> {
  await log.waitFor(TERMINAL_DISPOSED, { timeout: APP_EXIT_TIMEOUT_MS })
  await log.waitFor(DISPOSERS_DONE, { timeout: APP_EXIT_TIMEOUT_MS })
  let done = false
  void exited.then(() => {
    done = true
  })
  await expect.poll(() => done, { timeout: APP_EXIT_TIMEOUT_MS }).toBe(true)
}

/** Every before-quit that reached the listeners must have been prevented. */
function expectEveryBeforeQuitPrevented(seen: string[]): void {
  expect(seen.length).toBeGreaterThan(0)
  expect(seen.filter((line) => line !== 'prevented=true')).toEqual([])
}

test.describe('quit shutdown', () => {
  test('closing the window runs every disposer before the app exits', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    homeDir
  }) => {
    const terminalPage = new TerminalPage(window)
    await terminalPage.open()
    await terminalPage.waitForPrompt()

    const exited = whenExited(app)
    const beforeQuits = await watchBeforeQuit(app, homeDir)
    const log = new LogTail(appMainLogPath(homeDir))
    await log.mark()

    // Close from the main process: the window's close handler asks the renderer to
    // confirm, and on "proceed" destroys the window and calls app.quit() – which
    // makes window-all-closed call app.quit() again (two before-quit events).
    // Playwright's window.close() goes through Target.closeTarget and skips all of it.
    await app
      .evaluate(async ({ BrowserWindow }) => {
        await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
        BrowserWindow.getAllWindows()[0]?.close()
      })
      .catch(() => undefined)

    await expectShutdownRanToTheEnd(log, exited)
    expectEveryBeforeQuitPrevented(beforeQuits())
  })

  test('app.quit() runs every disposer before the app exits', async ({
    appWithTestProject: app,
    windowWithTestProject: window,
    homeDir
  }) => {
    const terminalPage = new TerminalPage(window)
    await terminalPage.open()
    await terminalPage.waitForPrompt()

    const exited = whenExited(app)
    const beforeQuits = await watchBeforeQuit(app, homeDir)
    const log = new LogTail(appMainLogPath(homeDir))
    await log.mark()

    void app.evaluate(async ({ app: electronApp }) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      return electronApp.quit()
    }).catch(() => undefined)

    await expectShutdownRanToTheEnd(log, exited)
    expectEveryBeforeQuitPrevented(beforeQuits())
  })
})

/**
 * The whole way of the question about unsaved text: main asks the window, the window shows the box, and the answer
 * goes back to main. The unit tests replace the message between the two, so only this sees it when that is lost –
 * main then quits at once and the text is gone.
 */
test.describe('quit with unsaved text', () => {
  const BEFORE = '# Notes\n\nFirst words.\n'
  test.use({ testProjectFiles: { 'notes.md': BEFORE } })

  /** Leaves unsaved text in the source tab of notes.md, then asks the app to quit, as the menu does. */
  async function quitWithUnsavedText(app: ElectronApplication, page: Page): Promise<DialogPage> {
    const tree = new ProjectTreePage(page)
    const monaco = new MonacoPage(page, new KeyboardHelper(page))
    await tree.runContextMenuAction(tree.fileRow('notes.md'), 'Open as source')
    await monaco.waitForReady()
    await monaco.placeCursorAfter('First words.')
    await page.keyboard.insertText(' Unsaved words.')
    await expect(new TabBarPage(page).dirtyDot('notes.md')).toBeVisible()
    void app.evaluate(async ({ app: electronApp }) => {
      await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
      return electronApp.quit()
    }).catch(() => undefined)
    const dialog = new DialogPage(page)
    await dialog.waitForUnsavedChanges('notes.md')
    return dialog
  }

  test('Save writes the text, then the app exits', async ({ appWithTestProject: app, windowWithTestProject: page, testProject }) => {
    const exited = whenExited(app)
    const file = path.join(testProject.path, 'notes.md')
    const dialog = await quitWithUnsavedText(app, page)
    expect(fs.readFileSync(file, 'utf-8'), 'nothing is written before the answer').toBe(BEFORE)

    await dialog.answerUnsavedChanges('Save')
    await exited
    expect(fs.readFileSync(file, 'utf-8')).toBe('# Notes\n\nFirst words. Unsaved words.\n')
  })

  test('Cancel keeps the app and the text', async ({ appWithTestProject: app, windowWithTestProject: page }) => {
    const dialog = await quitWithUnsavedText(app, page)

    await dialog.answerUnsavedChanges('Cancel')
    await dialog.waitForClosed()
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('Unsaved words.')
    expect(app.process().exitCode).toBeNull()
  })
})
