// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** {@link saveSourceTabOf}: which tab it saves, and what it answers when it cannot. */
import type { DockviewApi } from 'dockview'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '../stores/useProjectStore'
import { saveSourceTabOf } from './editorSaveByFile'
import { editorSaveRegistry, type EditorSaveEntry } from './editorSaveRegistry'

const PATH = '/project/notes.md'

/** The save that writes over a newer file. */
const neverUnconditional = async (): Promise<boolean> => {
  throw new Error('an export must not save without a check')
}

/** Opens tabs of files; every one of them holds unsaved words unless told otherwise. */
function openTabs(tabs: { id: string; path?: string; component?: string; dirty?: boolean; entry?: Partial<EditorSaveEntry> }[]): void {
  const panels = tabs.map(({ id, path = PATH, component = 'editor' }) => ({ id, params: { filePath: path }, view: { contentComponent: component } }))
  useProjectStore.setState({
    dockviewApi: { panels } as unknown as DockviewApi,
    dirtyPanelIds: new Set(tabs.filter((tab) => tab.dirty !== false).map((tab) => tab.id))
  })
  for (const { id, entry } of tabs) {
    editorSaveRegistry.register(id, { save: neverUnconditional, saveIfUnchanged: async () => clean(id), hasConflict: () => false, holdAutosave: () => () => {}, ...entry })
  }
}

/** A save that worked: the tab is clean. */
function clean(id: string): 'saved' {
  useProjectStore.getState().setEditorDirty(id, false)
  return 'saved'
}

describe('saveSourceTabOf', () => {
  afterEach(() => {
    vi.useRealTimers()
    editorSaveRegistry.reset()
    useProjectStore.setState({ dockviewApi: null, dirtyPanelIds: new Set<string>() })
  })

  it('no editor area, or only other tabs: no-tab, and nothing of theirs is saved', async () => {
    await expect(saveSourceTabOf(PATH)).resolves.toBe('no-tab')
    const save = vi.fn()
    openTabs([
      { id: 'editor-other', path: '/project/other.md', entry: { saveIfUnchanged: save } },
      { id: 'markdown-notes', component: 'markdownPreview', entry: { saveIfUnchanged: save } }
    ])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('no-tab')
    expect(save).not.toHaveBeenCalled()
  })

  it('a saved tab is clean and is not written', async () => {
    const save = vi.fn()
    openTabs([{ id: 'a', dirty: false, entry: { saveIfUnchanged: save } }])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('clean')
    expect(save).not.toHaveBeenCalled()
  })

  it('saves the tab with unsaved words, with its autosave held until the save ends', async () => {
    const order: string[] = []
    openTabs([
      { id: 'a', dirty: false },
      {
        id: 'b',
        entry: {
          whenSaveSettled: async () => void order.push('settled'),
          saveIfUnchanged: async () => (order.push('save'), clean('b')),
          holdAutosave: () => (order.push('hold'), () => void order.push('release'))
        }
      }
    ])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('saved')
    expect(order).toEqual(['hold', 'settled', 'save', 'release'])
  })

  it('never writes a tab that is in conflict with the disk', async () => {
    const save = vi.fn()
    openTabs([{ id: 'a', entry: { saveIfUnchanged: save, hasConflict: () => true } }])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('blocked')
    expect(save).not.toHaveBeenCalled()
  })

  it('passes on that the tab refused, and a tab that cannot save this way failed', async () => {
    openTabs([{ id: 'a', entry: { saveIfUnchanged: async () => 'blocked' } }])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('blocked')
    openTabs([{ id: 'a', entry: { saveIfUnchanged: undefined } }])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('failed')
  })

  it('writes neither of two tabs with unsaved words: one would overwrite the other', async () => {
    const save = vi.fn()
    openTabs([{ id: 'a', entry: { saveIfUnchanged: save } }, { id: 'b', entry: { saveIfUnchanged: save } }])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('several')
    expect(save).not.toHaveBeenCalled()
  })

  it.each([
    ['answers failed', async () => 'failed' as const],
    ['throws', async () => Promise.reject(new Error('disk full'))],
    ['leaves the tab unsaved', async () => 'saved' as const]
  ])('a save that %s: failed, and the autosave runs again', async (_name, save) => {
    const release = vi.fn()
    openTabs([{ id: 'a', entry: { saveIfUnchanged: save, holdAutosave: () => release } }])
    await expect(saveSourceTabOf(PATH)).resolves.toBe('failed')
    expect(release).toHaveBeenCalledOnce()
  })

  it('a save that never answers fails after the time limit', async () => {
    vi.useFakeTimers()
    openTabs([{ id: 'a', entry: { saveIfUnchanged: () => new Promise<never>(() => {}) } }])
    const outcome = saveSourceTabOf(PATH, 500)
    await vi.advanceTimersByTimeAsync(500)
    await expect(outcome).resolves.toBe('failed')
  })
})
