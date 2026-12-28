// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link closeUnsavedTabs}: "Close Others" and "Close All" ask once for all unsaved tabs, and lose no words. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { UnsavedChangesDialogResult } from '../components/Dialog/types'
import { showGlobalToast } from '../components/Toast/toastService'
import { editorSaveRegistry, FLUSH_TAB_TIMEOUT_MS } from '../services/editorSaveRegistry'
import { useProjectStore } from '../stores/useProjectStore'
import { closeUnsavedTabs } from './closeUnsavedTab'

vi.mock('../components/Toast/toastService', () => ({ showGlobalToast: vi.fn() }))

const setDirty = (id: string, dirty: boolean): void => useProjectStore.getState().setEditorDirty(id, dirty)

/** How a tab behaves; `clean` has nothing to save. */
type Kind = 'clean' | 'saves' | 'fails' | 'conflict' | 'hangs'

let events: string[]

function openTabs(tabs: Record<string, Kind>): void {
  for (const [id, kind] of Object.entries(tabs)) {
    setDirty(id, kind !== 'clean')
    editorSaveRegistry.register(id, {
      save: async () => {
        events.push(`save ${id}`)
        if (kind === 'hangs') await new Promise(() => {})
        if (kind === 'saves') setDirty(id, false)
        return kind === 'saves'
      },
      hasConflict: () => kind === 'conflict',
      holdAutosave: () => {
        events.push(`hold ${id}`)
        return () => void events.push(`release ${id}`)
      }
    })
  }
}

async function closeAll(answer: UnsavedChangesDialogResult | (() => UnsavedChangesDialogResult)) {
  const panelIds = ['a', 'b', 'c', 'd'].filter((id) => editorSaveRegistry.has(id))
  const showUnsavedChanges = vi.fn(async () => (typeof answer === 'function' ? answer() : answer))
  const close = vi.fn((ids: string[]) => void events.push(`close ${ids.join(' ')}`))
  await closeUnsavedTabs({ panelIds, fileNameOf: (id) => `${id}.md`, showUnsavedChanges, close })
  return { showUnsavedChanges, close }
}

beforeEach(() => {
  events = []
  vi.clearAllMocks()
})
afterEach(() => {
  vi.useRealTimers()
  editorSaveRegistry.reset()
  for (const id of ['a', 'b', 'c', 'd']) setDirty(id, false)
})

it('closes saved tabs with no question', async () => {
  openTabs({ a: 'clean', b: 'clean' })
  const { showUnsavedChanges, close } = await closeAll('cancel')
  expect(showUnsavedChanges).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledExactlyOnceWith(['a', 'b'])
})

it('asks one question that says how many files and which', async () => {
  openTabs({ a: 'saves', b: 'clean', c: 'saves' })
  const { showUnsavedChanges } = await closeAll('cancel')
  expect(showUnsavedChanges).toHaveBeenCalledExactlyOnceWith({ fileName: '2 files', fileNames: ['a.md', 'c.md'], variant: 'save', closes: 'this' })
})

it('asks by name about the only unsaved file', async () => {
  openTabs({ a: 'clean', b: 'saves' })
  const { showUnsavedChanges } = await closeAll('cancel')
  expect(showUnsavedChanges).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fileName: 'b.md' }))
})

it('Save writes every unsaved file, and only then closes all the tabs', async () => {
  openTabs({ a: 'saves', b: 'clean', c: 'saves' })
  await closeAll('save')
  expect(events).toEqual(['hold a', 'hold c', 'save a', 'save c', 'close a b c', 'release a', 'release c'])
  expect(showGlobalToast).not.toHaveBeenCalled()
})

it("Don't save closes all the tabs without a write; Cancel closes none", async () => {
  openTabs({ a: 'saves', b: 'clean', c: 'conflict' })
  expect((await closeAll('cancel')).close).not.toHaveBeenCalled()
  expect((await closeAll('discard')).close).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c'])
  expect(events.filter((event) => event.startsWith('save'))).toEqual([])
})

it('Save keeps open the tab that could not be saved and the one that changed on disk, and says each apart', async () => {
  openTabs({ a: 'saves', b: 'fails', c: 'conflict', d: 'clean' })
  const { close } = await closeAll('save')
  expect(close).toHaveBeenCalledExactlyOnceWith(['a', 'd'])
  expect(events).not.toContain('save c')
  expect(vi.mocked(showGlobalToast).mock.calls.map(([{ type, title, message }]) => [type, title, message])).toEqual([
    ['error', 'Could not save b.md', 'The tab stays open, and your changes are still in it. Save it in its tab to see the reason.'],
    ['error', 'Not saved', 'c.md changed on disk. Open the tab and choose which version to keep.']
  ])
})

it('says in the question which files changed on disk, when Save can write the others', async () => {
  openTabs({ a: 'saves', b: 'conflict' })
  const { showUnsavedChanges } = await closeAll('cancel')
  expect(showUnsavedChanges).toHaveBeenCalledExactlyOnceWith({
    fileName: '2 files',
    fileNames: ['a.md', 'b.md'],
    changedOnDisk: ['b.md'],
    variant: 'save',
    closes: 'this'
  })
})

it('does not offer Save when every unsaved file changed on disk', async () => {
  openTabs({ a: 'conflict', b: 'conflict', c: 'clean' })
  const { showUnsavedChanges } = await closeAll('cancel')
  expect(showUnsavedChanges).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fileName: '2 files', variant: 'conflict' }))
})

it('keeps a tab that was clean at the question and has new words when the saves are done', async () => {
  openTabs({ a: 'saves', b: 'clean' })
  const { close } = await closeAll(() => {
    setDirty('b', true)
    return 'save'
  })
  expect(close).toHaveBeenCalledExactlyOnceWith(['a'])
  expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Could not save b.md' }))
})

it('a save that never ends keeps its own tab open, not the others', async () => {
  vi.useFakeTimers()
  openTabs({ a: 'hangs', b: 'saves' })
  const done = closeAll('save')
  await vi.advanceTimersByTimeAsync(FLUSH_TAB_TIMEOUT_MS)
  expect((await done).close).toHaveBeenCalledExactlyOnceWith(['b'])
  expect(events).toContain('release a')
})
