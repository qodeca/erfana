// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link MarkdownPreviewPanel}: a page and nothing that edits it, the way to
 * the source, and the page following the file on disk.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'
import { useProjectStore } from '../../stores/useProjectStore'

// One function for the whole test, as in the app: a new one per render would redraw every link under the click
const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/notes.md'

describe('MarkdownPreviewPanel', () => {
  let tab: FileTabHarness
  beforeEach(() => {
    // Main answers where the project is, and whether a linked file is there
    ;(window as unknown as { api: unknown }).api = { file: { getProjectPath: async () => '/project', exists: async () => true } }
    tab = installFileTab(PATH, '# First title\n\nSome words.\n')
  })
  afterEach(() => {
    tab.restore()
    showToast.mockClear()
  })

  const open = () => render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)

  it('shows the page, with no text field and no formatting button', async () => {
    open()
    expect(await screen.findByRole('heading', { name: /First title/ })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    for (const name of ['Bold', 'Editor Only', 'Wrap lines']) expect(screen.queryByRole('button', { name })).toBeNull()
  })

  it('Open as source opens the source code tab of the file', async () => {
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Open as source' }))
    expect(tab.addPanel).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ component: 'editor', params: expect.objectContaining({ filePath: PATH }) })
    )
  })

  it('follows the file: what the source code tab saves shows here', async () => {
    open()
    await screen.findByRole('heading', { name: /First title/ })
    act(() => tab.disk.write(PATH, '# Second title\n'))
    expect(await screen.findByRole('heading', { name: /Second title/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /First title/ })).toBeNull()
  })

  it('never writes the file', async () => {
    open()
    await screen.findByRole('heading', { name: /First title/ })
    fireEvent.keyDown(window, { key: 's', metaKey: true, ctrlKey: true })
    await waitFor(() => expect(tab.source.writeCalls).toEqual([]))
  })
  it.each([
    ['other.md', 'markdownPreview'],
    ['main.py', 'editor'],
    ['page.html', 'editor']
  ])('a link to %s opens it in the %s tab', async (target, component) => {
    tab.disk.write(PATH, `[Go there](./${target})\n`, { silent: true })
    open()
    fireEvent.click(await screen.findByText('Go there'))
    await waitFor(() =>
      expect(tab.addPanel).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ component, params: expect.objectContaining({ filePath: `/project/${target}` }) })
      )
    )
  })

  it('a file that cannot be read says why, and Try again shows the page', async () => {
    tab.disk.remove(PATH, { silent: true })
    open()
    const again = await screen.findByRole('button', { name: /Try again/ })
    expect(showToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Could not open file', type: 'error' }))
    tab.disk.write(PATH, '# Back\n', { silent: true })
    fireEvent.click(again)
    expect(await screen.findByRole('heading', { name: /Back/ })).toBeInTheDocument()
  })

  it('a deleted file keeps its page, and the notice and the tab title say it is gone', async () => {
    const props = fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })
    render(<MarkdownPreviewPanel {...props} />)
    await screen.findByRole('heading', { name: /First title/ })
    act(() => tab.disk.remove(PATH))
    await waitFor(() => expect(props.api.setTitle).toHaveBeenLastCalledWith(expect.stringMatching(/notes\.md.*deleted/i)), { timeout: 4000 })
    expect(screen.getByRole('heading', { name: /First title/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Close/ }))
    expect(props.api.close).toHaveBeenCalledOnce()
  })

  it('a link says so when there is no editor area to open it in', async () => {
    tab.disk.write(PATH, '[Go there](./other.md)\n', { silent: true })
    open()
    const link = await screen.findByText('Go there')
    useProjectStore.setState({ dockviewApi: null })
    fireEvent.click(link)
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ message: 'Editor not ready' })))
  })
})
