// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, renderHook } from '@testing-library/react'
import { usePreviewCopyShortcut } from './usePreviewCopyShortcut'
import { textClipboard } from '../../services/textClipboard'

vi.mock('../../services/textClipboard', () => ({ textClipboard: { writeText: vi.fn() } }))

let preview: HTMLElement
let outside: HTMLElement

function select(element: HTMLElement): void {
  window.getSelection()?.selectAllChildren(element)
}

beforeEach(() => {
  document.body.innerHTML = '<div id="preview"><p>in the preview</p></div><p id="outside">elsewhere</p>'
  preview = document.getElementById('preview') as HTMLElement
  outside = document.getElementById('outside') as HTMLElement
})
afterEach(() => {
  window.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('usePreviewCopyShortcut', () => {
  it.each([{ metaKey: true }, { ctrlKey: true }])('copies the selected text with %o + C', (modifier) => {
    renderHook(() => usePreviewCopyShortcut({ current: preview }))
    select(preview)
    // false: the default was prevented
    expect(fireEvent.keyDown(document, { key: 'c', ...modifier })).toBe(false)
    expect(textClipboard.writeText).toHaveBeenCalledWith('in the preview')
  })

  it('leaves a selection elsewhere, no selection, and a bare C alone', () => {
    renderHook(() => usePreviewCopyShortcut({ current: preview }))
    fireEvent.keyDown(document, { key: 'c', metaKey: true })
    select(outside)
    expect(fireEvent.keyDown(document, { key: 'c', metaKey: true })).toBe(true)
    select(preview)
    fireEvent.keyDown(document, { key: 'c' })
    expect(textClipboard.writeText).not.toHaveBeenCalled()
  })

  it('stops listening on unmount', () => {
    const { unmount } = renderHook(() => usePreviewCopyShortcut({ current: preview }))
    unmount()
    select(preview)
    fireEvent.keyDown(document, { key: 'c', metaKey: true })
    expect(textClipboard.writeText).not.toHaveBeenCalled()
  })
})
