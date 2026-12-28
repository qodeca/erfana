// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Closing a tab with Save, Don't save and Cancel: Save has written the file before the tab closes. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { UnsavedChangesDialogResult } from '../components/Dialog/types'
import { showGlobalToast } from '../components/Toast/toastService'
import { editorSaveRegistry, FLUSH_TAB_TIMEOUT_MS } from '../services/editorSaveRegistry'
import { useProjectStore } from '../stores/useProjectStore'
import { closeUnsavedTab } from './closeUnsavedTab'

vi.mock('../components/Toast/toastService', () => ({ showGlobalToast: vi.fn() }))

const ID = 'editor-notes'
const setDirty = (dirty: boolean): void => useProjectStore.getState().setEditorDirty(ID, dirty)

/** A tab with unsaved words, and the user's answer about it. */
function closeWith(answer: UnsavedChangesDialogResult, { saves = true, never = false, conflict = () => false }: { saves?: boolean; never?: boolean; conflict?: () => boolean } = {}) {
  const events: string[] = []
  const save = vi.fn(async () => {
    events.push('save')
    if (never) await new Promise(() => undefined)
    if (saves) setDirty(false)
    return saves
  })
  editorSaveRegistry.register(ID, {
    save,
    hasConflict: conflict,
    holdAutosave: () => {
      events.push('hold')
      return () => void events.push('release')
    }
  })
  const showUnsavedChanges = vi.fn(async () => answer)
  const showConfirm = vi.fn()
  const close = vi.fn(() => void events.push('close'))
  const closed = closeUnsavedTab({ panelId: ID, isUnsaved: true, fileName: 'notes.md', showConfirm, showUnsavedChanges, close })
  return { closed, events, showUnsavedChanges, showConfirm }
}

beforeEach(() => {
  vi.clearAllMocks()
  setDirty(true)
})
afterEach(() => {
  editorSaveRegistry.reset()
  setDirty(false)
})

it('Save writes the file first and then closes the tab', async () => {
  const { closed, events, showUnsavedChanges, showConfirm } = closeWith('save')
  expect(await closed).toBe(true)
  expect(events).toEqual(['hold', 'save', 'close', 'release'])
  expect(showUnsavedChanges).toHaveBeenCalledExactlyOnceWith({ fileName: 'notes.md', variant: 'save', closes: 'this' })
  expect(showConfirm).not.toHaveBeenCalled()
})

it('a save that fails keeps the tab open and says so', async () => {
  const { closed, events } = closeWith('save', { saves: false })
  expect(await closed).toBe(false)
  expect(events).toEqual(['hold', 'save', 'release'])
  expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'error', title: 'Could not save notes.md' }))
})

it("Don't save closes without a write; Cancel keeps the tab", async () => {
  const discard = closeWith('discard')
  expect(await discard.closed).toBe(true)
  expect(discard.events).toEqual(['hold', 'close', 'release'])
  const cancel = closeWith('cancel')
  expect(await cancel.closed).toBe(false)
  expect(cancel.events).toEqual(['hold', 'release'])
})

it('a file that changed on disk is never offered Save, nor written when it changed while the question was open', async () => {
  const known = closeWith('cancel', { conflict: () => true })
  await known.closed
  expect(known.showUnsavedChanges).toHaveBeenCalledWith(expect.objectContaining({ variant: 'conflict' }))

  let asked = false
  const late = closeWith('save', { conflict: () => asked || !(asked = true) })
  expect(await late.closed).toBe(false)
  expect(late.events).toEqual(['hold', 'release'])
  expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: 'Not saved', message: 'notes.md changed on disk. Open the tab and choose which version to keep.' })
  )
})

it('a disk that never answers keeps the tab, says so and gives autosave back', async () => {
  vi.useFakeTimers()
  try {
    const stuck = closeWith('save', { never: true })
    await vi.advanceTimersByTimeAsync(FLUSH_TAB_TIMEOUT_MS)
    expect(await stuck.closed).toBe(false)
    expect(stuck.events).toEqual(['hold', 'save', 'release'])
    expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Could not save notes.md' }))
  } finally {
    vi.useRealTimers()
  }
})
