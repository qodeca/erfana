// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * FileWatcherService and files outside the project (ADR 0015): only a
 * subscription that opted in may follow one the user opened, for as long as the
 * project stays open, and a link to one is never followed.
 *
 * chokidar is fake at module scope, hence a file of its own; the disk is the
 * `fs` seam.
 */
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('chokidar', () => {
  const watch = vi.fn(() => {
    const watcher = {
      on: vi.fn(() => watcher),
      once: vi.fn((event: string, listener: () => void) => {
        if (event === 'ready') queueMicrotask(listener)
        return watcher
      }),
      close: vi.fn(async () => {})
    }
    return watcher
  })
  return { default: { watch }, watch }
})
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: vi.fn(() => []) } }))

import type { WatchEvent } from '../../shared/freshness/freshnessTypes'
import { FileWatcherService } from './FileWatcherService'
import { outsideFiles } from './outsideFiles'
import { testSession, type TestSession } from './watcher/__test__/testSession'
import type { OutsideOptIn } from './watcher/watchTypes'

const ROOT = path.resolve(path.sep, 'proj')
const INSIDE = path.join(ROOT, 'a.md')
const OUTSIDE = path.resolve(path.sep, 'elsewhere', 'notes.md')

describe('FileWatcherService: files outside the project', () => {
  let svc: FileWatcherService
  let session: TestSession
  let links: Map<string, string>
  let events: WatchEvent[]
  let nextId = 0

  const subscribe = (filePath: string, outside?: OutsideOptIn) =>
    svc.subscribe({
      owner: { kind: 'process', ownerId: 'test', onEvent: (event) => events.push(event) },
      watchId: `watch-${nextId++}`,
      filePath,
      profile: 'editor',
      outside
    })

  beforeEach(() => {
    events = []
    links = new Map()
    session = testSession(ROOT)
    svc = new FileWatcherService({
      session,
      fs: {
        realpath: async (p) => links.get(p) ?? p,
        stat: async () => ({ isFile: () => true, dev: 1, ino: 1, birthtimeMs: 0 })
      },
      stampFile: async () => ({ size: 1, mtimeMs: 1, ctimeMs: 1, ino: '1' })
    })
    outsideFiles.clear()
    outsideFiles.allow(session.current()!.generation, OUTSIDE, OUTSIDE)
  })

  afterEach(async () => {
    outsideFiles.clear()
    await svc.dispose()
  })

  it('follows an opened file for a subscriber that opted in, and re-arms it', async () => {
    await expect(subscribe(OUTSIDE, 'opened')).resolves.toMatchObject({ status: 'started' })
    await svc.rearmAll()
    expect(events.map((event) => event.kind)).toEqual(['restarted'])
  })

  it('refuses the same file to a subscriber that did not opt in', async () => {
    await expect(subscribe(OUTSIDE)).resolves.toEqual({ status: 'refused', code: 'OUTSIDE_PROJECT' })
    await expect(svc.recheckTarget(OUTSIDE)).resolves.toBe('outside-project')
    // Nor by joining the watch of one that did
    await subscribe(OUTSIDE, 'opened')
    await expect(subscribe(OUTSIDE)).resolves.toEqual({ status: 'refused', code: 'OUTSIDE_PROJECT' })
  })

  it('ends the watch on a project file that became a link to an opened file', async () => {
    await expect(subscribe(INSIDE, 'opened')).resolves.toMatchObject({ status: 'started' })
    links.set(INSIDE, OUTSIDE)
    await svc.rearmAll()
    expect(events).toEqual([expect.objectContaining({ kind: 'ended', reason: 'outside-project' })])
    await expect(subscribe(INSIDE, 'opened')).resolves.toEqual({ status: 'refused', code: 'OUTSIDE_PROJECT' })
  })

  it('refuses the file once another project is open', async () => {
    session.switchTo(path.resolve(path.sep, 'other'))
    await expect(subscribe(OUTSIDE, 'opened')).resolves.toEqual({ status: 'refused', code: 'OUTSIDE_PROJECT' })
  })
})
