// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Toast locators.
 *
 * `ToastNotification` suffixes its testid with the toast type
 * (`toast-success`, `toast-error`, …), so `TEST_IDS.TOAST` on its own never
 * matches an element. Every spec that waits on a toast needs the same
 * knowledge, so it lives here once.
 *
 * `e2e/utils/image-export-helpers.ts` carries its own narrower `ANY_TOAST`
 * (success and error only, which is all the export grid can raise). It is left
 * as it is on purpose — rewriting a working, heavily-exercised helper is not
 * worth the churn — but new specs should use this module.
 *
 * @see src/renderer/src/components/Toast/ToastNotification.tsx
 */

import type { Page, Locator } from '@playwright/test'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'

/** The four types `ToastContext` can raise. */
export const TOAST_TYPES = ['info', 'success', 'error', 'warning'] as const

export type ToastType = (typeof TOAST_TYPES)[number]

/** CSS selector list matching a toast of any type. */
export const ANY_TOAST_SELECTOR = TOAST_TYPES.map(
  (type) => `[data-testid="${TEST_IDS.TOAST}-${type}"]`
).join(', ')

/** Every toast currently on screen, of any type. */
export function anyToast(page: Page): Locator {
  return page.locator(ANY_TOAST_SELECTOR)
}

/** Toasts of one specific type. */
export function toastOfType(page: Page, type: ToastType): Locator {
  return page.locator(`[data-testid="${TEST_IDS.TOAST}-${type}"]`)
}

/**
 * A toast of any type whose body contains `text`.
 *
 * Matching on the visible message is deliberate: it is what the user reads,
 * and it survives a change of toast type.
 */
export function toastWithText(page: Page, text: string): Locator {
  return anyToast(page).filter({ hasText: text })
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * Dismiss every toast that covers `target`, so a click on `target` lands.
 *
 * Toasts sit at the bottom left, over the activity bar's Settings button, and a
 * toast pauses while the pointer rests on it – so a click that Playwright aims
 * at a covered button parks the pointer on the toast and waits for ever. Seen
 * in a full macOS VM run (2026-11-10): "Project Opened" covered Settings.
 * Toasts elsewhere stay, for the specs that read them.
 *
 * A toast slides in from 400px to the left (`toast-slide-in` in Toast.css), so
 * one raised a moment ago can be measured off screen and clear of the target,
 * then land on it before the click (E-021 met "Project Opened" at x = -384,
 * 0 ms into its slide). The entry animations are awaited first so the boxes
 * compared are the ones the click meets.
 *
 * A toast raised AFTER this call is not seen: wait first for whatever raises
 * it (for "Project Opened", the project's files in the tree).
 *
 * A toast can also leave on its own (3 s for "Project Opened", toastDwell.ts),
 * and waiting for the slide can take a second on a loaded runner. Measuring in
 * one call and clicking in the next let it time out in between; the click then
 * waited its whole 30 s for a Close button that never came back (Linux CI runs
 * 49554768667 and 49554747769). So each covering toast is measured and closed
 * in the same page task, where its timer cannot fire between the two, and is
 * then awaited by its own `data-toast-id`, never by its place in the stack.
 */
export async function dismissToastsOver(page: Page, target: Locator): Promise<void> {
  const targetBox = await target.boundingBox()
  if (!targetBox) return
  for (;;) {
    const closedId = await closeFirstToastOver(page, targetBox)
    if (closedId === null) return
    // Closing one toast moves the rest of the stack, so measure again once it is gone.
    await page.locator(`[data-toast-id="${closedId}"]`).waitFor({ state: 'detached' })
  }
}

/**
 * Close the first toast that covers `targetBox`, once every toast has finished
 * sliding in. Returns its `data-toast-id`, or null when no toast covers it.
 *
 * The overlap check and the Close click run in one synchronous turn of the
 * page, so the toast's own timer cannot remove it between them. The click is a
 * DOM click rather than a pointer click on purpose: this clears an obstacle for
 * the real click that follows, and a pointer resting on a toast pauses it.
 */
async function closeFirstToastOver(page: Page, targetBox: Box): Promise<string | null> {
  return page.evaluate(
    async ({ selector, closeSelector, target }) => {
      const running = [...document.querySelectorAll(selector)].flatMap((el) => el.getAnimations())
      // A toast removed mid-slide cancels its animation, which rejects `finished`.
      await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)))
      // Rectangles overlap; a toast with no box (not laid out) covers nothing.
      const covering = [...document.querySelectorAll<HTMLElement>(selector)].find((toast) => {
        const box = toast.getBoundingClientRect()
        return (
          box.width > 0 &&
          box.height > 0 &&
          box.x < target.x + target.width &&
          target.x < box.x + box.width &&
          box.y < target.y + target.height &&
          target.y < box.y + box.height
        )
      })
      const close = covering?.querySelector<HTMLElement>(closeSelector)
      if (!covering || !close) return null
      close.click()
      return covering.dataset.toastId ?? null
    },
    {
      selector: ANY_TOAST_SELECTOR,
      closeSelector: `[data-testid="${TEST_IDS.TOAST_BTN_DISMISS}"]`,
      target: targetBox
    }
  )
}
