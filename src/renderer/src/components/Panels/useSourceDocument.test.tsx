// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link useSourceDocument}: one file's text from the disk to the editor and
 * back – autosave, the user's own save, a save by id, and what the user is told
 * when a write or a read fails. The real tracker runs over a fake disk; the
 * editor is a text buffer.
 *
 * Content that cannot be shown and a deleted file: `SourceCodePanel.blockedSave`
 * and `.deletedRecover`.
 */
import { act, renderHook, type RenderHookResult } from '@testing-library/react'
import type { DockviewApi, IDockviewPanelProps } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INDICATOR_DURATION_MS } from '../../constants/fileWatch'
import { editorSaveRegistry } from '../../services/editorSaveRegistry'
import { useProjectStore } from '../../stores/useProjectStore'
import { resetCommentPendingWrites, trackCommentWrite, type TrackedCommentWrite } from '../Comments/commentPendingWrites'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { useSourceDocument, type SourceDocument, type SourceDocumentOptions } from './useSourceDocument'

vi.mock('monaco-editor', () => ({}))
const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))

const PATH = '/project/main.py'
const ID = 'editor-main'
/** Longer than autosave waits after the last key, shorter than the next try. */
const AUTOSAVE_MS = 2100

describe('useSourceDocument', () => {
  let tab: FileTabHarness
  let buffer: string
  let readOnly: boolean
  let api: IDockviewPanelProps['api']

  beforeEach(() => {
    vi.useFakeTimers()
    showToast.mockClear()
    tab = installFileTab(PATH, 'one\n')
    buffer = 'one\n'
    readOnly = false
    api = fileTabProps({}).api
  })
  afterEach(() => {
    tab.restore()
    vi.useRealTimers()
  })

  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  async function open(over: Partial<SourceDocumentOptions> = {}): Promise<RenderHookResult<SourceDocument, unknown>> {
    const editor = {
      getValue: () => buffer,
      updateOptions: (options: { readOnly?: boolean }) => void (readOnly = options.readOnly ?? readOnly)
    }
    const editorRef = { current: { getEditor: () => editor } } as unknown as SourceDocumentOptions['editorRef']
    const hook = renderHook(() => useSourceDocument({ api, filePath: PATH, panelId: ID, editorRef, isVisible: true, ...over }))
    await pass(0)
    return hook
  }
  const type = (hook: RenderHookResult<SourceDocument, unknown>, text: string): void => {
    buffer = text
    act(() => hook.result.current.onContentChange(text))
  }
  const dirty = (): boolean => useProjectStore.getState().dirtyPanelIds.has(ID)
  const breakWrites = (reason = 'EACCES: permission denied') =>
    vi.spyOn(tab.source, 'writeText').mockRejectedValue(new Error(reason))
  const saveFailures = (): number => showToast.mock.calls.filter(([toast]) => toast.title === 'Save failed').length

  it('saves by itself after typing stops, shows that for a moment, and is clean again', async () => {
    const hook = await open()
    type(hook, 'two\n')
    expect(dirty()).toBe(true)
    expect(hook.result.current.isUnsaved()).toBe(true)

    await pass(AUTOSAVE_MS)
    expect(tab.disk.content(PATH)).toBe('two\n')
    expect(dirty()).toBe(false)
    expect(hook.result.current.currentFile).toMatchObject({ content: 'two\n', modified: false })
    expect(hook.result.current.isAutoSaving).toBe(true)
    await pass(INDICATOR_DURATION_MS)
    expect(hook.result.current.isAutoSaving).toBe(false)
  })

  it('stays unsaved when a key was pressed while the write ran, and then saves that key too', async () => {
    const hook = await open()
    type(hook, 'two\n')
    const write = tab.source.writeText.bind(tab.source)
    vi.spyOn(tab.source, 'writeText').mockImplementationOnce(async (request) => {
      buffer = 'two and more\n'
      return write(request)
    })
    await act(async () => void (await hook.result.current.save()))
    expect(tab.disk.content(PATH)).toBe('two\n')
    expect(dirty()).toBe(true)
    expect(hook.result.current.currentFile).toMatchObject({ content: 'two and more\n', modified: true })

    await pass(AUTOSAVE_MS)
    expect(tab.disk.content(PATH)).toBe('two and more\n')
    expect(dirty()).toBe(false)
  })

  it('an autosave never writes over a change it did not see: the tab goes into conflict instead', async () => {
    const hook = await open()
    type(hook, 'mine\n')
    tab.source.muted = true // the watch says nothing, so only the write can find out
    act(() => tab.disk.write(PATH, 'theirs\n'))

    await pass(AUTOSAVE_MS)
    expect(tab.disk.content(PATH)).toBe('theirs\n')
    expect(hook.result.current.watch.externalChangeDetected).toBe(true)
    expect(hook.result.current.isAutoSaving).toBe(false)
    expect(dirty()).toBe(true)
    expect(saveFailures()).toBe(0)
  })

  it('takes a change from disk when nothing was typed, and is not unsaved after it', async () => {
    const hook = await open()
    act(() => tab.disk.write(PATH, 'theirs\n'))
    await pass(1000)
    expect(hook.result.current.currentFile).toMatchObject({ content: 'theirs\n', modified: false })
    expect(dirty()).toBe(false)
  })

  describe('when a write fails', () => {
    it('an autosave says why once, the user’s own save says it each time, and the words stay unsaved', async () => {
      const hook = await open()
      breakWrites()
      type(hook, 'two\n')
      await pass(AUTOSAVE_MS)
      type(hook, 'two!\n')
      await pass(AUTOSAVE_MS)
      expect(saveFailures()).toBe(1)
      expect(hook.result.current.isAutoSaving).toBe(false)

      let saved: boolean | undefined
      await act(async () => void (saved = await hook.result.current.save('user')))
      expect(saved).toBe(false)
      expect(saveFailures()).toBe(2)
      expect(dirty()).toBe(true)
      expect(tab.disk.content(PATH)).toBe('one\n')
    })

    it('a good save in between makes the same reason news again', async () => {
      const hook = await open()
      const broken = breakWrites()
      type(hook, 'two\n')
      await pass(AUTOSAVE_MS)
      broken.mockRestore()
      await act(async () => void (await hook.result.current.save()))
      breakWrites()
      type(hook, 'three\n')
      await pass(AUTOSAVE_MS)
      expect(saveFailures()).toBe(2)
    })

    it('a save by id says nothing itself: the one who asked for it does', async () => {
      const hook = await open()
      breakWrites()
      type(hook, 'two\n')
      let answer: unknown
      await act(async () => void (answer = await editorSaveRegistry.save(ID)))
      expect(answer).toBe(false)
      expect(saveFailures()).toBe(0)

      await pass(AUTOSAVE_MS)
      expect(saveFailures(), 'the tab’s own autosave still says it').toBe(1)
    })
  })

  it('a hold stops autosave and typing, and its release gives both back', async () => {
    const hook = await open()
    type(hook, 'two\n')
    let release = (): void => {}
    act(() => void (release = editorSaveRegistry.holdAutosave(ID)))
    expect(readOnly).toBe(true)
    await pass(40_000)
    expect(tab.source.writeCalls).toEqual([])

    act(() => release())
    expect(readOnly).toBe(false)
    await pass(AUTOSAVE_MS)
    expect(tab.disk.content(PATH)).toBe('two\n')
  })

  it('a file that cannot be read gives the reason, and Try again opens it', async () => {
    tab.disk.remove(PATH, { silent: true })
    const hook = await open()
    expect(hook.result.current.currentFile).toBeNull()
    expect(hook.result.current.loadError).toEqual(expect.any(String))
    expect(showToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Could not open file', type: 'error' }))
    await expect(hook.result.current.save()).resolves.toBe(false)

    tab.disk.write(PATH, 'back\n', { silent: true })
    act(() => hook.result.current.retryLoad())
    await pass(0)
    expect(hook.result.current.loadError).toBeNull()
    expect(hook.result.current.currentFile?.content).toBe('back\n')
  })

  describe('a preview writes a comment into the file, and the watch says nothing', () => {
    const COMMENTED = 'one\n<!-- a comment -->\n'

    beforeEach(() => {
      tab.source.muted = true
      const panel = { id: ID, params: { filePath: PATH }, view: { contentComponent: 'editor' } }
      useProjectStore.setState({ dockviewApi: { panels: [panel] } as unknown as DockviewApi })
    })
    afterEach(resetCommentPendingWrites)

    const startComment = (): TrackedCommentWrite =>
      trackCommentWrite(
        { panelId: 'markdown-main', op: 'add', draftToken: 'a'.repeat(32), text: 'a comment' },
        { file: 'main.py', filePath: PATH }
      )
    /** Main wrote the file, and then answered. */
    const landComment = (write: TrackedCommentWrite): Promise<void> => {
      tab.disk.write(PATH, COMMENTED)
      return act(async () => write.answered({ ok: true, threadKey: 't1' }))
    }

    it('the user’s next save keeps the comment', async () => {
      const hook = await open()
      await landComment(startComment())
      await pass(1000)
      buffer = hook.result.current.currentFile?.content ?? '' // the editor draws what the document holds

      type(hook, `${buffer}two\n`)
      await act(async () => void (await hook.result.current.save('user')))
      expect(tab.disk.content(PATH)).toBe(`${COMMENTED}two\n`)
    })

    it('words typed while the comment was written stay, and the tab asks which version to keep', async () => {
      const hook = await open()
      const write = startComment()
      type(hook, 'mine\n')
      await landComment(write)
      await pass(1000)

      expect(hook.result.current.currentFile).toMatchObject({ content: 'mine\n', modified: true })
      expect(hook.result.current.watch.externalChangeDetected).toBe(true)
      expect(tab.disk.content(PATH)).toBe(COMMENTED)
    })
  })

  it('the tab title says that the file has unsaved words', async () => {
    const hook = await open()
    expect(api.setTitle).toHaveBeenLastCalledWith('main.py')
    type(hook, 'two\n')
    const [title] = vi.mocked(api.setTitle).mock.lastCall ?? []
    expect(title).not.toBe('main.py')
    expect(title).toContain('main.py')
  })

  it('a closed tab is no longer unsaved, and can no longer be saved by id', async () => {
    const hook = await open()
    type(hook, 'two\n')
    hook.unmount()
    expect(dirty()).toBe(false)
    expect(editorSaveRegistry.has(ID)).toBe(false)
  })

  it('without a panel id it still knows that there are unsaved words', async () => {
    const hook = await open({ panelId: undefined })
    expect(hook.result.current.isUnsaved()).toBe(false)
    type(hook, 'two\n')
    expect(hook.result.current.isUnsaved()).toBe(true)
  })
})
