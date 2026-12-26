// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The two tabs of a text file: the source code tab and the Markdown preview tab –
 * their toolbars, the way from one to the other, and the file-status indicators.
 *
 * The one thing every spec touching the editor needs to know: a Markdown file
 * opens as a **preview**, with no editor at all. `openAsSource()` opens its
 * source code tab beside it, and `openPreview()` goes back. Only the tab in
 * front has its content in the DOM, so the locators here mean that tab.
 *
 * The status indicators are three separate testids inside one permanently
 * mounted live region, and only the active one is rendered. Assert their
 * presence, never their absence-by-emptiness.
 *
 * @see src/renderer/src/components/Panels/SourceCodePanel.tsx
 * @see src/renderer/src/components/Panels/MarkdownPreviewPanel.tsx
 * @see src/renderer/src/components/Editor/MarkdownEditorPanel/components/MarkdownToolbar.tsx
 */

import { Page, Locator, expect } from '@playwright/test'
import { TEST_IDS } from '../../src/renderer/src/constants/testids'
import { byTestId } from '../utils/locators'
import { clickToolbarAction } from '../utils/toolbarAction'

/** Toolbar formatting actions, keyed by the testid each button carries. */
const FORMAT_TESTIDS = {
  bold: TEST_IDS.TOOLBAR_BTN_BOLD,
  italic: TEST_IDS.TOOLBAR_BTN_ITALIC,
  strikethrough: TEST_IDS.TOOLBAR_BTN_STRIKETHROUGH,
  code: TEST_IDS.TOOLBAR_BTN_CODE,
  link: TEST_IDS.TOOLBAR_BTN_LINK,
  image: TEST_IDS.TOOLBAR_BTN_IMAGE,
  heading: TEST_IDS.TOOLBAR_BTN_HEADING,
  list: TEST_IDS.TOOLBAR_BTN_LIST,
  orderedList: TEST_IDS.TOOLBAR_BTN_LIST_ORDERED
} as const

export type FormatAction = keyof typeof FORMAT_TESTIDS

export class EditorPanelPage {
  constructor(private readonly page: Page) {}

  // ---------------------------------------------------------------------------
  // Structure
  // ---------------------------------------------------------------------------

  /** The body of the tab in front, editor or preview. */
  content(): Locator {
    return byTestId(this.page, TEST_IDS.EDITOR_CONTENT)
  }

  /** The toolbar of the Markdown preview tab. */
  previewToolbar(): Locator {
    return byTestId(this.page, TEST_IDS.MARKDOWN_TOOLBAR)
  }

  /** The toolbar of the source code tab. */
  sourceToolbar(): Locator {
    return byTestId(this.page, TEST_IDS.SOURCE_CODE_TOOLBAR)
  }

  /** The toolbar of the tab in front, whichever of the two it is. */
  toolbar(): Locator {
    return this.previewToolbar().or(this.sourceToolbar())
  }

  /** The Monaco host. Only in a source code tab. */
  editorPane(): Locator {
    return byTestId(this.page, TEST_IDS.EDITOR_MONACO)
  }

  /** The rendered markdown. Only in a preview tab. */
  previewPane(): Locator {
    return byTestId(this.page, TEST_IDS.EDITOR_PREVIEW)
  }

  /**
   * Scrolls the rendered preview's scroll container to `top` (px) and returns
   * where it landed. The container is the preview pane or the first element
   * inside it that actually scrolls.
   */
  async scrollPreviewTo(top: number): Promise<number> {
    return this.previewPane().evaluate((pane, y) => {
      const scroller =
        [pane, ...Array.from(pane.querySelectorAll('*'))].find(
          (el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)
        ) ?? pane
      scroller.scrollTop = y
      return scroller.scrollTop
    }, top)
  }

  /** The rendered preview's scroll position (px), read as {@link scrollPreviewTo} finds its container. */
  async previewScrollTop(): Promise<number> {
    return this.previewPane().evaluate((pane) => {
      const scroller =
        [pane, ...Array.from(pane.querySelectorAll('*'))].find(
          (el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)
        ) ?? pane
      return scroller.scrollTop
    })
  }

