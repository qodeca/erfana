// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * An export while the source code tab of the same file holds unsaved words:
 * the preview shows the file on disk, so the words are saved first and the
 * export waits until the page shows them – or it stops and says why.
 */
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editorSaveRegistry, type EditorSaveEntry, type SaveIfUnchangedResult } from '../../../../services/editorSaveRegistry'
import { useProjectStore } from '../../../../stores/useProjectStore'
import { fileTabProps, installFileTab, type FileTabHarness } from '../../../Panels/__test-utils__/fileTabHarness'
import { MarkdownPreviewPanel } from '../../../Panels/MarkdownPreviewPanel'
import type { MarkdownPreviewHandle } from '../../MarkdownPreview'
import { useExportHandlers } from './useExportHandlers'

const showToast = vi.hoisted(() => vi.fn())
vi.mock('../../../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../../../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))
vi.mock('../../../../utils/svgToImage', () => ({
  convertMermaidDiagramsToImages: vi.fn(async (el: Element) => ({ html: el.innerHTML, totalDiagrams: 0, failedDiagrams: 0 }))
}))

const PATH = '/project/notes.md'
const OLD = '# Old words\n'
const NEW = '# New words\n'

const exportToPdf = vi.fn()
const exportToDocx = vi.fn()

describe('export with unsaved words in the source code tab', () => {
  let tab: FileTabHarness

  beforeEach(() => {
    exportToPdf.mockResolvedValue({ success: true, filePath: '/out/notes.pdf' })
    exportToDocx.mockResolvedValue({ success: true, filePath: '/out/notes.docx' })
    ;(window as unknown as { api: unknown }).api = {
      file: { getProjectPath: async () => '/project', exists: async () => true },
      pdf: { exportToPdf },
      docx: { exportToDocx }
    }
    tab = installFileTab(PATH, OLD)
  })
  afterEach(() => {
    vi.useRealTimers()
    editorSaveRegistry.reset()
    useProjectStore.setState({ dirtyPanelIds: new Set<string>() })
    tab.restore()
    vi.clearAllMocks()
  })

  /** A source code tab of the file; its save writes the new words, as the real one does. */
  function openSourceTab(options: { dirty: boolean } & Partial<EditorSaveEntry>): { save: ReturnType<typeof vi.fn> } {
    const { dirty, ...entry } = options
    const save = vi.fn(async () => {
      tab.disk.write(PATH, NEW)
      useProjectStore.getState().setEditorDirty('editor-notes', false)
      return true
    })
    const saveIfUnchanged = async (): Promise<SaveIfUnchangedResult> => ((await save()) ? 'saved' : 'failed')
    editorSaveRegistry.register('editor-notes', { save, saveIfUnchanged, hasConflict: () => false, holdAutosave: () => () => {}, ...entry })
    const panel = { id: 'editor-notes', params: { filePath: PATH }, view: { contentComponent: 'editor' } }
    useProjectStore.setState({ dockviewApi: { getPanel: () => undefined, panels: [panel], addPanel: vi.fn() } as unknown as DockviewApi })
    if (dirty) useProjectStore.getState().setEditorDirty('editor-notes', true)
    return { save }
  }

  async function exportFromPanel(button: 'Export to PDF' | 'Export to Word'): Promise<void> {
    render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)
    await screen.findByRole('heading', { name: /Old words/ })
    fireEvent.click(screen.getByRole('button', { name: button }))
  }

  it.each([
    ['Export to PDF', exportToPdf],
    ['Export to Word', exportToDocx]
  ] as const)('%s saves the words first and exports the page that shows them', async (button, run) => {
    const { save } = openSourceTab({ dirty: true })
    await exportFromPanel(button)
    await waitFor(() => expect(run).toHaveBeenCalledOnce(), { timeout: 4000 })
    expect(save).toHaveBeenCalledOnce()
    expect(run.mock.calls[0][0].html).toContain('New words')
    expect(run.mock.calls[0][0].html).not.toContain('Old words')
  })

  it('a preview whose file watch never reports looks at the disk itself', async () => {
    openSourceTab({ dirty: true })
    tab.source.muted = true
    await exportFromPanel('Export to PDF')
    await waitFor(() => expect(exportToPdf).toHaveBeenCalledOnce(), { timeout: 4000 })
    expect(exportToPdf.mock.calls[0][0].html).toContain('New words')
  })

  it('a tab that is already saved is not written again', async () => {
    const { save } = openSourceTab({ dirty: false })
    await exportFromPanel('Export to PDF')
    await waitFor(() => expect(exportToPdf).toHaveBeenCalledOnce())
    expect(save).not.toHaveBeenCalled()
  })

  it('waits for a tab that saved itself a moment ago', async () => {
    openSourceTab({ dirty: false })
    render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)
    await screen.findByRole('heading', { name: /Old words/ })
    act(() => tab.disk.write(PATH, NEW))
    fireEvent.click(screen.getByRole('button', { name: 'Export to PDF' }))
    await waitFor(() => expect(exportToPdf).toHaveBeenCalledOnce(), { timeout: 4000 })
    expect(exportToPdf.mock.calls[0][0].html).toContain('New words')
  })

  it('a deleted file with nothing unsaved is exported as its page shows it', async () => {
    openSourceTab({ dirty: false })
    render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)
    await screen.findByRole('heading', { name: /Old words/ })
    tab.disk.remove(PATH, { silent: true })
    fireEvent.click(screen.getByRole('button', { name: 'Export to PDF' }))
    await waitFor(() => expect(exportToPdf).toHaveBeenCalledOnce(), { timeout: 4000 })
  })

  it.each([
    ['the file also changed on disk', { hasConflict: () => true }, /cannot be saved yet/],
    ['the save fails', { save: async () => false, saveIfUnchanged: async () => 'failed' as const }, /could not be saved/]
  ])('stops and says so when %s', async (_name, entry, message) => {
    openSourceTab({ dirty: true, ...entry })
    await exportFromPanel('Export to PDF')
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Export failed', message: expect.stringMatching(message), type: 'error' })
      )
    )
    expect(exportToPdf).not.toHaveBeenCalled()
    expect(tab.disk.content(PATH)).toBe(OLD)
    // The button works again
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export to PDF' })).toBeEnabled())
  })

  /** A preview that never gives the hook the new text, as when nothing can read the file again. */
  function renderStalePreview() {
    const element = document.createElement('div')
    element.innerHTML = '<div class="markdown-preview-content"><h1>Old words</h1></div>'
    const previewHandleRef = { current: { element, flush: vi.fn() } as MarkdownPreviewHandle }
    return renderHook(() =>
      useExportHandlers({ currentFile: { path: PATH, content: OLD, modified: false }, previewHandleRef, showToast })
    )
  }

  it('stops and says so when the page never takes the saved words', async () => {
    vi.useFakeTimers()
    openSourceTab({ dirty: true })
    const { result } = renderStalePreview()
    await act(async () => {
      const running = result.current.handleExportPdf()
      await vi.advanceTimersByTimeAsync(60_000)
      await running
    })
    expect(exportToPdf).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ title: 'Export failed', message: expect.stringMatching(/does not show the newest text/) })
    )
    expect(result.current.isExportingPdf).toBe(false)
  })

  describe('the preview closes before the export starts', () => {
    it('while it waits for the new text: the export ends at once, with no message', async () => {
      vi.useFakeTimers()
      openSourceTab({ dirty: true })
      const { result, unmount } = renderStalePreview()
      const ended = vi.fn()
      await act(async () => {
        void result.current.handleExportPdf().then(ended)
        await vi.advanceTimersByTimeAsync(1000)
      })
      expect(ended).not.toHaveBeenCalled()
      unmount()
      await vi.advanceTimersByTimeAsync(0)
      expect(ended).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(showToast).not.toHaveBeenCalled()
      expect(exportToPdf).not.toHaveBeenCalled()
    })

    it.each([
      ['works', true],
      ['fails', false]
    ])('while the words are saved, and the save %s: no message', async (_name, works) => {
      vi.useFakeTimers()
      let answer = (_saved: boolean): void => {}
      const save = (): Promise<boolean> => new Promise((resolve) => (answer = resolve))
      openSourceTab({ dirty: true, save, saveIfUnchanged: async () => ((await save()) ? 'saved' : 'failed') })
      const { result, unmount } = renderStalePreview()
      const ended = vi.fn()
      await act(async () => {
        void result.current.handleExportPdf().then(ended)
        await vi.advanceTimersByTimeAsync(0)
      })
      unmount()
      useProjectStore.getState().setEditorDirty('editor-notes', !works)
      answer(works)
      await vi.advanceTimersByTimeAsync(0)
      expect(ended).toHaveBeenCalledOnce()
      expect(showToast).not.toHaveBeenCalled()
      expect(exportToPdf).not.toHaveBeenCalled()
    })
  })
})
