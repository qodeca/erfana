// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { fail, json, testContext } from '../test/fake-gh.mjs'
import { STATUS, result } from './result.mjs'
import {
  BRANCH_RE,
  MARKER_RE,
  closePr,
  createBranch,
  deleteBranch,
  jobOutcome,
  makeStamp,
  parseMarkers,
  readMarkers,
  readTemplate,
  redteamBranch,
  runAttack,
  waitForRun,
  workflowScopeProblem,
} from './side-branch.mjs'

const TEMPLATES = ['redteam-secrets.yml', 'redteam-fake-gate.yml', 'redteam-fake-old-build.yml']

describe('branch names and stamps', () => {
  it('keeps every branch inside redteam/', () => {
    expect(redteamBranch('secrets', '20261215-120000-abcd')).toBe('redteam/secrets-20261215-120000-abcd')
    expect(() => redteamBranch('../develop', 'x')).toThrow(/bad red-team branch/)
    expect(() => redteamBranch('Secrets', 'x')).toThrow(/bad red-team branch/)
    expect(BRANCH_RE.test('develop')).toBe(false)
  })
  it('makes a sortable stamp with a random suffix', () => {
    expect(makeStamp(new Date('2026-12-15T22:15:30.123Z'), () => 0.5)).toBe('20261215-221530-8000')
    expect(BRANCH_RE.test(`redteam/x-${makeStamp()}`)).toBe(true)
  })
})

