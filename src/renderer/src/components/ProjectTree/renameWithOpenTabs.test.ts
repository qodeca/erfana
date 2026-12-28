// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Open tabs follow a rename or a move made in the project tree, in a real dockview; unsaved text is never lost. */
import { createDockview, type DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../utils/logger', () => ({
  logger: { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() }
}))
vi.mock('../../services/browser/browserTabLifecycle', () => ({ requestBrowserPanelClose: vi.fn() }))

import { editorSaveRegistry } from '../../services/editorSaveRegistry'
import { useProjectStore } from '../../stores/useProjectStore'
import { getSourcePanelId, openAsSource, openFileInPanel } from '../../utils/openFileInPanel'
import { offerTabView, takeTabView } from '../../services/tabViewHandover'
import { promptDraftKey, usePromptDraftStore } from '../../stores/usePromptDraftStore'
import { moveWithOpenTabs } from './renameWithOpenTabs'

const paths = (api: DockviewApi): unknown[] => api.panels.map((panel) => panel.params?.filePath)
const store = useProjectStore.getState
const renameWithOpenTabs = (api: DockviewApi, oldPath: string, rename: () => Promise<string>): Promise<string> =>
  moveWithOpenTabs(api, oldPath, rename, (newPath) => newPath)

describe('renameWithOpenTabs', () => {
  let api: DockviewApi

  beforeEach(() => {
    class Observer { observe(): void {} unobserve(): void {} disconnect(): void {} }
    vi.stubGlobal('ResizeObserver', Observer)
    const part = () => ({ element: document.createElement('div'), init: () => {}, dispose: () => {} })
    api = createDockview(document.body.appendChild(document.createElement('div')), {
      createComponent: part,
      createTabComponent: part
    })
    store().setDockviewApi(api)
  })
  afterEach(() => {
    editorSaveRegistry.reset()
    for (const panel of [...api.panels]) store().setEditorDirty(panel.id, false)
    api.dispose()
    vi.unstubAllGlobals()
  })

  it('gives the tab its new file in place, and the new name finds that tab', async () => {
    openFileInPanel(api, '/p/one.md')
    const tab = openFileInPanel(api, '/p/a.md')
    openFileInPanel(api, '/p/two.md')

    await expect(renameWithOpenTabs(api, '/p/a.md', async () => '/p/b.md')).resolves.toBe('/p/b.md')

    expect(paths(api)).toEqual(['/p/one.md', '/p/b.md', '/p/two.md'])
    expect(tab?.title).toBe('b.md')
    expect(api.activePanel?.params?.filePath).toBe('/p/two.md')
    expect(openFileInPanel(api, '/p/b.md')).toBe(tab)
    // A new file under the old name gets a tab of its own, although the old id is taken
    expect(openFileInPanel(api, '/p/a.md')).not.toBe(tab)
    expect(paths(api)).toHaveLength(4)
  })

  it('moves every tab of a renamed folder and no neighbour with a similar name', async () => {
    openFileInPanel(api, '/p/docs/a.md')
    openAsSource(api, '/p/docs/deep/b.md')
    openFileInPanel(api, '/p/docs-old/c.md')

    await renameWithOpenTabs(api, '/p/docs', async () => '/p/papers')

    expect(paths(api)).toEqual(['/p/papers/a.md', '/p/papers/deep/b.md', '/p/docs-old/c.md'])
  })

  it('opens an HTML preview anew at the same place, in the background when it was there', async () => {
    openFileInPanel(api, '/p/page.html', { kind: 'preview' })
    openFileInPanel(api, '/p/two.md')

    await renameWithOpenTabs(api, '/p/page.html', async () => '/p/new.html')

    expect(paths(api)).toEqual(['/p/new.html', '/p/two.md'])
    expect(api.panels[0].view.contentComponent).toBe('htmlPreview')
    expect(api.activePanel?.params?.filePath).toBe('/p/two.md')
  })

  it('leaves the tabs alone when the answer says that nothing was moved', async () => {
    openFileInPanel(api, '/p/a.md')
    await moveWithOpenTabs(api, '/p/a.md', async () => ({ success: false }), () => undefined)
    expect(paths(api)).toEqual(['/p/a.md'])
  })

  it('shows one tab when the moved file replaces a file that is open too', async () => {
    openFileInPanel(api, '/p/docs/a.md')
    openFileInPanel(api, '/p/a.md')
    await renameWithOpenTabs(api, '/p/a.md', async () => '/p/docs/a.md')
    expect(paths(api)).toEqual(['/p/docs/a.md'])
  })

  it('takes along a tab opened during the move, and brings back none that was closed', async () => {
    const closed = openFileInPanel(api, '/p/docs/page.html', { kind: 'preview' })!
    await renameWithOpenTabs(api, '/p/docs', async () => {
      closed.api.close()
      openFileInPanel(api, '/p/docs/late.md')
      return '/p/papers'
    })
    expect(paths(api)).toEqual(['/p/papers/late.md'])
  })

  it('hands the cursor over and does not go back to the line the tab was opened at', async () => {
    const panel = openAsSource(api, '/p/a.md', 12)!
    expect(panel.params).toHaveProperty('initialLine', 12)
    const view = { cursorState: [] } as never
    const stop = offerTabView('editor', '/p/a.md', () => view)

    await renameWithOpenTabs(api, '/p/a.md', async () => '/p/b.md')
    stop()

    expect(takeTabView('editor', '/p/b.md')).toBe(view)
    expect(panel.params).not.toHaveProperty('initialLine')
    expect(panel.params).not.toHaveProperty('jump')
  })

  it('keeps the typed prompt drafts under the new name, and leaves none under the old one', async () => {
    const draftOf = (path: string): string => promptDraftKey(getSourcePanelId(path), '3-5', 'ask')
    openAsSource(api, '/p/a.md')
    usePromptDraftStore.getState().set(draftOf('/p/a.md'), 'my words')
    usePromptDraftStore.getState().set(draftOf('/p/a.mdx'), 'of a neighbour')

    await renameWithOpenTabs(api, '/p/a.md', async () => '/p/b.md')

    expect(usePromptDraftStore.getState().get(draftOf('/p/b.md'))).toBe('my words')
    expect(usePromptDraftStore.getState().get(draftOf('/p/a.md'))).toBe('')
    expect(usePromptDraftStore.getState().get(draftOf('/p/a.mdx'))).toBe('of a neighbour')
  })

  describe('with unsaved text', () => {
    /** An open source tab with unsaved text whose save ends as `outcome`. */
    function unsavedTab(outcome: 'saved' | 'blocked') {
      const panel = openAsSource(api, '/p/a.md')!
      const release = vi.fn()
      const saveIfUnchanged = vi.fn(async () => {
        if (outcome === 'saved') store().setEditorDirty(panel.id, false)
        return outcome
      })
      editorSaveRegistry.register(panel.id, {
        save: async () => false,
        saveIfUnchanged,
        hasConflict: () => false,
        holdAutosave: () => release
      })
      store().setEditorDirty(panel.id, true)
      return { panel, saveIfUnchanged, release }
    }

    it('saves it under the old name before the rename, then follows', async () => {
      const { panel, saveIfUnchanged } = unsavedTab('saved')
      const rename = vi.fn(async () => '/p/b.md')

      await renameWithOpenTabs(api, '/p/a.md', rename)

      expect(saveIfUnchanged.mock.invocationCallOrder[0]).toBeLessThan(rename.mock.invocationCallOrder[0])
      expect(panel.params?.filePath).toBe('/p/b.md')
    })

    it('leaves a tab that could not be saved as it is, and lets it be edited again', async () => {
      const { panel, release } = unsavedTab('blocked')

      await renameWithOpenTabs(api, '/p/a.md', async () => '/p/b.md')

      expect(panel.params?.filePath).toBe('/p/a.md')
      expect(store().dirtyPanelIds.has(panel.id)).toBe(true)
      expect(release).toHaveBeenCalledOnce()
    })

    it('changes no tab and ends the hold when the rename fails', async () => {
      const { panel, release } = unsavedTab('saved')

      await expect(renameWithOpenTabs(api, '/p/a.md', () => Promise.reject(new Error('taken')))).rejects.toThrow('taken')

      expect(panel.params?.filePath).toBe('/p/a.md')
      expect(release).toHaveBeenCalledOnce()
    })
  })
})
