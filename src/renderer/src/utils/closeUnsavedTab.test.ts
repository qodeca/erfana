// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editorSaveRegistry } from '../services/editorSaveRegistry'
import { closeAfterQuestion, closeUnsavedTab } from './closeUnsavedTab'

const ask = (isUnsaved: boolean, answer = false) => {
  const showConfirm = vi.fn().mockResolvedValue(answer)
  const close = vi.fn()
  return { showConfirm, close, closed: closeUnsavedTab({ panelId: 'editor-notes', isUnsaved, fileName: 'notes.md', showConfirm, close }) }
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
      title: 'Unsaved changes',
      message: 'File "notes.md" has unsaved changes. Close anyway?',
      confirmLabel: 'Close without saving',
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

describe('autosave while the question is open', () => {
  const unregister: (() => void)[] = []
  afterEach(() => unregister.splice(0).forEach((end) => end()))

  /** Opens tabs whose autosave can be seen to be held. */
  const openTabs = (...ids: string[]): Set<string> => {
    const held = new Set<string>()
    for (const id of ids) {
      const holdAutosave = () => {
        held.add(id)
        return () => void held.delete(id)
      }
      unregister.push(editorSaveRegistry.register(id, { save: async () => true, hasConflict: () => false, holdAutosave }))
    }
    return held
  }

  it('waits until the tab is closed, so the words are not written behind the question', async () => {
    const held = openTabs('editor-notes', 'editor-other')
    let answer = (_yes: boolean): void => {}
    const close = vi.fn(() => expect([...held]).toEqual(['editor-notes']))
    const closed = closeUnsavedTab({
      panelId: 'editor-notes',
      isUnsaved: true,
      fileName: 'notes.md',
      showConfirm: () => new Promise((resolve) => (answer = resolve)),
      close
    })
    expect([...held]).toEqual(['editor-notes'])
    answer(true)
    expect(await closed).toBe(true)
    expect(close).toHaveBeenCalledOnce()
    expect(held.size).toBe(0)
  })

  it.each([
    ['a no', async () => false],
    ['a question that fails', () => Promise.reject(new Error('dialog is gone'))]
  ])('goes on after %s', async (_name, ask) => {
    const held = openTabs('editor-a', 'editor-b')
    const close = vi.fn()
    const closed = closeAfterQuestion({ unsavedPanelIds: ['editor-a', 'editor-b'], ask, close })
    expect(held.size).toBe(2)
    await closed.catch(() => {})
    expect(held.size).toBe(0)
    expect(close).not.toHaveBeenCalled()
  })
})
