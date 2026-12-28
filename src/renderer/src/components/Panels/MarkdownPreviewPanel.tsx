// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Markdown preview tab: the page a Markdown file makes, and nothing that
 * edits it. "Open as source" opens the text in the source code tab; what is
 * saved there shows here, because this tab follows the file on disk.
 *
 * @module components/Panels/MarkdownPreviewPanel
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { IDockviewPanelProps } from 'dockview'
import type { FileStamp } from '../../../../shared/freshness/freshnessTypes'
import { TEST_IDS } from '../../constants/testids'
import { DOCKVIEW_PANEL_ACTIVE, DOCKVIEW_PANEL_VISIBLE, useDockviewValue } from '../../hooks/useDockviewValue'
import { useFileWatcher } from '../../hooks/useFileWatcher'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts'
import { useLatestFileLoad } from '../../hooks/useLatestFileLoad'
import { useProjectStore } from '../../stores/useProjectStore'
import { defaultPanelKind } from '../../utils/fileKinds'
import { getBasename } from '../../utils/fileUtils'
import { openAsSource, openFileInPanel } from '../../utils/openFileInPanel'
import { formatTabTitle } from '../../utils/tabTitle'
import { useDialog } from '../Dialog'
import { requestHeadingJump } from '../Editor/headingJumps'
import { useMarkdownComments } from '../Editor/markdownComments/useMarkdownComments'
import { EditorErrorBoundary, MarkdownToolbar } from '../Editor/fileTab/components'
import { usePreviewSearch } from '../Editor/fileTab/hooks/useEditorSearch'
import { useExportHandlers } from '../Editor/fileTab/hooks/useExportHandlers'
import { usePreviewWidth } from '../Editor/fileTab/hooks/usePreviewWidth'
import type { EditorFile } from '../Editor/fileTab/types'
import { MarkdownPreview, type MarkdownPreviewHandle } from '../Editor/MarkdownPreview'
import { usePreviewSelectAll } from '../Editor/usePreviewSelectAll'
import { FreshnessNotice } from '../FileConflictNotification/FreshnessNotice'
import { selectNotice } from '../FileConflictNotification/freshnessNoticeCopy'
import { SearchBar } from '../Search'
import { useToast } from '../Toast/ToastContext'
import { afterPaint } from './afterPaint'
import { DocumentStatsBar } from './DocumentStatsBar'
import { readEditorText } from './editorFreshness.logic'
import { EditorLoadError } from './EditorLoadError'
import { SLOW_PAGE_CHARS } from './fileLoadingCopy'
import { FileLoadingState } from './FileLoadingState'
import { calculateStats } from './fileTabPanel.logic'
import './fileTabPanel.css'

/** Params of the Markdown preview tab. */
export interface MarkdownPreviewPanelParams {
  /** Path to the Markdown file */
  filePath?: string
  /** Unique panel identifier */
  panelId?: string
}

