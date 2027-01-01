// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `electron-store` adds a listener to the global `ipcMain` when the settings
 * store is built, which happens in its own time. It is removed after that, also
 * when the build fails: the library adds the listener first and reads the file next.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { storeBuilt, removeUngatedLibraryListeners } = vi.hoisted(() => ({
  storeBuilt: vi.fn<() => Promise<void>>(),
  removeUngatedLibraryListeners: vi.fn()
}))
vi.mock('../services/SettingsService', () => ({ settingsService: { storeBuilt } }))
vi.mock('../services/LoggingService', () => ({ logger: { error: vi.fn(), info: vi.fn() } }))
vi.mock('./registry', () => ({ registerHandle: vi.fn(), removeUngatedLibraryListeners }))

import { registerSettingsHandlers } from './settings-handlers'

describe('the listener of the settings store', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['built', 'failed'])('is removed only after the store is %s', async (outcome) => {
    let settle!: () => void
    storeBuilt.mockReturnValue(
      new Promise<void>((resolve, reject) => {
        settle = outcome === 'built' ? resolve : () => reject(new Error('damaged file'))
      })
    )
    registerSettingsHandlers()
    await Promise.resolve()
    expect(removeUngatedLibraryListeners).not.toHaveBeenCalled()

    settle()
    await vi.waitFor(() => expect(removeUngatedLibraryListeners).toHaveBeenCalledTimes(1))
  })
})
