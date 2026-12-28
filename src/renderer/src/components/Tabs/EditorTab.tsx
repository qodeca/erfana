// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * EditorTab Component
 *
 * Chrome-style tab component for the tabs that show a file as a page or as
 * text, with:
 * - Dynamic sizing (as wide as its name, min 120px, max 300px)
 * - Filename display with text truncation
 * - Dirty indicator (filled circle) for unsaved changes
 * - Close button with confirmation for dirty files
 * - Middle-click to close
 * - Context menu (Close, Close Others, Close All)
 * - Native tooltip showing filename and relative path
 */

import { useState, useCallback, useRef, MouseEvent, type ReactNode } from 'react'
import { FileCode, X } from 'lucide-react'
import { IDockviewPanelHeaderProps } from 'dockview'
import { useProjectStore } from '../../stores/useProjectStore'
import { useDialog } from '../Dialog'
import { ContextMenu } from '../ContextMenu/ContextMenu'
import { useTabContextMenu } from './useTabContextMenu'
import { useTabMenuKey } from './useTabMenuKey'
import { isKeyboardMenuEcho } from '../ContextMenu/contextMenuKey'
import { useTabTitle } from './useTabTitle'
import { useProjectManagementContext } from '../../context/ProjectManagementContext'
import { TEST_IDS, getDynamicTestId } from '../../constants/testids'
import { closeUnsavedTab } from '../../utils/closeUnsavedTab'
import { getBasename, getDisplayRelativePath } from '../../utils/fileUtils'
import { DELETED_TAB_MARKER } from '../../utils/tabTitle'
import { EDITOR_TAB_COPY, SOURCE_CODE_VIEW } from './editorTabCopy'
import './EditorTab.css'

interface EditorTabParams {
  filePath?: string
  panelId?: string
}

/** Tells a tab from the other tab of the same file: an icon for the eye, words for a screen reader. */
interface EditorTabView {
  readonly icon: ReactNode
  readonly name: string
}

export function EditorTab(props: IDockviewPanelHeaderProps<EditorTabParams> & { view?: EditorTabView }) {
  const { api, params, view } = props
  const filePath = params?.filePath || ''
  const panelId = params?.panelId || api.id

  // Get dirty state from store using selector pattern for performance
  const isDirty = useProjectStore((state) => state.dirtyPanelIds.has(panelId))

  // Get project path for relative path calculation
  const { projectPath } = useProjectManagementContext()

  // Dialog for confirmation
  const { showConfirm, showUnsavedChanges } = useDialog()

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  // Shift+F10 / the Menu key on the focused tab (#90).
  useTabMenuKey(rootRef, setContextMenu)

  // Get context menu items
  const contextMenuItems = useTabContextMenu(panelId, () => setContextMenu(null))

  // Get filename and tooltip content with relative path. The LABEL comes from
  // the panel's live title, so the editor's "(deleted)" marker actually renders
  // - it used to be set via `api.setTitle` and read by nobody (issue #70). The
  // unsaved-changes bullet is NOT taken from the title: this tab draws its own
  // indicator from the store, and both would show at once.
  const fileName = getBasename(filePath) || 'Untitled'
  const { label, isDeleted } = useTabTitle(api, fileName)
  const relativePath = getDisplayRelativePath(filePath, projectPath)
  const viewText = view === undefined ? '' : EDITOR_TAB_COPY.view(view.name)
  const tooltipContent = `${fileName}${isDeleted ? ` ${DELETED_TAB_MARKER}` : ''}${viewText}\n${relativePath}`

  /**
   * Handle close with dirty file confirmation
   */
  const handleClose = useCallback(
    async (e?: MouseEvent) => {
      e?.stopPropagation()

      await closeUnsavedTab({
        panelId,
        isUnsaved: isDirty,
        fileName,
        showConfirm,
        showUnsavedChanges,
        close: () => {
          // Mark as clean before closing to prevent stale state
          useProjectStore.getState().setEditorDirty(panelId, false)
          api.close()
        }
      })
    },
    [api, isDirty, fileName, panelId, showConfirm, showUnsavedChanges]
  )

  /**
   * Handle middle-click to close
   */
  const handleAuxClick = useCallback(
    (e: MouseEvent) => {
      if (e.button === 1) {
        // Middle mouse button
        e.preventDefault()
        handleClose()
      }
    },
    [handleClose]
  )

  /**
   * Handle context menu (right-click)
   */
  const handleContextMenu = useCallback((e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    // The Windows Menu-key echo of a menu the keyboard already opened (#90).
    if (isKeyboardMenuEcho()) return
    setContextMenu({ x: e.clientX, y: e.clientY })
  }, [])

  /**
   * Handle drag start - prevent default for tab component
   */
  const handleDragStart = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  return (
    <>
      <div
        ref={rootRef}
        className="editor-tab"
        title={tooltipContent}
        onAuxClick={handleAuxClick}
        onContextMenu={handleContextMenu}
        draggable={false}
        onDragStart={handleDragStart}
        onDrag={handleDragStart}
        data-testid={getDynamicTestId(TEST_IDS.TAB_ITEM, filePath)}
      >
        <span className="editor-tab-label" data-testid={getDynamicTestId(TEST_IDS.TAB_LABEL, filePath)}>
          {isDirty && (
            <span
              className="editor-tab-dirty-indicator"
              aria-label="Unsaved changes"
              data-testid={getDynamicTestId(TEST_IDS.TAB_DIRTY, filePath)}
            />
          )}
          {view !== undefined && (
            <span className="editor-tab-icon" aria-hidden="true">
              {view.icon}
            </span>
          )}
          <span className="editor-tab-filename">
            {label}
            {isDeleted && <span className="editor-tab-deleted"> {DELETED_TAB_MARKER}</span>}
          </span>
          {view !== undefined && <span className="editor-tab-view-name">{viewText}</span>}
        </span>

        <button
          className="editor-tab-close"
          onClick={handleClose}
          title="Close"
          aria-label={EDITOR_TAB_COPY.close(fileName, view?.name)}
          data-testid={getDynamicTestId(TEST_IDS.TAB_CLOSE, filePath)}
        >
          <X size={14} strokeWidth={2} />
        </button>
      </div>

      {/* Context menu */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </>
  )
}

const SOURCE_CODE: EditorTabView = { icon: <FileCode size={14} strokeWidth={2} />, name: SOURCE_CODE_VIEW }

/** The tab of the source code panel: its icon and its name tell it from the preview of the same file. */
export function SourceCodeTab(props: IDockviewPanelHeaderProps<EditorTabParams>) {
  return <EditorTab {...props} view={SOURCE_CODE} />
}
