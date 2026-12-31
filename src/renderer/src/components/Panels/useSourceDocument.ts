// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The document of a source code tab: its text, where it is on disk, and every
 * way it is saved.
 *
 * It loads the file, follows it on disk (`useFileWatcher`), saves by itself
 * (`useAutoSave`), and answers a save by id (`useEditorSaveRegistration`). The
 * tab's look – toolbar, editor, menus – is the panel's.
 *
 * @module components/Panels/useSourceDocument
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { IDockviewPanelProps } from 'dockview'
import type * as monaco from 'monaco-editor'
import type { FileStamp } from '../../../../shared/freshness/freshnessTypes'
import { INDICATOR_DURATION_MS } from '../../constants/fileWatch'
import { useAutoSave } from '../../hooks/useAutoSave'
import { useEditorReadOnlyHold } from '../../hooks/useEditorReadOnlyHold'
import { useEditorSaveRegistration } from '../../hooks/useEditorSaveRegistration'
import { useFileWatcher, type UseFileWatcherReturn } from '../../hooks/useFileWatcher'
import { useLatestFileLoad } from '../../hooks/useLatestFileLoad'
import type { SaveIfUnchangedResult } from '../../services/editorSaveRegistry'
import { getLastSeenProjectGeneration } from '../../services/projectGeneration'
import { useProjectStore } from '../../stores/useProjectStore'
import { formatSaveError, loggableError } from '../../utils/errorUtils'
import { logger } from '../../utils/logger'
import { formatTabTitle } from '../../utils/tabTitle'
import type { EditorFile } from '../Editor/fileTab/types'
import type { MonacoEditorHandle } from '../Editor/CodeEditor'
import { useToast } from '../Toast/ToastContext'
import { dismissGlobalToasts } from '../Toast/toastService'
import { shouldAutosave } from './autosaveGate'
import { holdEditorScroll, readEditorText, saveTriggerFor, splitByteOrderMark } from './editorFreshness.logic'
import { extractFileName, settleSavedFile, shouldRecreateParentDirs, shouldToastSaveError, trackSaveInFlight, type SaveTrigger } from './fileTabPanel.logic'

/** The "Save failed" toast of one file, taken away when a later save of it works. */
const saveFailedTopic = (path: string): string => `save-failed:${path}`

/** Options of {@link useSourceDocument}. */
export interface SourceDocumentOptions {
  readonly api: IDockviewPanelProps['api']
  readonly filePath: string | undefined
  readonly panelId: string | undefined
  readonly editorRef: RefObject<MonacoEditorHandle>
  /** dockview draws this tab. */
  readonly isVisible: boolean
}

/** What {@link useSourceDocument} gives the panel. */
export interface SourceDocument {
  /** The open file; `null` until it is read. */
  readonly currentFile: EditorFile | null
  readonly loadError: string | null
  readonly retryLoad: () => void
  /** The file on disk: its state, and Reload, Keep my version… */
  readonly watch: UseFileWatcherReturn
  readonly isAutoSaving: boolean
  /** Writes the text; `true` when it reached the disk. */
  readonly save: (trigger?: SaveTrigger) => Promise<boolean>
  /** The user edited the text. */
  readonly onContentChange: (content: string) => void
  /** Call once Monaco is up: it stays read-only while a save hold is active. */
  readonly onEditorMount: (editor: monaco.editor.IStandaloneCodeEditor) => void
  /** Whether closing now would lose words. */
  readonly isUnsaved: () => boolean
}

