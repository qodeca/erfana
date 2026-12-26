// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The save an export asks a source code tab for ({@link saveSourceTabOf}): like
 * an autosave it never writes over a file the tab has not seen, and never
 * brings a deleted file back. The real document and tracker run over a fake disk.
 */
import { act, renderHook, type RenderHookResult } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSourceTabOf, type FileSaveOutcome } from '../../services/editorSaveByFile'
import { useProjectStore } from '../../stores/useProjectStore'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { useSourceDocument, type SourceDocument, type SourceDocumentOptions } from './useSourceDocument'

vi.mock('monaco-editor', () => ({}))
const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))

const PATH = '/project/notes.md'
const ID = 'editor-notes'
/** Longer than autosave waits after the last key, shorter than the next try. */
const AUTOSAVE_MS = 2100

describe('useSourceDocument – the save before an export', () => {
  let tab: FileTabHarness
  let buffer: string

  beforeEach(() => {
    vi.useFakeTimers()
    showToast.mockClear()
    tab = installFileTab(PATH, 'one\n')
    buffer = 'one\n'
    const panel = { id: ID, params: { filePath: PATH }, view: { contentComponent: 'editor' } }
    useProjectStore.setState({ dockviewApi: { panels: [panel] } as unknown as DockviewApi })
  })
  afterEach(() => {
    tab.restore()
    vi.useRealTimers()
  })

  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const written = (): string[] => tab.source.writeCalls.map((call) => call.content)

  async function open(): Promise<RenderHookResult<SourceDocument, unknown>> {
    const { api } = fileTabProps({})
    const editorRef = { current: { getEditor: () => ({ getValue: () => buffer, updateOptions: () => {} }) } } as unknown as SourceDocumentOptions['editorRef']
    const hook = renderHook(() => useSourceDocument({ api, filePath: PATH, panelId: ID, editorRef, isVisible: true }))
    await pass(0)
    return hook
  }
  const type = (hook: RenderHookResult<SourceDocument, unknown>, text: string): void => {
    buffer = text
    act(() => hook.result.current.onContentChange(text))
  }
  async function saveForExport(): Promise<FileSaveOutcome | undefined> {
    let outcome: FileSaveOutcome | undefined
    await act(async () => void (outcome = await saveSourceTabOf(PATH)))
    return outcome
  }

  it('writes the unsaved words', async () => {
    const hook = await open()
    type(hook, 'mine\n')
    expect(await saveForExport()).toBe('saved')
    expect(tab.disk.content(PATH)).toBe('mine\n')
  })

  it('never brings a deleted file back', async () => {
    const hook = await open()
    act(() => tab.disk.remove(PATH))
    await pass(1000)
    expect(hook.result.current.watch.isFileDeleted).toBe(true)
    type(hook, 'mine\n')

    expect(await saveForExport()).toBe('blocked')
    expect(tab.disk.exists(PATH)).toBe(false)
    expect(hook.result.current.isUnsaved()).toBe(true)
  })

  it.each([
    ['its watch says nothing', () => void (tab.source.muted = true)],
    ['its watch waits for a slot', () => tab.source.scriptSubscribe({ kind: 'queued' })]
  ])('never writes over a newer text the tab has not noticed (%s): the tab shows the conflict', async (_name, silence) => {
    silence()
    const hook = await open()
    type(hook, 'mine\n')
    act(() => tab.disk.write(PATH, 'the agent’s\n'))
    expect(hook.result.current.watch.externalChangeDetected).toBe(false)

    expect(await saveForExport()).toBe('blocked')
    expect(tab.disk.content(PATH)).toBe('the agent’s\n')
    expect(hook.result.current.watch.externalChangeDetected).toBe(true)
    expect(hook.result.current.isUnsaved()).toBe(true)
    expect(showToast, 'the export says it, not the tab').not.toHaveBeenCalled()
  })

  describe('while an autosave is still writing', () => {
    /** The tab whose autosave of "two" is held in the middle of its write. */
    async function autosaving(): Promise<RenderHookResult<SourceDocument, unknown>> {
      const hook = await open()
      tab.source.holdNextWrite()
      type(hook, 'two\n')
      await pass(AUTOSAVE_MS)
      expect(tab.source.writeHeld).toBe(true)
      return hook
    }

    it('waits for it, and writes nothing more when it saved all words', async () => {
      const hook = await autosaving()
      const saving = saveSourceTabOf(PATH)
      await pass(100)
      expect(written()).toEqual(['two\n'])
      act(() => tab.source.releaseWrite())
      await pass(100)
      await expect(saving).resolves.toBe('saved')
      expect(written()).toEqual(['two\n'])
      expect(hook.result.current.watch.externalChangeDetected).toBe(false)
    })

    it('then saves the words typed since', async () => {
      const hook = await autosaving()
      type(hook, 'two and more\n')
      const saving = saveSourceTabOf(PATH)
      await pass(100)
      expect(written()).toEqual(['two\n'])
      act(() => tab.source.releaseWrite())
      await pass(100)
      await expect(saving).resolves.toBe('saved')
      expect(written()).toEqual(['two\n', 'two and more\n'])
      expect(tab.disk.content(PATH)).toBe('two and more\n')
    })

    it('answers failed at the time limit, and writes nothing after it', async () => {
      const hook = await autosaving()
      type(hook, 'two and more\n')
      const saving = saveSourceTabOf(PATH, 500)
      await pass(500)
      await expect(saving).resolves.toBe('failed')
      act(() => tab.source.releaseWrite())
      await pass(100)
      expect(written()).toEqual(['two\n'])
    })
  })
})
