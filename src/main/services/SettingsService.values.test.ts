// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The single values SettingsService keeps: the last project, the project
 * tree's filter mode and the folder watch depth. The recent list has its own
 * files (`SettingsService.recentProjects*.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ values: new Map<string, unknown>(), broken: false }))
vi.mock('electron-store', () => ({
  default: class {
    private reach(): Map<string, unknown> {
      if (store.broken) throw new Error('disk full')
      return store.values
    }
    get = (key: string): unknown => this.reach().get(key)
    set = (key: string, value: unknown): void => void this.reach().set(key, value)
    delete = (key: string): void => void this.reach().delete(key)
  }
}))
vi.mock('./LoggingService', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }))

import { SettingsService, SettingsServiceError } from './SettingsService'

/** A service whose store is loaded, so a broken store breaks the call and not the start. */
async function service(): Promise<SettingsService> {
  const settings = new SettingsService()
  await settings.getProjectFilterMode()
  return settings
}

beforeEach(() => {
  store.values.clear()
  store.broken = false
})

describe('SettingsService – the last project', () => {
  it('is null before any project was opened', async () => {
    expect(await (await service()).getLastProjectPath()).toBeNull()
  })

  it('is the path that was saved, also for the next service', async () => {
    await (await service()).setLastProjectPath('/projects/notes')
    expect(await (await service()).getLastProjectPath()).toBe('/projects/notes')
  })

  it('is null again after it was cleared', async () => {
    const settings = await service()
    await settings.setLastProjectPath('/projects/notes')
    await settings.clearLastProjectPath()
    expect(await settings.getLastProjectPath()).toBeNull()
  })
})

describe('SettingsService – the filter mode of the project tree', () => {
  it('shows all files until the user picks a mode', async () => {
    expect(await (await service()).getProjectFilterMode()).toBe('all')
  })

  it('is the mode that was saved', async () => {
    const settings = await service()
    await settings.setProjectFilterMode('markdown')
    expect(await settings.getProjectFilterMode()).toBe('markdown')
  })
})

describe('SettingsService – the folder watch depth', () => {
  it('has no limit until one is saved', async () => {
    expect(await (await service()).getDirectoryWatchDepth()).toBeUndefined()
  })

  it('keeps 0, which watches the top folder only, apart from "no limit"', async () => {
    const settings = await service()
    await settings.setDirectoryWatchDepth(0)
    expect(await settings.getDirectoryWatchDepth()).toBe(0)
  })

  it('has no limit again after null was saved', async () => {
    const settings = await service()
    await settings.setDirectoryWatchDepth(4)
    await settings.setDirectoryWatchDepth(null)
    expect(await settings.getDirectoryWatchDepth()).toBeUndefined()
  })

  it('saves a whole number of levels', async () => {
    const settings = await service()
    await settings.setDirectoryWatchDepth(3.9)
    expect(await settings.getDirectoryWatchDepth()).toBe(3)
  })

  it('saves a depth below 0 as 0', async () => {
    const settings = await service()
    await settings.setDirectoryWatchDepth(-2)
    expect(await settings.getDirectoryWatchDepth()).toBe(0)
  })

  it('reads a negative depth in an edited settings file as no limit', async () => {
    store.values.set('directoryWatchDepth', -1)
    expect(await (await service()).getDirectoryWatchDepth()).toBeUndefined()
  })

  it('reads text in an edited settings file as no limit', async () => {
    store.values.set('directoryWatchDepth', '5')
    expect(await (await service()).getDirectoryWatchDepth()).toBeUndefined()
  })
})

describe('SettingsService – a settings file that cannot be used', () => {
  /** The error `call` fails with, on a store that broke after the start. */
  async function failure(call: (settings: SettingsService) => Promise<unknown>): Promise<unknown> {
    const settings = await service()
    store.broken = true
    return call(settings).then(() => 'no error', (error: unknown) => error)
  }

  it('a failed read of the last project names the operation and keeps the cause', async () => {
    const error = await failure(s => s.getLastProjectPath())
    expect(error).toBeInstanceOf(SettingsServiceError)
    expect(error).toMatchObject({ operation: 'getLastProjectPath', originalError: { message: 'disk full' } })
  })

  it('a failed save of the last project is reported, not swallowed', async () => {
    expect(await failure(s => s.setLastProjectPath('/a'))).toMatchObject({ operation: 'setLastProjectPath', originalError: { message: 'disk full' } })
  })

  it('a failed clear of the last project is reported, not swallowed', async () => {
    expect(await failure(s => s.clearLastProjectPath())).toMatchObject({ operation: 'clearLastProjectPath' })
  })

  it('a failed read of the filter mode is not taken for the "all" default', async () => {
    expect(await failure(s => s.getProjectFilterMode())).toMatchObject({ operation: 'getProjectFilterMode' })
  })

  it('a failed save of the filter mode is reported, not swallowed', async () => {
    expect(await failure(s => s.setProjectFilterMode('markdown'))).toMatchObject({ operation: 'setProjectFilterMode' })
  })

  it('a failed read of the watch depth is not taken for "no limit"', async () => {
    expect(await failure(s => s.getDirectoryWatchDepth())).toMatchObject({ operation: 'getDirectoryWatchDepth' })
  })

  it('a failed save of the watch depth is reported, not swallowed', async () => {
    expect(await failure(s => s.setDirectoryWatchDepth(2))).toMatchObject({ operation: 'setDirectoryWatchDepth' })
  })
})
