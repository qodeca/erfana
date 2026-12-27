// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link MarkdownPreviewPanel} only shows its file: the save key writes nothing, then or later. */
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'

const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/notes.md'
/** Longer than the longest wait of an autosave in the source code tab (30 s). */
const PAST_EVERY_AUTOSAVE_MS = 40_000

describe('MarkdownPreviewPanel and the save key', () => {
  let tab: FileTabHarness
  beforeEach(() => {
    vi.useFakeTimers()
    ;(window as unknown as { api: unknown }).api = { file: { getProjectPath: async () => '/project', exists: async () => true } }
    tab = installFileTab(PATH, '# First title\n')
  })
  afterEach(() => {
    tab.restore()
    vi.useRealTimers()
  })
  const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

  it('takes the key, and never writes the file', async () => {
    render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)
    await pass(100)
    expect(screen.getByRole('heading', { name: /First title/ })).toBeInTheDocument()

    const leftToTheBrowser = fireEvent.keyDown(window, { key: 's', metaKey: true, ctrlKey: true })
    expect(leftToTheBrowser).toBe(false)
    await pass(PAST_EVERY_AUTOSAVE_MS)
    expect(tab.source.writeCalls).toEqual([])
  })
})
