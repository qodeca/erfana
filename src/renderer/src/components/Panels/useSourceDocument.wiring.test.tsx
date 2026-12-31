// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * How {@link useSourceDocument} is wired to the parts it uses: the project a
 * write names, what a failed write leaves in the log, the running write a
 * project switch waits for, and an editor that mounts during a hold.
 */
import { act, renderHook, type RenderHookResult } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editorSaveRegistry, type FlushAllResult } from '../../services/editorSaveRegistry'
import { noteProjectGeneration } from '../../services/projectGeneration'
import { logger } from '../../utils/logger'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { useSourceDocument, type SourceDocument, type SourceDocumentOptions } from './useSourceDocument'

vi.mock('monaco-editor', () => ({}))
const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))

const PATH = '/project/main.py'
const ID = 'editor-main'
/** Longer than autosave waits after the last key, shorter than the next try. */
const AUTOSAVE_MS = 2100

type MountedEditor = Parameters<SourceDocument['onEditorMount']>[0]

describe('useSourceDocument wiring', () => {
  let tab: FileTabHarness
  let buffer: string
  /** What Monaco was told last. */
  let readOnly: boolean
  /** The editor in the tab; `null` while Monaco is still loading. */
  let mounted: MountedEditor | null
  const editor = {
    getValue: () => buffer,
    updateOptions: (options: { readOnly?: boolean }) => void (readOnly = options.readOnly ?? readOnly)
  } as unknown as MountedEditor

  beforeEach(() => {
    vi.useFakeTimers()
    showToast.mockClear()
    tab = installFileTab(PATH, 'one\n')
    buffer = 'one\n'
    readOnly = false
    mounted = editor
  })
  afterEach(() => {
    tab.restore()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  async function open(): Promise<RenderHookResult<SourceDocument, unknown>> {
    const { api } = fileTabProps({})
    const editorRef = { current: { getEditor: () => mounted } } as unknown as SourceDocumentOptions['editorRef']
    const hook = renderHook(() => useSourceDocument({ api, filePath: PATH, panelId: ID, editorRef, isVisible: true }))
    await pass(0)
    return hook
  }
  const type = (hook: RenderHookResult<SourceDocument, unknown>, text: string): void => {
    buffer = text
    act(() => hook.result.current.onContentChange(text))
  }

  it('every write names the project the file was opened under, not the one open now', async () => {
    noteProjectGeneration(7)
    const hook = await open()
    noteProjectGeneration(8) // the user switched to another project
    type(hook, 'two\n')
    await pass(AUTOSAVE_MS)
    type(hook, 'three\n')
    await act(async () => void (await hook.result.current.save('user')))
    type(hook, 'four\n')
    await act(async () => void (await editorSaveRegistry.save(ID)))

    expect(tab.source.writeCalls.map(({ content, generation }) => [content, generation])).toEqual([
      ['two\n', 7],
      ['three\n', 7],
      ['four\n', 7]
    ])
  })

  it('⌘S writes nothing while the tab is held, a save by id does, and ⌘S works again after the last hold', async () => {
    const hook = await open()
    const userSave = async (): Promise<boolean> => {
      let saved = false
      await act(async () => void (saved = await hook.result.current.save('user')))
      return saved
    }
    type(hook, 'two\n')
    // Two questions about the same tab: the first answer does not end the hold
    const releases = [editorSaveRegistry.holdAutosave(ID), editorSaveRegistry.holdAll()]
    expect(await userSave()).toBe(false)
    act(() => releases[0]())
    expect(await userSave()).toBe(false)
    expect(tab.disk.content(PATH)).toBe('one\n')

    await act(async () => void (await editorSaveRegistry.save(ID))) // a project switch saves the words
    expect(tab.disk.content(PATH)).toBe('two\n')

    act(() => releases[1]())
    type(hook, 'three\n')
    expect(await userSave()).toBe(true)
    expect(tab.disk.content(PATH)).toBe('three\n')
  })

  it('a failed write is logged with its reason, and without the folders of the user', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const hook = await open()
    vi.spyOn(tab.source, 'writeText').mockRejectedValue(new Error("EACCES: permission denied, open '/Users/ada/secret plan/main.py'"))
    type(hook, 'two\n')
    await act(async () => void (await hook.result.current.save('user')))

    expect(logged).toHaveBeenCalledOnce()
    const error = logged.mock.calls[0][1]
    expect(error).toBeInstanceOf(Error)
    const { message, stack } = error as Error
    expect(message).toContain('EACCES: permission denied')
    expect(`${message}\n${stack}`).not.toContain('secret plan')
  })

  it('a project switch waits for the write that runs, and does not start a second one beside it', async () => {
    const hook = await open()
    type(hook, 'two\n')
    tab.source.holdNextWrite()
    await pass(AUTOSAVE_MS)
    expect(tab.source.writeHeld).toBe(true)

    let result: FlushAllResult | undefined
    act(() => void editorSaveRegistry.flushAll().then((answer) => (result = answer)))
    await pass(100)
    expect(tab.source.writeCalls).toHaveLength(1)
    expect(result).toBeUndefined()

    tab.source.releaseWrite()
    await pass(100)
    expect(result).toEqual({ saved: [ID], failed: [], conflicted: [] })
    expect(tab.source.writeCalls).toHaveLength(1)
    expect(tab.disk.content(PATH)).toBe('two\n')
  })

  it('a project switch does not bring back a file whose deletion is noticed while the save starts (#718)', async () => {
    const hook = await open()
    type(hook, 'two\n')
    vi.spyOn(tab.source, 'pause').mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 1000)))
    let result: FlushAllResult | undefined
    act(() => void editorSaveRegistry.flushAll({ skipConflicts: true }).then((answer) => (result = answer)))
    tab.disk.remove(PATH)
    await pass(1100)

    expect(hook.result.current.watch.isFileDeleted).toBe(true)
    expect(result).toEqual({ saved: [], failed: [], conflicted: [ID] })
    expect(tab.disk.exists(PATH)).toBe(false)
  })

  it('an editor that mounts during a hold is read-only until the hold ends', async () => {
    mounted = null
    const hook = await open()
    let release = (): void => {}
    act(() => void (release = editorSaveRegistry.holdAutosave(ID)))
    mounted = editor
    act(() => hook.result.current.onEditorMount(editor))
    expect(readOnly).toBe(true)

    act(() => release())
    expect(readOnly).toBe(false)
  })
})
