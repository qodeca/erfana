// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A signed list write that never lands (owner decision 72, ADR 0009 decision
 * 6): the target stays held past every retry, or the process is killed
 * between the steps. The last file that landed stays in force, unless the lost
 * write removed something a removal must never bring back; and no older signed
 * copy – a landed one or a lost write's temp file – is ever trusted after a
 * newer one.
 *
 * Split from `signedProfileFile.test.ts` because the module-scope `rename`
 * mock hoists (docs/windows/contributing.md, test-file split policy).
 * Everything else – the generation record included – is the real fs on temp
 * directories.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
import { profileGenerations, type ProfileGenerations } from '../profileGenerations'
import { profileErfanaSegments, readSignedList, writeSignedList, type SignedListFile } from './signedProfileFile'
import { tempHome, tempProject, testSigner } from './__test-helpers__/siteFakes'

const PURPOSE = 'browser-test-list'
const SEGMENTS = profileErfanaSegments('list.json')
const renameForReal = promisify(realRename)

let root: string
let home: string
let target: string
/** While true, every rename onto the list file fails as if another program held it. */
let held: boolean
/** The signed bytes of the last write that was held off, read from its temp file. */
let lastHeldBytes: string | undefined

function listFile(removalsMustStick = true, generations: ProfileGenerations = profileGenerations(home, root)): SignedListFile<string> {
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
    removalsMustStick
  }
}

const read = (): Promise<string[]> => readSignedList(listFile())
const onDisk = (): string => readFileSync(target, 'utf8')
const putBack = (bytes: string): void => writeFileSync(target, bytes)

/** Write `entries` while the target stays held past every retry; resolves with the signed bytes that never landed. */
async function lose(entries: string[], removalsMustStick = true): Promise<string> {
  held = true
  lastHeldBytes = undefined
  try {
    await writeSignedList(listFile(removalsMustStick), entries)
  } finally {
    held = false
  }
  if (lastHeldBytes === undefined) throw new Error('the write never reached its rename')
  return lastHeldBytes
}

beforeEach(() => {
  vi.clearAllMocks()
  root = tempProject('erfana-signed-lost-')
  home = tempHome()
  target = join(root, ...SEGMENTS)
  held = false
  hooks.rename.mockImplementation(async (from: string, to: string) => {
    if (held && to === target) {
      lastHeldBytes = readFileSync(from, 'utf8')
      throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
    }
    return renameForReal(from, to)
  })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

describe('a signed list write that never lands', () => {
  it.each([true, false])('keeps the last file that landed in force when the lost write only added (removals must stick: %s)', async (mustStick) => {
    await writeSignedList(listFile(mustStick), ['a'])
    await lose(['a', 'b'], mustStick)
    expect(await read()).toEqual(['a'])
  })

  it('keeps the old file in force when a lost write changed an entry of a list whose removals need not stick (a zoom level)', async () => {
    await writeSignedList(listFile(false), ['a'])
    await lose(['b'], false)
    expect(await read()).toEqual(['a'])
  })

  it('never brings back what a lost write removed from a list whose removals must stick: the old file is refused, as before', async () => {
    await writeSignedList(listFile(), ['grant', 'other'])
    const revoked = await lose(['other'])
    expect(await read()).toEqual([])
    // The lost write itself is the latest decision, so its copy is trusted.
    putBack(revoked)
    expect(await read()).toEqual(['other'])
  })

  it('counts a file name that cannot be read as a removal, so the old generation is retired before the write', async () => {
    mkdirSync(target)
    held = true
    await writeSignedList(listFile(), ['a'])
    held = false
    expect(await profileGenerations(home, root).current(PURPOSE)).toBe(1)
  })

  it('keeps the last file in force when the process is killed after the generation is taken, before the rename', async () => {
    await writeSignedList(listFile(), ['a'])
    await profileGenerations(home, root).reserve(PURPOSE)
    expect(await read()).toEqual(['a'])
  })

  it('trusts the new file when the process is killed after the rename, before its generation is recorded – and the older copy from then on never', async () => {
    await writeSignedList(listFile(), ['a'])
    const older = onDisk()
    const real = profileGenerations(home, root)
    const killed: ProfileGenerations = { ...real, commit: () => Promise.reject(new Error('process killed')) }
    await writeSignedList(listFile(true, killed), ['a', 'b'])
    expect(await read()).toEqual(['a', 'b'])
    putBack(older)
    expect(await read()).toEqual([])
  })

  it('refuses an older signed copy put back after a newer one landed (rollback)', async () => {
    await writeSignedList(listFile(), ['a'])
    const older = onDisk()
    await writeSignedList(listFile(), ['a', 'b'])
    putBack(older)
    expect(await read()).toEqual([])
  })

  it('trusts only the file in force or the last write signed, never a lost write in between', async () => {
    await writeSignedList(listFile(), ['o'])
    const inForce = onDisk()
    const between = await lose(['o', 'a'])
    const last = await lose(['o', 'a', 'c'])
    expect(await read()).toEqual(['o'])
    putBack(between)
    expect(await read()).toEqual([])
    putBack(last)
    expect(await read()).toEqual(['o', 'a', 'c'])
    // Reading the last write moved the record to it: the file before is now a rollback.
    putBack(inForce)
    expect(await read()).toEqual([])
  })

  it('refuses a lost write copy, and the file it would have replaced, once a later write lands', async () => {
    await writeSignedList(listFile(), ['o'])
    const inForce = onDisk()
    const lost = await lose(['o', 'a'])
    await writeSignedList(listFile(), ['o', 'b'])
    expect(await read()).toEqual(['o', 'b'])
    putBack(lost)
    expect(await read()).toEqual([])
    putBack(inForce)
    expect(await read()).toEqual([])
  })
})
