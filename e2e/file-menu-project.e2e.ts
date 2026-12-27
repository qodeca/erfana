// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * File > Open project and File > Change project, in the real application menu:
 * the item follows the project, and choosing it runs the window's own action.
 *
 * @see src/main/menuProjectItems.ts
 */
import { mkdtemp, writeFile } from 'fs/promises'
import * as path from 'path'
import type { ElectronApplication } from '@playwright/test'
import { stubDialog } from 'electron-playwright-helpers'
import { test, expect } from './fixtures/index'
import { ProjectTreePage } from './pages/project-tree.page'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { E2E_TEMP_DIR, removeDirWithRetry } from './fixtures/isolation'
import { byTestId } from './utils/locators'

const shown = (app: ElectronApplication): Promise<string[]> =>
  app.evaluate(({ Menu }) =>
    (Menu.getApplicationMenu()?.items.find((item) => item.label === 'File')?.submenu?.items ?? [])
      .filter((item) => item.visible && / project$/.test(item.label))
      .map((item) => item.label)
  )

/** Click a File item as a mouse user would. */
const choose = (app: ElectronApplication, label: string): Promise<void> =>
  app.evaluate(async ({ Menu, BrowserWindow }, name) => {
    await new Promise<void>((resolve) => setImmediate(resolve)) // #547: off the inspector interrupt
    const file = Menu.getApplicationMenu()?.items.find((item) => item.label === 'File')
    const item = file?.submenu?.items.find((entry) => entry.label === name)
    if (item === undefined) throw new Error(`File > ${name} is missing`)
    const window = BrowserWindow.getAllWindows()[0]
    item.click({ triggeredByAccelerator: false } as unknown as KeyboardEvent, window, window.webContents)
  }, label)

test('File > Change project opens another project, and after a close it is Open project', async ({
  windowWithTestProject: page,
  appWithTestProject: app
}) => {
  const other = await mkdtemp(path.join(E2E_TEMP_DIR, 'file-menu-'))
  try {
    await writeFile(path.join(other, 'other.md'), '# Other\n', 'utf-8')
    const tree = new ProjectTreePage(page)
    await expect.poll(() => shown(app)).toEqual(['Change project'])

    await stubDialog(app, 'showOpenDialog', { filePaths: [other], canceled: false })
    await choose(app, 'Change project')
    await tree.waitForFile('other.md')
    expect(await shown(app)).toEqual(['Change project'])

    await byTestId(page, TEST_IDS.PROJECT_TREE_BTN_CLOSE).click()
    await expect.poll(() => shown(app)).toEqual(['Open project'])
    // The menu changes when main has closed the project; the window finishes a moment later, and until then it ignores the menu as its own button does
    await tree.waitForFileGone('other.md')
    await expect(tree.openProjectButton()).toBeEnabled()
    await choose(app, 'Open project')
    await tree.waitForFile('other.md')
    await expect.poll(() => shown(app)).toEqual(['Change project'])
  } finally {
    await page.evaluate(() => (window as unknown as { api: { file: { closeProject(): Promise<boolean> } } }).api.file.closeProject())
    await removeDirWithRetry(other)
  }
})
