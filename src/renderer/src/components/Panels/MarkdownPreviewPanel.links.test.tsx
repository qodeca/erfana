// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A link in {@link MarkdownPreviewPanel} to a heading of another file: `[x](other.md#part)`. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '../../stores/useProjectStore'
import { answerHeadingJumps } from '../Editor/headingJumps'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'

const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/notes.md'
const OTHER = '/project/other.md'

describe('MarkdownPreviewPanel: a link to a heading of another file', () => {
  let tab: FileTabHarness
  let stop = (): void => {}
  beforeEach(() => {
    ;(window as unknown as { api: unknown }).api = { file: { getProjectPath: async () => '/project', exists: async () => true } }
    tab = installFileTab(PATH, '[Go there](./other.md#part)\n')
  })
  afterEach(() => {
    stop()
    tab.restore()
  })

  /** The preview of `other.md`, which takes the jump. */
  const otherPreview = () => {
    const jump = vi.fn()
    stop = answerHeadingJumps(OTHER, jump)
    return jump
  }
  const follow = async (): Promise<void> => {
    render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)
    fireEvent.click(await screen.findByText('Go there'))
  }

  it('opens the file, and its preview goes to the heading once it is there', async () => {
    await follow()
    await waitFor(() => expect(tab.addPanel).toHaveBeenCalledOnce())
    expect(otherPreview()).toHaveBeenCalledExactlyOnceWith('part')
  })

  it('goes to the heading in a preview that is open already', async () => {
    const setActive = vi.fn()
    const panel = { id: 'other', params: { filePath: OTHER }, api: { setActive }, group: { focus: vi.fn() } }
    useProjectStore.setState({ dockviewApi: { getPanel: () => panel, panels: [panel], addPanel: tab.addPanel } as unknown as DockviewApi })
    const jump = otherPreview()
    await follow()
    await waitFor(() => expect(jump).toHaveBeenCalledExactlyOnceWith('part'))
    expect(setActive).toHaveBeenCalledOnce()
    expect(tab.addPanel).not.toHaveBeenCalled()
  })

  it('a link without a heading asks for no jump', async () => {
    tab.disk.write(PATH, '[Go there](./other.md)\n', { silent: true })
    const jump = otherPreview()
    await follow()
    await waitFor(() => expect(tab.addPanel).toHaveBeenCalledOnce())
    expect(jump).not.toHaveBeenCalled()
  })
})
