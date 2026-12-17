// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The app tooltip (#530; `src/renderer/src/components/Tooltip/`): one
 * `.erf-tooltip--floating` bubble in `#portal-root`, shown on hover and on
 * keyboard focus. It is laid out hidden while it is measured and carries
 * `data-open` once it is placed, so only an open bubble counts as shown.
 *
 * A control opts in with `data-tip` (the tooltip's text) instead of a native
 * `title`, which never shows for the keyboard.
 */
import { expect, type Locator, type Page } from '@playwright/test'
import { splitShortcut, tooltipBubbleText } from '../../src/renderer/src/components/Tooltip/tooltipShortcut'

/** The open app tooltip, wherever its trigger is. */
export function appTooltip(page: Page): Locator {
  return page.locator('#portal-root [role="tooltip"][data-open]')
}

/**
 * Assert a control uses the app tooltip: its text is in `data-tip`, it has no
 * native `title`, and (after the caller focused or hovered it) the open bubble
 * says `text` – a shortcut drawn as a `<kbd>` chip, with no brackets ("Find in
 * page ⌘F" for "Find in page (⌘F)", #530 QG-9 D-b).
 */
export async function expectAppTooltipFor(page: Page, trigger: Locator, text: string): Promise<void> {
  await expect(trigger).toHaveAttribute('data-tip', text)
  await expect(trigger).not.toHaveAttribute('title')
  await expect(appTooltip(page)).toBeVisible()
  await expect(appTooltip(page)).toHaveText(tooltipBubbleText(text))
  const shortcuts = text.split('\n').flatMap((line) => splitShortcut(line).shortcuts)
  await expect(appTooltip(page).locator('kbd')).toHaveText(shortcuts)
}
