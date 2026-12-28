// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** The window hears once that its project folder is gone, and never after the watch stopped (DT-006). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'

const { check, send } = vi.hoisted(() => ({ check: vi.fn(), send: vi.fn() }))

vi.mock('chokidar', () => {
  const watch = vi.fn(() => ({ on: vi.fn(), close: vi.fn(async () => {}) }))
  return { default: { watch }, watch }
})
vi.mock('electron', () => {
  const window = { isDestroyed: () => false, webContents: { id: 1, isDestroyed: () => false, send } }
  return { BrowserWindow: { getAllWindows: () => [window] } }
})
vi.mock('./SettingsService', () => ({
  settingsService: { getDirectoryWatchDepth: vi.fn(async () => undefined) }
}))
vi.mock('./LoggingService', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('./ProjectPathChecker', () => ({
  ProjectPathChecker: class {
    check = check
  }
}))

import { DirectoryWatcherService } from './DirectoryWatcherService'

/** The time between two looks at the folder, from `RootPresencePoll` */
const INTERVAL_MS = 5_000
const PROJECT = '/proj'
const webContents = { id: 1 } as unknown as WebContents

const goneNotices = (): unknown[][] => send.mock.calls.filter(([channel]) => channel === 'directory-watch:project-deleted')

describe('DirectoryWatcherService when the project folder is gone', () => {
  let service: DirectoryWatcherService

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    check.mockResolvedValue({ status: 'found' })
    service = new DirectoryWatcherService()
    await service.watchDirectory(PROJECT, webContents)
    await vi.advanceTimersByTimeAsync(0)
    check.mockResolvedValue({ status: 'gone' })
  })
  afterEach(async () => {
    await service.dispose()
    vi.useRealTimers()
  })

  it('tells the window after the second miss, and only once', async () => {
    await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    expect(goneNotices()).toEqual([])

    await vi.advanceTimersByTimeAsync(3 * INTERVAL_MS)
    expect(goneNotices()).toEqual([['directory-watch:project-deleted', { dirPath: PROJECT }]])
  })

  it.each<[string, () => Promise<void>]>([
    ['the window stopped its watch', () => service.unwatchDirectory(PROJECT, webContents)],
    ['every watch stopped', () => service.stopAll()]
  ])('says nothing once %s', async (_what, stop) => {
    await vi.advanceTimersByTimeAsync(INTERVAL_MS)
    await stop()
    await vi.advanceTimersByTimeAsync(3 * INTERVAL_MS)
    expect(goneNotices()).toEqual([])
  })
})
