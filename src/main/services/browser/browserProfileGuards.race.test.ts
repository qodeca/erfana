// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * What changes under the guards at a moment a real run cannot hold still:
 * another set-up makes `.gitignore` between two looks at it (025-FR-053), or a
 * script swaps a file between its check and its open, or the folder during the wait for an empty file. Kept apart from `browserProfileGuards.test.ts`
 * because its module mock hoists.
 */
import { execFileSync } from 'node:child_process'
import { renameSync } from 'node:fs'
import { appendFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => ({ onMissing: undefined as (() => Promise<void>) | undefined, afterCheck: undefined as (() => Promise<void>) | undefined, afterSize: undefined as (() => Promise<void>) | undefined, rename: vi.fn() }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return {
    ...real,
    rename: disk.rename,
    open: async (...args: Parameters<typeof real.open>) => {
      const swap = disk.afterCheck
      disk.afterCheck = undefined
      await swap?.()
      const handle = await real.open(...args)
      const grow = disk.afterSize
      disk.afterSize = undefined
      if (grow !== undefined) {
        const size = await handle.stat()
        handle.stat = (async () => {
          await grow()
          return size
        }) as typeof handle.stat
      }
      return handle
    },
    lstat: async (path: string) => {
      try {
        return await real.lstat(path)
      } catch (error) {
        if (path.endsWith('.gitignore')) {
          const other = disk.onMissing
          disk.onMissing = undefined
          await other?.()
        }
        throw error
      }
    }
  }
})

const wait = vi.hoisted(() => ({ during: undefined as (() => Promise<void>) | undefined }))
vi.mock('node:timers/promises', async (original) => {
  const real = await original<typeof import('node:timers/promises')>()
  return {
    ...real,
    setTimeout: async (ms: number) => {
      const swap = wait.during
      wait.during = undefined
      await swap?.()
      await real.setTimeout(ms)
    }
  }
})

import { ensureBrowserFolder, readFileNoFollow } from './browserProfileGuards'

let project: string
beforeEach(async () => {
  project = await realpath(await mkdtemp(join(tmpdir(), 'erfana-guards-race-')))
})
afterEach(async () => {
  await rm(project, { recursive: true, force: true })
})

it('keeps a .gitignore that another set-up made between the two looks at it', async () => {
  const file = join(project, '.erfana', 'browser', '.gitignore')
  await mkdir(join(project, '.erfana', 'browser'), { recursive: true })
  disk.onMissing = () => writeFile(file, '*')
  await ensureBrowserFolder(project)
  expect(disk.onMissing, 'the other set-up ran').toBeUndefined()
  expect(disk.rename).not.toHaveBeenCalled()
  expect(await readFile(file, 'utf8')).toBe('*')
})

it('refuses what is no plain file, swapped in between the check and the open, and does not wait on it', async () => {
  const file = join(project, 'notes')
  await writeFile(file, 'x')
  disk.afterCheck = async () => {
    await rm(file)
    // A named pipe blocks a plain open until a writer comes. Windows has none in a folder: there a folder takes its place.
    if (process.platform === 'win32') await mkdir(file)
    else execFileSync('mkfifo', [file])
  }
  // Windows may refuse the folder at the open, with its own error code.
  const code = process.platform === 'win32' ? expect.any(String) : 'wrong-type'
  await expect(readFileNoFollow(project, ['notes'], 16)).rejects.toMatchObject({ code })
  expect(disk.afterCheck, 'the swap ran').toBeUndefined()
})

it('refuses a file that grows past the limit between its size check and the read', async () => {
  const file = join(project, 'notes')
  await writeFile(file, 'x'.repeat(16))
  expect(await readFileNoFollow(project, ['notes'], 16)).toBe('x'.repeat(16))
  disk.afterSize = () => appendFile(file, 'x')
  expect(await readFileNoFollow(project, ['notes'], 16)).toBeNull()
})

it('refuses a browser folder swapped for a link while it waits, and writes nothing where the link leads', async () => {
  const browserDir = join(project, '.erfana', 'browser')
  const outside = join(project, 'outside')
  await mkdir(browserDir, { recursive: true })
  await mkdir(outside)
  await writeFile(join(browserDir, '.gitignore'), '')
  // In the wait between two reads, never inside one: a swap there is refused too, under the name of the read
  wait.during = async () => {
    renameSync(browserDir, join(project, 'moved'))
    await symlink(outside, browserDir, 'junction') // a plain folder link outside Windows
  }
  await expect(ensureBrowserFolder(project)).rejects.toMatchObject({ code: 'link', relPath: '.erfana/browser' })
  expect(wait.during, 'the swap ran').toBeUndefined()
  expect(await readdir(outside)).toEqual([])
})
