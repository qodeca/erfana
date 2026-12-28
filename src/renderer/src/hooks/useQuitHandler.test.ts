// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for useQuitHandler: what the window asks, saves and answers when main
 * sends `quit:requested`.
 *
 * @see Issue #64 - quit confirmation feature
 */
import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UnsavedChangesDialogResult } from '../components/Dialog/types'
import { checkTerminalBusy } from '../components/ProjectTree/switchHelpers'
import { showGlobalToast } from '../components/Toast/toastService'
import { editorSaveRegistry } from '../services/editorSaveRegistry'
import { quitGateway } from '../services/quitGateway'
import { useProjectStore } from '../stores/useProjectStore'
import { useQuitHandler } from './useQuitHandler'

const dialog = vi.hoisted(() => ({ showConfirm: vi.fn(), showUnsavedChanges: vi.fn() }))
vi.mock('../components/Dialog/DialogContext', () => ({ useDialog: () => dialog }))
vi.mock('../components/Toast/toastService', () => ({ showGlobalToast: vi.fn() }))
vi.mock('../services/quitGateway', () => ({ quitGateway: { onQuitRequested: vi.fn(), sendQuitResponse: vi.fn(), setQuitListening: vi.fn() } }))
vi.mock('../components/ProjectTree/switchHelpers', async (original) => ({
  ...(await original<typeof import('../components/ProjectTree/switchHelpers')>()),
  checkTerminalBusy: vi.fn()
}))

const ID = 'editor-notes'
const unsubscribe = vi.fn()
let events: string[]

const setDirty = (dirty: boolean): void => useProjectStore.getState().setEditorDirty(ID, dirty)

/** A tab with unsaved words. */
function unsavedTab(saves = true): void {
  editorSaveRegistry.register(ID, {
    save: async () => {
      events.push('save')
      if (saves) setDirty(false)
      return saves
    },
    hasConflict: () => false,
    holdAutosave: () => {
      events.push('hold')
      return () => void events.push('release')
    }
  })
  setDirty(true)
}

/** Main asks to quit; resolves with every answer the window gave. */
async function requestQuit(): Promise<boolean[]> {
  renderHook(() => useQuitHandler())
  const request = vi.mocked(quitGateway.onQuitRequested).mock.calls[0][0]
  await act(async () => request({ reason: 'close' }))
  await vi.waitFor(() => expect(quitGateway.sendQuitResponse).toHaveBeenCalled())
  await act(async () => {})
  return vi.mocked(quitGateway.sendQuitResponse).mock.calls.map(([proceed]) => proceed)
}

const answer = (value: UnsavedChangesDialogResult): void => void dialog.showUnsavedChanges.mockResolvedValue(value)

beforeEach(() => {
  vi.clearAllMocks()
  events = []
  vi.mocked(quitGateway.onQuitRequested).mockReturnValue(unsubscribe)
  vi.mocked(quitGateway.sendQuitResponse).mockImplementation((proceed) => void events.push(`answer ${proceed}`))
  vi.mocked(checkTerminalBusy).mockResolvedValue(false)
  dialog.showConfirm.mockResolvedValue(true)
})
afterEach(() => {
  editorSaveRegistry.reset()
  setDirty(false)
})

describe('useQuitHandler', () => {
  it('quits at once with nothing to ask', async () => {
    expect(await requestQuit()).toEqual([true])
    expect(dialog.showConfirm).not.toHaveBeenCalled()
    expect(dialog.showUnsavedChanges).not.toHaveBeenCalled()
  })

  it('Save writes the tab before the app may quit, with autosave held throughout', async () => {
    unsavedTab()
    answer('save')
    expect(await requestQuit()).toEqual([true])
    expect(events).toEqual(['hold', 'save', 'answer true', 'release'])
    expect(dialog.showConfirm).not.toHaveBeenCalled()
  })

  it('a save that fails keeps the app open', async () => {
    unsavedTab(false)
    answer('save')
    expect(await requestQuit()).toEqual([false])
    expect(showGlobalToast).toHaveBeenCalledOnce()
    expect(events.at(-1)).toBe('release')
  })

  it("Don't save quits without a write", async () => {
    unsavedTab()
    answer('discard')
    expect(await requestQuit()).toEqual([true])
    expect(events).not.toContain('save')
  })

  it('Cancel keeps the app open, and autosave goes on', async () => {
    unsavedTab()
    answer('cancel')
    expect(await requestQuit()).toEqual([false])
    expect(events).toEqual(['hold', 'answer false', 'release'])
  })

  it.each([true, false])('a busy terminal has its own question; the answer is %s', async (confirmed) => {
    vi.mocked(checkTerminalBusy).mockResolvedValue(true)
    dialog.showConfirm.mockResolvedValue(confirmed)
    expect(await requestQuit()).toEqual([confirmed])
    expect(dialog.showConfirm).toHaveBeenCalledExactlyOnceWith({
      title: 'Active terminal session',
      message: 'Terminal shows recent activity. Stop it and quit?',
      confirmLabel: 'Quit',
      cancelLabel: 'Cancel',
      danger: true
    })
  })

  it('with both, Cancel at the terminal question leaves the tab unwritten', async () => {
    unsavedTab()
    answer('save')
    vi.mocked(checkTerminalBusy).mockResolvedValue(true)
    dialog.showConfirm.mockResolvedValue(false)
    expect(await requestQuit()).toEqual([false])
    expect(dialog.showUnsavedChanges).toHaveBeenCalledOnce()
    expect(events).not.toContain('save')
  })

  it('an unexpected error with nothing unsaved lets the app quit, so the user is not stuck', async () => {
    vi.mocked(checkTerminalBusy).mockRejectedValue(new Error('Test error'))
    expect(await requestQuit()).toEqual([true])
    expect(showGlobalToast).not.toHaveBeenCalled()
  })

  it('an unexpected error with unsaved text keeps the app open and says so', async () => {
    unsavedTab()
    vi.mocked(checkTerminalBusy).mockRejectedValue(new Error('Test error'))
    expect(await requestQuit()).toEqual([false])
    expect(showGlobalToast).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'error', title: 'Erfana did not quit', message: expect.stringContaining('unsaved changes') })
    )
    expect(events.at(-1)).toBe('release')
  })

  it('stops listening when it unmounts', () => {
    renderHook(() => useQuitHandler()).unmount()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  /** What main heard about this page, in order. */
  const heard = (): boolean[] => vi.mocked(quitGateway.setQuitListening).mock.calls.map(([listening]) => listening)

  it('tells main when it starts and stops to listen', () => {
    const { unmount } = renderHook(() => useQuitHandler())
    expect(heard()).toEqual([true])
    unmount()
    expect(heard()).toEqual([true, false])
  })

  it('listens at the end of the double mount of StrictMode', () => {
    renderHook(() => useQuitHandler(), { wrapper: StrictMode })
    expect(heard()).toEqual([true, false, true])
  })

  it('a re-render with new dialog functions does not stop listening, which would end an open question', async () => {
    const { rerender } = renderHook(() => useQuitHandler())
    const { showConfirm } = dialog
    try {
      dialog.showConfirm = vi.fn().mockResolvedValue(false)
      rerender()
      expect(heard()).toEqual([true])
      expect(unsubscribe).not.toHaveBeenCalled()
      vi.mocked(checkTerminalBusy).mockResolvedValue(true)
      await act(async () => vi.mocked(quitGateway.onQuitRequested).mock.calls[0][0]({ reason: 'close' }))
      expect(dialog.showConfirm).toHaveBeenCalledOnce()
    } finally {
      dialog.showConfirm = showConfirm
    }
  })
})
