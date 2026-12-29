// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Holding a source tab's autosave (`window.__erfanaTest.autosaveHold`, `editorTestHook.ts`), for a test of what
 * happens to an edit that autosave has not written. Autosave writes 2 s after the last keystroke; a test that must
 * act before that fails on a slow computer.
 */
import { expect, type Page } from '@playwright/test'

/** Where {@link insertTextWithAutosaveHeld} keeps its pending hold, in the page. */
interface HoldWindow {
  __e2eAutosaveHeld?: Promise<boolean>
}

/** Hold (`on`) or let go the autosave of the source tab `panelId`; resolves whether it is held now. A held tab cannot be typed in. */
export async function holdAutosave(page: Page, panelId: string, on: boolean): Promise<boolean> {
  return page.evaluate(({ id, hold }) => window.__erfanaTest?.autosaveHold(id, hold) === true, { id: panelId, hold: on })
}

/**
 * Insert `text` at the cursor of the source tab in front, which must have the focus and no unsaved edit, and hold
 * the tab's autosave. The page itself takes the hold, in the same turn in which the tab shows as unsaved, so no
 * round trip of the test competes with the 2 s.
 *
 * @returns the tab's panel id, for {@link holdAutosave}
 */
export async function insertTextWithAutosaveHeld(page: Page, text: string): Promise<string> {
  const panelId = await page.evaluate(() => {
    const hooks = window.__erfanaTest
    const id = hooks?.dock({ kind: 'active' })
    if (hooks === undefined || typeof id !== 'string' || !id.startsWith('editor-')) throw new Error(`the tab in front is not a source tab: ${String(id)}`)
    const isUnsaved = (): boolean => document.querySelector('.dv-active-tab .editor-tab [aria-label="Unsaved changes"]') !== null
    if (isUnsaved()) throw new Error('the source tab already has an unsaved edit')
    ;(window as HoldWindow).__e2eAutosaveHeld = new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!isUnsaved()) return
        observer.disconnect()
        resolve(hooks.autosaveHold(id, true))
      })
      observer.observe(document.body, { childList: true, subtree: true })
    })
    return id
  })
  // `insertText`: one input event, so the whole text is in before the hold makes the editor read-only.
  await page.keyboard.insertText(text)
  await expect(page.locator('.dv-active-tab .editor-tab').getByLabel('Unsaved changes')).toBeVisible()
  expect(await page.evaluate(() => (window as HoldWindow).__e2eAutosaveHeld), "the source tab's autosave is held").toBe(true)
  return panelId
}
