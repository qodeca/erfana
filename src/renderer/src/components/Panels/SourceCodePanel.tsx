// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The source code tab: any text file, as text, with save by itself.
 *
 * It is the one place in Erfana that edits a file. A type without a preview
 * opens here on a plain click; a type with one (Markdown, HTML, SVG) through
 * "Open as source". The document itself – load, follow, save – is
 * `useSourceDocument`; this component draws the tab around it.
 *
 * @module components/Panels/SourceCodePanel
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { IDockviewPanelProps } from 'dockview'
import type * as monaco from 'monaco-editor'
import { TEST_IDS } from '../../constants/testids'
import { DOCKVIEW_PANEL_ACTIVE, DOCKVIEW_PANEL_VISIBLE, useDockviewValue } from '../../hooks/useDockviewValue'
import { useEditorContextMenu } from '../../hooks/useEditorContextMenu'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { useEditorViewHandover } from '../../hooks/useTabViewHandover'
import { closeUnsavedTab } from '../../utils/closeUnsavedTab'
import { getBasename } from '../../utils/fileUtils'
import { logger } from '../../utils/logger'
import { EditorContextMenu } from '../ContextMenu/EditorContextMenu'
import { useDialog } from '../Dialog'
import { EditorErrorBoundary, SourceCodeToolbar } from '../Editor/fileTab/components'
import { SOURCE_CODE_LABEL } from '../Editor/fileTab/components/markdownToolbarCopy'
import { useSourceSearch } from '../Editor/fileTab/hooks/useEditorSearch'
import { CodeEditor, type MonacoEditorHandle } from '../Editor/CodeEditor'
import { FreshnessNotice } from '../FileConflictNotification/FreshnessNotice'
import { selectNotice } from '../FileConflictNotification/freshnessNoticeCopy'
import { SearchBar } from '../Search'
import { DocumentStatsBar } from './DocumentStatsBar'
import { EditorLoadError } from './EditorLoadError'
import { FileLoadingState } from './FileLoadingState'
import { calculateStats } from './fileTabPanel.logic'
import { useOpenPreview } from './useOpenPreview'
import { useSourceDocument } from './useSourceDocument'
import './fileTabPanel.css'

/** A place in the text to go to; a new object each time it is asked for. */
interface SourceJump {
  readonly line: number
  readonly column?: number
}

/** Params of the source code tab. */
export interface SourceCodePanelParams {
  /** Path to the file to open */
  filePath?: string
  /** Unique panel identifier */
  panelId?: string
  /** Line to open at (a terminal link, "Go to source") */
  initialLine?: number
  /** Column to open at */
  initialColumn?: number
  /** Set by `openFileInPanel` when the open tab is asked for a line */
  jump?: SourceJump
}

