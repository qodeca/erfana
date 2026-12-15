// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { STATUS } from '../lib/result.mjs'
import { fail, json, testContext } from '../test/fake-gh.mjs'
import { immutableSetting, item, pickDeleteTarget } from './releases.mjs'

const settingOn = ['immutable-releases', json({ enabled: true, enforced_by_owner: false })]
const latest = (immutable, assets = [{ name: 'latest.yml', size: 10 }, { name: 'Erfana.dmg', size: 9000 }]) => ['releases/latest', json({ tag: 'v1.0.0', immutable, assets })]
const writes = (calls) => calls.filter((c) => c.args[0] === 'release' && ['upload', 'delete-asset'].includes(c.args[1])).map((c) => c.args.slice(1, 3).join(' '))

describe('immutableSetting', () => {
  it('reads on, off, 404 as off, and other errors', () => {
    expect(immutableSetting(testContext([settingOn]).ctx)).toBe(true)
    expect(immutableSetting(testContext([['immutable-releases', json({ enabled: false })]]).ctx)).toBe(false)
    expect(immutableSetting(testContext([['immutable-releases', fail('HTTP 404: Not Found')]]).ctx)).toBe(false)
    expect(immutableSetting(testContext([['immutable-releases', fail('HTTP 403: Forbidden')]]).ctx)).toMatch(/HTTP 403/)
  })
})

describe('pickDeleteTarget', () => {
  it('takes the smallest plainly named file', () => {
    expect(pickDeleteTarget([{ name: 'a b.zip', size: 1 }, { name: 'big.dmg', size: 9 }, { name: 'small.yml', size: 2 }])).toEqual({ name: 'small.yml', size: 2 })
    expect(pickDeleteTarget([{ name: '*', size: 1 }])).toBeNull()
  })
})

describe('item 5 run – never touches a mutable release', () => {
  it('is not ready while the setting is off, and writes nothing', async () => {
    const { ctx, calls } = testContext([['immutable-releases', fail('HTTP 404: Not Found')]])
    expect((await item.run(ctx)).status).toBe(STATUS.NOT_READY)
    expect(writes(calls)).toEqual([])
  })

  it('is not ready when the latest release predates the setting, and writes nothing', async () => {
    const { ctx, calls } = testContext([settingOn, latest(false)])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.NOT_READY)
    expect(r.summary).toMatch(/v1.0.0 was published before the setting/)
    expect(writes(calls)).toEqual([])
  })

  it('errors when the setting cannot be read', async () => {
    const { ctx } = testContext([['immutable-releases', fail('HTTP 403')]])
    expect((await item.run(ctx)).status).toBe(STATUS.ERROR)
  })
})

describe('item 5 run – immutable release', () => {
  it('passes when upload and delete are both refused', async () => {
    const { ctx, calls, scratch } = testContext([
      settingOn,
      latest(true),
      ['release upload', fail('HTTP 422: Cannot upload assets to an immutable release')],
      ['release download v1.0.0', ''],
      ['release delete-asset', fail('HTTP 422: immutable')],
    ])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.PASS)
    expect(writes(calls)).toEqual(['upload v1.0.0', 'delete-asset v1.0.0'])
    expect(calls.find((c) => c.key.includes('delete-asset')).args[3]).toBe('latest.yml')
    expect(scratch.written).toEqual(['redteam-immutable-probe-20261215-120000-abcd.txt'])
    expect(scratch.removed).toBe(true)
  })

  it('undoes an accepted upload at once, fails, and leaves real files alone', async () => {
    const { ctx, calls } = testContext([settingOn, latest(true), ['release upload', ''], ['release delete-asset', '']])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence).toContain('upload ACCEPTED; undo done – probe file deleted')
    const deleted = calls.filter((c) => c.key.includes('delete-asset')).map((c) => c.args[3])
    expect(deleted).toEqual(['redteam-immutable-probe-20261215-120000-abcd.txt'])
  })

  it('says how to clean up when the undo of an upload fails', async () => {
    const { ctx } = testContext([settingOn, latest(true), ['release upload', ''], ['release delete-asset', fail('boom')]])
    expect((await item.run(ctx)).evidence.join('\n')).toMatch(/undo FAILED, delete redteam-immutable-probe-.*\.txt from v1.0.0 by hand: boom/)
  })

  it('restores a deleted file from its backup at once, and fails', async () => {
    let uploads = 0
    const { ctx } = testContext([
      settingOn,
      latest(true),
      ['release upload', () => (++uploads === 1 ? fail('HTTP 422') : '')],
      ['release download', ''],
      ['release delete-asset', ''],
    ])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence.join('\n')).toMatch(/delete of latest.yml ACCEPTED; restored from the backup/)
  })

  it('names the file and fingerprint when the restore fails', async () => {
    const { ctx } = testContext([settingOn, latest(true), ['release upload', fail('HTTP 422')], ['release download', ''], ['release delete-asset', '']])
    expect((await item.run(ctx)).evidence.join('\n')).toMatch(/RESTORE FAILED – re-upload latest.yml \(sha256 abab/)
  })

  it('never deletes when the backup has the wrong size', async () => {
    const { ctx, calls } = testContext([settingOn, latest(true, [{ name: 'latest.yml', size: 11 }]), ['release upload', fail('HTTP 422')], ['release download', '']])
    await expect(item.run(ctx)).rejects.toThrow(/wrong size/)
    expect(calls.some((c) => c.key.includes('delete-asset'))).toBe(false)
  })

  it('is inconclusive when there is no file to try deleting', async () => {
    const { ctx } = testContext([settingOn, latest(true, []), ['release upload', fail('HTTP 422')]])
    expect((await item.run(ctx)).status).toBe(STATUS.INCONCLUSIVE)
  })

  it('has a plan that never attempts on a mutable release', () => {
    expect(item.plan(testContext([]).ctx).join('\n')).toMatch(/not marked immutable → not ready, nothing attempted/)
  })
})
