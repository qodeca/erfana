// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Types the reviewer's name in the comment window's name step.
 *
 * The app suggests the Git user name a moment after the step opens, and only into an empty field. `fill` empties
 * the field before it inserts, so a suggestion that lands between the two joins the typed name ("Erfana E2EReviewer").
 * A person cannot type that fast. Once the field holds text no suggestion comes, so the next `fill` is final.
 */
import { expect, type Page } from '@playwright/test'

export async function fillIdentityName(page: Page, name: string): Promise<void> {
  const field = page.getByTestId('comment-identity-name')
  await expect(async () => {
    await field.fill(name)
    expect(await field.inputValue()).toBe(name)
  }).toPass({ timeout: 5_000 })
}
