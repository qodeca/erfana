// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The browser's two Page width menus – the second row's dropdown and, when the
 * row is narrow, its "…" menu (#530) – are as wide as their widest line (UAT: "Why
 * the width menu is so wide?"). A reason line sits under its label (Menu card
 * #reason) and must not add its own width to the first line's: the menu is
 * measured against the widest of each item's first line (icon, label, shortcut,
 * check) and its reason line, plus the item padding and the menu border.
 *
 * The dropdown opens directly under its button, start edges aligned, with the
 * current width checked (#530 slice 10, frame #row2-width).
 *
 * Driven through Erfana's DOM; condition-based waits only.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Locator } from '@playwright/test'
import { test, expect } from './fixtures/browserHarness'
import { BrowserTabUiPage } from './pages/browser-tab-ui.page'

const WAIT_MS = 15_000
/** Sub-pixel rounding between the canvas text measure and layout. */
const TOLERANCE_PX = 2
/** A tab narrow enough that the second row moves Page width into "…" (#530 frame #browser-narrow). */
const NARROW_PX = 260
/** Where the lead's visual check finds the menu screenshot (not committed). */
const SCREENSHOT_DIR = path.join(__dirname, '..', 'test-results', 'browser-menu-width')

interface MenuGeometry {
  menu: number
  need: number
  items: Array<{ label: string; width: number; firstLine: number; reason: number | null }>
}

/**
 * The menu's drawn width, and the width its content needs: per item, the widest
 * of its first line (laid out unwrapped) and its reason line (unwrapped, from
 * where it starts under the label), plus the item padding and the menu border.
 */
function measure(menu: Locator): Promise<MenuGeometry> {
  return menu.evaluate((root) => {
    const px = (value: string): number => Number.parseFloat(value) || 0
    /** `el`'s width laid out alone, unwrapped, beside the live node (same cascade). */
    const unwrapped = (el: HTMLElement, strip?: (clone: HTMLElement) => void): number => {
      const clone = el.cloneNode(true) as HTMLElement
      strip?.(clone)
      clone.style.cssText = 'position:absolute;visibility:hidden;width:max-content;white-space:nowrap;padding-inline-start:0'
      el.parentElement?.appendChild(clone)
      const width = clone.getBoundingClientRect().width
      clone.remove()
      return width
    }
    const menuStyle = getComputedStyle(root)
    const chrome = px(menuStyle.borderLeftWidth) + px(menuStyle.borderRightWidth) + px(menuStyle.paddingLeft) + px(menuStyle.paddingRight)
    const items = [...root.querySelectorAll<HTMLElement>('.context-menu-item')].map((item) => {
      const style = getComputedStyle(item)
      const padStart = px(style.paddingLeft)
      const padEnd = px(style.paddingRight)
      const firstLine = (() => {
        const clone = item.cloneNode(true) as HTMLElement
        clone.querySelector(':scope > .context-menu-reason')?.remove()
        clone.style.cssText = 'position:absolute;visibility:hidden;width:max-content;display:flex;flex-wrap:nowrap'
        root.appendChild(clone)
        const width = clone.getBoundingClientRect().width
        clone.remove()
        return width
      })()
      const reasonEl = item.querySelector<HTMLElement>(':scope > .context-menu-reason')
      let reason: number | null = null
      if (reasonEl !== null) {
        const reasonStyle = getComputedStyle(reasonEl)
        const textStart = reasonEl.getBoundingClientRect().left + px(reasonStyle.paddingLeft) - (item.getBoundingClientRect().left + padStart)
        reason = padStart + textStart + unwrapped(reasonEl) + padEnd
      }
      return {
        label: item.querySelector('.context-menu-label')?.textContent ?? '',
        width: item.getBoundingClientRect().width,
        firstLine,
        reason
      }
    })
    const widest = Math.max(...items.map((i) => Math.max(i.firstLine, i.reason ?? 0)))
    const need = Math.max(px(menuStyle.minWidth), widest + chrome)
    return { menu: root.getBoundingClientRect().width, need, items }
  })
}

test.describe('the Page width menus are as wide as their content', () => {
  test('the width dropdown opens under its button with the current width checked; it and the "…" menu are no wider than their widest line', async ({
    appWithTestProject,
    windowWithTestProject,
    browserServers
  }) => {
    const ui = new BrowserTabUiPage(appWithTestProject, windowWithTestProject)
    const panel = await ui.openWithButton()
    const url = browserServers.sites.static.url('/index.html')
    await panel.load(url)
    await panel.waitForState({ committedUrl: url, loading: false })

    const widthButton = panel.rowTwo.getByRole('button', { name: /^Page width: / })
    await widthButton.click()
    const widthMenu = await panel.openMenu('Page width')
    await expect(widthMenu.getByRole('menuitemradio')).toHaveCount(5, { timeout: WAIT_MS })
    await expect(widthMenu).toHaveCSS('opacity', '1')
    // Directly under its button, start edges aligned (A19); the current width is the checked choice.
    // The menu's box in the window's CSS px, also where the menu layer draws it (#530 D14).
    const [button, menu] = await Promise.all([widthButton.boundingBox(), panel.menuBoxInWindow(widthMenu)])
    if (button === null || menu === null) throw new Error('the width button or its menu has no box')
    expect(Math.abs(menu.x - button.x), JSON.stringify({ button, menu })).toBeLessThanOrEqual(0.5)
    expect(menu.y, JSON.stringify({ button, menu })).toBeGreaterThanOrEqual(button.y + button.height - 0.5)
    expect(menu.y - (button.y + button.height), JSON.stringify({ button, menu })).toBeLessThanOrEqual(8)
    await expect(widthMenu.getByRole('menuitemradio', { checked: true })).toHaveAccessibleName(/^Full width/)
    await expect(widthMenu.getByRole('menuitemradio', { checked: true })).toHaveCount(1)
    const width = await measure(widthMenu)
    await test.info().attach('width-menu-geometry', { body: JSON.stringify(width, null, 2), contentType: 'application/json' })
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
    await windowWithTestProject.screenshot({ path: path.join(SCREENSHOT_DIR, 'width-menu.png') })
    expect(width.menu, JSON.stringify(width)).toBeLessThanOrEqual(width.need + TOLERANCE_PX)
    // A reason line wraps under its label rather than overflowing the item.
    for (const item of width.items) expect(item.width).toBeCloseTo(width.menu - 2, -1)
    await widthButton.click()
    await expect(widthMenu).toHaveCount(0, { timeout: WAIT_MS })

    // A narrow tab moves the width dropdown into the row's "…" menu, which lists the same five choices.
    await ui.setPanelWidth(panel, NARROW_PX)
    await expect(panel.overflowButton).toBeVisible({ timeout: WAIT_MS })
    await expect(widthButton).toBeHidden()
    await panel.overflowButton.click()
    const overflowMenu = panel.menu('Page tools')
    await expect(overflowMenu.getByRole('menuitemradio')).toHaveCount(5, { timeout: WAIT_MS })
    await expect(overflowMenu).toHaveCSS('opacity', '1')
    const overflow = await measure(overflowMenu)
    await test.info().attach('overflow-menu-geometry', { body: JSON.stringify(overflow, null, 2), contentType: 'application/json' })
    expect(overflow.menu, JSON.stringify(overflow)).toBeLessThanOrEqual(overflow.need + TOLERANCE_PX)
    await panel.overflowButton.click()
    await expect(overflowMenu).toHaveCount(0, { timeout: WAIT_MS })
  })
})
