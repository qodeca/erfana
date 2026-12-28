// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Quit with unsaved tabs (DT-059): Save, Don't save and Cancel, and no word lost by a save that fails. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DockviewApi } from 'dockview'
import { showGlobalToast } from '../components/Toast/toastService'
import { editorSaveRegistry, FLUSH_TAB_TIMEOUT_MS, type EditorSaveEntry } from '../services/editorSaveRegistry'
import { useProjectStore } from '../stores/useProjectStore'
import { askAboutUnsavedTabs, saveTabsBeforeQuit } from './quitUnsavedTabs'

vi.mock('../components/Toast/toastService', () => ({ showGlobalToast: vi.fn() }))
vi.mock('../services/fileGateway', () => ({ fileGateway: { getProjectPath: async () => '/proj' } }))

const store = useProjectStore.getState

/** An open tab with unsaved words; a save that works makes it clean. */
function unsavedTab(name: string, entry: Partial<EditorSaveEntry> = {}) {
  const id = `editor-${name}`
  const save = vi.fn(async () => {
    store().setEditorDirty(id, false)
    return true
  })
  editorSaveRegistry.register(id, { save, hasConflict: () => false, holdAutosave: () => () => {}, ...entry })
  store().setEditorDirty(id, true)
  return { id, save }
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  vi.useRealTimers()
  editorSaveRegistry.reset()
  useProjectStore.setState({ dockviewApi: null, dirtyPanelIds: new Set(), isProjectChanging: false })
})

const conflict = { hasConflict: () => true }

it('ten unsaved tabs give one question, and Save answers with all of them', async () => {
  const names = Array.from({ length: 10 }, (_, index) => `${index}.md`)
  const tabs = names.map((name) => unsavedTab(name))
  const ask = vi.fn().mockResolvedValue('save')
  expect(await askAboutUnsavedTabs(ask)).toEqual(tabs.map(({ id }) => id))
  expect(ask).toHaveBeenCalledExactlyOnceWith({ fileName: '10 files', fileNames: names, variant: 'save', closes: 'this' })
  for (const { save } of tabs) expect(save).not.toHaveBeenCalled()
})

it('asks by name about the only unsaved tab, and nothing without one', async () => {
  const ask = vi.fn().mockResolvedValue('cancel')
  expect(await askAboutUnsavedTabs(ask)).toEqual([])
  expect(ask).not.toHaveBeenCalled()
  unsavedTab('a.md')
  expect(await askAboutUnsavedTabs(ask)).toBeNull()
  expect(ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fileName: 'a.md', variant: 'save' }))
})

it("Don't save gives up every tab with one answer", async () => {
  unsavedTab('a.md')
  unsavedTab('b.md', conflict)
  const ask = vi.fn().mockResolvedValue('discard')
  expect(await askAboutUnsavedTabs(ask)).toEqual([])
  expect(ask).toHaveBeenCalledOnce()
})

it('files that all changed on disk are never offered Save', async () => {
  unsavedTab('a.md', conflict)
  unsavedTab('b.md', conflict)
  const ask = vi.fn().mockResolvedValue('discard')
  expect(await askAboutUnsavedTabs(ask)).toEqual([])
  expect(ask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fileName: '2 files', variant: 'conflict' }))
})

it.each([
  ['discard', ['editor-a.md']],
  ['cancel', null]
])('after Save, the file that changed on disk is asked about before it is lost: %s', async (second, toSave) => {
  const a = unsavedTab('a.md')
  unsavedTab('b.md', conflict)
  const ask = vi.fn().mockResolvedValueOnce('save').mockResolvedValueOnce(second)
  expect(await askAboutUnsavedTabs(ask)).toEqual(toSave)
  expect(ask.mock.calls.map(([{ fileName, variant }]) => [fileName, variant])).toEqual([
    ['2 files', 'save'],
    ['b.md', 'conflict']
  ])
  expect(a.save).not.toHaveBeenCalled()
})

it('a file that changed on disk while the question was open is asked about too', async () => {
  let changed = false
  unsavedTab('a.md', { hasConflict: () => changed })
  const ask = vi.fn(async ({ variant }: { variant: string }) => {
    changed = true
    return variant === 'save' ? ('save' as const) : ('cancel' as const)
  })
  expect(await askAboutUnsavedTabs(ask)).toBeNull()
  expect(ask).toHaveBeenCalledTimes(2)
})

