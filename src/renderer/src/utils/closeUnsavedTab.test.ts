// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { closeUnsavedTab } from './closeUnsavedTab'

const ask = (isUnsaved: boolean, answer = false) => {
  const showConfirm = vi.fn().mockResolvedValue(answer)
  const close = vi.fn()
  return { showConfirm, close, closed: closeUnsavedTab({ isUnsaved, fileName: 'notes.md', showConfirm, close }) }
}

describe('closeUnsavedTab', () => {
  it('closes a saved tab with no question', async () => {
    const { showConfirm, close, closed } = ask(false)
    expect(await closed).toBe(true)
    expect(showConfirm).not.toHaveBeenCalled()
    expect(close).toHaveBeenCalledOnce()
  })

  it('names the file in the question and closes only after a yes', async () => {
    const { showConfirm, close, closed } = ask(true, true)
    expect(close).not.toHaveBeenCalled()
    expect(await closed).toBe(true)
    expect(showConfirm).toHaveBeenCalledWith({
      title: 'Unsaved Changes',
      message: 'File "notes.md" has unsaved changes. Close anyway?',
      confirmLabel: 'Close Without Saving',
      danger: true
    })
    expect(close).toHaveBeenCalledOnce()
  })

  it('keeps the tab after a no', async () => {
    const { close, closed } = ask(true, false)
    expect(await closed).toBe(false)
    expect(close).not.toHaveBeenCalled()
  })
})
