// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Settings → Import tools Page Object Model (#250).
 *
 * Each format row carries `data-format` (`pdf` / `office` / `images`) and
 * `data-state` (`checking` / `unchecked` / `ready` / `missing` / `unsafe`), so a spec can wait for the
 * first detection result without reading styling.
 *
 * The results of Copy and Check again are toasts (T9–T14, #530 A28), not a
 * line in the section: {@link ImportToolsPage.resultToast} finds one by its
 * title and message.
 *
 * @see src/renderer/src/components/Settings/sections/ImportToolsSection.tsx
 */

import { Page, Locator, expect } from '@playwright/test'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { byTestId } from '../utils/locators'
import { anyToast } from '../utils/toast'

export type ImportFormat = 'pdf' | 'office' | 'images'
export type ImportFormatState = 'checking' | 'unchecked' | 'ready' | 'missing' | 'unsafe'

export class ImportToolsPage {
  constructor(private readonly page: Page) {}

  section(): Locator {
    return byTestId(this.page, TEST_IDS.SETTINGS_SECTION_IMPORT_TOOLS)
  }

  row(format: ImportFormat): Locator {
    return this.section().locator(
      `[data-testid="${TEST_IDS.SETTINGS_IMPORT_TOOL_STATUS}"][data-format="${format}"]`
    )
  }

  recheckButton(): Locator {
    return byTestId(this.page, TEST_IDS.SETTINGS_BTN_IMPORT_TOOLS_RECHECK)
  }

  /**
   * A result toast by its title, and its message when given (the design's
   * T9–T14 table: e.g. "Check complete" / "LibreOffice found.").
   */
  resultToast(title: string, message?: string | RegExp): Locator {
    const titled = anyToast(this.page).filter({ has: this.page.locator('.toast-title', { hasText: title }) })
    if (message === undefined) return titled
    return titled.filter({ has: byTestId(this.page, TEST_IDS.TOAST_MESSAGE).filter({ hasText: message }) })
  }

  /**
   * Dismiss every toast on screen, so the next assertion can only be met by a
   * toast the next press raises (toasts outlive the press that raised them).
   */
  async dismissToasts(): Promise<void> {
    const toasts = anyToast(this.page)
    for (let i = (await toasts.count()) - 1; i >= 0; i--) {
      const toast = toasts.nth(i)
      await toast.getByTestId(TEST_IDS.TOAST_BTN_DISMISS).click()
      await toast.waitFor({ state: 'detached' })
    }
  }

  /** The row's settled state, once the first detection result has arrived. */
  async waitForSettled(format: ImportFormat): Promise<ImportFormatState> {
    const row = this.row(format)
    await expect(row).toHaveAttribute('data-state', /^(ready|missing|unsafe)$/, { timeout: 15_000 })
    return (await row.getAttribute('data-state')) as ImportFormatState
  }

  /** Press Check again and wait until the check finished (button enabled again). */
  async checkAgain(): Promise<void> {
    await this.recheckButton().click()
    await expect(this.recheckButton()).toHaveAttribute('aria-disabled', 'false', { timeout: 15_000 })
  }
}
