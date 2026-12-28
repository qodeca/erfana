// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link useSourceDocument} and a file that starts with a byte order mark: the
 * mark is not a letter of the text, whoever wrote the file, and no save loses it.
 */
import { act, renderHook, type RenderHookResult } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BOM_CHAR } from '../../../../shared/comments/encoding'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { useSourceDocument, type SourceDocument, type SourceDocumentOptions } from './useSourceDocument'

vi.mock('monaco-editor', () => ({}))
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))

const PATH = '/project/notes.md'
/** Longer than autosave waits after the last key. */
const AUTOSAVE_MS = 2100

let tab: FileTabHarness
/** Monaco's text: `getValue()` never gives a mark back. */
let buffer: string

beforeEach(() => {
  vi.useFakeTimers()
  tab = installFileTab(PATH, `${BOM_CHAR}one\n`)
  buffer = 'one\n'
})
afterEach(() => {
  tab.restore()
  vi.useRealTimers()
})

const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

async function open(): Promise<RenderHookResult<SourceDocument, unknown>> {
  const editorRef = {
    current: { getEditor: () => ({ getValue: () => buffer, updateOptions: () => {} }) }
  } as unknown as SourceDocumentOptions['editorRef']
  const { api } = fileTabProps({})
  const hook = renderHook(() => useSourceDocument({ api, filePath: PATH, panelId: 'editor-notes', editorRef, isVisible: true }))
  await pass(0)
  return hook
}
const type = (hook: RenderHookResult<SourceDocument, unknown>, text: string): void => {
  buffer = text
  act(() => hook.result.current.onContentChange(text))
}
/** Another program writes the file, and the tab hears of it. */
const writeOutside = async (text: string): Promise<void> => {
  act(() => tab.disk.write(PATH, text))
  await pass(1000)
}

it('opens without the mark in the text, and a save keeps it in the file', async () => {
  const hook = await open()
  expect(hook.result.current.currentFile?.content).toBe('one\n')
  type(hook, 'two\n')
  await pass(AUTOSAVE_MS)
  expect(tab.disk.content(PATH)).toBe(`${BOM_CHAR}two\n`)
  expect(hook.result.current.currentFile).toMatchObject({ content: 'two\n', modified: false })
})

it('a change by another program brings no mark into the text, and the next save keeps the one in the file', async () => {
  const hook = await open()
  await writeOutside(`${BOM_CHAR}theirs\n`)
  expect(hook.result.current.currentFile).toMatchObject({ content: 'theirs\n', modified: false })

  type(hook, 'theirs and mine\n')
  await pass(AUTOSAVE_MS)
  expect(tab.disk.content(PATH)).toBe(`${BOM_CHAR}theirs and mine\n`)
})

it('follows a program that adds the mark or takes it away', async () => {
  const hook = await open()
  await writeOutside('no mark\n')
  type(hook, 'no mark, mine\n')
  await pass(AUTOSAVE_MS)
  expect(tab.disk.content(PATH)).toBe('no mark, mine\n')

  await writeOutside(`${BOM_CHAR}mark\n`)
  expect(hook.result.current.currentFile?.content).toBe('mark\n')
  type(hook, 'mark, mine\n')
  await pass(AUTOSAVE_MS)
  expect(tab.disk.content(PATH)).toBe(`${BOM_CHAR}mark, mine\n`)
})

it('is no conflict when another program wrote the very words that are in the editor', async () => {
  const hook = await open()
  type(hook, 'same\n')
  await writeOutside(`${BOM_CHAR}same\n`)
  expect(hook.result.current.watch.externalChangeDetected).toBe(false)
})

it('a deleted file gets its mark back when the user restores it', async () => {
  const hook = await open()
  act(() => tab.disk.remove(PATH))
  await pass(4000)
  expect(hook.result.current.watch.isFileDeleted).toBe(true)
  await act(async () => void (await hook.result.current.save('user')))
  expect(tab.disk.content(PATH)).toBe(`${BOM_CHAR}one\n`)
})
