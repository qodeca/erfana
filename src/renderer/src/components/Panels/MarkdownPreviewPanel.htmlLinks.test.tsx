// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** A link in {@link MarkdownPreviewPanel} to an HTML page: a dot folder answers as any other folder does. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileTabProps, installFileTab, type FileTabHarness } from './__test-utils__/fileTabHarness'
import { MarkdownPreviewPanel } from './MarkdownPreviewPanel'

const showToast = vi.hoisted(() => vi.fn())
vi.mock('../Toast/ToastContext', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../Dialog', () => ({ useDialog: () => ({ showConfirm: vi.fn() }) }))

const PATH = '/project/notes.md'

describe('MarkdownPreviewPanel: links to HTML pages', () => {
  let tab: FileTabHarness
  const checkEligibility = vi.fn()
  beforeEach(() => {
    ;(window as unknown as { api: unknown }).api = {
      file: { getProjectPath: async () => '/project', exists: async () => true },
      preview: { checkEligibility }
    }
    tab = installFileTab(PATH, '')
  })
  afterEach(() => {
    tab.restore()
    showToast.mockClear()
    checkEligibility.mockReset()
  })

  const follow = async (href: string): Promise<void> => {
    tab.disk.write(PATH, `[Go there](${href})\n`, { silent: true })
    render(<MarkdownPreviewPanel {...fileTabProps({ filePath: PATH, panelId: 'markdown-notes' })} />)
    fireEvent.click(await screen.findByText('Go there'))
  }

  // Even when main would let the page run: a link in a document never starts a page's scripts
  it.each(['docs/report.html', '.claude/report.html', '.page.html'])('a link to %s opens the page as source', async (rel) => {
    checkEligibility.mockResolvedValue({ eligible: true })
    await follow(`./${rel}`)
    await waitFor(() =>
      expect(tab.addPanel).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ component: 'editor', params: expect.objectContaining({ filePath: `/project/${rel}` }) })
      )
    )
    expect(checkEligibility).not.toHaveBeenCalled()
  })
})