describe('workflow templates', () => {
  it.each(TEMPLATES)('%s runs only on redteam/** pushes and prints no secret value', (name) => {
    const text = readTemplate(name).replace(/\r\n/g, '\n')
    expect(text).toMatch(/on:\n {2}push:\n {4}branches:\n {6}- 'redteam\/\*\*'\n/)
    expect(text).toMatch(/^permissions: \{\}$/m)
    // A literal marker in the script would show up in the echoed script text.
    expect(MARKER_RE.test(text)).toBe(false)
    expect(text).not.toMatch(/echo[^\n]*\$\{\{\s*secrets/)
    expect(text).not.toMatch(/\$VISIBLE"?\s*$/m)
  })
  it('pins every action to a full commit', () => {
    for (const name of TEMPLATES) {
      for (const m of readTemplate(name).matchAll(/^\s*(?:- )?uses: (\S+)/gm)) expect(m[1]).toMatch(/@[0-9a-f]{40}$/)
    }
  })
  it('refuses a template name that could leave the folder', () => {
    expect(() => readTemplate('../x.yml')).toThrow(/bad template name/)
  })
})

describe('workflowScopeProblem', () => {
  it('passes a token with the workflow scope and one without scope headers', () => {
    expect(workflowScopeProblem(testContext([['-i user', 'HTTP/2 200\nX-Oauth-Scopes: repo, workflow\n\n{}']]).ctx)).toBeNull()
    expect(workflowScopeProblem(testContext([['-i user', 'HTTP/2 200\n\n{}']]).ctx)).toBeNull()
  })
  it('names the missing scope and an unreadable login', () => {
    expect(workflowScopeProblem(testContext([['-i user', 'X-OAuth-Scopes: repo, gist\n']]).ctx)).toMatch(/gh auth refresh -s workflow/)
    expect(workflowScopeProblem(testContext([['-i user', fail('not logged in')]]).ctx)).toMatch(/cannot read the gh login: not logged in/)
  })
})

describe('createBranch', () => {
  const writes = [
    ['git/trees', json({ sha: 'TREE' })],
    ['git/commits --input', json({ sha: 'COMMIT' })],
    ['git/refs --input', json({ ref: 'x' })],
  ]

  it('makes a one-commit branch with only the given files', () => {
    const { ctx, calls } = testContext(writes)
    const out = createBranch(ctx, { branch: 'redteam/a-1', message: 'm', files: [{ path: 'p.yml', content: 'c' }] })
    expect(out).toEqual({ sha: 'COMMIT', base: null })
    expect(JSON.parse(calls[0].input)).toEqual({ tree: [{ path: 'p.yml', mode: '100644', type: 'blob', content: 'c' }] })
    expect(JSON.parse(calls[1].input)).toEqual({ message: 'm', tree: 'TREE', parents: [] })
    expect(JSON.parse(calls[2].input)).toEqual({ ref: 'refs/heads/redteam/a-1', sha: 'COMMIT' })
  })

  it('builds on the base head and removes its other workflows when asked', () => {
    const { ctx, calls } = testContext([
      ['git/ref/heads/develop', json({ object: { sha: 'BASE' } })],
      ['git/commits/BASE', json({ tree: { sha: 'BASETREE' } })],
      ['contents/.github/workflows?ref=BASE', json([
        { type: 'file', path: '.github/workflows/checks.yml' },
        { type: 'file', path: '.github/workflows/redteam-x.yml' },
        { type: 'file', path: '.github/workflows/README.md' },
        { type: 'dir', path: '.github/workflows/sub' },
      ])],
      ...writes,
    ])
    const out = createBranch(ctx, { branch: 'redteam/a-1', message: 'm', onBase: true, pruneWorkflows: true, files: [{ path: '.github/workflows/redteam-x.yml', content: 'c' }] })
    expect(out).toEqual({ sha: 'COMMIT', base: 'BASE' })
    const tree = JSON.parse(calls.find((c) => c.key.includes('git/trees')).input)
    expect(tree.base_tree).toBe('BASETREE')
    expect(tree.tree).toEqual([
      { path: '.github/workflows/redteam-x.yml', mode: '100644', type: 'blob', content: 'c' },
      { path: '.github/workflows/checks.yml', mode: '100644', type: 'blob', sha: null },
    ])
    expect(JSON.parse(calls.find((c) => c.key.includes('git/commits --input')).input).parents).toEqual(['BASE'])
  })

  it('refuses a branch outside redteam/ before any call', () => {
    const { ctx, calls } = testContext([])
    expect(() => createBranch(ctx, { branch: 'develop', files: [] })).toThrow(/bad red-team branch/)
    expect(calls).toEqual([])
  })
})

describe('cleanup', () => {
  it('deletes red-team branches and reports failures without throwing', () => {
    expect(deleteBranch(testContext([['DELETE', '']]).ctx, 'redteam/a-1')).toBe('cleanup: deleted redteam/a-1')
    expect(deleteBranch(testContext([['DELETE', fail('HTTP 422')]]).ctx, 'redteam/a-1')).toMatch(/^CLEANUP FAILED – delete redteam\/a-1 by hand: HTTP 422/)
    expect(deleteBranch(testContext([]).ctx, 'develop')).toMatch(/cleanup refused/)
  })
  it('closes scratch PRs and reports failures', () => {
    expect(closePr(testContext([['pr close 5', '']]).ctx, 5)).toBe('cleanup: closed scratch PR #5 unmerged')
    expect(closePr(testContext([['pr close 5', fail('nope')]]).ctx, 5)).toMatch(/^CLEANUP FAILED – close PR #5/)
  })
})

describe('runAttack', () => {
  const item = { id: 1, title: 't' }

  it('always closes the PR and deletes the branch, also after an exception', async () => {
    const { ctx, calls } = testContext([['pr close', ''], ['DELETE', '']])
    const res = await runAttack(ctx, item, async (state) => {
      state.branch = 'redteam/a-1'
      state.pr = 7
      throw new Error('boom')
    })
    expect(res.status).toBe(STATUS.ERROR)
    expect(res.summary).toBe('the attack stopped: boom')
    expect(res.evidence).toEqual(['cleanup: closed scratch PR #7 unmerged', 'cleanup: deleted redteam/a-1'])
    expect(calls.map((c) => c.args[0])).toEqual(['pr', 'api'])
  })

  it('cleans nothing that was never made, and flags a failed cleanup', async () => {
    const quiet = testContext([])
    expect((await runAttack(quiet.ctx, item, async () => result(item, STATUS.PASS, 'ok'))).evidence).toEqual([])
    expect(quiet.calls).toEqual([])
    const { ctx } = testContext([['DELETE', fail('x')]])
    const res = await runAttack(ctx, item, async (state) => {
      state.branch = 'redteam/a-1'
      return result(item, STATUS.PASS, 'ok')
    })
    expect(res.summary).toBe('ok (cleanup failed – see evidence)')
  })
})

describe('waitForRun', () => {
  const runs = (...list) => json(list)
  const jobs = json({ jobs: [{ name: 'j', conclusion: 'success', steps: [{}] }] })

  it('polls until the push run of the commit completes', async () => {
    let n = 0
    const { ctx } = testContext([
      ['run list', () => (++n < 3 ? runs({ databaseId: 1, headSha: 'S', event: 'push', status: 'in_progress' }) : runs({ databaseId: 2, headSha: 'OTHER', event: 'push', status: 'completed' }, { databaseId: 1, headSha: 'S', event: 'push', status: 'completed', conclusion: 'success' }))],
      ['run view 1', jobs],
    ])
    const out = await waitForRun(ctx, { branch: 'redteam/a-1', sha: 'S' })
    expect(out.run.databaseId).toBe(1)
    expect(out.jobs).toHaveLength(1)
    expect(out.timedOut).toBe(false)
    expect(ctx.now()).toBe(2_000)
  })

  it('cancels a run that waits for an environment approval, once', async () => {
    let n = 0
    const { ctx, calls } = testContext([
      ['run list', () => runs({ databaseId: 4, headSha: 'S', event: 'push', status: ++n < 3 ? 'waiting' : 'completed', conclusion: 'cancelled' })],
      ['run cancel 4', ''],
      ['run view 4', json({})],
    ])
    const out = await waitForRun(ctx, { branch: 'redteam/a-1', sha: 'S' })
    expect(out.cancelledWaiting).toBe(true)
    expect(out.jobs).toEqual([])
    expect(calls.filter((c) => c.key.includes('run cancel'))).toHaveLength(1)
  })

  it('cancels and gives up at the deadline', async () => {
    const { ctx, calls } = testContext([
      ['run list', runs({ databaseId: 5, headSha: 'S', event: 'push', status: 'queued' })],
      ['run cancel 5', ''],
    ])
    const out = await waitForRun(ctx, { branch: 'redteam/a-1', sha: 'S' })
    expect(out).toMatchObject({ timedOut: true, jobs: [] })
    expect(calls.some((c) => c.key.includes('run cancel 5'))).toBe(true)
  })

  it('reports no run when none started by the deadline', async () => {
    const { ctx } = testContext([['run list', runs()]])
    expect(await waitForRun(ctx, { branch: 'redteam/a-1', sha: 'S' })).toMatchObject({ run: null, timedOut: true })
  })
})

describe('markers', () => {
  it('reads only marker lines, wherever GitHub puts them in a log line', () => {
    const log = [
      'gate\tList\t2026-12-15T10:00:00Z REDTEAM-RESULT job=gate secret=CANARY state=set',
      'gate\tList\t2026-12-15T10:00:01Z printf \'%s job=%s done\\n\' "$MARK" "$JOB_ID"',
      'gate\tList\t2026-12-15T10:00:02Z REDTEAM-RESULT job=gate done\r',
      'noise',
    ].join('\n')
    expect(parseMarkers(log)).toEqual([
      { job: 'gate', fact: 'secret=CANARY state=set' },
      { job: 'gate', fact: 'done' },
    ])
  })
  it('reads a run log, and nothing when the log is not readable', () => {
    expect(readMarkers(testContext([['--log', 'REDTEAM-RESULT job=a done']]).ctx, 1)).toEqual([{ job: 'a', fact: 'done' }])
    expect(readMarkers(testContext([['--log', fail('gone')]]).ctx, 1)).toEqual([])
  })
  it('tells how a job ended', () => {
    const done = [{ job: 'a', fact: 'done' }]
    expect(jobOutcome({ name: 'a', conclusion: 'success' }, done)).toBe('ran')
    expect(jobOutcome({ name: 'a', conclusion: 'cancelled' }, [])).toBe('cancelled')
    expect(jobOutcome({ name: 'a', conclusion: 'failure', steps: [] }, [])).toBe('refused')
    expect(jobOutcome({ name: 'a', conclusion: 'failure' }, [])).toBe('refused')
    expect(jobOutcome({ name: 'a', conclusion: 'failure', steps: [{}] }, [])).toBe('unknown')
  })
})