/** The Markdown preview tab; see the module header. */
export function MarkdownPreviewPanel(props: IDockviewPanelProps<MarkdownPreviewPanelParams>): JSX.Element {
  const { api, params } = props
  const [panelId] = useState<string | undefined>(() => params?.panelId)
  // dockview keeps every tab mounted: only the one in front may act on a key.
  const isActive = useDockviewValue(api, DOCKVIEW_PANEL_ACTIVE)
  const isVisible = useDockviewValue(api, DOCKVIEW_PANEL_VISIBLE)
  const { showToast } = useToast()
  const { showConfirm } = useDialog()

  // ---- The file, as it is on disk
  const [file, setFile] = useState<EditorFile | null>(null)
  const [baseline, setBaseline] = useState<FileStamp | undefined>(undefined)
  const [limitedDismissed, setLimitedDismissed] = useState(false)
  const takeFromDisk = useCallback((content: string) => setFile((prev) => prev && { ...prev, content }), [])
  const watch = useFileWatcher({
    filePath: file?.path ?? null,
    hasLocalChanges: false,
    ready: baseline !== undefined,
    baseline,
    visible: isVisible,
    onContentUpdate: takeFromDisk
  })
  const fileName = (file && getBasename(file.path)) || 'File'

  // ---- The page
  const previewHandleRef = useRef<MarkdownPreviewHandle>(null)
  const previewRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    previewRef.current = previewHandleRef.current?.element ?? null
  }, [file])
  const { fullWidth, toggleFullWidth } = usePreviewWidth()
  const searchProvider = usePreviewSearch(previewRef, { filePath: file?.path, active: isActive })
  usePreviewSelectAll(isActive, () => previewHandleRef.current?.element ?? null)
  const exports = useExportHandlers({ currentFile: file, previewHandleRef, showToast, checkDisk: watch.reloadIfUnedited })

  const closeTab = (): void => api.close()
  // Nothing to save here; the key is taken so that the browser does not answer it
  useKeyboardShortcuts({ panelId: api.id, onSave: () => {}, onClose: closeTab, isModified: false, showConfirm, fileName, enabled: isActive })

  // ---- Other tabs
  const filePath = file?.path
  const showSource = useCallback(
    (line?: number) => {
      if (filePath) openAsSource(useProjectStore.getState().dockviewApi ?? undefined, filePath, line)
    },
    [filePath]
  )
  const openLink = useCallback(
    async (target: string, anchor?: string) => {
      const dockviewApi = useProjectStore.getState().dockviewApi
      if (!dockviewApi) {
        showToast({ title: 'Error', message: 'Editor not ready', type: 'error', duration: 3000 })
        return
      }
      // The kind by name: Markdown as a page, a picture in the image viewer, all else as source.
      // HTML too: a link never starts a page's scripts, so `resolvePanelKind` is not asked.
      const panel = openFileInPanel(dockviewApi, target, { kind: defaultPanelKind(target) })
      // The heading is in the opened file, so its own preview does the jump
      if (anchor && panel) requestHeadingJump(String(panel.params?.filePath ?? target), anchor)
    },
    [showToast]
  )

  const comments = useMarkdownComments({
    panelId,
    filePath,
    content: file?.content ?? '',
    openSource: showSource,
    isActivePanel: isActive,
    isVisible,
    panelApi: api,
    onFileWritten: watch.reloadIfUnedited
  })

  // The page of a long text is built in one step that stops the window: say so first, and let that be drawn
  const [isLongWait, setIsLongWait] = useState(false)
  const { loadError, retry } = useLatestFileLoad(params?.filePath, {
    read: async (path) => {
      setIsLongWait(false)
      const read = await readEditorText(path)
      if (read.content.length >= SLOW_PAGE_CHARS) {
        flushSync(() => setIsLongWait(true))
        await afterPaint()
      }
      return read
    },
    onLoaded: (path, { content, stamp }) => {
      setBaseline(stamp)
      comments.prefetch(path) // 024-NFR-001: main reads the comments while the page renders
      setFile({ path, content, modified: false })
    }
    // A failed read is not silent: the tab shows `loadError` in place of the page
  })

  const isDeleted = watch.isFileDeleted
  useEffect(() => {
    if (filePath !== undefined) api.setTitle(formatTabTitle(getBasename(filePath), false, isDeleted))
  }, [api, filePath, isDeleted])

  const content = file?.content
  const stats = useMemo(() => (content === undefined ? null : calculateStats(content)), [content])

  return (
    <div className="markdown-editor-panel" tabIndex={0} {...comments.panelKeys}>
      {file ? (
        <>
          <EditorErrorBoundary componentName="MarkdownToolbar" fallback={null}>
            <MarkdownToolbar
              isReloading={watch.isReloading}
              isExportingPdf={exports.isExportingPdf}
              isExportingDocx={exports.isExportingDocx}
              fullWidth={fullWidth}
              onToggleFullWidth={toggleFullWidth}
              onOpenAsSource={() => showSource()}
              onExportPdf={exports.handleExportPdf}
              onExportDocx={exports.handleExportDocx}
              commentTools={comments.tools}
              selectModeTool={comments.modeTool}
              selectModeOn={comments.selectMode}
            />
          </EditorErrorBoundary>
          {comments.band}
          <FreshnessNotice
            notice={selectNotice({ state: watch.state, fileName, tab: 'markdown', tooLargeSize: watch.tooLargeSize, limitedDismissed })}
            fileName={fileName}
            handlers={{
              close: closeTab,
              reload: () => void watch.reloadFromDisk(),
              'dismiss-limited': () => setLimitedDismissed(true)
            }}
          />
          <EditorErrorBoundary componentName="MarkdownPreview">
            <div className="editor-content" role="region" aria-label="Preview" data-testid={TEST_IDS.EDITOR_CONTENT}>
              <div className="preview-pane" data-testid={TEST_IDS.PREVIEW_PANE}>
                <MarkdownPreview
                  ref={previewHandleRef}
                  content={file.content}
                  filePath={file.path}
                  onOpenFile={openLink}
                  isVisible={isVisible}
                  fullWidth={fullWidth}
                />
                {isActive && <SearchBar provider={searchProvider} />}
                {comments.overlay}
              </div>
            </div>
          </EditorErrorBoundary>
        </>
      ) : loadError && !isLongWait ? (
        <EditorLoadError message={loadError} onRetry={retry} />
      ) : (
        params?.filePath && <FileLoadingState filePath={params.filePath} isLong={isLongWait} />
      )}

      <EditorErrorBoundary componentName="DocumentStatsBar" fallback={null}>
        <DocumentStatsBar stats={stats} selectedText="" />
      </EditorErrorBoundary>
    </div>
  )
}
