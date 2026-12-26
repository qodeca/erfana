// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown preview never moves or grows the app window.
 *
 * - A heading link scrolls the preview only. `scrollIntoView` also moves every
 *   scrollable parent, and the reader has no way to bring the window back:
 *   `overflow: clip` in `index.css` stops it.
 * - A broken Mermaid diagram shows its error in the document. Without
 *   `suppressErrorRendering` (`mermaidThemes.ts`) Mermaid also leaves a picture
 *   of its own at the end of `<body>`, under the app.
 *
 * @see src/renderer/src/index.css
 * @see src/renderer/src/components/Editor/previewAnchor.ts
 */
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/index'
import { EditorPanelPage } from './pages/editor-panel.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'

const LINKS = 'links.md'
const DIAGRAMS = 'diagrams.md'
const FILLER = Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1}.`).join('\n\n')
/** How far (px) below the top edge of the preview the heading may stop. */
const HEADING_PLACE_TOLERANCE_PX = 2

test.use({
  testProjectFiles: {
    [LINKS]: `[Go to the far heading](#far-heading)\n\n${FILLER}\n\n## Far heading\n\n${FILLER}\n`,
    [DIAGRAMS]: '```mermaid\ngraph TD\n  A --> B\n```\n\n```mermaid\ngraph TD\n  A -->\n```\n'
  }
})

/** Open a file from the tree. Markdown opens in preview mode. */
async function openPreview(page: Page, fileName: string): Promise<EditorPanelPage> {
  await new ProjectTreePage(page).fileRow(fileName).click()
  await new TabBarPage(page).waitForTab(fileName)
  const panel = new EditorPanelPage(page)
  await panel.waitForReady()
  await expect(panel.previewPane()).toBeVisible()
  return panel
}

/** How far the window itself is scrolled: the document, its body and the app root. */
function windowScroll(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    [document.documentElement, document.body, document.getElementById('root')].map((el) => el?.scrollTop ?? -1)
  )
}

test.describe('The Markdown preview and the app window', () => {
  test('a heading link scrolls the preview and leaves the window where it is', async ({
    windowWithTestProject: page
  }) => {
    const panel = await openPreview(page, LINKS)
    const preview = panel.previewPane()
    // The window can only move when something is taller than it, as the stray
    // Mermaid pictures were. This block stands for any such element.
    await page.evaluate(() => {
      const tall = document.createElement('div')
      tall.style.height = '2000px'
      document.body.append(tall)
    })

    await preview.getByRole('link', { name: 'Go to the far heading' }).click()

    const heading = preview.locator('#far-heading')
    // The jump is animated: it is over when the heading is at the top of the preview.
    await expect
      .poll(async () => {
        const [top, paneTop] = await Promise.all(
          [heading, preview].map((part) => part.evaluate((el) => el.getBoundingClientRect().top))
        )
        return Math.abs(top - paneTop)
      })
      .toBeLessThanOrEqual(HEADING_PLACE_TOLERANCE_PX)
    expect(await panel.previewScrollTop()).toBeGreaterThan(0)

    expect(await windowScroll(page)).toEqual([0, 0, 0])
    await expect(panel.toolbar()).toBeInViewport({ ratio: 1 })
  })

  test('a broken Mermaid diagram adds no picture under the app', async ({ windowWithTestProject: page }) => {
    const panel = await openPreview(page, DIAGRAMS)
    const preview = panel.previewPane()

    // Both diagrams are finished: one drawn, one reported in the document.
    await expect(preview.locator('.mermaid-diagram svg')).toHaveCount(1, { timeout: 30_000 })
    await expect(preview.locator('.mermaid-error')).toBeVisible({ timeout: 30_000 })

    // Mermaid draws in a helper element of <body> and must take it away again.
    await expect(page.locator('body > [id^="dmermaid-"]')).toHaveCount(0)
    await expect(page.locator('svg[aria-roledescription="error"]')).toHaveCount(0)
  })
})
