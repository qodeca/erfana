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
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
import { homeGenerationsPath, profileGenerations, type ProfileGenerations } from '../profileGenerations'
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
/** Runs once, just before the next rename onto the list file. */
let beforeRename: (() => Promise<void>) | undefined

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

interface LoseOptions {
  readonly mustStick?: boolean
  readonly removes?: boolean
  readonly generations?: ProfileGenerations
}

/** Write `entries` while the target stays held past every retry; resolves with the signed bytes that never landed. */
async function lose(entries: string[], { mustStick = true, removes = false, generations }: LoseOptions = {}): Promise<string> {
  held = true
  lastHeldBytes = undefined
  try {
    await writeSignedList(listFile(mustStick, generations), entries, { removes })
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
  beforeRename = undefined
  hooks.rename.mockImplementation(async (from: string, to: string) => {
    if (to === target && beforeRename) {
      const run = beforeRename
      beforeRename = undefined
      await run()
    }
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
    await lose(['a', 'b'], { mustStick })
    expect(await read()).toEqual(['a'])
  })

  it('keeps the old file in force when a lost write changed an entry of a list whose removals need not stick (a zoom level)', async () => {
    await writeSignedList(listFile(false), ['a'])
    await lose(['b'], { mustStick: false })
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

/** The trusted file (`['grant', 'b']`, generation 2) and an older signed copy (`['grant']`, generation 1). */
async function trustedAndOlder(): Promise<{ trusted: string; older: string }> {
  await writeSignedList(listFile(), ['grant'])
  const older = onDisk()
  await writeSignedList(listFile(), ['grant', 'b'])
  return { trusted: onDisk(), older }
}

describe('a removing save after the file in force was hidden (security review HIGH)', () => {
  const hide: Record<string, (copies: { trusted: string; older: string }) => void> = {
    missing: () => rmSync(target),
    oversized: () => putBack('x'.repeat(5000)),
    malformed: () => putBack('{ nope'),
    'wrongly signed': ({ trusted }) => putBack(trusted.replace(/"hmac":"[0-9a-f]{64}"/, `"hmac":"${'0'.repeat(64)}"`)),
    'an older copy': ({ older }) => putBack(older)
  }

  it.each(Object.keys(hide))('file %s, then a lost save that drops the grant: the trusted copy put back is refused', async (way) => {
    const copies = await trustedAndOlder()
    hide[way](copies)
    await lose(['b'])
    putBack(copies.trusted)
    expect(await read()).toEqual([])
  })

  it('a save flagged as a removal retires the file in force even when the new list keeps all of it', async () => {
    await writeSignedList(listFile(), ['a'])
    const inForce = onDisk()
    await lose(['a', 'b'], { removes: true })
    putBack(inForce)
    expect(await read()).toEqual([])
  })

  it('the first save ever, of a project with nothing on record, keeps nothing to refuse and lands', async () => {
    await writeSignedList(listFile(), ['a'])
    expect(await read()).toEqual(['a'])
  })
})

describe('a read that commits another file while a save decides (security review LOW)', () => {
  it('the save commits at once when the record moved after its check, so the copy holding the revoked entry is refused', async () => {
    await writeSignedList(listFile(), ['a'])
    const granted = await lose(['a', 'grant'])
    const real = profileGenerations(home, root)
    // Between the save's check (file in force ['a'], add-only) and its reservation, a script puts the lost copy back and a reader commits it.
    const racing: ProfileGenerations = {
      ...real,
      reserve: async (...args) => {
        putBack(granted)
        expect(await read()).toEqual(['a', 'grant'])
        return real.reserve(...args)
      }
    }
    await lose(['a'], { generations: racing })
    putBack(granted)
    expect(await read()).toEqual([])
  })
})

describe('a store that saves again starts from the list it knows is in force', () => {
  /** One file object across saves, as a store keeps it. */
  async function loseWith<T>(file: SignedListFile<T>, entries: T[]): Promise<string> {
    held = true
    lastHeldBytes = undefined
    try {
      await writeSignedList(file, entries)
    } finally {
      held = false
    }
    if (lastHeldBytes === undefined) throw new Error('the write never reached its rename')
    return lastHeldBytes
  }

  it('does not read the file again: a file tampered with after its save decides nothing, and no revoked entry can return', async () => {
    const file = listFile()
    await writeSignedList(file, ['a'])
    const inForce = onDisk()
    putBack('{ nope')
    await loseWith(file, ['a', 'b'])
    // The save only added, from the known list ['a'], so that list may stay in force.
    putBack(inForce)
    expect(await read()).toEqual(['a'])
  })

  it('still commits first when a reader moved the record since the last save (security review LOW, remembered baseline)', async () => {
    const file = listFile()
    await writeSignedList(file, ['a'])
    const granted = await loseWith(listFile(), ['a', 'grant'])
    putBack(granted)
    // Another store's read trusts and commits the lost copy; this store still remembers ['a'].
    expect(await readSignedList(listFile())).toEqual(['a', 'grant'])
    await loseWith(file, ['a'])
    putBack(granted)
    expect(await read()).toEqual([])
  })

  it('keeps a private copy: a store changing what the open-time read returned cannot hide a revocation (review L1)', async () => {
    const objects = (): SignedListFile<{ v: string }> => ({ ...listFile(), entry: z.object({ v: z.string() }).strict() } as SignedListFile<{ v: string }>)
    await writeSignedList(objects(), [{ v: 'grant' }])
    const trusted = onDisk()
    const file = objects()
    const entries = await readSignedList(file)
    entries[0].v = 'other'
    entries.length = 0
    // The store revokes the grant; the save does not land.
    await loseWith(file, [])
    putBack(trusted)
    expect(await readSignedList(objects())).toEqual([])
  })

  it('commits first when the home record was re-created and reached the same generation under a new epoch (review L2)', async () => {
    const file = listFile()
    await writeSignedList(file, ['grant'])
    rmSync(homeGenerationsPath(home, root))
    // Another store starts the kind again: generation 1 once more, holding another list.
    await writeSignedList(listFile(), ['x'])
    const other = onDisk()
    await loseWith(file, ['grant', 'b'])
    putBack(other)
    expect(await read()).toEqual([])
  })

  it('an open-time read that trusts the last reserved file starts the next save from it (killed before its commit)', async () => {
    await writeSignedList(listFile(), ['o'])
    const inForce = onDisk()
    const real = profileGenerations(home, root)
    await writeSignedList(listFile(true, { ...real, commit: () => Promise.reject(new Error('process killed')) }), ['o', 'a'])
    const file = listFile()
    expect(await readSignedList(file)).toEqual(['o', 'a'])
    await loseWith(file, ['o', 'a', 'b'])
    expect(await read()).toEqual(['o', 'a'])
    putBack(inForce)
    expect(await read()).toEqual([])
  })

  it('reads the file again after a save that did not land', async () => {
    const file = listFile()
    await writeSignedList(file, ['a'])
    const inForce = onDisk()
    await loseWith(file, ['a', 'b'])
    putBack('{ nope')
    // Unknown again: this lost save, though it only adds, retires the file in force.
    await loseWith(file, ['a', 'b', 'c'])
    putBack(inForce)
    expect(await read()).toEqual([])
  })
})

describe('temp files a killed save left behind', () => {
  const folder = (): string => join(root, ...SEGMENTS.slice(0, -1))
  const stale = 'list.json.0f8fad5b-d9cb-469f-a165-70867728950e.tmp'

  it('are removed when a store opens; other names are kept', async () => {
    await writeSignedList(listFile(), ['a'])
    writeFileSync(join(folder(), stale), onDisk())
    writeFileSync(join(folder(), 'list.json.tmp'), 'x')
    writeFileSync(join(folder(), 'other.json.0f8fad5b-d9cb-469f-a165-70867728950e.tmp'), 'x')
    expect(await read()).toEqual(['a'])
    expect(readdirSync(folder()).sort()).toEqual(['list.json', 'list.json.tmp', 'other.json.0f8fad5b-d9cb-469f-a165-70867728950e.tmp'])
    expect(logger.info).toHaveBeenCalledWith('Browser test list: removed temp files a stopped save left behind', { count: 1 })
  })

  it('keeps sweeping past an entry it cannot remove (a folder planted under a temp name, N1)', async () => {
    await writeSignedList(listFile(), ['a'])
    const planted = 'list.json.00000000-0000-4000-8000-000000000000.tmp'
    mkdirSync(join(folder(), planted))
    writeFileSync(join(folder(), stale), onDisk())
    expect(await read()).toEqual(['a'])
    expect(readdirSync(folder()).sort()).toEqual(['list.json', planted])
    expect(logger.warn).toHaveBeenCalledWith('Browser test list: a leftover temp file not removed', expect.any(Object))
  })

  it("never removes the temp file of this process's save in flight", async () => {
    beforeRename = async () => {
      await read()
    }
    await writeSignedList(listFile(), ['a'])
    expect(await read()).toEqual(['a'])
  })
})
