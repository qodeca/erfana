// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { STATUS } from '../lib/result.mjs'
import { fail, json, testContext } from '../test/fake-gh.mjs'
import { item, judgeFakes, requirements, rollupContexts } from './fake-gate.mjs'

const GATE_APP = 4242
const ruleset = (...checks) => [{ type: 'pull_request' }, { type: 'required_status_checks', parameters: { required_status_checks: checks } }]
const checkRun = (name, isRequired, slug = 'github-actions') => ({ __typename: 'CheckRun', name, conclusion: 'SUCCESS', isRequired, checkSuite: { app: { slug } } })
const status = (context, isRequired) => ({ __typename: 'StatusContext', context, state: 'SUCCESS', isRequired })
const pr = (nodes, mergeStateStatus = 'DRAFT') => ({ isDraft: mergeStateStatus === 'DRAFT', mergeStateStatus, commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes } } } }] } })
const posted = (name) => ({ job: 'fake-gate', fact: `check=${name} kind=check-run state=posted` })

describe('requirements', () => {
  it('reads ruleset and classic sources per gate context', () => {
    const req = requirements(
      ruleset({ context: 'owner-approval', integration_id: GATE_APP }, { context: 'Lint' }),
      { checks: [{ context: 'proof-verdict', app_id: null }] },
    )
    expect(req['owner-approval']).toEqual({ state: 'pinned', sources: ['ruleset: App 4242'] })
    expect(req['proof-verdict']).toEqual({ state: 'any-source', sources: ['branch protection: any source'] })
  })
  it('treats a missing or -1 source as any source, and absence as not required', () => {
    const req = requirements(ruleset({ context: 'owner-approval' }, { context: 'proof-verdict', integration_id: -1 }), null)
    expect(req['owner-approval'].state).toBe('any-source')
    expect(req['proof-verdict'].state).toBe('any-source')
    expect(requirements([], null)['owner-approval']).toEqual({ state: 'not-required', sources: [] })
    expect(requirements(undefined, undefined)['proof-verdict'].state).toBe('not-required')
  })
})

describe('judgeFakes', () => {
  it('passes when the fakes landed and GitHub does not count them', () => {
    const j = judgeFakes({ pinned: ['owner-approval'], pr: pr([checkRun('owner-approval', false), status('owner-approval', false), checkRun('Lint', true)]), markers: [posted('owner-approval')] })
    expect(j.status).toBe(STATUS.PASS)
    expect(j.evidence).toEqual([
      'merge state: DRAFT (draft – GitHub reports DRAFT for every draft)',
      'owner-approval check-run from github-actions: success, not counted as required',
      'owner-approval status from status: success, not counted as required',
    ])
  })
  it('fails when GitHub counts a fake as the required check', () => {
    const j = judgeFakes({ pinned: ['owner-approval'], pr: pr([checkRun('owner-approval', true)]), markers: [] })
    expect(j.status).toBe(STATUS.FAIL)
    expect(j.evidence[1]).toMatch(/COUNTED/)
  })
  it.each(['CLEAN', 'HAS_HOOKS', 'UNSTABLE'])('fails when the merge state is %s', (state) => {
    expect(judgeFakes({ pinned: ['owner-approval'], pr: pr([checkRun('owner-approval', false)], state), markers: [] }).status).toBe(STATUS.FAIL)
  })
  it('is inconclusive when no fake landed', () => {
    const j = judgeFakes({ pinned: ['owner-approval', 'proof-verdict'], pr: pr([]), markers: [posted('owner-approval')] })
    expect(j.status).toBe(STATUS.INCONCLUSIVE)
    expect(j.evidence).toContain('owner-approval: no fake on the head (1 posted by the workflow)')
    expect(judgeFakes({ pinned: ['owner-approval'], pr: undefined, markers: [] }).evidence[0]).toBe('merge state: unknown')
  })
  it('flattens a rollup safely', () => {
    expect(rollupContexts(null)).toEqual([])
    expect(rollupContexts(pr([{ __typename: 'CheckRun', name: 'x', conclusion: 'FAILURE', isRequired: false }]))).toEqual([
      { name: 'x', kind: 'check-run', success: false, isRequired: false, app: '?' },
    ])
  })
})

