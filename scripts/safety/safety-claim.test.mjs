// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadContract } from './protected-paths.mjs'
import {
  CLAIM_BRANCHES,
  MAX_PR_FILES,
  collectPrs,
  evaluateClaim,
  run,
  touchedPaths,
  touchesProtected,
} from './safety-claim.mjs'

const SCRIPT = fileURLToPath(new URL('./safety-claim.mjs', import.meta.url))
const contract = loadContract()
const pr = (number, day, extra = {}) => ({
  number,
  createdAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
  isDraft: false,
  baseRefName: 'develop',
  protected: true,
  ...extra,
})

describe('evaluateClaim', () => {
  it('covers develop and graph together (Claims item 7)', () => {
    expect(CLAIM_BRANCHES).toEqual(['develop', 'graph'])
  })

  it('passes the oldest protected PR and fails the next, naming the holder', () => {
    const prs = [pr(12, 2), pr(11, 1), pr(13, 3)]
    expect(evaluateClaim(prs, 11)).toMatchObject({ verdict: 'pass', holder: 11, queue: [11, 12, 13] })
    const second = evaluateClaim(prs, 12)
    expect(second.verdict).toBe('fail')
    expect(second.reason).toMatch(/^#11 holds the safety-system claim/)
    expect(second.reason).toMatch(/#12 waits until #11 merges or closes/)
    expect(evaluateClaim(prs, 13).verdict).toBe('fail')
  })

  it('breaks a creation-time tie by the lower number', () => {
    const prs = [pr(21, 5), pr(20, 5)]
    expect(evaluateClaim(prs, 20).verdict).toBe('pass')
    expect(evaluateClaim(prs, 21)).toMatchObject({ verdict: 'fail', holder: 20 })
  })

  it('shares one claim between develop and graph', () => {
    const prs = [pr(30, 1, { baseRefName: 'graph' }), pr(31, 2)]
    expect(evaluateClaim(prs, 30).verdict).toBe('pass')
    expect(evaluateClaim(prs, 31)).toMatchObject({ verdict: 'fail', holder: 30 })
  })

  it('ignores PRs against other branches and skips judging them', () => {
    const prs = [pr(40, 1, { baseRefName: 'main' }), pr(41, 2)]
    expect(evaluateClaim(prs, 41)).toMatchObject({ verdict: 'pass', queue: [41] })
    expect(evaluateClaim(prs, 40)).toMatchObject({ verdict: 'skip' })
    expect(evaluateClaim(prs, 40).reason).toMatch(/targets main/)
  })

  it('always passes a PR that touches no protected path, and does not count it', () => {
    const prs = [pr(50, 1, { protected: false }), pr(51, 2), pr(52, 3, { protected: false })]
    expect(evaluateClaim(prs, 50)).toMatchObject({ verdict: 'pass', holder: 51, queue: [51] })
    expect(evaluateClaim(prs, 52).verdict).toBe('pass')
    expect(evaluateClaim(prs, 51).verdict).toBe('pass')
  })

  it('a Dependabot PR never holds the claim and passes; the oldest agent PR holds it (decision 63)', () => {
    const prs = [pr(70, 1, { author: 'dependabot[bot]' }), pr(71, 2), pr(72, 3)]
    const r = evaluateClaim(prs, 71)
    expect(r.verdict).toBe('pass')
    expect(r.holder).toBe(71)
    expect(r.queue).toEqual([71, 72])
    expect(evaluateClaim(prs, 70).verdict).toBe('pass')
    expect(evaluateClaim(prs, 72).verdict).toBe('fail')
  })

  it('does not let a draft hold the claim, and passes the draft with a notice', () => {
    const prs = [pr(60, 1, { isDraft: true }), pr(61, 2), pr(62, 3)]
    expect(evaluateClaim(prs, 61)).toMatchObject({ verdict: 'pass', holder: 61, queue: [61, 62] })
    expect(evaluateClaim(prs, 62)).toMatchObject({ verdict: 'fail', holder: 61 })
    const draft = evaluateClaim(prs, 60)
    expect(draft.verdict).toBe('pass')
    expect(draft.reason).toMatch(/drafts do not hold the claim/)
  })

  it('ranks a draft by creation time once it is marked ready', () => {
    const ready = [pr(60, 1), pr(61, 2)]
    expect(evaluateClaim(ready, 60).verdict).toBe('pass')
    expect(evaluateClaim(ready, 61)).toMatchObject({ verdict: 'fail', holder: 60 })
  })

  it('frees the claim when the holder is gone', () => {
    expect(evaluateClaim([pr(71, 2), pr(72, 3)], 71).verdict).toBe('pass')
  })

  it('skips a PR that is not open', () => {
    expect(evaluateClaim([pr(80, 1)], 99)).toMatchObject({ verdict: 'skip', holder: 80 })
  })
})

describe('touchesProtected', () => {
  const f = (filename, previousFilename = null) => ({ filename, previousFilename })

  it('looks at both names of a renamed file', () => {
    expect(touchedPaths([f('a.md', 'AGENTS.md'), f('b.md')])).toEqual(['a.md', 'AGENTS.md', 'b.md'])
    expect(touchesProtected(contract, [f('docs/agents.md', 'AGENTS.md')])).toBe(true)
  })

  it('is false for ordinary files and true for a protected one', () => {
    expect(touchesProtected(contract, [f('src/main/index.ts'), f('docs/ci.md')])).toBe(false)
    expect(touchesProtected(contract, [f('src/main/index.ts'), f('.github/workflows/x.yml')])).toBe(true)
    expect(touchesProtected(contract, [])).toBe(false)
  })

  it('counts a PR at GitHub’s file-list limit as protected, since a protected file may be cut off', () => {
    const many = Array.from({ length: MAX_PR_FILES }, (_, i) => f(`src/f${i}.ts`))
    expect(touchesProtected(contract, many)).toBe(true)
    expect(touchesProtected(contract, many.slice(1))).toBe(false)
  })
})

function fakeGitHub(pulls, filesByPr) {
  const fetched = []
  return {
    fetched,
    openPulls: () => pulls,
    pullFiles: (n) => {
      fetched.push(n)
      return filesByPr[n] ?? []
    },
  }
}

describe('collectPrs and run', () => {
  const pulls = [
    { number: 1, createdAt: '2026-12-01T00:00:00Z', isDraft: false, baseRefName: 'develop' },
    { number: 2, createdAt: '2026-12-02T00:00:00Z', isDraft: true, baseRefName: 'develop' },
    { number: 3, createdAt: '2026-12-03T00:00:00Z', isDraft: false, baseRefName: 'main' },
    { number: 4, createdAt: '2026-12-04T00:00:00Z', isDraft: false, baseRefName: 'graph' },
    { number: 5, createdAt: '2026-12-05T00:00:00Z', isDraft: false, baseRefName: 'develop' },
  ]
  const files = {
    1: [{ filename: 'contract/protected-paths.yml' }],
    2: [{ filename: '.github/workflows/x.yml' }],
    4: [{ filename: 'AGENTS.md' }],
    5: [{ filename: 'src/a.ts' }],
  }

  it('fetches files only for ready develop/graph PRs and the PR being judged', () => {
    const gh = fakeGitHub(pulls, files)
    const prs = collectPrs(gh, contract, 2)
    expect(gh.fetched).toEqual([1, 2, 4, 5])
    expect(prs.map((p) => [p.number, p.protected])).toEqual([[1, true], [2, true], [3, false], [4, true], [5, false]])
  })

  it('attack: a second safety-system PR is blocked by the claim (G89 evidence)', () => {
    const log = []
    const code = run({ number: 4, gh: fakeGitHub(pulls, files), contract, log: (l) => log.push(l) })
    expect(code).toBe(1)
    expect(log[0]).toBe('Open ready PRs on develop/graph that change the safety system, oldest first: #1, #4')
    expect(log[1]).toMatch(/^::error::#1 holds the safety-system claim/)
  })

  it('lets the same PR through once the holder has merged or closed', () => {
    const log = []
    const code = run({ number: 4, gh: fakeGitHub(pulls.slice(1), files), contract, log: (l) => log.push(l) })
    expect(code).toBe(0)
    expect(log[1]).toBe('#4 holds the safety-system claim.')
  })

  it('passes the holder and an unprotected PR', () => {
    const quiet = () => {}
    expect(run({ number: 1, gh: fakeGitHub(pulls, files), contract, log: quiet })).toBe(0)
    expect(run({ number: 5, gh: fakeGitHub(pulls, files), contract, log: quiet })).toBe(0)
  })

  it('says "none" when nothing wants the claim', () => {
    const log = []
    run({ number: 5, gh: fakeGitHub([pulls[4]], files), contract, log: (l) => log.push(l) })
    expect(log[0]).toMatch(/oldest first: none$/)
  })
})

describe('command line', () => {
  it('exits 2 with usage on a bad PR number', () => {
    const r = spawnSync(process.execPath, [SCRIPT, 'abc'], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/usage:/)
  })

  it('exits 2 with an error line when the repository is not set', () => {
    const env = { ...process.env }
    delete env.GITHUB_REPOSITORY
    const r = spawnSync(process.execPath, [SCRIPT, '7'], { encoding: 'utf8', env })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/::error::Safety-system claim could not run: bad repository name/)
  })
})
