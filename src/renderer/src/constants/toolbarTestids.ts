// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Test ids of the toolbars of a file tab, spread into `TEST_IDS` in `testids.ts` –
 * import them from there. Their own module, like `commentTestids.ts`.
 */
export const TOOLBAR_TEST_IDS = {
  // =========================================================================
  // Toolbars of the Markdown preview and the source code tab (21)
  // =========================================================================

  /** Toolbar of the source code tab */
  SOURCE_CODE_TOOLBAR: 'source-code-toolbar',
  /** Wrap lines switch of the source code tab */
  TOOLBAR_BTN_WRAP_LINES: 'toolbar-btn-wrap-lines',
  /** Opens the previewed file in the source code tab */
  TOOLBAR_BTN_OPEN_AS_SOURCE: 'toolbar-btn-open-as-source',
  TOOLBAR_BTN_OPEN_PREVIEW: 'toolbar-btn-open-preview',
  /** Toolbar of the Markdown preview */
  MARKDOWN_TOOLBAR: 'markdown-toolbar',
  /** Bold formatting button */
  TOOLBAR_BTN_BOLD: 'toolbar-btn-bold',
  /** Italic formatting button */
  TOOLBAR_BTN_ITALIC: 'toolbar-btn-italic',
  /** Strikethrough formatting button */
  TOOLBAR_BTN_STRIKETHROUGH: 'toolbar-btn-strikethrough',
  /** Inline code formatting button */
  TOOLBAR_BTN_CODE: 'toolbar-btn-code',
  /** Insert link button */
  TOOLBAR_BTN_LINK: 'toolbar-btn-link',
  /** Insert image button */
  TOOLBAR_BTN_IMAGE: 'toolbar-btn-image',
  /** Heading level button */
  TOOLBAR_BTN_HEADING: 'toolbar-btn-heading',
  /** Unordered list button */
  TOOLBAR_BTN_LIST: 'toolbar-btn-list',
  /** Ordered list button */
  TOOLBAR_BTN_LIST_ORDERED: 'toolbar-btn-list-ordered',
  /** Open search button */
  TOOLBAR_BTN_SEARCH: 'toolbar-btn-search',
  /** Unsaved changes indicator */
  MODIFIED_INDICATOR: 'modified-indicator',
  /** Autosave status indicator */
  AUTOSAVE_INDICATOR: 'autosave-indicator',
  /** External file change indicator */
  RELOAD_INDICATOR: 'reload-indicator',
  /** Full width switch of the Markdown preview */
  TOOLBAR_BTN_FULL_WIDTH: 'toolbar-btn-full-width',
  /** Export to PDF button */
  TOOLBAR_BTN_EXPORT_PDF: 'toolbar-btn-export-pdf',
  /** Export to DOCX button */
  TOOLBAR_BTN_EXPORT_DOCX: 'toolbar-btn-export-docx'
} as const
