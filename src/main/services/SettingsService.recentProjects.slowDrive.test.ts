// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Recent projects when a drive is slow, offline or refuses access.
 *
 * Runs the real deduplicator, repository and path checker; only the store and
 * the file system are fakes. Separate from `SettingsService.recentProjects.test.ts`,
 * whose module mocks replace exactly those collaborators.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_RECENT_PROJECTS } from '../../shared/constants'
import type { RecentProject } from './SettingsService'

const { stored, disk } = vi.hoisted(() => ({
  stored: new Map<string, unknown>(),
  disk: { ask: (path: string): Promise<string> => Promise.resolve(path) }
}))

vi.mock('electron-store', () => ({
  default: class {
    get = (key: string): unknown => stored.get(key)
    set = (key: string, value: unknown): void => void stored.set(key, value)
    delete = (key: string): void => void stored.delete(key)
  }
}))

vi.mock('fs/promises', () => ({
  realpath: (path: string) => disk.ask(path),
  access: async (path: string) => void (await disk.ask(path)),
  constants: { R_OK: 4, X_OK: 1 }
}))

import { SettingsService } from './SettingsService'

/** Longer than any time limit a check may have */
const PAST_EVERY_LIMIT_MS = 60_000
/** The most checks that may hold a thread; Node's file pool has four */
const MOST_AT_ONCE = 2
/** The longest an open may wait for the duplicate check */
const OPEN_WAIT_MS = 500

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code })
}

function never(): Promise<string> {
  return new Promise<string>(() => {})
}

function entry(path: string, lastOpened = 1): RecentProject {
  return { path, name: path, lastOpened }
}

function paths(): string[] {
  return ((stored.get('recentProjects') ?? []) as RecentProject[]).map((project) => project.path)
}

/** Run `work` for `ms` of fake time; tells whether it finished */
async function finishesWithin(work: Promise<void>, ms: number): Promise<boolean> {
  let finished = false
  void work.then(() => (finished = true))
  await vi.advanceTimersByTimeAsync(ms)
  return finished
}

