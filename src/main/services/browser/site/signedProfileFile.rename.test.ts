// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The signed list file's rename on a held target. Split from
 * `signedProfileFile.test.ts` because the module-scope `rename` mock hoists
 * (docs/windows/contributing.md, test-file split policy). Everything else is
 * the real fs on a temp directory.
 *
 * On Windows a rename onto a file that another handle has open – a reader of
 * the same file, antivirus, the search indexer – fails with EPERM. A write
 * lost past every retry is covered by `signedProfileFile.lostWrite.test.ts`.
 */
import { readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const hooks = vi.hoisted(() => ({ rename: vi.fn() }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, rename: hooks.rename }
})

const logger = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }))
vi.mock('../../LoggingService', () => ({ logger }))

import { rename as realRename } from 'node:fs'
import { promisify } from 'node:util'
import type { ProfileGenerations } from '../profileGenerations'
import { profileErfanaSegments, readSignedList, writeSignedList, type SignedListFile } from './signedProfileFile'
import { tempProject, testSigner } from './__test-helpers__/siteFakes'

const PURPOSE = 'browser-test-list'
const SEGMENTS = profileErfanaSegments('list.json')
const NOT_WRITTEN = 'Browser test list: file not written, kept in memory'
const renameForReal = promisify(realRename)

let root: string
let generation: number | undefined
let generations: ProfileGenerations

function listFile(): SignedListFile<string> {
  return {
    canonical: root,
    segments: SEGMENTS,
    purpose: PURPOSE,
    signer: testSigner('k'),
    generations,
    entry: z.string(),
    maxEntries: 10,
    maxBytes: 4096,
    label: 'Browser test list',
    removalsMustStick: true
  }
}

function held(): NodeJS.ErrnoException {
  return Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
}

beforeEach(() => {
  vi.clearAllMocks()
  hooks.rename.mockImplementation(renameForReal)
  root = tempProject('erfana-signed-rename-')
  generation = undefined
  // One counter: committed and reserved move together, so `next` and `reserve` are the same.
  const take = async (): Promise<number> => {
    generation = (generation ?? 0) + 1
    return generation
  }
  generations = {
    current: async () => generation,
    epoch: async () => (generation === undefined ? undefined : 'a'.repeat(32)),
    next: take,
    reserve: async () => ({ generation: await take(), committed: false, epoch: 'a'.repeat(32) }),
    advance: async () => ({ generation: await take(), committed: true, epoch: 'a'.repeat(32) }),
    commit: async () => undefined,
    admit: async (_kind, g) => g === generation
  }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('signed list file rename on a held target', () => {
  it('lands a write whose target is held for a moment, so the file read back is the new one', async () => {
    await writeSignedList(listFile(), ['a'])
    hooks.rename.mockRejectedValueOnce(held())
    await writeSignedList(listFile(), ['a', 'b'])
    expect(await readSignedList(listFile())).toEqual(['a', 'b'])
    expect(logger.warn).not.toHaveBeenCalledWith(NOT_WRITTEN, expect.anything())
  })

  it('logs, keeps no temp file and does not retry another error', async () => {
    hooks.rename.mockRejectedValueOnce(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }))
    await writeSignedList(listFile(), ['a'])
    expect(hooks.rename).toHaveBeenCalledTimes(1)
    expect(readdirSync(dirname(join(root, ...SEGMENTS))).filter((name) => name.endsWith('.tmp'))).toEqual([])
    expect(logger.warn).toHaveBeenCalledWith(NOT_WRITTEN, expect.any(Object))
  })

  it('gives up on a target that stays held, logs, and keeps no temp file', async () => {
    hooks.rename.mockRejectedValue(held())
    await writeSignedList(listFile(), ['a'])
    expect(hooks.rename.mock.calls.length).toBeGreaterThan(1)
    expect(readdirSync(dirname(join(root, ...SEGMENTS))).filter((name) => name.endsWith('.tmp'))).toEqual([])
    expect(logger.warn).toHaveBeenCalledWith(NOT_WRITTEN, expect.any(Object))
  })
})
