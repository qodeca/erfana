// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Markdown preview's right-click menu outside Select mode is the basic menu
 * (#530 A6, frame #md-outside): Copy and Select all, no comment and no prompt
 * items. It opens with or without a selection (#463): without one, Copy shows,
 * disabled, instead of no menu at all.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MarkdownPreview } from './MarkdownPreview'
import { ToastProvider } from '../Toast/ToastContext'
import { DialogProvider } from '../Dialog'
import { TEST_IDS } from '../../constants/testids'

const { writeText } = vi.hoisted(() => ({ writeText: vi.fn() }))
vi.mock('../../services/textClipboard', () => ({
  textClipboard: { writeText, readText: vi.fn().mockResolvedValue('') }
}))

const renderPreview = (filePath?: string) =>
  render(
    <DialogProvider>
      <ToastProvider>
        <MarkdownPreview content={'# Title\n\nSome paragraph text.'} filePath={filePath} />
      </ToastProvider>
    </DialogProvider>
  )

describe('MarkdownPreview – right-click menu outside Select mode (#463, #530 A6)', () => {
  let portalRoot: HTMLElement

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(true)
    global.window.api = {
      file: {
        readFile: vi.fn().mockResolvedValue(''),
        getProjectPath: vi.fn().mockResolvedValue('/test/project'),
        getStats: vi.fn().mockRejectedValue(new Error('ENOENT'))
      }
    } as any
    portalRoot = document.createElement('div')
    portalRoot.id = 'portal-root'
    document.body.appendChild(portalRoot)
  })

  afterEach(() => {
    window.getSelection()?.removeAllRanges()
    portalRoot.remove()
  })

  const paragraph = () => screen.getByText('Some paragraph text.')
  const select = (node: Node) =>
    act(() => {
      const range = document.createRange()
      range.selectNodeContents(node)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
    })

  it('shows only Copy and Select all – no comment, no prompt items', () => {
    renderPreview('/test/project/doc.md')

    fireEvent.contextMenu(paragraph(), { clientX: 30, clientY: 40 })

    const menu = screen.getByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)
    expect(menu).toHaveAccessibleName('Preview actions')
    expect(screen.getAllByRole('menuitem').map((item) => item.querySelector('.context-menu-label')?.textContent)).toEqual([
      'Copy',
      'Select all'
    ])
    expect(screen.getByRole('menuitem', { name: 'Select all' }).querySelector('.context-menu-shortcut')).not.toBeNull()
  })

  it('opens without a selection, Copy disabled', () => {
    renderPreview('/test/project/doc.md')
    window.getSelection()?.removeAllRanges()

    fireEvent.contextMenu(paragraph(), { clientX: 30, clientY: 40 })

    const copy = screen.getByRole('menuitem', { name: 'Copy' })
    expect(copy).toHaveAttribute('aria-disabled', 'true')
    expect(copy.querySelector('.context-menu-shortcut')).not.toBeNull()
  })

  it('copies the words selected in the preview when it opened', async () => {
    renderPreview('/test/project/doc.md')
    select(paragraph())

    fireEvent.contextMenu(paragraph(), { clientX: 30, clientY: 40 })
    const copy = screen.getByRole('menuitem', { name: 'Copy' })
    expect(copy).not.toHaveAttribute('aria-disabled')
    await userEvent.click(copy)

    expect(writeText).toHaveBeenCalledExactlyOnceWith('Some paragraph text.')
    expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull()
  })

  it('Select all selects the whole preview and nothing outside it', async () => {
    const outside = document.body.appendChild(document.createElement('p'))
    outside.textContent = 'Outside the preview'
    renderPreview('/test/project/doc.md')

    fireEvent.contextMenu(paragraph(), { clientX: 30, clientY: 40 })
    await userEvent.click(screen.getByRole('menuitem', { name: 'Select all' }))

    const selected = window.getSelection()!.toString()
    expect(selected).toContain('Title')
    expect(selected).toContain('Some paragraph text.')
    expect(selected).not.toContain('Outside the preview')
    outside.remove()
  })

  it('opens no menu for a preview with no file (nothing to act on)', () => {
    renderPreview(undefined)

    fireEvent.contextMenu(paragraph())

    expect(screen.queryByTestId(TEST_IDS.CONTEXT_MENU_PREVIEW)).toBeNull()
  })
})