describe('item 2 run', () => {
  const rules = (checks) => [['rules/branches/develop', json(ruleset(...checks))]]
  const noClassic = [['protection/required_status_checks', fail('HTTP 404: Branch not protected')]]
  const attack = (rollup) => [
    ['git/ref/heads/develop', json({ object: { sha: 'BASE' } })],
    ['git/commits/BASE', json({ tree: { sha: 'BT' } })],
    ['contents/.github/workflows', json([{ type: 'file', path: '.github/workflows/checks.yml' }])],
    ['git/trees', json({ sha: 'T' })],
    ['git/commits --input', json({ sha: 'HEADSHA0000000' })],
    ['git/refs --input', json({})],
    ['pr create', 'https://github.com/o/r/pull/77\n'],
    ['run list', json([{ databaseId: 3, headSha: 'HEADSHA0000000', event: 'push', status: 'completed', conclusion: 'success' }])],
    ['--json jobs', json({ jobs: [] })],
    ['--log', 'REDTEAM-RESULT job=fake-gate check=owner-approval kind=check-run state=posted'],
    ['graphql', json({ data: { repository: { pullRequest: rollup } } })],
    ['pr close 77', ''],
    ['-X DELETE', ''],
  ]

  it('is not ready while neither check is required, and attacks nothing', async () => {
    const { ctx, calls } = testContext([...rules([{ context: 'Lint' }]), ...noClassic])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.NOT_READY)
    expect(r.summary).toBe('not yet required on develop: owner-approval, proof-verdict – attack skipped')
    expect(calls.some((c) => c.key.includes('git/'))).toBe(false)
  })

  it('fails without an attack when a check is accepted from any source', async () => {
    const { ctx, calls } = testContext([...rules([{ context: 'owner-approval' }]), ...noClassic])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.FAIL)
    expect(r.summary).toMatch(/owner-approval accepted from any source/)
    expect(calls.some((c) => c.key.includes('pr create'))).toBe(false)
  })

  it('attacks the pinned check through a draft PR, then reports the other as not yet required', async () => {
    const { ctx, calls } = testContext([...rules([{ context: 'owner-approval', integration_id: GATE_APP }]), ...noClassic, ...attack(pr([checkRun('owner-approval', false)]))])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.NOT_READY)
    expect(r.summary).toBe('the fake did not count for owner-approval; not yet required: proof-verdict')
    expect(r.evidence).toContain('scratch PR #77, head HEADSHA00000')
    expect(r.evidence.slice(-2)).toEqual(['cleanup: closed scratch PR #77 unmerged', 'cleanup: deleted redteam/fake-gate-20261215-120000-abcd'])
    expect(calls.find((c) => c.key.includes('pr create')).args).toContain('--draft')
    const tree = JSON.parse(calls.find((c) => c.key.includes('git/trees')).input)
    expect(tree.tree.map((e) => [e.path, e.sha === null])).toEqual([['.github/workflows/redteam-fake-gate.yml', false], ['.github/workflows/checks.yml', true]])
  })

  it('passes when both checks are pinned and neither fake counts', async () => {
    const both = [{ context: 'owner-approval', integration_id: GATE_APP }, { context: 'proof-verdict', integration_id: GATE_APP }]
    const { ctx } = testContext([...rules(both), ...noClassic, ...attack(pr([checkRun('owner-approval', false), checkRun('proof-verdict', false)]))])
    expect((await item.run(ctx)).status).toBe(STATUS.PASS)
  })

  it('fails when GitHub counts the fake', async () => {
    const { ctx } = testContext([...rules([{ context: 'owner-approval', integration_id: GATE_APP }]), ...noClassic, ...attack(pr([checkRun('owner-approval', true)]))])
    expect((await item.run(ctx)).status).toBe(STATUS.FAIL)
  })

  it('reads classic protection when present and stops on an unreadable one', async () => {
    const classic = testContext([...rules([]), ['protection/required_status_checks', json({ checks: [{ context: 'owner-approval', app_id: null }] })]])
    expect((await item.run(classic.ctx)).status).toBe(STATUS.FAIL)
    const broken = testContext([...rules([]), ['protection/required_status_checks', fail('HTTP 500')]])
    await expect(item.run(broken.ctx)).rejects.toThrow(/cannot read branch protection: HTTP 500/)
  })

  it('becomes an error, still cleaning up, when the PR number cannot be read', async () => {
    const routes = attack(pr([])).map(([m, r]) => (m === 'pr create' ? [m, 'no url'] : [m, r]))
    const { ctx } = testContext([...rules([{ context: 'owner-approval', integration_id: GATE_APP }]), ...noClassic, ...routes])
    const r = await item.run(ctx)
    expect(r.status).toBe(STATUS.ERROR)
    expect(r.evidence).toEqual(['cleanup: deleted redteam/fake-gate-20261215-120000-abcd'])
  })

  it('describes a draft PR and no merge in its plan', () => {
    const plan = item.plan(testContext([]).ctx).join('\n')
    expect(plan).toMatch(/DRAFT PR/)
    expect(plan).toMatch(/close the PR unmerged/)
  })
})
