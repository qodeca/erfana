// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Generation counters of the signed profile files (spec 025, ADR 0009
 * decision 6): kept at home per canonical project path and kind, monotonic
 * under concurrent writes, fail closed on a missing or malformed record,
 * never logging a path.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const logger = vi.hoisted(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }))
vi.mock('../LoggingService', () => ({ logger }))

import { homeMarkerPath } from './browserProfileMarker'
import { homeGenerationsPath, profileGenerations } from './profileGenerations'

const itPosix = process.platform === 'win32' ? it.skip : it
const PROJECT = '/projects/garden'
const TRUST = 'browser-certificate-trust'
const PERMISSIONS = 'browser-site-permissions'
const EPOCH = 'e'.repeat(32)

let home: string
let record: string

beforeEach(() => {
  vi.clearAllMocks()
  home = realpathSync.native(mkdtempSync(join(tmpdir(), 'erfana-gen-')))
  record = homeGenerationsPath(home, PROJECT)
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
})

function loggedText(): string {
  return JSON.stringify(logger.warn.mock.calls)
}

describe('homeGenerationsPath', () => {
  it('sits next to the marker home copy, under the same hash', () => {
    const marker = homeMarkerPath(home, PROJECT)
    expect(dirname(record)).toBe(dirname(marker))
    expect(record).toBe(marker.replace(/\.json$/, '.generations.json'))
  })
})

