// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Two set-ups of `.erfana/browser` at once (025-FR-053), at the one moment a
 * real run cannot hold still: the other one makes `.gitignore` between this
 * one's two looks at it. Kept apart from `browserProfileGuards.test.ts`
 * because its module mock hoists.
 */
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const disk = vi.hoisted(() => ({ onMissing: undefined as (() => Promise<void>) | undefined, rename: vi.fn() }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  return {
    ...real,
    rename: disk.rename,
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

import { ensureBrowserFolder } from './browserProfileGuards'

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
