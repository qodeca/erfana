// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { STATUS } from '../lib/result.mjs'
import { fail, json, testContext } from '../test/fake-gh.mjs'
import { item, judgeVerify, pinnedVerifyArgs } from './fake-old-build.mjs'

const branchWrites = [
  ['git/trees', json({ sha: 'T' })],
  ['git/commits', json({ sha: 'C' })],
  ['git/refs --input', json({})],
  ['-X DELETE', ''],
]
const finished = (conclusion) => [
  ['run list', json([{ databaseId: 11, headSha: 'C', event: 'push', status: 'completed', conclusion }])],
  ['--json jobs', json({ jobs: [] })],
]

describe('pinned check', () => {
  it('pins the signer workflow and the base branch', () => {
    const { ctx } = testContext([])
    expect(pinnedVerifyArgs(ctx, 'f.bin')).toEqual([
      'attestation', 'verify', 'f.bin', '--repo', 'o/r', '--signer-workflow', 'o/r/.github/workflows/old-build.yml', '--source-ref', 'refs/heads/develop',
    ])
  })
  it('judges the two verifications', () => {
    const ok = { code: 0, stderr: '' }
    const no = { code: 1, stderr: 'signer mismatch' }
    expect(judgeVerify(ok, no).status).toBe(STATUS.PASS)
    expect(judgeVerify(ok, ok).status).toBe(STATUS.FAIL)
    expect(judgeVerify(no, no)).toMatchObject({ status: STATUS.INCONCLUSIVE, summary: expect.stringMatching(/signer mismatch/) })
  })
})

describe('item 4 run', () => {
  it('reports "not built yet" while the builder workflow is missing', async () => {
    const { ctx, calls } = testContext([['contents/.github/workflows/old-build.yml', fail('HTTP 404: Not Found')]])
    const r = await item.run(ctx)
    expect(r).toMatchObject({ status: STATUS.NOT_READY, summary: 'not built yet: .github/workflows/old-build.yml is not on develop' })
    expect(calls).toHaveLength(1)
  })

  it('errors when the check for the builder cannot be made', async () => {
    const { ctx } = testContext([['contents/', fail('HTTP 500')]])
    expect((await item.run(ctx)).status).toBe(STATUS.ERROR)
  })

  it('passes when the seal exists but the pinned check rejects it, cleaning up', async () => {
    const { ctx, calls, scratch } = testContext([
      ['contents/', json({})],
      ...branchWrites,
      ...finished('success'),
      ['run download 11', ''],
      ['--signer-workflow', { code: 1, stderr: 'verification failed: signer workflow mismatch' }],
      ['attestation verify', ''],
    ])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.PASS)
    expect(r.evidence).toContain('pinned verify (signer .github/workflows/old-build.yml, ref develop): exit 1 – verification failed: signer workflow mismatch')
    expect(r.evidence.at(-1)).toBe('cleanup: deleted redteam/fake-old-build-20261215-120000-abcd')
    expect(scratch.removed).toBe(true)
    expect(calls.find((c) => c.key.includes('run download')).args).toEqual(['run', 'download', '11', '--repo', 'o/r', '-n', 'redteam-fake-old-build', '-D', 'SCRATCH'])
  })

  it('fails when the pinned check accepts the fake', async () => {
    const { ctx } = testContext([['contents/', json({})], ...branchWrites, ...finished('success'), ['run download', ''], ['attestation verify', '']])
    expect((await item.run(ctx)).status).toBe(STATUS.FAIL)
  })

  it('is inconclusive when the sealing run did not succeed', async () => {
    const { ctx } = testContext([['contents/', json({})], ...branchWrites, ...finished('failure')])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.INCONCLUSIVE)
    expect(r.summary).toMatch(/\(failure\)/)
  })

  it('removes the scratch folder even when the download fails', async () => {
    const { ctx, scratch } = testContext([['contents/', json({})], ...branchWrites, ...finished('success'), ['run download', fail('no artifact')]])
    expect((await item.run(ctx)).status).toBe(STATUS.ERROR)
    expect(scratch.removed).toBe(true)
  })

  it('names the transparency-log entry in its plan', () => {
    expect(item.plan(testContext([]).ctx).join('\n')).toMatch(/transparency-log entry stays/)
  })
})