describe('profileGenerations', () => {
  it('has no generation before the first write, and logs nothing for a missing record', async () => {
    expect(await profileGenerations(home, PROJECT).current(TRUST)).toBeUndefined()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('next increments from 1, persists before resolving, and survives a new instance', async () => {
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.next(TRUST)).toBe(1)
    expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual({
      version: 2,
      project: PROJECT,
      epoch: expect.stringMatching(/^[0-9a-f]{32}$/),
      generations: { [TRUST]: 1 },
      reserved: { [TRUST]: 1 }
    })
    expect(await generations.next(TRUST)).toBe(2)
    expect(await profileGenerations(home, PROJECT).current(TRUST)).toBe(2)
  })

  it('makes an epoch with the record, keeps it across writes, and makes a new one when the record is re-created (S3)', async () => {
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.epoch()).toBeUndefined()
    await generations.next(TRUST)
    const first = await generations.epoch()
    expect(first).toMatch(/^[0-9a-f]{32}$/)
    await generations.next(PERMISSIONS)
    expect(await profileGenerations(home, PROJECT).epoch()).toBe(first)
    rmSync(record)
    expect(await generations.next(TRUST)).toBe(1)
    const second = await generations.epoch()
    expect(second).toMatch(/^[0-9a-f]{32}$/)
    expect(second).not.toBe(first)
  })

  it('treats a record without an epoch as malformed', async () => {
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(record, JSON.stringify({ version: 1, project: PROJECT, generations: { [TRUST]: 4 } }))
    expect(await profileGenerations(home, PROJECT).current(TRUST)).toBeUndefined()
    expect(await profileGenerations(home, PROJECT).epoch()).toBeUndefined()
  })

  it('counts each kind and each project on its own', async () => {
    const garden = profileGenerations(home, PROJECT)
    await garden.next(TRUST)
    await garden.next(TRUST)
    expect(await garden.next(PERMISSIONS)).toBe(1)
    expect(await garden.current(TRUST)).toBe(2)
    expect(await profileGenerations(home, '/projects/other').current(TRUST)).toBeUndefined()
  })

  it('keeps the generation monotonic under concurrent writes from separate instances', async () => {
    const writes = Array.from({ length: 25 }, (_, i) => profileGenerations(home, PROJECT).next(i % 2 === 0 ? TRUST : PERMISSIONS))
    const results = await Promise.all(writes)
    const trust = results.filter((_, i) => i % 2 === 0)
    const permissions = results.filter((_, i) => i % 2 === 1)
    expect(trust).toEqual(Array.from({ length: 13 }, (_, i) => i + 1))
    expect(permissions).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    expect(await profileGenerations(home, PROJECT).current(TRUST)).toBe(13)
    expect(await profileGenerations(home, PROJECT).current(PERMISSIONS)).toBe(12)
  })

  it.each([
    ['not JSON', '{ nope'],
    ['a wrong shape', JSON.stringify({ version: 1, project: PROJECT, generations: { [TRUST]: 0 } })],
    ['another version', JSON.stringify({ version: 3, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 }, reserved: { [TRUST]: 4 } })],
    ['a version 2 record without reserved', JSON.stringify({ version: 2, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 } })],
    ['a version 1 record with reserved', JSON.stringify({ version: 1, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 }, reserved: { [TRUST]: 4 } })],
    ['a reserved generation below the committed one', JSON.stringify({ version: 2, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 }, reserved: { [TRUST]: 3 } })],
    ['a committed kind never reserved', JSON.stringify({ version: 2, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 }, reserved: {} })],
    ['another project', JSON.stringify({ version: 1, project: '/projects/other', generations: { [TRUST]: 4 } })],
    ['an oversized file', JSON.stringify({ version: 1, project: PROJECT, generations: { [TRUST]: 4 }, pad: 'x'.repeat(20_000) })]
  ])('treats %s as empty: no generation, logged without the path, and restarts at 1', async (_name, text) => {
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(record, text)
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.current(TRUST)).toBeUndefined()
    expect(logger.warn).toHaveBeenCalledWith('Browser profile generations: home record malformed, treated as empty')
    expect(await generations.next(TRUST)).toBe(1)
    expect(await generations.current(TRUST)).toBe(1)
  })

  it('an unreadable record gives no generation, and next rejects without writing', async () => {
    mkdirSync(record, { recursive: true })
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.current(TRUST)).toBeUndefined()
    expect(logger.warn).toHaveBeenCalledWith('Browser profile generations: home record unreadable, no generation', expect.any(Object))
    await expect(generations.next(TRUST)).rejects.toThrow()
    // A failed task does not stall the queue behind it.
    expect(await generations.current(TRUST)).toBeUndefined()
    expect(loggedText()).not.toContain(home)
  })

  it('an unreadable record has no epoch, so nothing signed under it verifies', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.next(TRUST)
    rmSync(record)
    mkdirSync(record)
    expect(await generations.epoch()).toBeUndefined()
    await expect(generations.admit(TRUST, 1)).rejects.toThrow('not a plain file')
    await expect(generations.commit(TRUST, 1)).rejects.toThrow('not a plain file')
  })

  it('refuses a kind that is not a signing purpose name', async () => {
    await expect(profileGenerations(home, PROJECT).next('../escape')).rejects.toThrow(TypeError)
  })

  it('reserve hands out the next generation without committing it, and never hands one out twice', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.next(TRUST)
    expect(await generations.reserve(TRUST)).toEqual({ generation: 2, committed: false, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    expect(await generations.current(TRUST)).toBe(1)
    expect(await generations.reserve(TRUST)).toEqual({ generation: 3, committed: false, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    expect(await generations.next(TRUST)).toBe(4)
    expect(await generations.current(TRUST)).toBe(4)
  })

  it('commit moves the committed generation forward only, and refuses one never reserved', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.reserve(TRUST)
    await generations.reserve(TRUST)
    await generations.commit(TRUST, 2)
    expect(await generations.current(TRUST)).toBe(2)
    await generations.commit(TRUST, 1)
    expect(await generations.current(TRUST)).toBe(2)
    await expect(generations.commit(TRUST, 3)).rejects.toThrow(RangeError)
    await expect(generations.commit('../escape', 1)).rejects.toThrow(TypeError)
  })

  it('a late commit of an older reservation changes nothing once a newer one is reserved (N3)', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.next(TRUST)
    await generations.reserve(TRUST)
    await generations.reserve(TRUST)
    await generations.commit(TRUST, 2)
    expect(await generations.current(TRUST)).toBe(1)
    expect(await generations.admit(TRUST, 2)).toBe(false)
    await generations.commit(TRUST, 3)
    expect(await generations.current(TRUST)).toBe(3)
  })

  it('commit refuses when the record has gone: the file was signed under its epoch', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.reserve(TRUST)
    rmSync(record)
    await expect(generations.commit(TRUST, 1)).rejects.toThrow('went')
  })

  it('admit trusts the committed generation and the last reserved one (committing it), nothing else', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.next(TRUST)
    await generations.reserve(TRUST)
    await generations.reserve(TRUST)
    expect(await generations.admit(TRUST, 1)).toBe(true)
    expect(await generations.current(TRUST)).toBe(1)
    expect(await generations.admit(TRUST, 2)).toBe(false)
    expect(await generations.admit(TRUST, 4)).toBe(false)
    expect(await generations.admit(TRUST, 3)).toBe(true)
    expect(await generations.current(TRUST)).toBe(3)
    // The file in force moved: the one before is a rollback now.
    expect(await generations.admit(TRUST, 1)).toBe(false)
    expect(await generations.admit(PERMISSIONS, 1)).toBe(false)
  })

  it('reserve with an expectation reserves only while the record still says it, and commits in the same step otherwise', async () => {
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.reserve(TRUST, { committed: null })).toEqual({ generation: 1, committed: false, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    // Something is reserved now, so "nothing on record" no longer holds.
    expect(await generations.reserve(TRUST, { committed: null })).toEqual({ generation: 2, committed: true, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    expect(await generations.current(TRUST)).toBe(2)
    const epoch = (await generations.epoch()) as string
    expect(await generations.reserve(TRUST, { committed: 2, epoch })).toEqual({ generation: 3, committed: false, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    expect(await generations.current(TRUST)).toBe(2)
    // A reader committed the last reserved file since the caller looked.
    expect(await generations.admit(TRUST, 3)).toBe(true)
    expect(await generations.reserve(TRUST, { committed: 2, epoch })).toEqual({ generation: 4, committed: true, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    expect(await generations.current(TRUST)).toBe(4)
  })

  it('reserve expecting a generation commits when the record is gone (a new epoch)', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.next(TRUST)
    const epoch = (await generations.epoch()) as string
    rmSync(record)
    expect(await generations.reserve(TRUST, { committed: 1, epoch })).toEqual({ generation: 1, committed: true, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
  })

  it('reserve expecting a generation commits when a re-created record reached that generation again under a new epoch (review L2)', async () => {
    const generations = profileGenerations(home, PROJECT)
    await generations.next(TRUST)
    const epoch = (await generations.epoch()) as string
    rmSync(record)
    await generations.next(TRUST)
    expect(await generations.current(TRUST)).toBe(1)
    expect(await generations.epoch()).not.toBe(epoch)
    expect(await generations.reserve(TRUST, { committed: 1, epoch })).toEqual({ generation: 2, committed: true, epoch: expect.not.stringMatching(epoch) })
  })

  it('a reservation carries the epoch of its own record write', async () => {
    const generations = profileGenerations(home, PROJECT)
    const first = await generations.advance(TRUST)
    expect(first).toEqual({ generation: 1, committed: true, epoch: await generations.epoch() })
    expect((await generations.reserve(TRUST)).epoch).toBe(first.epoch)
  })

  it('admit trusts nothing without a record', async () => {
    expect(await profileGenerations(home, PROJECT).admit(TRUST, 1)).toBe(false)
  })

  it('reads a version 1 record as committed = reserved, and the next write keeps its epoch', async () => {
    mkdirSync(dirname(record), { recursive: true })
    writeFileSync(record, JSON.stringify({ version: 1, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 } }))
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.admit(TRUST, 4)).toBe(true)
    expect(await generations.reserve(TRUST)).toEqual({ generation: 5, committed: false, epoch: expect.stringMatching(/^[0-9a-f]{32}$/) })
    expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual({
      version: 2,
      project: PROJECT,
      epoch: EPOCH,
      generations: { [TRUST]: 4 },
      reserved: { [TRUST]: 5 }
    })
  })

  it('never hands out a generation twice under concurrent reserves and commits', async () => {
    const taken = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const generations = profileGenerations(home, PROJECT)
        return i % 2 === 0 ? (await generations.reserve(TRUST)).generation : generations.next(TRUST)
      })
    )
    expect([...taken].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    await Promise.all(taken.map((g) => profileGenerations(home, PROJECT).commit(TRUST, g)))
    expect(await profileGenerations(home, PROJECT).current(TRUST)).toBe(20)
  })

  itPosix('never follows a link at the record name: reads trust nothing and writes leave its target alone', async () => {
    const outside = join(home, 'outside.json')
    writeFileSync(outside, JSON.stringify({ version: 2, project: PROJECT, epoch: EPOCH, generations: { [TRUST]: 4 }, reserved: { [TRUST]: 4 } }))
    mkdirSync(dirname(record), { recursive: true })
    symlinkSync(outside, record)
    const generations = profileGenerations(home, PROJECT)
    expect(await generations.current(TRUST)).toBeUndefined()
    await expect(generations.admit(TRUST, 4)).rejects.toThrow('not a plain file')
    await expect(generations.next(TRUST)).rejects.toThrow('not a plain file')
    expect(JSON.parse(readFileSync(outside, 'utf8')).generations[TRUST]).toBe(4)
  })

  itPosix('creates the home folder owner-only', async () => {
    await profileGenerations(home, PROJECT).next(TRUST)
    expect(statSync(dirname(record)).mode & 0o777).toBe(0o700)
  })
})