/** The source code tab; see the module header. */
export function SourceCodePanel(props: IDockviewPanelProps<SourceCodePanelParams>): JSX.Element {
  const { api, params } = props
  // The id the tab was opened with, read once: nothing re-points a live editor
  // panel at another id. State rather than a ref so render may read it.
  const [panelId] = useState<string | undefined>(() => params?.panelId)
  // dockview keeps every tab mounted: only the one in front may act on a key.
  const isActive = useDockviewValue(api, DOCKVIEW_PANEL_ACTIVE)
  const isVisible = useDockviewValue(api, DOCKVIEW_PANEL_VISIBLE)
  const editorRef = useRef<MonacoEditorHandle>(null)
  const { showConfirm, showUnsavedChanges } = useDialog()

  const document = useSourceDocument({ api, filePath: params?.filePath, panelId, editorRef, isVisible })
  const { currentFile, loadError, watch, save, isUnsaved, onEditorMount } = document
  const fileName = (currentFile && getBasename(currentFile.path)) || 'File'

  const openPreview = useOpenPreview(currentFile?.path, isVisible)
  const [wrapLines, setWrapLines] = useState(false)
  const [selectedText, setSelectedText] = useState('')
  // The "limited live refresh" notice was dismissed for this tab (#478 F35)
  const [limitedDismissed, setLimitedDismissed] = useState(false)
  const searchProvider = useSourceSearch(editorRef, { filePath: currentFile?.path, active: isActive })
  const menu = useEditorContextMenu({ editorRef })

  // A format button took the focus with the click: give it back, so the next key goes to the text.
  // The undo stops make the edit its own step: undo takes back the format, not the words typed before it.
  const runToolbarEdit = (edit: () => void): void => {
    const editor = editorRef.current?.getEditor()
    editor?.pushUndoStop()
    edit()
    editor?.pushUndoStop()
    editor?.focus()
  }

  const closeTab = (): void => api.close()
  useKeyboardShortcuts({
    panelId: panelId ?? api.id,
    onSave: () => save('user'),
    onClose: closeTab,
    isModified: isUnsaved,
    showConfirm,
    showUnsavedChanges,
    fileName: currentFile ? fileName : null,
    enabled: isActive
  })

  // ---- Go to a line, once Monaco is up
  const [isEditorReady, setIsEditorReady] = useState(false)
  const restoreView = useEditorViewHandover(params?.filePath, () => editorRef.current?.getEditor())
  const handleEditorMount = useCallback(
    (editor: monaco.editor.IStandaloneCodeEditor) => {
      onEditorMount(editor)
      restoreView(editor)
      setIsEditorReady(true)
    },
    [onEditorMount, restoreView]
  )
  const { initialLine, initialColumn, jump } = params ?? {}
  useEffect(() => {
    const target = jump ?? (initialLine ? { line: initialLine, column: initialColumn } : null)
    if (!isEditorReady || target === null) return
    editorRef.current?.setPositionAndReveal(target.line, target.column)
    logger.info('Positioned the source code tab', { line: target.line, column: target.column })
  }, [isEditorReady, initialLine, initialColumn, jump])

  // Keyed on the text alone, so a save that only flips `modified` does not recount
  const content = currentFile?.content
  const stats = useMemo(() => (content === undefined ? null : calculateStats(content)), [content])

  return (
    <div className="markdown-editor-panel" tabIndex={0}>
      {currentFile ? (
        <>
          <EditorErrorBoundary componentName="SourceCodeToolbar" fallback={null}>
            <SourceCodeToolbar
              currentFile={currentFile}
              editorRef={editorRef}
              runEdit={runToolbarEdit}
              isAutoSaving={document.isAutoSaving}
              isReloading={watch.isReloading}
              wrapLines={wrapLines}
              onToggleWrapLines={() => setWrapLines((on) => !on)}
              onOpenPreview={openPreview}
            />
          </EditorErrorBoundary>
          <FreshnessNotice
            notice={selectNotice({ state: watch.state, fileName, tab: 'editor', tooLargeSize: watch.tooLargeSize, limitedDismissed })}
            fileName={fileName}
            handlers={{
              restore: () => void save('user'),
              close: () =>
                void closeUnsavedTab({ panelId: panelId ?? api.id, isUnsaved: isUnsaved(), fileName, showConfirm, showUnsavedChanges, close: closeTab }),
              'reload-from-disk': () => void watch.reloadFromDisk(),
              'keep-local': watch.keepLocal,
              'dismiss-conflict': watch.dismissConflict,
              reload: () => void watch.reloadFromDisk(),
              'dismiss-limited': () => setLimitedDismissed(true)
            }}
          />
          <EditorErrorBoundary componentName="SourceCodeEditor">
            <div className="editor-content" role="region" aria-label={SOURCE_CODE_LABEL} data-testid={TEST_IDS.EDITOR_CONTENT}>
              <div className="editor-pane" data-testid={TEST_IDS.EDITOR_PANE}>
                <CodeEditor
                  ref={editorRef}
                  value={currentFile.content}
                  onChange={document.onContentChange}
                  filePath={currentFile.path}
                  wrapLines={wrapLines}
                  onSelectionChange={setSelectedText}
                  onEditorMount={handleEditorMount}
                  onContextMenu={menu.handleEditorContextMenu}
                />
                {isActive && <SearchBar provider={searchProvider} />}
              </div>
            </div>
          </EditorErrorBoundary>
        </>
      ) : loadError ? (
        <EditorLoadError message={loadError} onRetry={document.retryLoad} />
      ) : (
        params?.filePath && <FileLoadingState filePath={params.filePath} />
      )}

      <EditorErrorBoundary componentName="DocumentStatsBar" fallback={null}>
        <DocumentStatsBar stats={stats} selectedText={selectedText} />
      </EditorErrorBoundary>

      {menu.editorContextMenu && currentFile && (
        <EditorContextMenu
          x={menu.editorContextMenu.x}
          y={menu.editorContextMenu.y}
          selectedText={menu.editorContextMenu.selectedText}
          filePath={currentFile.path}
          fullDocument={currentFile.content}
          startLine={menu.editorContextMenu.startLine}
          endLine={menu.editorContextMenu.endLine}
          onClose={menu.handleCloseEditorContextMenu}
          onCopy={menu.handleEditorCopy}
          onCut={menu.handleEditorCut}
          onPaste={menu.handleEditorPaste}
          onDelete={menu.handleEditorDelete}
        />
      )}
    </div>
  )
}
