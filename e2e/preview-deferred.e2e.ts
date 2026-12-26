// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Markdown preview tab follows the source code tab of the same file. These
 * checks pin the part a user would notice if that went wrong – back in the
 * preview, it must show exactly what was typed, with anchors, link styling,
 * front matter and diagrams intact.
 *
 * Condition-based waits only: every wait is a polled assertion.
 *
 * @see src/renderer/src/components/Editor/MarkdownPreview.tsx
 * @see docs/performance/2026-10-21-deferred-preview.md
 */

import * as fs from 'fs'
import * as path from 'path'
import type { Page } from '@playwright/test'
import { test, expect } from './fixtures/index'
import { buildPreviewBenchDocument, PREVIEW_BENCH_OTHER } from './fixtures/previewBenchDocument'
import { EditorPanelPage } from './pages/editor-panel.page'
import { KeyboardHelper } from './pages/keyboard.helper'
import { MonacoPage } from './pages/monaco.page'
import { ProjectTreePage } from './pages/project-tree.page'
import { TabBarPage } from './pages/tab-bar.page'

const LARGE = 'large.md'
const SMALL = 'small.md'

test.use({
  testProjectFiles: {
    // ~3,000 lines: slow enough to re-render that the preview debounces.
    [LARGE]: buildPreviewBenchDocument(3000),
    [SMALL]: '# Small\n\nShort note.\n\nSee [later](./later.md).\n',
    'other.md': PREVIEW_BENCH_OTHER
  }
})

/** Open a file as source with Monaco ready and the cursor after `anchorText`. */
async function openAtEndOf(
  page: Page,
  fileName: string,
  anchorText: string
): Promise<{ panel: EditorPanelPage; monaco: MonacoPage }> {
  const panel = new EditorPanelPage(page)
  const monaco = new MonacoPage(page, new KeyboardHelper(page))
  await new ProjectTreePage(page).fileRow(fileName).click()
  await new TabBarPage(page).waitForTab(fileName)
  await panel.waitForReady()
  await panel.openAsSource()
  await monaco.waitForReady()
  // By model position, not a click on the rendered line, which can be out of view.
  await monaco.placeCursorAfter(anchorText)
  return { panel, monaco }
}

/**
 * Insert `chunks` back to back, one input event each, without waiting between
 * them – the way a fast typist's keys arrive while the preview is busy.
 *
 * This used to be paced (each chunk confirmed before the next) because a
 * burst tripped the controlled editor's race: `@monaco-editor/react`
 * re-applied an older `value` over the buffer, dropping edits. The editor is
 * uncontrolled now, so the burst must survive as typed – the assertions after
 * each call check every word arrived, in order.
 */
async function typeBurst(monaco: MonacoPage, chunks: string[]): Promise<void> {
  for (const chunk of chunks) {
    await monaco.typeWithoutWaiting(chunk)
  }
}

test.describe('Markdown preview after typing in the source', () => {
  test('a large document shows a burst of edits', async ({
    windowWithTestProject: page
  }) => {
    const { panel, monaco } = await openAtEndOf(page, LARGE, 'Typing anchor paragraph.')
    const preview = panel.previewPane()

    // Twenty separate edits in quick succession – each its own input event.
    const words = Array.from({ length: 20 }, (_, i) => ` w${i}`)
    await typeBurst(monaco, words)

    // The preview shows every edit, in order.
    await panel.openPreview()
    await expect(preview).toContainText(`Typing anchor paragraph.${words.join('')}`, { timeout: 15_000 })

    // What the deferred render must not have broken:
    // – front matter still renders as its table,
    await expect(preview.locator('table.frontmatter-table')).toBeVisible()
    // – heading anchors keep their ids across the re-renders,
    await expect(preview.locator('h2#section-1-component-notes')).toHaveCount(1)
    await expect(preview.locator('[id="section-1-component-notes-2"]')).toHaveCount(0)
    // – link checks still style existing and missing targets,
    await expect(preview.locator('a.internal-link[href="./other.md"]').first()).toBeVisible()
    await expect(preview.locator('a.broken-link[href="./missing-1.md"]')).toHaveCount(1)
    // – and the diagrams are still drawn.
    await expect(preview.locator('.mermaid-diagram svg').first()).toBeVisible({ timeout: 30_000 })
  })

  test('a small document shows what was typed, once it is saved', async ({ windowWithTestProject: page }) => {
    const { panel, monaco } = await openAtEndOf(page, SMALL, 'Short note.')

    await monaco.typeWithoutWaiting(' Added live.')
    await panel.openPreview()

    await expect(panel.previewPane()).toContainText('Short note. Added live.', { timeout: 5_000 })
  })

  test('a link to a file created on disk stops showing as broken', async ({
    windowWithTestProject: page,
    testProject
  }) => {
    const panel = new EditorPanelPage(page)
    await new ProjectTreePage(page).fileRow(SMALL).click()
    await panel.waitForReady()
    const link = panel.previewPane().locator('a[href="./later.md"]')
    await expect(link).toHaveClass('broken-link', { timeout: 10_000 })

    // The directory watcher starts after the first tree read (#211). A probe
    // file showing up in the tree proves it is delivering events.
    await fs.promises.writeFile(path.join(testProject.path, 'watcher-probe.md'), '# Probe\n')
    await new ProjectTreePage(page).waitForFile('watcher-probe.md')

    // Created by another program: the directory watcher reports an `add`,
    // which makes the preview forget its remembered link checks.
    await fs.promises.writeFile(path.join(testProject.path, 'later.md'), '# Later\n')

    // Well inside the 30 s age limit, so this proves the event path, not expiry.
    await expect(link).toHaveClass('internal-link', { timeout: 10_000 })
  })
})