/** Runs the document of one source code tab; see the module header. */
export function useSourceDocument(options: SourceDocumentOptions): SourceDocument {
  const { api, panelId, editorRef, isVisible } = options
  const { showToast } = useToast()
  const [currentFile, setCurrentFile] = useState<EditorFile | null>(null)
  // The project session generation the file was loaded under (undefined until a project event was seen)
  const openedGenerationRef = useRef<number | undefined>(undefined)
  // The stamp of the initial read: the tracker catches up with anything newer (#478 G3)
  const [baseline, setBaseline] = useState<FileStamp | undefined>(undefined)
  /** The byte order mark of the text last taken from disk; the editor never holds it, and every save writes it back */
  const byteOrderMarkRef = useRef('')
  /**
   * The last save-failure toast for the CURRENT file, so a failing autosave
   * does not repeat it every few seconds. Reset when the file changes (below).
   */
  const lastSaveErrorRef = useRef<string | null>(null)
  /** The pending "auto-saved" indicator reset, cleared on unmount and by the next autosave */
  const autoSaveIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Stable callback for content taken from disk – uses a functional updater to
  // avoid closing over currentFile, which would rebuild the rule on every keystroke.
  // The minimal edit keeps the cursor and selection; the scroll is put back
  // after the commit, so an outside write never moves the view (#478 F15).
  const handleContentUpdateFromWatcher = useCallback((diskText: string) => {
    const { mark, text: content } = splitByteOrderMark(diskText)
    byteOrderMarkRef.current = mark
    const putScrollBack = holdEditorScroll(editorRef.current?.getEditor())
    setCurrentFile((prev) => prev ? { ...prev, content, modified: false } : prev)
    putScrollBack()
    // The buffer now matches the disk, so the tab's dirty dot goes too. It reads
    // the store, not `modified`, and used to stay on after a Reload.
    if (panelId) {
      useProjectStore.getState().setEditorDirty(panelId, false)
    }
  }, [panelId, editorRef])
  const watch = useFileWatcher({
    filePath: currentFile?.path ?? null,
    hasLocalChanges: currentFile?.modified ?? false,
    ready: baseline !== undefined,
    baseline,
    visible: isVisible,
    onContentUpdate: handleContentUpdateFromWatcher,
    // A read never overwrites a keystroke. With the mark, so that a buffer equal to the disk's text counts as equal
    bufferNow: () => {
      const buffer = editorRef.current?.getEditor()?.getValue()
      return buffer === undefined ? undefined : byteOrderMarkRef.current + buffer
    }
  })
  const { externalChangeDetected, isFileDeleted, isReadOnlyBlocked } = watch

  // A save-failure reason shown for one file must not mute the same reason for
  // the next file this panel shows
  useEffect(() => {
    lastSaveErrorRef.current = null
  }, [currentFile?.path])

  // handleSave needs setIsAutoSaving from useAutoSave, and useAutoSave needs a
  // save callback: the hook is called first and reaches handleSave through
  // this ref, which a layout effect below points at the latest handleSave.
  const handleSaveRef = useRef<(trigger?: SaveTrigger) => Promise<boolean>>(async () => false)
  const autosaveGate = { conflict: externalChangeDetected, deleted: isFileDeleted, contentBlocked: isReadOnlyBlocked }
  const { isAutoSaving, setIsAutoSaving, holdAutoSave, signalChange } = useAutoSave(
    currentFile?.modified ?? false,
    async () => {
      // Never over a changed-on-disk conflict, a deleted file (#460) or content it cannot show (#478 F1)
      if (!shouldAutosave(autosaveGate)) return
      // `false` (a failed write) makes autosave back off until the next edit
      return handleSaveRef.current('autosave')
    },
    { delay: 2000, enabled: true, maxInterval: 30000 }
  )

  // The running save, so a project switch can wait for it (see trackSaveInFlight)
  const saveInFlightRef = useRef<Promise<void> | null>(null)

  /**
   * Saves the current file to disk, through the editor's freshness save
   * (#478 S14, `useFileWatcher.save`): it pauses this tab's own watch, writes
   * in main – an autosave only while the file is still the version the tab
   * read (F7) – adopts the written stamp so the echo stays silent, and resumes.
   *
   * Step ordering contract (do not reorder):
   * 1. Read content from Monaco model (authoritative source, not React state)
   * 2. watch.save – the checked write
   * 3. changed-on-disk: the conflict bar says "Not saved" (F16), no failure toast
   * 4. setCurrentFile modified: false – mark clean, from the buffer as it is now
   *    (if the editor diverged during the async write, it stays dirty)
   *
   * @param trigger - Who asked: the tab's own Cmd+S (`user`), `autosave`, or a
   *   save by id (`registry`); it decides folder restore and the failure toast
   * @param onlyIfUnchanged - Write only over the version the tab read, as an autosave does
   */
  const writeBuffer = useCallback(async (trigger: SaveTrigger, onlyIfUnchanged = false): Promise<SaveIfUnchangedResult> => {
    if (!currentFile) return 'failed'
    if (isReadOnlyBlocked) return 'blocked' // never over content it cannot show (#478 F1)
    const isAutoSave = trigger === 'autosave'

    const finishInFlight = trackSaveInFlight(saveInFlightRef)

    try {
      if (isAutoSave) {
        // A reset still pending from the last autosave must not hide this one's indicator
        if (autoSaveIndicatorTimerRef.current) {
          clearTimeout(autoSaveIndicatorTimerRef.current)
          autoSaveIndicatorTimerRef.current = null
        }
        setIsAutoSaving(true)
      }

      // Step 1: Read content from Monaco model – always reflects latest keystrokes,
      // unlike currentFile.content which may be stale from the useCallback closure
      const contentToSave =
        editorRef.current?.getEditor()?.getValue() ?? currentFile.content

      // Step 2: Write. Only the tab's own Cmd+S (or Restore file) in the deleted
      // state may recreate the folder the file lived in. An autosave or a save
      // by id never does: it would silently resurrect a folder someone just renamed.
      // The write names the project the file was opened under: after a project
      // switch the main process refuses it, so a stale tab never lands in the next project.
      const generation = openedGenerationRef.current
      const reply = await watch.save({
        content: byteOrderMarkRef.current + contentToSave,
        trigger: saveTriggerFor(trigger, isFileDeleted, onlyIfUnchanged),
        ...(isAutoSave || onlyIfUnchanged ? { neverRecreate: true as const } : {}),
        generation,
        ...(shouldRecreateParentDirs(trigger, isFileDeleted) ? { createParentDirs: true as const } : {})
      })
      lastSaveErrorRef.current = null

      // Step 3: a conditional save found the file changed since it was read: nothing
      // was written; the conflict bar (already up) says "Not saved"
      if (reply.status === 'changed-on-disk') {
        setIsAutoSaving(false)
        return 'blocked'
      }

      // The file is on disk now: an earlier "Save failed" no longer holds
      dismissGlobalToasts(saveFailedTopic(currentFile.path))

      // Step 4: settle the file state in one update. If the user typed
      // during the async write, the buffer is ahead of what was written: keep
      // the buffer's text and stay modified. One update, so React never
      // renders the written (older) text as current (functional updater to
      // avoid a stale-closure overwrite).
      const bufferNow = editorRef.current?.getEditor()?.getValue()
      setCurrentFile((prev) => settleSavedFile(prev, contentToSave, bufferNow))
      if (panelId) {
        useProjectStore.getState().setEditorDirty(
          panelId,
          bufferNow !== undefined && bufferNow !== contentToSave
        )
      }

      if (isAutoSave) {
        // Show auto-save indicator briefly (the reset is cleared on unmount)
        autoSaveIndicatorTimerRef.current = setTimeout(() => {
          autoSaveIndicatorTimerRef.current = null
          setIsAutoSaving(false)
        }, INDICATOR_DURATION_MS)
      }
      return 'saved'
    } catch (error) {
      logger.error('Error saving file', loggableError(error))
      setIsAutoSaving(false)
      // Never fail silently: the tab stays dirty and the buffer keeps the edit,
      // so say why. Cmd+S always shows it; an autosave repeats only a reason not
      // yet shown; a save by id shows none, because its caller toasts on
      // `false` (editorSaveRegistry contract) and one failure is one toast.
      if (trigger !== 'registry') {
        const message = formatSaveError(error, extractFileName(currentFile.path))
        if (shouldToastSaveError(trigger, message, lastSaveErrorRef.current)) {
          showToast({ title: 'Save failed', message, type: 'error', duration: 8000, topic: saveFailedTopic(currentFile.path) })
        }
        lastSaveErrorRef.current = message
      }
      return 'failed'
    } finally {
      finishInFlight()
    }
  }, [currentFile, isFileDeleted, watch, showToast, setIsAutoSaving, panelId, isReadOnlyBlocked, editorRef])
  /** @returns `true` when the write succeeded (issue #124: a save by id reads it) */
  const handleSave = useCallback(
    async (trigger: SaveTrigger = 'user'): Promise<boolean> => (await writeBuffer(trigger)) === 'saved',
    [writeBuffer]
  )
  /** The save an export asks for: held back by the same notices as an autosave. */
  const saveIfUnchanged = async (): Promise<SaveIfUnchangedResult> =>
    shouldAutosave(autosaveGate) ? writeBuffer('registry', true) : 'blocked'
  useLayoutEffect(() => {
    handleSaveRef.current = handleSave
  }, [handleSave])

  // When the conflict bar, the deleted notice or a content block goes away with
  // edits unsaved (Keep My Version, Dismiss, the file back), autosave resumes on its own.
  useEffect(() => {
    if (shouldAutosave({ conflict: externalChangeDetected, deleted: isFileDeleted, contentBlocked: isReadOnlyBlocked })) signalChange()
  }, [externalChangeDetected, isFileDeleted, isReadOnlyBlocked, signalChange])

  // Read-only during an autosave hold, including an editor that mounts
  // while the hold is active – see onEditorMount
  const readOnlyHold = useEditorReadOnlyHold(() => editorRef.current?.getEditor())
  const holdReadOnly = useCallback(() => {
    const release = readOnlyHold.hold()
    return () => {
      release()
      // Monaco's "Cannot edit in read-only editor" stays until the caret moves: close it with the hold
      editorRef.current?.getEditor()?.trigger?.('erfana', 'leaveEditorMessage', null)
    }
  }, [readOnlyHold, editorRef])
  // ...and while the file cannot be shown: the buffer is the last good read (#478 F1)
  useEffect(() => (isReadOnlyBlocked ? holdReadOnly() : undefined), [isReadOnlyBlocked, holdReadOnly])

  /** Holds in effect: a question about the unsaved words is open, or the project changes. */
  const holdsRef = useRef(0)
  /** The user's own save. During a hold it writes nothing: ⌘S behind the question would save what "Don't save" gives up. */
  const save = useCallback(
    async (trigger?: SaveTrigger): Promise<boolean> => (holdsRef.current > 0 ? false : handleSave(trigger)),
    [handleSave]
  )
  useEditorSaveRegistration(panelId, () => handleSave('registry'), externalChangeDetected || isReadOnlyBlocked, () => {
    // A hold stops autosave for real (no re-arming by typing or the modified
    // effect) and makes the editor read-only, so nothing new can be typed
    // between a flush and the end of the hold.
    const releaseAutoSave = holdAutoSave()
    const releaseReadOnly = holdReadOnly()
    holdsRef.current += 1
    return () => {
      holdsRef.current -= 1
      releaseReadOnly()
      releaseAutoSave()
    }
  }, () => saveInFlightRef.current ?? Promise.resolve(), watch.reloadIfUnedited, saveIfUnchanged)

  /**
   * Loads the tab's file into the editor; only the latest read applies (see
   * useLatestFileLoad). Nothing changes `params.filePath` on a live editor
   * panel (a reused tab only gets a line to go to), so a load runs on mount (and on
   * "Try again"), never over a buffer holding unsaved edits.
   */
  const { loadError, retry: retryLoad } = useLatestFileLoad(options.filePath, {
    read: async (filePath) => {
      // The project this file is opened under; saves name it
      const generation = getLastSeenProjectGeneration()
      const { content, stamp } = await readEditorText(filePath)
      return { content, generation, stamp }
    },
    onLoaded: (filePath, { content: diskText, generation, stamp }) => {
      const { mark, text: content } = splitByteOrderMark(diskText)
      byteOrderMarkRef.current = mark
      openedGenerationRef.current = generation
      setBaseline(stamp)
      setCurrentFile({ path: filePath, content, modified: false })
    }
    // A failed read is not silent: the tab shows `loadError` in place of the text
  })

  /**
   * Handles content changes from the Monaco editor.
   *
   * @param newContent - New content from the editor
   */
  const handleContentChange = useCallback((newContent: string) => {
    setCurrentFile((prev) => {
      if (!prev) return prev
      return { ...prev, content: newContent, modified: true }
    })
    // Mark panel as dirty in global store
    if (panelId) {
      useProjectStore.getState().setEditorDirty(panelId, true)
    }
    // Reset autosave debounce timer – save fires after user stops typing
    signalChange()
  }, [signalChange, panelId])

  // Update tab title when modified state changes
  // Keyed on path and flag only, so typing (a content change) does not re-set it
  const titlePath = currentFile?.path
  const titleModified = currentFile?.modified ?? false
  useEffect(() => {
    if (titlePath === undefined) return
    const fileName = extractFileName(titlePath)
    const title = formatTabTitle(fileName, titleModified, isFileDeleted)
    api.setTitle(title)
  }, [titleModified, titlePath, isFileDeleted, api])

  // Cleanup: ensure panel is not marked dirty on unmount, and drop a pending
  // indicator reset
  useEffect(() => {
    return () => {
      if (panelId) {
        useProjectStore.getState().setEditorDirty(panelId, false)
      }
      if (autoSaveIndicatorTimerRef.current) {
        clearTimeout(autoSaveIndicatorTimerRef.current)
        autoSaveIndicatorTimerRef.current = null
      }
    }
  }, [panelId]) // panelId never changes, so this still runs on unmount only

  // Read the store the tab's dirty dot and close button read, when the user
  // asks to close. `currentFile.modified` is React state and can lag the edit,
  // so a quick ⌘W after typing saw a clean file and discarded the change.
  const isUnsaved = () =>
    panelId !== undefined
      ? useProjectStore.getState().dirtyPanelIds.has(panelId)
      : (currentFile?.modified ?? false)

  return {
    currentFile,
    loadError,
    retryLoad,
    watch,
    isAutoSaving,
    save,
    onContentChange: handleContentChange,
    onEditorMount: readOnlyHold.applyToMountedEditor,
    isUnsaved
  }
}
