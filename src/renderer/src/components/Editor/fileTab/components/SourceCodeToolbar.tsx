// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Toolbar of the source code tab: the Markdown formatting buttons (Markdown
 * files only), Find, the file status, Wrap lines and Open preview. Buttons that do not fit
 * move into a "More actions" (…) menu (#461, the Toolbar overflow card).
 */
import { Bold, Code, Eye, Heading1, Image, Italic, Link, List, ListOrdered, Strikethrough, WrapText } from 'lucide-react'
import type { MonacoEditorHandle } from '../../CodeEditor'
import type { EditorFile } from '../types'
import { TEST_IDS } from '../../../../constants/testids'
import { isMarkdownFile } from '../../../../utils/fileUtils'
import { formatShortcut } from '../../../../utils/shortcutLabel'
import { ToolbarOverflow, type ToolbarAction, type ToolbarEntry } from '../../../ToolbarOverflow/ToolbarOverflow'
import { OPEN_PREVIEW_LABEL, SOURCE_CODE_LABEL, SOURCE_CODE_MENU_LABEL, WRAP_LINES_LABEL } from './markdownToolbarCopy'
import { ICON, SPACER, findAction, statusEntry, switchAction, withShortcut } from './toolbarParts'
import './MarkdownToolbar.css'

/** Props of {@link SourceCodeToolbar}. */
export interface SourceCodeToolbarProps {
  readonly currentFile: EditorFile
  /** The editor the formatting buttons write to. */
  readonly editorRef: React.RefObject<MonacoEditorHandle | null>
  /** Runs a formatting button's edit; the tab gives the keyboard back to the editor after it. */
  readonly runEdit?: (edit: () => void) => void
  readonly isAutoSaving: boolean
  readonly isReloading: boolean
  /** Long lines break at the edge of the pane, in this tab. */
  readonly wrapLines: boolean
  readonly onToggleWrapLines: () => void
  /** Opens the file's preview tab; only for a file that has one. */
  readonly onOpenPreview?: () => void
}

/** A formatting button: what it shows and the editor command it runs. */
interface FormatButton {
  id: string
  icon: React.ReactNode
  /** The accessible name and the menu label */
  label: string
  /** The tooltip, before any shortcut */
  title: string
  /** The letter of its Mod+letter shortcut, shown in the tooltip and the menu */
  shortcutKey?: string
  testId: string
  separatorBefore?: boolean
  run: (editor: MonacoEditorHandle) => void
}

/** The formatting buttons, left to right. */
const FORMAT_BUTTONS: readonly FormatButton[] = [
  { id: 'bold', icon: <Bold {...ICON} />, label: 'Bold', title: 'Bold', shortcutKey: 'B',
    testId: TEST_IDS.TOOLBAR_BTN_BOLD, run: (editor) => editor.formatBold() },
  { id: 'italic', icon: <Italic {...ICON} />, label: 'Italic', title: 'Italic', shortcutKey: 'I',
    testId: TEST_IDS.TOOLBAR_BTN_ITALIC, run: (editor) => editor.formatItalic() },
  { id: 'strikethrough', icon: <Strikethrough {...ICON} />, label: 'Strikethrough', title: 'Strikethrough',
    testId: TEST_IDS.TOOLBAR_BTN_STRIKETHROUGH, run: (editor) => editor.formatStrikethrough() },
  { id: 'code', icon: <Code {...ICON} />, label: 'Inline code', title: 'Inline Code', separatorBefore: true,
    testId: TEST_IDS.TOOLBAR_BTN_CODE, run: (editor) => editor.formatCode() },
  { id: 'link', icon: <Link {...ICON} />, label: 'Insert link', title: 'Insert Link', shortcutKey: 'K',
    testId: TEST_IDS.TOOLBAR_BTN_LINK, run: (editor) => editor.insertLink() },
  { id: 'image', icon: <Image {...ICON} />, label: 'Insert image', title: 'Insert Image',
    testId: TEST_IDS.TOOLBAR_BTN_IMAGE, run: (editor) => editor.insertImage() },
  { id: 'heading', icon: <Heading1 {...ICON} />, label: 'Heading 1', title: 'Heading 1', separatorBefore: true,
    testId: TEST_IDS.TOOLBAR_BTN_HEADING, run: (editor) => editor.insertHeading(1) },
  { id: 'list', icon: <List {...ICON} />, label: 'Bullet list', title: 'Bullet List',
    testId: TEST_IDS.TOOLBAR_BTN_LIST, run: (editor) => editor.insertList(false) },
  { id: 'list-ordered', icon: <ListOrdered {...ICON} />, label: 'Numbered list', title: 'Numbered List',
    testId: TEST_IDS.TOOLBAR_BTN_LIST_ORDERED, run: (editor) => editor.insertList(true) }
]

function formattingActions({ editorRef, runEdit = (edit) => edit() }: SourceCodeToolbarProps): ToolbarAction[] {
  return FORMAT_BUTTONS.map((button) => {
    const shortcut = button.shortcutKey ? formatShortcut(button.shortcutKey, { mod: true }) : undefined
    return {
      id: button.id,
      icon: button.icon,
      label: button.label,
      title: withShortcut(button.title, shortcut),
      shortcut,
      testId: button.testId,
      separatorBefore: button.separatorBefore,
      className: 'toolbar-btn',
      onSelect: () => {
        const editor = editorRef.current
        if (editor) runEdit(() => button.run(editor))
      }
    }
  })
}

/** The toolbar of the source code tab. */
export function SourceCodeToolbar(props: SourceCodeToolbarProps): JSX.Element {
  const { currentFile, editorRef, isAutoSaving, isReloading, wrapLines, onToggleWrapLines, onOpenPreview } = props
  const formatting = isMarkdownFile(currentFile.path) ? formattingActions(props) : []

  const entries: ToolbarEntry[] = [
    ...formatting,
    { ...findAction(editorRef), separatorBefore: formatting.length > 0 },
    SPACER,
    // The dot sits OUTSIDE the live region: it is a persistent state, not news.
    // `aria-hidden` because the tab title already says "modified" in words (QG-11a).
    ...(currentFile.modified
      ? [
          {
            kind: 'pinned' as const,
            id: 'modified',
            yields: true,
            content: (
              <span className="modified-indicator" aria-hidden="true" data-testid={TEST_IDS.MODIFIED_INDICATOR}>
                ●
              </span>
            )
          }
        ]
      : []),
    statusEntry({ isAutoSaving, isReloading }),
    switchAction(
      {
        id: 'wrap-lines',
        icon: <WrapText {...ICON} />,
        label: WRAP_LINES_LABEL,
        testId: TEST_IDS.TOOLBAR_BTN_WRAP_LINES,
        onSelect: onToggleWrapLines
      },
      wrapLines
    ),
    // The corner where every preview has Open as source, so the two take you back and forth
    ...(onOpenPreview !== undefined
      ? [
          {
            id: 'open-preview',
            icon: <Eye {...ICON} />,
            label: OPEN_PREVIEW_LABEL,
            title: OPEN_PREVIEW_LABEL,
            testId: TEST_IDS.TOOLBAR_BTN_OPEN_PREVIEW,
            className: 'toolbar-btn',
            separatorBefore: true,
            moveLast: true,
            onSelect: onOpenPreview
          }
        ]
      : [])
  ]

  return (
    <ToolbarOverflow
      className="markdown-toolbar"
      toolbarLabel={SOURCE_CODE_LABEL}
      testId={TEST_IDS.SOURCE_CODE_TOOLBAR}
      actions={entries}
      buttonClassName="toolbar-btn"
      separatorClassName="toolbar-separator"
      menuLabel={SOURCE_CODE_MENU_LABEL}
      appTooltip
    />
  )
}
