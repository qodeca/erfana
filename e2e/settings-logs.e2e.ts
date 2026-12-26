// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * E2E tests for the "Logs folder" feature in the Settings overlay.
 *
 * Verifies the Logging section displays the logs folder path
 * and provides an "Open" button to reveal the folder.
 */

import { sep } from 'node:path'

import { test, expect } from './fixtures/index'
import { TEST_IDS } from '../src/renderer/src/constants/testids'
import { byTestId } from './utils/locators'
import { openSettings } from './utils/helpers'

test.describe('Settings overlay – Logs folder', () => {
  test('should display the Logging section with logs folder path', async ({ window }) => {
    await openSettings(window)

    // Verify the Logging section is visible
    const loggingSection = byTestId(window, TEST_IDS.SETTINGS_SECTION_LOGGING)
    await expect(loggingSection).toBeVisible()

    // Verify the logs folder path is displayed and contains the expected path segment
    const logsFolderPath = byTestId(window, TEST_IDS.SETTINGS_LOGS_FOLDER_PATH)
    await expect(logsFolderPath).toBeVisible()
    // Use platform separator – macOS/Linux render `.erfana/logs`,
    // Windows renders `.erfana\logs`.
    await expect(logsFolderPath).toContainText(`.erfana${sep}logs`)
  })

  test('should open the logs folder from the Open button', async ({ app, window }) => {
    // Record the request instead of opening the folder: a real Explorer or Finder window stays in front of Erfana
    // for the rest of the run and takes the real mouse clicks of later tests (#693).
    await app.evaluate(({ shell }) => {
      const g = globalThis as unknown as { __openedPaths: string[] }
      g.__openedPaths = []
      shell.openPath = async (target: string) => {
        g.__openedPaths.push(target)
        return ''
      }
    })
    await openSettings(window)

    // Verify the Open button exists and is enabled
    const openLogsBtn = byTestId(window, TEST_IDS.SETTINGS_BTN_OPEN_LOGS)
    await expect(openLogsBtn).toBeVisible()
    await expect(openLogsBtn).toBeEnabled()

    // The button asks the system for the folder that the section shows
    const logsFolderPath = byTestId(window, TEST_IDS.SETTINGS_LOGS_FOLDER_PATH)
    // The path is empty until the main process has answered
    await expect(logsFolderPath).toContainText(`.erfana${sep}logs`)
    const shown = (await logsFolderPath.innerText()).trim()
    await openLogsBtn.click()
    await expect
      .poll(() => app.evaluate(() => (globalThis as unknown as { __openedPaths: string[] }).__openedPaths))
      .toEqual([shown])

    // After clicking, the settings overlay should still be visible (no crash, no unexpected close)
    const settingsOverlay = byTestId(window, TEST_IDS.SETTINGS_OVERLAY)
    await expect(settingsOverlay).toBeVisible()
  })
})
