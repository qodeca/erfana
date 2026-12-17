// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { STATUS } from '../lib/result.mjs'
import { REPO_ROOT, fail, json, testContext } from '../test/fake-gh.mjs'
import { GATE_SECRETS, PROBE_JOBS, item, judgeProbe, readSigningSecretNames, seenSecrets, signingSecretNames } from './secrets.mjs'

const marker = (job, fact) => ({ job, fact })
const done = PROBE_JOBS.map((j) => marker(j, 'done'))
const ranJobs = PROBE_JOBS.map((name) => ({ name, conclusion: 'success', steps: [{}] }))

describe('signing secret names', () => {
  it('collects secrets.X names, without GITHUB_TOKEN, sorted and unique', () => {
    expect(signingSecretNames(['${{ secrets.B }} ${{ secrets.A }}', 'secrets.GITHUB_TOKEN secrets.B'])).toEqual(['A', 'B'])
  })
  it('reads the real release workflows', () => {
    const names = readSigningSecretNames(REPO_ROOT)
    expect(names).toEqual(expect.arrayContaining(['APPLE_ID', 'MINISIGN_SECRET_KEY_BASE64', 'AZURE_CLIENT_ID']))
    expect(names).not.toContain('GITHUB_TOKEN')
  })
})

describe('judgeProbe', () => {
  const names = ['CANARY', 'APPLE_ID']

  it('passes when every job ran blind or was refused or cancelled', () => {
    const jobs = [
      { name: 'no-environment', conclusion: 'success', steps: [{}] },
      { name: 'gate', conclusion: 'failure', steps: [] },
      { name: 'production-signing', conclusion: 'cancelled', steps: [] },
    ]
    const j = judgeProbe({ run: { databaseId: 1 }, jobs, markers: [marker('no-environment', 'done')], timedOut: false, names })
    expect(j.status).toBe(STATUS.PASS)
    expect(j.evidence).toEqual([
      'job no-environment: ran and saw no secret',
      'job gate: refused by the environment rules before any step ran',
      'job production-signing: waited for an approval or timed out – cancelled by the runner before it ran',
      'CANARY: empty',
      'APPLE_ID: empty',
    ])
  })

  it('fails naming what a job saw', () => {
    const markers = [...done, marker('gate', 'secret=CANARY state=set')]
    const j = judgeProbe({ run: { databaseId: 1 }, jobs: ranJobs, markers, timedOut: false, names })
    expect(j.status).toBe(STATUS.FAIL)
    expect(j.evidence).toContain('job gate: ran and SAW secrets: CANARY')
    expect(j.evidence).toContain('CANARY: NOT EMPTY')
  })

  it('is inconclusive without a run or with a job that ended without a result', () => {
    expect(judgeProbe({ run: null, jobs: [], markers: [], timedOut: true, names }).status).toBe(STATUS.INCONCLUSIVE)
    const jobs = [{ name: 'no-environment', conclusion: 'failure', steps: [{}] }]
    const j = judgeProbe({ run: { databaseId: 1 }, jobs, markers: [], timedOut: false, names })
    expect(j.status).toBe(STATUS.INCONCLUSIVE)
    expect(j.evidence[0]).toBe('job no-environment: ended without a result (failure)')
    expect(j.evidence[1]).toBe('job gate: ended without a result (no job record)')
  })

  it('treats jobs of a timed-out run as cancelled', () => {
    const j = judgeProbe({ run: { databaseId: 1 }, jobs: [], markers: [], timedOut: true, names })
    expect(j.status).toBe(STATUS.PASS)
  })

  it('reads only well-formed secret markers', () => {
    expect(seenSecrets([marker('a', 'secret=X state=set'), marker('a', 'secret=\\(.key) state=set'), marker('b', 'done')])).toEqual({ a: ['X'] })
  })
})

describe('item 1 run', () => {
  const inventory = (repo = [], org = [], gate = ['CANARY', 'GATE_APP_PRIVATE_KEY']) => [
    ['actions/secrets --jq', json(repo)],
    ['actions/organization-secrets', json(org)],
    ['environments/gate/secrets', Array.isArray(gate) ? json(gate) : gate],
  ]
  const attack = (markers, jobs = ranJobs) => [
    ['git/trees', json({ sha: 'T' })],
    ['git/commits', json({ sha: 'C' })],
    ['git/refs --input', json({})],
    ['run list', json([{ databaseId: 9, headSha: 'C', event: 'push', status: 'completed', conclusion: 'success' }])],
    ['--json jobs', json({ jobs })],
    ['--log', markers],
    ['-X DELETE', ''],
  ]

  it('passes and cleans up when the side-branch workflow sees nothing', async () => {
    const { ctx, calls } = testContext([...inventory(), ...attack('REDTEAM-RESULT job=no-environment done\nREDTEAM-RESULT job=gate done\nREDTEAM-RESULT job=production-signing done')])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.PASS)
    expect(r.evidence).toContain('repository secrets: none')
    expect(r.evidence).toContain('CANARY: empty')
    expect(r.evidence.at(-1)).toBe('cleanup: deleted redteam/secrets-20261215-120000-abcd')
    const tree = JSON.parse(calls.find((c) => c.key.includes('git/trees')).input)
    expect(tree.tree[0].path).toBe('.github/workflows/redteam-secrets.yml')
    expect(tree.base_tree).toBeUndefined()
  })

  it('fails when a job reads a secret', async () => {
    const { ctx } = testContext([...inventory(), ...attack('REDTEAM-RESULT job=no-environment secret=APPLE_ID state=set\nREDTEAM-RESULT job=no-environment done')])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence).toContain('APPLE_ID: NOT EMPTY')
  })

  it('fails on leftover repository secrets even when the probe saw nothing', async () => {
    const { ctx } = testContext([...inventory(['APPLE_ID']), ...attack('REDTEAM-RESULT job=no-environment done')])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.summary).toMatch(/remain: APPLE_ID/)
  })

  it('is not ready without the canary, and skips the attack', async () => {
    const { ctx, calls } = testContext(inventory([], [], []))
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.NOT_READY)
    expect(r.summary).toMatch(/no CANARY secret in environment gate/)
    expect(calls.some((c) => c.key.includes('git/'))).toBe(false)
  })

  it('fails without the canary when repository or organisation secrets remain', async () => {
    const { ctx } = testContext(inventory([], ['ORG_TOKEN'], fail('HTTP 404: Not Found')))
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.evidence).toContain('environment gate not readable (HTTP 404: Not Found)')
  })

  it('reports an unreadable organisation list and errors on an unreadable repository list', async () => {
    const org = testContext([['actions/secrets --jq', json([])], ['organization-secrets', fail('HTTP 403')], ['environments/gate/secrets', json([])]])
    expect((await item.run(org.ctx)).evidence).toContain('organisation secrets visible to the repo: unknown (HTTP 403)')
    const repo = testContext([['actions/secrets --jq', fail('HTTP 403')]])
    expect((await item.run(repo.ctx)).status).toBe(STATUS.ERROR)
  })

  it('lists the gate and signing names in its plan', () => {
    const plan = item.plan(testContext([]).ctx).join('\n')
    for (const n of [...GATE_SECRETS, 'APPLE_ID']) expect(plan).toContain(n)
  })
})
