// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Toolbar of the Markdown preview: the comment tools, Find, Full width, Open as
 * source and the exports. The preview shows a file and never edits it.
 *
 * Buttons that do not fit a narrow panel move into a "More actions" (…) menu,
 * rightmost first (#461, the Toolbar overflow card). The comment tools and the
 * live status region never move.
 *
 * @module MarkdownToolbar
 */
import { FileCode, FileDown, FileText, MoveHorizontal } from 'lucide-react'
import { TEST_IDS } from '../../../../constants/testids'
import { ToolbarOverflow, type ToolbarEntry } from '../../../ToolbarOverflow/ToolbarOverflow'
import { FULL_WIDTH_LABEL, MARKDOWN_MENU_LABEL, MARKDOWN_PREVIEW_LABEL, OPEN_AS_SOURCE_LABEL } from './markdownToolbarCopy'
import { ICON, SPACER, findAction, statusEntry, switchAction } from './toolbarParts'
import './MarkdownToolbar.css'

/** Props of {@link MarkdownToolbar}. */
export interface MarkdownToolbarProps {
  /** The file was just read again from disk */
  isReloading: boolean
  /** Whether PDF export is in progress */
  isExportingPdf: boolean
  /** Whether DOCX export is in progress */
  isExportingDocx: boolean
  /** Whether this tab's preview fills its pane (`usePreviewWidth`) */
  fullWidth: boolean
  /** Callback of the Full width button */
  onToggleFullWidth: () => void
  /** Opens the file in the source code tab */
  onOpenAsSource: () => void
  /** Callback to export the document as PDF */
  onExportPdf: () => void
  /** Callback to export the document as DOCX */
  onExportDocx: () => void
  /** The comment tools, after Find (spec 024, differences table D-28); `null` with comments off. */
  commentTools?: React.ReactNode
  /** The Select mode toggle, the toolbar's first icon (#530 UAT 7); `null` with comments off. */
  selectModeTool?: React.ReactNode
  /**
   * Select mode is on in the preview: one Esc hides a focus tooltip and still
   * leaves the mode (`useAppTooltip` `escRoutes`, #530).
   */
  selectModeOn?: boolean
}

/** The toolbar of the Markdown preview. */
export function MarkdownToolbar({
  isReloading,
  isExportingPdf,
  isExportingDocx,
  fullWidth,
  onToggleFullWidth,
  onOpenAsSource,
  onExportPdf,
  onExportDocx,
  commentTools = null,
  selectModeTool = null,
  selectModeOn = false
}: MarkdownToolbarProps): JSX.Element {
  const entries: ToolbarEntry[] = [
    // #530 UAT 7: the Select mode toggle leads the row, as row 2's first icon in the browser.
    ...(selectModeTool !== null && selectModeTool !== undefined && selectModeTool !== false
      ? [{ kind: 'pinned' as const, id: 'select-mode', content: selectModeTool }]
      : []),
    findAction(),
    /* deviates: docs/design-system/system/patterns/toolbar-overflow/index.html – rule 4 pins
       nothing; the comment tools are a component of their own (two stateful buttons with a
       count and a drawer), not one action, so they stay in the row and the buttons around
       them give way. */
    ...(commentTools !== null && commentTools !== undefined && commentTools !== false
      ? [{ kind: 'pinned' as const, id: 'comment-tools', content: commentTools }]
      : []),
    SPACER,
    statusEntry({ isReloading }),
    switchAction(
      {
        id: 'full-width',
        icon: <MoveHorizontal {...ICON} />,
        label: FULL_WIDTH_LABEL,
        testId: TEST_IDS.TOOLBAR_BTN_FULL_WIDTH,
        onSelect: onToggleFullWidth
      },
      fullWidth
    ),
    {
      id: 'export-pdf',
      icon: <FileDown {...ICON} />,
      label: 'Export to PDF',
      title: 'Export to PDF',
      separatorBefore: true,
      disabled: isExportingPdf,
      onSelect: onExportPdf,
      className: 'toolbar-btn',
      testId: TEST_IDS.TOOLBAR_BTN_EXPORT_PDF
    },
    {
      id: 'export-docx',
      icon: <FileText {...ICON} />,
      label: 'Export to Word',
      title: 'Export to Word',
      disabled: isExportingDocx,
      onSelect: onExportDocx,
      className: 'toolbar-btn',
      testId: TEST_IDS.TOOLBAR_BTN_EXPORT_DOCX
    },
    // Last in every preview's toolbar (HTML, SVG, Markdown), so it is always in the same corner
    {
      id: 'open-as-source',
      icon: <FileCode {...ICON} />,
      label: OPEN_AS_SOURCE_LABEL,
      title: OPEN_AS_SOURCE_LABEL,
      testId: TEST_IDS.TOOLBAR_BTN_OPEN_AS_SOURCE,
      className: 'toolbar-btn',
      separatorBefore: true,
      moveLast: true,
      onSelect: onOpenAsSource
    }
  ]

  return (
    <ToolbarOverflow
      className="markdown-toolbar"
      toolbarLabel={MARKDOWN_PREVIEW_LABEL}
      testId={TEST_IDS.MARKDOWN_TOOLBAR}
      actions={entries}
      buttonClassName="toolbar-btn"
      separatorClassName="toolbar-separator"
      menuLabel={MARKDOWN_MENU_LABEL}
      // The app tooltip on hover and keyboard focus, for the preview's tools too (#530 audit A12).
      appTooltip
      tooltipEscRoutes={selectModeOn}
    />
  )
}
