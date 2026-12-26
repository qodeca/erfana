// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * E2E: the terminal's screenshot buttons on Linux, in an X11 session.
 *
 * Regression: Linux used to report "not supported", so the three buttons were
 * missing. A Wayland session needs a real desktop to answer its dialogs, and is
 * covered by `scripts/linux-package/smoke.mjs --desktop`.
 */
import { expect, _electron as electron } from '@playwright/test'
import { appWindow } from './fixtures/appWindow'
import { test } from './fixtures/index'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  TEST_IDS,
  byTestId,
  waitForTestId,
  waitForAppReady,
  openProject,
  closeApp,
  createTestProject,
  createTempUserDataDir
} from './utils/helpers'
import { E2E_CHROMIUM_ARGS } from './fixtures/isolation'
import { IS_LINUX_CONTAINER } from './utils/linux-container'

/** The app's own folder in the shared temp folder (`src/main/utils/privateTempDir.ts`). */
const PICTURES = path.join(os.tmpdir(), `erfana-${process.getuid?.()}`)
const pictures = (): string[] =>
  (fs.existsSync(PICTURES) ? fs.readdirSync(PICTURES) : []).filter((name) => /^erfana-screenshot-\d+\.png$/.test(name))

test.describe('Screenshots on Linux (X11)', () => {
  test('captures the screen from the terminal header', async () => {
    test.skip(!IS_LINUX_CONTAINER, 'needs the virtual X11 screen of the Linux container')
    test.setTimeout(90_000)
    const { projectPath, cleanup: cleanupProject } = await createTestProject({ 'a.md': '# A\n' })
    const { userDataDir, cleanup: cleanupUserData } = await createTempUserDataDir('linux-screenshot')
    const electronApp = await electron.launch({
      args: [path.join(__dirname, '..'), `--user-data-dir=${userDataDir}`, ...E2E_CHROMIUM_ARGS],
      env: { ...process.env, NODE_ENV: 'development' }
    })
    let window: Awaited<ReturnType<typeof electronApp.firstWindow>> | undefined
    try {
      window = await appWindow(electronApp)
      await waitForAppReady(window)
      await openProject(window, projectPath)
      const terminal = byTestId(window, TEST_IDS.TERMINAL_INSTANCE)
      if ((await terminal.count()) === 0) await byTestId(window, TEST_IDS.ACTIVITY_BAR_BTN_TERMINAL).click()
      await waitForTestId(window, TEST_IDS.TERMINAL_INSTANCE, { timeout: 15_000 })

      for (const id of [TEST_IDS.TERMINAL_BTN_CAPTURE_WINDOW, TEST_IDS.TERMINAL_BTN_CAPTURE_AREA]) {
        await expect(byTestId(window, id)).toBeVisible()
      }
      const before = new Set(pictures())
      await byTestId(window, TEST_IDS.TERMINAL_BTN_CAPTURE_SCREEN).click()
      const fresh = (): string | undefined => pictures().find((name) => !before.has(name))
      await expect.poll(fresh, { timeout: 30_000 }).toBeTruthy()
      const file = path.join(PICTURES, fresh() as string)
      try {
        await expect.poll(() => fs.readFileSync(file).subarray(1, 4).toString('latin1')).toBe('PNG')
        // Regression: every user of the machine could read a picture straight in /tmp.
        expect(fs.statSync(PICTURES).mode & 0o777).toBe(0o700)
        // A PNG's width and height are at bytes 16 and 20.
        const png = fs.readFileSync(file)
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1920, 1080])
      } finally {
        fs.rmSync(file, { force: true })
      }
    } finally {
      await closeApp(electronApp, window)
      await cleanupProject()
      await cleanupUserData()
    }
  })
})
