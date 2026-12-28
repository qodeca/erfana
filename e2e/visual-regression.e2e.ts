// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Visual regression tests for Erfana UI states.
 *
 * Captures and compares screenshots of 6 core UI states:
 * (a) Welcome panel – empty project
 * (b) Editor loaded – tree + editor + preview
 * (c) Terminal open – split view with terminal
 * (d) Settings overlay – full-screen settings
 * (e) Confirm dialog – quit confirmation overlay
 * (f) Image viewer toolbar in a narrow panel – the layout the export controls
 *     forced (issue #73); the only case here that is about a single row rather
 *     than a whole window state
 *
 * Each test launches its own Electron instance (5 total):
 * 1 without project (state a), 4 with project (states b–e).
 *
 * @see specs/spec-t2-019-visual-regression-ci/spec.md
 */

import { visualTest, expect } from './fixtures/index'
import {
  TEST_IDS,
  byTestId,
  openSettings,
  terminal,
  clickFileByName
} from './utils/helpers'
import { writeImageFixtures, IMAGE_FIXTURES } from './fixtures/images/generateImageFixtures'
import { ImageViewerNarrowPage } from './pages/image-viewer-narrow.page'
import { TabBarPage } from './pages/tab-bar.page'
import { dismissToastsOver } from './utils/toast'
import { assertBaselineExists } from './utils/visual-baseline'

/**
 * The visual fixture set for state (f), with the image fixtures seeded into the
 * project.
 *
 * A SEPARATE test object, not an override on `visualTest`: states (a)–(e)
 * screenshot windows that include the project tree, and nine extra files in
 * that tree invalidate their baselines. Fixture overrides belong to the test
 * object rather than the file, so scoping the seeding this way leaves the other
 * five cases byte-identical — verified by running the whole visual project.
 *
 * Overriding `visualTestProject` rather than adding a seed constant keeps the
 * no-binary-files rule intact (every image is generated at test time by the
 * same `writeImageFixtures` the functional specs use) and puts the files on
 * disk before Electron opens the project, so the tree is never at the mercy of
 * the directory watcher.
 */
const imageViewerVisualTest = visualTest.extend({
  visualTestProject: async ({ visualTestProject }, use) => {
    writeImageFixtures(visualTestProject)
    await use(visualTestProject)
  }
})

/** Panel width for state (f) — inside the band the overflow rule exists for. */
const NARROW_PANEL_WIDTH = 320

/**
 * Disable Monaco cursor blinking to prevent non-deterministic screenshots.
 * Returns the number of editors found and patched.
 */
async function disableCursorBlink(page: import('@playwright/test').Page): Promise<number> {
  return await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editors = (window as any).monaco?.editor?.getEditors?.()
    if (editors) {
      for (const editor of editors) {
        editor.updateOptions({ cursorBlinking: 'solid' })
      }
      return editors.length
    }
    return 0
  })
}

/**
 * Clear any text selection to avoid non-deterministic highlights.
 */
async function clearSelection(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editors = (window as any).monaco?.editor?.getEditors?.()
    if (editors) {
      for (const editor of editors) {
        editor.setSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 })
      }
    }
    window.getSelection()?.removeAllRanges()
  })
}

/**
 * Prepare Monaco editor for deterministic screenshot capture.
 *
 * FR-008.7 (timestamp masking) – none of the 5 tested UI states display
 * timestamps or relative times. If future states include timestamps,
 * add mask entries targeting those elements.
 */
async function stabilizeEditor(page: import('@playwright/test').Page): Promise<void> {
  const editorCount = await disableCursorBlink(page)
  if (editorCount === 0) {
    console.warn('stabilizeEditor: no Monaco editors found – cursor blink may not be disabled')
  }
  await clearSelection(page)
  // Monaco marks the cursor layer `cursor-solid` once the option is applied;
  // toHaveScreenshot's two-pass stability check covers the rest of the paint.
  if (editorCount > 0) {
    await expect(page.locator('.monaco-editor .cursors-layer.cursor-solid').first()).toBeAttached()
  }
}

/**
 * Page-level captures are clipped to a fixed 1280×800 rectangle in the top
 * left of the window. The fixture pins the window's content size
 * (`VISUAL_CONTENT_SIZE` in `e2e/fixtures/index.ts`); the clip keeps the
 * page-level baselines at the size they were committed with (#267,
 * `docs/windows/known-flakes.md`). Element-level captures need no clip.
 */
const PAGE_CLIP = { x: 0, y: 0, width: 1280, height: 800 } as const

// ---------------------------------------------------------------------------
// (a) Welcome panel – no project loaded
// ---------------------------------------------------------------------------

visualTest.describe('Visual regression – no project', () => {
  visualTest.slow()

  visualTest('(a) welcome panel', async ({ visualWindow }, testInfo) => {
    assertBaselineExists('welcome-empty', testInfo)
    await expect(visualWindow).toHaveScreenshot('welcome-empty.png', { clip: PAGE_CLIP })
  })
})

// ---------------------------------------------------------------------------
// (b)–(e) With project loaded – sequential single-session
// ---------------------------------------------------------------------------

