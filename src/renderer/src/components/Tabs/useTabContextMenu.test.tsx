// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * {@link useTabContextMenu}: "Close Others" and "Close All" with unsaved tabs.
 * Autosave of those tabs waits while the question is open.
 */
import { act, renderHook } from '@testing-library/react'
import type { DockviewApi } from 'dockview'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editorSaveRegistry } from '../../services/editorSaveRegistry'
import { useProjectStore } from '../../stores/useProjectStore'
import { useTabContextMenu } from './useTabContextMenu'

const dialogs = vi.hoisted(() => ({ showConfirm: vi.fn(), showUnsavedChanges: vi.fn() }))
vi.mock('../Dialog', () => ({ useDialog: () => dialogs }))

const TABS = ['editor-a', 'editor-b', 'editor-c']

describe('closing several tabs from the tab menu', () => {
  const held = new Set<string>()
  const closed: string[] = []
  let unregister: (() => void)[] = []

  beforeEach(() => {
    const panels = TABS.map((id) => ({ id, api: { close: () => closed.push(id) } }))
    const dockviewApi = { panels, getPanel: (id: string) => panels.find((panel) => panel.id === id) }
    useProjectStore.setState({ dockviewApi: dockviewApi as unknown as DockviewApi })
    for (const id of ['editor-b', 'editor-c']) useProjectStore.getState().setEditorDirty(id, true)
    unregister = TABS.map((id) =>
      editorSaveRegistry.register(id, {
        save: async () => true,
        hasConflict: () => false,
        holdAutosave: () => {
          held.add(id)
          return () => void held.delete(id)
        }
      })
    )
  })

  afterEach(() => {
    unregister.forEach((end) => end())
    for (const id of TABS) useProjectStore.getState().setEditorDirty(id, false)
    useProjectStore.setState({ dockviewApi: null })
    closed.length = 0
    dialogs.showConfirm.mockReset()
    dialogs.showUnsavedChanges.mockReset()
  })

  it.each([
    ['Close Others', 'discard', ['editor-b', 'editor-c']],
    ['Close All', 'discard', TABS],
    ['Close Others', 'cancel', []],
    ['Close All', 'cancel', []]
  ])('%s with the answer %s holds the unsaved tabs until then', async (label, answer, expectedClosed) => {
    let heldAtQuestion: string[] = []
    dialogs.showUnsavedChanges.mockImplementation(async () => {
      heldAtQuestion = [...held]
      return answer
    })
    const { result } = renderHook(() => useTabContextMenu('editor-a', () => {}))
    const item = result.current.find((candidate) => candidate.label === label)

    await act(async () => item?.action?.())

    expect(heldAtQuestion).toEqual(['editor-b', 'editor-c'])
    expect(held.size).toBe(0)
    expect(closed).toEqual(expectedClosed)
    // One question for both tabs, and never the plain one, which has no Save
    expect(dialogs.showUnsavedChanges).toHaveBeenCalledOnce()
    expect(dialogs.showConfirm).not.toHaveBeenCalled()
  })
})
