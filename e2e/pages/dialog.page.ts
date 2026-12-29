// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Dialog Page Object Model.
 *
 * Covers the surfaces every modal shares (`BaseDialog`) plus the three shapes
 * the journeys drive: the confirm dialog, the unsaved-changes dialog, and the
 * name-entry dialog behind New File / New Folder / Rename.
 *
 * Locator strategy, and why it differs per shape:
 *
 * - `ConfirmDialog` carries real testids (`DIALOG_CONFIRM`, `DIALOG_BTN_*`),
 *   so those are used directly.
 * - `UnsavedChangesDialog` carries only the shared ones; its buttons are
 *   addressed by their visible label.
 * - `FileSystemDialog` (new file / new folder / rename) carries none. Rather
 *   than reach for its CSS classes — which are styling, not a contract — this
 *   POM scopes to the shared `DIALOG_CONTAINER` and addresses the controls the
 *   way a user perceives them: the single textbox, and the button whose
 *   visible label is `Create` / `Rename` / `Cancel`.
 *
 * Every dialog renders into `#portal-root`, so locators must be page-scoped,
 * never scoped to the panel that opened them.
 *
 * @see src/renderer/src/components/Dialog/BaseDialog.tsx
 * @see src/renderer/src/components/Dialog/FileSystemDialog.tsx
 * @see src/renderer/src/components/Dialog/UnsavedChangesDialog.tsx
 */

import { Page, Locator, expect } from '@playwright/test'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { byTestId } from '../utils/locators'

/** The primary-button label `FileSystemDialog` renders per operation. */
export type FileSystemDialogAction = 'Create' | 'Rename'

/** The answers of the question about unsaved changes. A file that changed on disk has no Save. */
export type UnsavedChangesAnswer = 'Save' | "Don't save" | 'Discard my changes' | 'Cancel'

export class DialogPage {
  constructor(private readonly page: Page) {}

  // ---------------------------------------------------------------------------
  // Shared BaseDialog surfaces
  // ---------------------------------------------------------------------------

  /** The dialog card. Every dialog shape renders one. */
  container(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_CONTAINER)
  }

  /** The dimming backdrop behind the dialog card. */
  overlay(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_OVERLAY)
  }

  /** Wait until no dialog is on screen. */
  async waitForClosed(): Promise<void> {
    await expect(this.container()).toHaveCount(0, { timeout: 10_000 })
  }

  /** Dismiss the top dialog with Escape and wait for it to go. */
  async dismissWithEscape(): Promise<void> {
    await this.page.keyboard.press('Escape')
    await this.waitForClosed()
  }

  // ---------------------------------------------------------------------------
  // ConfirmDialog
  // ---------------------------------------------------------------------------

  confirmDialog(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_CONFIRM)
  }

  confirmTitle(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_TITLE)
  }

  confirmMessage(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_CONFIRM_MESSAGE)
  }

  confirmButton(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_BTN_CONFIRM)
  }

  cancelButton(): Locator {
    return byTestId(this.page, TEST_IDS.DIALOG_BTN_CANCEL)
  }

  /** Wait for a confirm dialog carrying the given title. */
  async waitForConfirm(title: string): Promise<void> {
    await expect(this.confirmDialog()).toBeVisible({ timeout: 10_000 })
    await expect(this.confirmTitle()).toHaveText(title)
  }

  /** Accept a confirm dialog and wait for it to close. */
  async accept(): Promise<void> {
    await this.confirmButton().click()
    await this.waitForClosed()
  }

  /** Decline a confirm dialog and wait for it to close. */
  async decline(): Promise<void> {
    await this.cancelButton().click()
    await this.waitForClosed()
  }

  // ---------------------------------------------------------------------------
  // UnsavedChangesDialog
  // ---------------------------------------------------------------------------

  /**
   * Wait for the question about unsaved changes.
   *
   * @param what - What the title names: a file, or for several `3 files`
   */
  async waitForUnsavedChanges(what: string): Promise<void> {
    await expect(this.page.getByRole('dialog', { name: `Save changes to ${what}?`, exact: true })).toBeVisible({ timeout: 10_000 })
  }

  /**
   * Answer the question about unsaved changes, without a wait. For an answer that ends the app: the window can be
   * gone before a wait for the dialog looks, so the test waits for the exit instead.
   */
  async clickUnsavedChanges(answer: UnsavedChangesAnswer): Promise<void> {
    await this.container().getByRole('button', { name: answer, exact: true }).click()
  }

  /** Answer the question about unsaved changes and wait for it to close. */
  async answerUnsavedChanges(answer: UnsavedChangesAnswer): Promise<void> {
    await this.clickUnsavedChanges(answer)
    await this.waitForClosed()
  }

  // ---------------------------------------------------------------------------
  // FileSystemDialog (New File / New Folder / Rename)
  // ---------------------------------------------------------------------------

  /** The single name field. Scoped to the dialog card so the app behind it cannot match. */
  nameInput(): Locator {
    return this.container().getByRole('textbox')
  }

  /** The inline validation message, shown only when the typed name is rejected. */
  validationError(): Locator {
    return this.container().locator('.dialog-rename-validation-error')
  }

  /** The primary action button, addressed by its visible label. */
  primaryButton(action: FileSystemDialogAction): Locator {
    return this.container().getByRole('button', { name: action, exact: true })
  }

  /** The secondary Cancel button of a name-entry dialog. */
  namedCancelButton(): Locator {
    return this.container().getByRole('button', { name: 'Cancel', exact: true })
  }

  /**
   * Wait for a name-entry dialog with the given heading, then return once its
   * input has focus — `FileSystemDialog` autofocuses, and typing before that
   * lands silently drops characters.
   */
  async waitForNameEntry(title: string): Promise<void> {
    await expect(this.container()).toBeVisible({ timeout: 10_000 })
    await expect(this.container().getByRole('heading', { name: title })).toBeVisible()
    await expect(this.nameInput()).toBeFocused()
  }

  /**
   * Fill the name field and submit. `fill()` replaces any prefilled value,
   * which is what Rename needs (it seeds the current name).
   */
  async submitName(name: string, action: FileSystemDialogAction): Promise<void> {
    await this.nameInput().fill(name)
    const primary = this.primaryButton(action)
    await expect(primary).toBeEnabled()
    await primary.click()
    await this.waitForClosed()
  }
}

/** How far a centred dialog may sit from the window's centre, in CSS pixels. */
const CENTRE_TOLERANCE_PX = 1

/**
 * Assert `dialog` is centred in the app window (±1 px on both axes) and wholly
 * inside it (#530 A8: the one modal dialog, never anchored beside its target).
 * Polled, because BaseDialog slides in from 20 px below: a box read during the
 * entrance is not the box that settles.
 *
 * @param page - The app window.
 * @param dialog - The dialog (`role="dialog"`).
 */
export async function expectCentredInWindow(page: Page, dialog: Locator): Promise<void> {
  const offCentre = async (): Promise<number> => {
    const box = await dialog.boundingBox()
    const view = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    if (box === null) return Number.POSITIVE_INFINITY
    const inside = box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height
    if (!inside) return Number.POSITIVE_INFINITY
    return Math.max(Math.abs(box.x + box.width / 2 - view.width / 2), Math.abs(box.y + box.height / 2 - view.height / 2))
  }
  await expect.poll(offCentre, { message: 'the dialog is not centred inside the window' }).toBeLessThanOrEqual(CENTRE_TOLERANCE_PX)
}
