// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Three things that depend on real layout, which jsdom does not have: the
 * width of the Markdown preview (its button and its setting), the text size of
 * a running terminal, and how many recent projects the Home tab shows.
 */
import { mkdir, mkdtemp } from 'fs/promises'
import * as path from 'path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/index'
import { EditorPanelPage } from './pages/editor-panel.page'
import { setGlobalSetting } from './pages/html-preview.comments-ui'
import { ProjectTreePage } from './pages/project-tree.page'
import { TerminalPage } from './pages/terminal.page'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { E2E_TEMP_DIR, removeDirWithRetry } from './fixtures/isolation'
import { closeSettings, openSettings } from './utils/helpers'
import { byTestId } from './utils/locators'
import { clickToolbarAction, readToolbarAction } from './utils/toolbarAction'

test.use({
  testProjectFiles: { 'one.md': `# One\n\n${'word '.repeat(300)}\n`, 'two.md': `# Two\n\n${'word '.repeat(300)}\n` }
})

const FULL_WIDTH = TEST_IDS.TOOLBAR_BTN_FULL_WIDTH

test.describe('Markdown preview width', () => {
  test.afterEach(async ({ windowWithTestProject: page }) => {
    await setGlobalSetting(page, 'markdownPreview', { fullWidth: false })
  })

  test('the button widens one tab, and the setting decides how a new tab starts', async ({
    windowWithTestProject: page,
    appWithTestProject: app
  }) => {
    // Wide enough that the reading width leaves room at the sides
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1800, 900))
    await new TerminalPage(page).close() // the Linux test screen is 1280 wide: no window is wider
    const panel = new EditorPanelPage(page)
    const tree = new ProjectTreePage(page)
    const textWidth = async (): Promise<number> => (await panel.previewPane().locator('p').first().boundingBox())?.width ?? 0
    const pressed = async (): Promise<boolean> => (await readToolbarAction(page, panel.previewToolbar(), FULL_WIDTH)).checked

    await tree.fileRow('one.md').click()
    await panel.waitForReady()
    const reading = await textWidth()
    expect(await pressed()).toBe(false)

    await clickToolbarAction(page, panel.previewToolbar(), FULL_WIDTH)
    await expect.poll(textWidth).toBeGreaterThan(reading + 40)

    await tree.fileRow('two.md').click()
    await expect(panel.previewPane()).toContainText('Two')
    expect(await pressed(), 'the button changes its own tab only').toBe(false)

    await openSettings(page)
    await byTestId(page, TEST_IDS.SETTINGS_TOGGLE_FULL_WIDTH).check()
    await closeSettings(page)
    await expect.poll(pressed, { message: 'an untouched tab follows the setting' }).toBe(true)
    await expect.poll(textWidth).toBeGreaterThan(reading + 40)
  })
})

test.describe('Terminal font size', () => {
  test.afterEach(async ({ windowWithTestProject: page }) => {
    await setGlobalSetting(page, 'terminalPanel', { fontSize: 12 })
  })

  test('a larger size in Settings makes the text of the running terminal larger', async ({ windowWithTestProject: page }) => {
    test.skip(process.platform === 'win32', 'the check asks the shell with stty')
    const terminal = new TerminalPage(page)
    await terminal.open()
    await terminal.waitForReady()
    // What the shell itself believes its size is: rows, then columns
    const size = async (tag: string): Promise<{ rows: number; cols: number }> => {
      await terminal.sendCommand(`echo ${tag}=$(stty size | tr ' ' x)`)
      const pattern = new RegExp(`${tag}=(\\d+)x(\\d+)`)
      const read = async (): Promise<RegExpMatchArray | null> => (await terminal.readScreen()).lines.join('\n').match(pattern)
      await expect.poll(async () => (await read()) !== null, { timeout: 10_000 }).toBe(true)
      const [, rows, cols] = (await read())!
      return { rows: Number(rows), cols: Number(cols) }
    }
    const before = await size('before')

    await openSettings(page)
    await byTestId(page, TEST_IDS.SETTINGS_SELECT_TERMINAL_FONT_SIZE).selectOption('18')
    await closeSettings(page)

    // Larger letters: fewer of them fit, both ways
    let n = 0
    await expect(async () => {
      const after = await size(`after${n++}`)
      expect(after.cols).toBeLessThan(before.cols)
      expect(after.rows).toBeLessThan(before.rows)
    }).toPass({ timeout: 20_000 })
  })
})

test.describe('Recent projects on the Home tab', () => {
  const rows = (page: Page) => page.locator('.recent-project-name')

  test('shows more projects in a taller window and fewer in a smaller one', async ({
    windowWithTestProject: page,
    appWithTestProject: app,
    testProject
  }) => {
    const home = await mkdtemp(path.join(E2E_TEMP_DIR, 'recents-fit-'))
    try {
      const projects = Array.from({ length: 14 }, (_, i) => path.join(home, `project-${i}`))
      for (const project of projects) await mkdir(project)
      await page.evaluate(async (paths) => {
        const api = (window as unknown as { api: { file: { openProjectByPath(r: { projectPath: string }): Promise<string> } } }).api
        for (const projectPath of paths) await api.file.openProjectByPath({ projectPath })
      }, [...projects, testProject.path])
      await page.locator('.welcome-tab').click()
      // The page gets its new height a little after the window: wait for it, so no count is read on the way
      const resize = async (height: number): Promise<void> => {
        await app.evaluate(({ BrowserWindow }, h) => BrowserWindow.getAllWindows()[0].setContentSize(1300, h), height)
        await expect
          .poll(async () => {
            const [, content] = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize())
            return (await page.evaluate(() => window.innerHeight)) - content
          })
          .toBe(0)
        // Two frames: the list measures itself in the first one
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      }

      await resize(950)
      await expect.poll(() => rows(page).count(), { message: 'more than the five of before' }).toBeGreaterThan(5)
      const tall = await rows(page).count()
      await resize(620)
      await expect.poll(() => rows(page).count()).toBeLessThan(tall)
      const last = await rows(page).last().boundingBox()
      expect((last?.y ?? 0) + (last?.height ?? 0), 'the last row is whole').toBeLessThanOrEqual(620)
      await resize(950)
      await expect(rows(page)).toHaveCount(tall)
    } finally {
      await removeDirWithRetry(home)
    }
  })
})