  /** Wait for the panel chrome to mount, whichever of the two tabs it is. */
  async waitForReady(): Promise<void> {
    await expect(this.content()).toBeVisible({ timeout: 10_000 })
    await expect(this.toolbar()).toBeVisible({ timeout: 10_000 })
  }

  // ---------------------------------------------------------------------------
  // From one tab to the other
  // ---------------------------------------------------------------------------

  /**
   * **Open as source** on the preview: the source code tab of the file, with Monaco.
   * The preview tab stays open behind it. Taken from the toolbar row or its
   * "More actions" menu (#461).
   */
  async openAsSource(): Promise<void> {
    await clickToolbarAction(this.page, this.previewToolbar(), TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE)
    await expect(this.editorPane()).toBeVisible({ timeout: 10_000 })
    await expect(this.previewPane()).toHaveCount(0, { timeout: 10_000 })
  }

  /** **Open preview** on the source code tab: the preview tab of the file. */
  async openPreview(): Promise<void> {
    await clickToolbarAction(this.page, this.sourceToolbar(), TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW)
    await expect(this.previewPane()).toBeVisible({ timeout: 10_000 })
    await expect(this.editorPane()).toHaveCount(0, { timeout: 10_000 })
  }

  // ---------------------------------------------------------------------------
  // Formatting
  // ---------------------------------------------------------------------------

  formatButton(action: FormatAction): Locator {
    return byTestId(this.page, FORMAT_TESTIDS[action])
  }

  /** Apply a formatting action from the toolbar row, or its "More actions" menu when narrow (#461). */
  async format(action: FormatAction): Promise<void> {
    await clickToolbarAction(this.page, this.toolbar(), FORMAT_TESTIDS[action])
  }

  searchButton(): Locator {
    return byTestId(this.page, TEST_IDS.TOOLBAR_BTN_SEARCH)
  }

  exportPdfButton(): Locator {
    return byTestId(this.page, TEST_IDS.TOOLBAR_BTN_EXPORT_PDF)
  }

  exportDocxButton(): Locator {
    return byTestId(this.page, TEST_IDS.TOOLBAR_BTN_EXPORT_DOCX)
  }

  // ---------------------------------------------------------------------------
  // File status indicators
  // ---------------------------------------------------------------------------

  /** The `●` shown while the buffer differs from disk. */
  modifiedIndicator(): Locator {
    return byTestId(this.page, TEST_IDS.MODIFIED_INDICATOR)
  }

  /** "Auto-saving..." — present only while a save is in flight. */
  autosaveIndicator(): Locator {
    return byTestId(this.page, TEST_IDS.AUTOSAVE_INDICATOR)
  }

  /** "Reloaded from disk" — transient, and clears itself. */
  reloadIndicator(): Locator {
    return byTestId(this.page, TEST_IDS.RELOAD_INDICATOR)
  }

  /** The document statistics footer. */
  statsBar(): Locator {
    return byTestId(this.page, TEST_IDS.DOCUMENT_STATS_BAR)
  }

  statWords(): Locator {
    return byTestId(this.page, TEST_IDS.STATS_WORDS)
  }

  statCharacters(): Locator {
    return byTestId(this.page, TEST_IDS.STATS_CHARACTERS)
  }

  statLines(): Locator {
    return byTestId(this.page, TEST_IDS.STATS_LINES)
  }

  statReadingTime(): Locator {
    return byTestId(this.page, TEST_IDS.STATS_READING_TIME)
  }

  statSelection(): Locator {
    return byTestId(this.page, TEST_IDS.STATS_SELECTION)
  }

  // ---------------------------------------------------------------------------
  // File-changed-on-disk notification
  // ---------------------------------------------------------------------------

  conflictNotification(): Locator {
    return byTestId(this.page, TEST_IDS.FILE_CONFLICT_NOTIFICATION)
  }

  conflictReloadButton(): Locator {
    return byTestId(this.page, TEST_IDS.FILE_CONFLICT_BTN_RELOAD)
  }

  conflictKeepButton(): Locator {
    return byTestId(this.page, TEST_IDS.FILE_CONFLICT_BTN_KEEP)
  }

  conflictDismissButton(): Locator {
    return byTestId(this.page, TEST_IDS.FILE_CONFLICT_BTN_DISMISS)
  }
}