describe('SettingsService - recent projects on a slow drive', () => {
  let service: SettingsService

  beforeEach(async () => {
    vi.useFakeTimers()
    stored.clear()
    disk.ask = (path) => Promise.resolve(path)
    service = new SettingsService()
    await service.getRecentProjects() // the store is loaded
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('cleanupStaleProjects', () => {
    it.each(['ENOENT', 'ENOTDIR'])('removes an entry that is gone (%s)', async (code) => {
      stored.set('recentProjects', [entry('/a'), entry('/gone'), entry('/b')])
      disk.ask = async (path) => {
        if (path === '/gone') throw errno(code)
        return path
      }

      await service.cleanupStaleProjects()

      expect(paths()).toEqual(['/a', '/b'])
    })

    it.each(['EACCES', 'EPERM', 'EIO', 'ETIMEDOUT', 'EHOSTDOWN', 'ENETUNREACH', 'UNKNOWN'])(
      'keeps an entry it cannot reach (%s)',
      async (code) => {
        stored.set('recentProjects', [entry('/a'), entry('/share/p'), entry('/b')])
        disk.ask = async (path) => {
          if (path === '/share/p') throw errno(code)
          return path
        }

        await service.cleanupStaleProjects()

        expect(paths()).toEqual(['/a', '/share/p', '/b'])
      }
    )

    it('keeps an entry that does not answer in time and still removes the gone one', async () => {
      stored.set('recentProjects', [entry('/share/p'), entry('/gone'), entry('/b')])
      disk.ask = (path) => {
        if (path === '/share/p') return never()
        return path === '/gone' ? Promise.reject(errno('ENOENT')) : Promise.resolve(path)
      }

      expect(await finishesWithin(service.cleanupStaleProjects(), PAST_EVERY_LIMIT_MS)).toBe(true)

      expect(paths()).toEqual(['/share/p', '/b'])
    })

    it('never has more than a few checks on the disk, hung ones included', async () => {
      stored.set(
        'recentProjects',
        Array.from({ length: MAX_RECENT_PROJECTS }, (_, i) => entry(`/share/${i}`))
      )
      let onDisk = 0
      disk.ask = () => {
        onDisk++
        return never()
      }

      const cleanup = service.cleanupStaleProjects()
      const open = service.addRecentProject('/new', 'new')
      await vi.advanceTimersByTimeAsync(PAST_EVERY_LIMIT_MS)

      expect(onDisk).toBeLessThanOrEqual(MOST_AT_ONCE)
      await Promise.all([cleanup, open])
    })

    it('checks every entry of a full list when the disk answers', async () => {
      const all = Array.from({ length: MAX_RECENT_PROJECTS }, (_, i) => entry(`/p/${i}`))
      stored.set('recentProjects', all)
      disk.ask = async (path) => {
        if (Number(path.slice(3)) % 2 === 1) throw errno('ENOENT')
        return path
      }

      await service.cleanupStaleProjects()

      expect(paths()).toEqual(all.filter((_, i) => i % 2 === 0).map((project) => project.path))
    })

    it('keeps a project opened while the check runs', async () => {
      stored.set('recentProjects', [entry('/gone'), entry('/a')])
      const waiting: Array<(error: Error) => void> = []
      disk.ask = (path) =>
        path === '/gone'
          ? new Promise<string>((_resolve, reject) => waiting.push(reject))
          : Promise.resolve(path)

      const cleanup = service.cleanupStaleProjects()
      const opened = await finishesWithin(service.addRecentProject('/new', 'new'), OPEN_WAIT_MS)
      waiting.forEach((fail) => fail(errno('ENOENT')))
      await cleanup

      expect(opened).toBe(true)
      expect(paths()).toEqual(['/new', '/a'])
    })

    it('keeps an entry that was opened again after its check', async () => {
      stored.set('recentProjects', [entry('/back'), entry('/slow')])
      const waiting: Array<(path: string) => void> = []
      disk.ask = (path) => {
        if (path === '/slow') return new Promise<string>((resolve) => waiting.push(resolve))
        return path === '/back' ? Promise.reject(errno('ENOENT')) : Promise.resolve(path)
      }

      const cleanup = service.cleanupStaleProjects()
      const opened = await finishesWithin(service.addRecentProject('/back', 'back'), OPEN_WAIT_MS)
      waiting.forEach((succeed) => succeed('/slow'))
      await cleanup

      expect(opened).toBe(true)
      expect(paths()).toEqual(['/back', '/slow'])
    })
  })

  describe('addRecentProject', () => {
    it('does not wait for other entries that do not answer', async () => {
      stored.set('recentProjects', [entry('/share/1'), entry('/share/2'), entry('/share/3')])
      disk.ask = (path) => (path.startsWith('/share/') ? never() : Promise.resolve(path))

      expect(await finishesWithin(service.addRecentProject('/new', 'new'), OPEN_WAIT_MS)).toBe(true)

      expect(paths()).toEqual(['/new', '/share/1', '/share/2', '/share/3'])
    })

    it('moves the same path to the top even when nothing answers', async () => {
      stored.set('recentProjects', [entry('/a'), entry('/share/p')])
      disk.ask = never

      expect(await finishesWithin(service.addRecentProject('/share/p', 'p'), OPEN_WAIT_MS)).toBe(true)

      expect(paths()).toEqual(['/share/p', '/a'])
    })

    it('drops a symlink and another letter case of the same folder', async () => {
      stored.set('recentProjects', [entry('/link'), entry('/a'), entry('/USERS/p')])
      disk.ask = async (path) => (path === '/a' ? '/a' : '/users/p')

      await service.addRecentProject('/users/p', 'p')

      expect(paths()).toEqual(['/users/p', '/a'])
    })

    it('replaces a duplicate in a full list without losing the oldest entry', async () => {
      const others = Array.from({ length: MAX_RECENT_PROJECTS - 1 }, (_, i) => entry(`/p/${i}`))
      stored.set('recentProjects', [entry('/link'), ...others])
      disk.ask = async (path) => (path === '/link' ? '/real' : path)

      await service.addRecentProject('/real', 'real')

      expect(paths()).toEqual(['/real', ...others.map((project) => project.path)])
    })
  })

  it('removes an entry on an offline drive without waiting for the drive', async () => {
    stored.set('recentProjects', [entry('/a'), entry('/share/p')])
    disk.ask = never

    expect(await finishesWithin(service.removeRecentProject('/share/p'), OPEN_WAIT_MS)).toBe(true)

    expect(paths()).toEqual(['/a'])
  })
})