it('saves the chosen tabs behind the blocker', async () => {
  const a = unsavedTab('a.md')
  const b = unsavedTab('b.md')
  const saving = saveTabsBeforeQuit([a.id])
  expect(store().isProjectChanging).toBe(true)
  expect(await saving).toBe(true)
  expect(store().isProjectChanging).toBe(false)
  expect(b.save).not.toHaveBeenCalled()
  expect(showGlobalToast).not.toHaveBeenCalled()
})

it('one failed save keeps the app open and names the file', async () => {
  const a = unsavedTab('a.md')
  const b = unsavedTab('b.md', { save: async () => false })
  expect(await saveTabsBeforeQuit([a.id, b.id])).toBe(false)
  expect(a.save).toHaveBeenCalledOnce()
  expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: 'error', title: 'Could not save b.md', message: 'Erfana stays open, and your changes are still in the tab. Save it in its tab to see the reason.' })
  )
})

it('several failed saves give one message with every name', async () => {
  const ids = ['a.md', 'b.md'].map((name) => unsavedTab(name, { save: async () => false }).id)
  expect(await saveTabsBeforeQuit(ids)).toBe(false)
  expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: 'Could not save 2 files', message: 'Erfana stays open, and your changes are still in the tabs: a.md, b.md. Save each one in its tab to see the reason.' })
  )
})

it('a file that changed on disk after the questions is not written over', async () => {
  const save = vi.fn(async () => true)
  const { id } = unsavedTab('a.md', { save, hasConflict: () => true })
  expect(await saveTabsBeforeQuit([id])).toBe(false)
  expect(save).not.toHaveBeenCalled()
  expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: 'error', title: 'Not saved', message: 'a.md changed on disk. Open the tab and choose which version to keep.' })
  )
})

it('a save that leaves the tab unsaved (words typed meanwhile) does not count', async () => {
  const { id } = unsavedTab('a.md', { save: async () => true })
  expect(await saveTabsBeforeQuit([id])).toBe(false)
})

it('a disk that never answers ends as a failed save, so the quit gets its answer', async () => {
  vi.useFakeTimers()
  const { id } = unsavedTab('a.md', { save: () => new Promise(() => {}) })
  const saving = saveTabsBeforeQuit([id])
  await vi.advanceTimersByTimeAsync(FLUSH_TAB_TIMEOUT_MS)
  expect(await saving).toBe(false)
  expect(store().isProjectChanging).toBe(false)
})

it('leaves the blocker to a project switch that is already running', async () => {
  const { id } = unsavedTab('a.md')
  store().setProjectChanging(true, 'Switching project…')
  await saveTabsBeforeQuit([id])
  expect(store().isProjectChanging).toBe(true)
  expect(store().projectChangingMessage).toBe('Switching project…')
})

it('two files with one name keep their folder in every question and in the message', async () => {
  const [a, b, c] = [unsavedTab('a', conflict), unsavedTab('b', { save: async () => false }), unsavedTab('c', { save: async () => false })]
  const files = new Map([[a.id, '/proj/docs/README.md'], [b.id, '/proj/src/README.md'], [c.id, '/proj/src/notes.md']])
  const dockviewApi = { getPanel: (id: string) => ({ params: { filePath: files.get(id) } }) }
  useProjectStore.setState({ dockviewApi: dockviewApi as unknown as DockviewApi })
  const ask = vi.fn().mockResolvedValueOnce('save').mockResolvedValueOnce('discard')

  expect(await askAboutUnsavedTabs(ask)).toEqual([b.id, c.id])
  expect(ask.mock.calls.map(([{ fileNames, changedOnDisk }]) => [fileNames, changedOnDisk])).toEqual([
    [['docs/README.md', 'src/README.md', 'notes.md'], ['docs/README.md']],
    [['docs/README.md'], undefined]
  ])

  expect(await saveTabsBeforeQuit([a.id, b.id])).toBe(false)
  expect(vi.mocked(showGlobalToast).mock.calls.map(([{ title }]) => title)).toEqual(['Could not save src/README.md', 'Not saved'])
})