visualTest.describe('Visual regression – with project', () => {
  visualTest.slow()

  visualTest('(b) editor loaded', async ({ visualWindowWithProject }, testInfo) => {
    assertBaselineExists('editor-loaded', testInfo)

    const page = visualWindowWithProject

    // Open the seed markdown file in the editor
    await clickFileByName(page, 'README.md')
    await byTestId(page, TEST_IDS.EDITOR_CONTENT).waitFor({ state: 'visible', timeout: 10000 })

    await stabilizeEditor(page)

    const masks = [
      page.locator('.minimap'),
      page.locator('.scrollbar'),
      // Terminal auto-opens on project load; mask only the xterm canvas so the
      // panel chrome (header, toolbar) remains under visual assertion. Matches
      // the specificity used by (c) terminal open below.
      byTestId(page, TEST_IDS.TERMINAL_INSTANCE),
      // "Project Opened" toast shows the absolute project path (ephemeral tmpdir).
      byTestId(page, TEST_IDS.TOAST_CONTAINER)
    ]

    await expect(page).toHaveScreenshot('editor-loaded.png', { mask: masks, clip: PAGE_CLIP })
  })

  visualTest('(c) terminal open', async ({ visualWindowWithProject }, testInfo) => {
    assertBaselineExists('terminal-open', testInfo)

    const page = visualWindowWithProject

    // Open a file first so we have editor + terminal layout
    await clickFileByName(page, 'README.md')
    await byTestId(page, TEST_IDS.EDITOR_CONTENT).waitFor({ state: 'visible', timeout: 10000 })

    // Open terminal panel
    await terminal.open(page)

    await stabilizeEditor(page)
    // "Project Opened" names a folder that differs on each run, and leaves by itself
    await dismissToastsOver(page, byTestId(page, TEST_IDS.TOAST_CONTAINER))

    const masks = [
      page.locator('.minimap'),
      page.locator('.scrollbar'),
      byTestId(page, TEST_IDS.TERMINAL_INSTANCE)
    ]

    await expect(page).toHaveScreenshot('terminal-open.png', { mask: masks, clip: PAGE_CLIP })
  })

  visualTest('(d) settings overlay', async ({ visualWindowWithProject }, testInfo) => {
    assertBaselineExists('settings-overlay', testInfo)

    const page = visualWindowWithProject

    // Open settings overlay
    await openSettings(page)

    // Element-level screenshot of the settings overlay only
    const settingsOverlay = byTestId(page, TEST_IDS.SETTINGS_OVERLAY)
    await expect(settingsOverlay).toHaveScreenshot('settings-overlay.png')
  })

  visualTest('(e) confirm dialog', async ({ visualAppWithProject, visualWindowWithProject }, testInfo) => {
    assertBaselineExists('confirm-dialog', testInfo)

    const page = visualWindowWithProject

    // Open a file in the editor
    await clickFileByName(page, 'README.md')
    await byTestId(page, TEST_IDS.EDITOR_CONTENT).waitFor({ state: 'visible', timeout: 10000 })

    // A Markdown file opens as a preview: open its source code tab
    await byTestId(page, TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE).click()

    // Focus and type in Monaco to create dirty (unsaved) state
    const monacoEditor = page.locator('.monaco-editor .view-lines')
    await expect(monacoEditor).toBeVisible()
    await monacoEditor.click()
    await expect(page.locator('.monaco-editor.focused')).toBeVisible()
    await page.keyboard.type('x')
    // The tab's dirty dot renders from the same store quit:requested reads
    await expect(new TabBarPage(page).dirtyDot('README.md')).toBeVisible()

    // Send quit:requested IPC to renderer – dirty editor triggers the unsaved-changes dialog
    // Using IPC directly avoids the main process close flow and isQuitting flag
    await visualAppWithProject.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (win && !win.webContents.isDestroyed()) {
        win.webContents.send('quit:requested', { reason: 'visual-test' })
      }
    })

    // Wait for the dialog overlay to appear
    const dialogOverlay = byTestId(page, TEST_IDS.DIALOG_OVERLAY)
    await expect(dialogOverlay).toBeVisible({ timeout: 5000 })

    // Element-level screenshot of the dialog
    await expect(dialogOverlay).toHaveScreenshot('confirm-dialog.png')

    // Click cancel to keep the app open (fixture cleanup handles closing)
    await dialogOverlay.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialogOverlay).not.toBeVisible({ timeout: 2000 })
  })
})

// ---------------------------------------------------------------------------
// (f) Image viewer toolbar – narrow panel
// ---------------------------------------------------------------------------

imageViewerVisualTest.describe('Visual regression – image viewer toolbar', () => {
  imageViewerVisualTest.slow()

  imageViewerVisualTest('(f) narrow panel toolbar', async ({ visualWindowWithProject }, testInfo) => {
    assertBaselineExists('image-viewer-toolbar-narrow', testInfo)

    const page = visualWindowWithProject
    const viewer = new ImageViewerNarrowPage(page, 15000)

    await viewer.openFromTree(IMAGE_FIXTURES.png.fileName)
    await viewer.constrainPanelWidth(NARROW_PANEL_WIDTH)

    // Element-level, and the element is the toolbar row itself: the image below
    // it is decoded pixels whose antialiasing has nothing to do with what this
    // case is guarding, and a whole-window shot would drown a 32px row in
    // 1280x800 of unrelated chrome.
    //
    // Nothing here animates or ticks: the metadata is derived from the file,
    // the status slot is empty at rest, and the zoom label is the settled
    // fit-to-view value. `toHaveScreenshot`'s two-pass stability check is the
    // wait — there is no sleep.
    await expect(viewer.toolbar()).toHaveScreenshot('image-viewer-toolbar-narrow.png')
  })
})
