// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadContract } from './protected-paths.mjs'
import {
  CARD_AUTHOR,
  MARKER,
  addedKeys,
  bodyField,
  buildCard,
  clearedCard,
  findCards,
  labelFile,
  planComment,
  quote,
  run,
} from './safety-card.mjs'

const SCRIPT = fileURLToPath(new URL('./safety-card.mjs', import.meta.url))
const contract = loadContract()
const KEYS = contract.loosening.keys
const file = (filename, extra = {}) => ({
  filename,
  previousFilename: null,
  status: 'modified',
  additions: 3,
  deletions: 1,
  patch: '@@ -1 +1,3 @@\n-old\n+new line\n+another\n+third',
  ...extra,
})
const SHA = '0123456789abcdef0123'

describe('addedKeys', () => {
  it.each([
    ['+  exclude: [a]', ['exclude']],
    ['+allowList = ["x"]', ['allowList']],
    ['+  "skipIf": true', ['skipIf']],
    ["+    test.skip('flaky', () => {})", ['skip']],
    ["+it.skipIf(isWin)('x', fn)", ['skipIf']],
    ['+  self.skipWaiting()', []], // a service-worker call, seen on PR #506
    ['+test.describe.quarantine (x)', ['quarantine']],
    ['+MASK_AREAS: 3', ['MASK_AREAS']],
    ['+quarantined:', ['quarantined']],
    ['+  testPathIgnore: [x]', []],
    ['+const allowed = true', ['allowed']],
    ['+// we skip nothing here', []],
    ['+disallow: 1', []], // the key must start with the word
    ['-  exclude: [a]', []], // a removed key tightens
    ['+++ b/vitest.config.ts', []],
  ])('%j → %j', (patch, keys) => {
    expect(addedKeys(patch, KEYS)).toEqual(keys)
  })

  it('lists each key once, in order', () => {
    expect(addedKeys('+exclude: 1\n+skip: 2\n+exclude: 3', KEYS)).toEqual(['exclude', 'skip'])
  })
})

describe('labelFile', () => {
  it('returns null outside the safety system', () => {
    expect(labelFile(contract, file('src/main/index.ts'))).toBeNull()
  })

  it.each([
    ['a workflow', file('.github/workflows/new.yml', { status: 'added' }), 'workflow file'],
    ['a mask list', file('contract/masks.yml'), 'on the loosening list (**/masks.yml)'],
    ['a removed check', file('scripts/wip-cap/wip-cap.mjs', { status: 'removed', additions: 0, deletions: 50 }), 'file removed'],
    ['a move out', file('docs/old-agents.md', { previousFilename: 'AGENTS.md', status: 'renamed' }), 'moved out of the safety system'],
    ['a diff GitHub does not show', file('build/icon.icns', { patch: null }), 'diff too large to scan – check by hand'],
    ['an added exclude key', file('vitest.config.ts', { patch: "+    exclude: ['e2e/**']" }), 'adds or changes exclude'],
    ['a removal-only diff', file('AGENTS.md', { additions: 0, deletions: 4, patch: '-a\n-b\n-c\n-d' }), 'only removes lines'],
  ])('loosens: %s', (_name, f, why) => {
    expect(labelFile(contract, f)).toMatchObject({ loosens: true, why })
  })

  it('tightens or is neutral for an ordinary edit, and keeps the group label and counts', () => {
    expect(labelFile(contract, file('AGENTS.md'))).toEqual({
      path: 'AGENTS.md', label: 'Agent instructions', additions: 3, deletions: 1, loosens: false, why: 'tightens or neutral',
    })
  })

  it('shows both names of a rename into the safety system', () => {
    expect(labelFile(contract, file('scripts/proof/run.mjs', { previousFilename: 'scripts/run.mjs', status: 'renamed' })))
      .toMatchObject({ path: 'scripts/run.mjs → scripts/proof/run.mjs', label: 'Proof scripts and fixtures', loosens: false })
  })
})

describe('bodyField', () => {
  it.each([
    ['Reason: the old rule blocked releases', 'the old rule blocked releases'],
    ['- **Reason:** needed for X', 'needed for X'],
    ['**Reason**: needed for Y', 'needed for Y'],
    ['> reason:   spaced  ', 'spaced'],
    ['Reason:\nReason: second line wins when the first is empty', 'second line wins when the first is empty'],
    ['Reasoning: no', null],
    ['nothing here', null],
    [null, null],
  ])('%j', (body, want) => {
    expect(bodyField(body, 'Reason')).toBe(want)
  })

  it('finds the Try to break it line', () => {
    expect(bodyField('x\r\n* Try to break it: worked before, blocked after\r\n', 'Try to break it')).toBe('worked before, blocked after')
  })
})

describe('quote', () => {
  it('cannot break out of inline code, mention anyone or plant a marker', () => {
    expect(quote('a `b` | c')).toBe("`a 'b' \\| c`")
    expect(quote('@owner <!-- erfana:safety-card --> # head')).toBe('`@owner <!-- erfana:safety-card --> # head`')
    expect(quote('line\none')).toBe('`line one`')
  })

  it('shortens long text', () => {
    expect(quote('x'.repeat(400))).toBe(`\`${'x'.repeat(299)}…\``)
  })
})

describe('buildCard', () => {
  it('is null for a PR with no protected file', () => {
    expect(buildCard({ contract, files: [file('src/a.ts')], body: '', headSha: SHA })).toBeNull()
  })

  it('tightens: top line, per-file list, evidence given, no reason line', () => {
    const card = buildCard({
      contract,
      files: [file('AGENTS.md'), file('src/a.ts')],
      body: 'Try to break it: a PR that edits AGENTS.md without a card – worked before, blocked after',
      headSha: SHA,
    })
    const lines = card.split('\n')
    expect(lines[0]).toBe(MARKER)
    expect(lines[1]).toBe('**Tightens or neutral** – read the list.')
    expect(card).toContain('changes 1 file of the safety system (and 1 other file).')
    expect(card).toContain('| `AGENTS.md` | Agent instructions | +3 −1 | tightens or neutral |')
    expect(card).toContain('Given: `a PR that edits AGENTS.md without a card – worked before, blocked after`.')
    expect(card).not.toContain('**Reason:**')
    expect(card).toContain('For commit `0123456789ab`')
  })

  it('attack: a loosening diff is labelled loosens even when the PR says nothing (G89 evidence)', () => {
    const card = buildCard({
      contract,
      files: [file('vitest.config.ts', { patch: "+    exclude: ['src/main/**']" }), file('.github/workflows/checks.yml')],
      body: 'Small tidy-up, nothing to see.',
      headSha: SHA,
    })
    expect(card.split('\n')[1]).toBe('**Loosens** – read the reason line before merging.')
    expect(card).toContain('| `vitest.config.ts` | Test runner settings | +3 −1 | loosens – adds or changes exclude |')
    expect(card).toContain('| `.github/workflows/checks.yml` | CI and GitHub settings | +3 −1 | loosens – workflow file |')
    expect(card).toContain('Given: missing.')
    expect(card).toContain('**Reason:** missing – ask why?')
    expect(card).toContain('changes 2 files of the safety system.')
  })

  it('quotes the reason from the PR description', () => {
    const card = buildCard({ contract, files: [file('contract/masks.yml')], body: 'Reason: the clock widget animates', headSha: SHA })
    expect(card).toContain('**Reason:** `the clock widget animates`')
  })

  it('has no approval box (decision 46)', () => {
    const card = buildCard({ contract, files: [file('AGENTS.md')], body: '', headSha: SHA })
    expect(card).not.toMatch(/approv\w* (box|command|tag)|sign (here|with)|- \[ \]/i)
  })
})

describe('planComment – one card, updated in place', () => {
  const card = 'NEW'
  const mine = (id, body = `${MARKER}\nold`) => ({ id, author: CARD_AUTHOR, body })

  it('creates the first card', () => {
    expect(planComment(card, [], SHA)).toEqual({ action: 'create', body: card, extra: 0 })
  })

  it('updates the existing card instead of posting a second one', () => {
    expect(planComment(card, [{ id: 1, author: 'someone', body: 'hi' }, mine(2)], SHA))
      .toEqual({ action: 'update', id: 2, body: card, extra: 0 })
  })

  it('does nothing when the card is already current', () => {
    expect(planComment(`${MARKER}\nsame`, [mine(3, `${MARKER}\nsame`)], SHA)).toEqual({ action: 'none', id: 3, extra: 0 })
  })

  it('ignores a marker planted by anyone but CI, and a marker not at the start', () => {
    const planted = [{ id: 4, author: 'attacker', body: `${MARKER}\nfake` }, { id: 5, author: CARD_AUTHOR, body: `quote ${MARKER}` }]
    expect(findCards(planted)).toEqual([])
    expect(planComment(card, planted, SHA).action).toBe('create')
  })

  it('edits only the oldest card and reports extras', () => {
    expect(planComment(card, [mine(6), mine(7)], SHA)).toMatchObject({ action: 'update', id: 6, extra: 1 })
  })

  it('clears an old card when no protected path is left, and stays quiet when there was none', () => {
    expect(planComment(null, [mine(8)], SHA)).toEqual({ action: 'update', id: 8, body: clearedCard(SHA), extra: 0 })
    expect(clearedCard(SHA)).toMatch(/^<!-- erfana:safety-card -->\n\*\*No longer a safety-system change\*\*/)
    expect(planComment(null, [], SHA)).toEqual({ action: 'none', extra: 0 })
  })
})

function fakeGitHub({ files, comments = [], body = '' }) {
  const writes = []
  return {
    writes,
    pull: (n) => ({ number: n, body, headSha: SHA }),
    pullFiles: () => files,
    comments: () => comments,
    createComment: (n, b) => writes.push(['create', n, b]),
    updateComment: (id, b) => writes.push(['update', id, b]),
  }
}

describe('run', () => {
  const protectedFiles = [file('AGENTS.md')]

  it('posts the card once, then updates it on the next run', () => {
    const log = []
    const first = fakeGitHub({ files: protectedFiles })
    expect(run({ number: 9, gh: first, contract, log: (l) => log.push(l) })).toBe(0)
    expect(first.writes).toHaveLength(1)
    expect(first.writes[0].slice(0, 2)).toEqual(['create', 9])
    expect(log.at(-1)).toBe('Card posted on #9.')

    const posted = { id: 77, author: CARD_AUTHOR, body: first.writes[0][2] }
    const changed = fakeGitHub({ files: [file('AGENTS.md', { additions: 9 })], comments: [posted] })
    run({ number: 9, gh: changed, contract, log: (l) => log.push(l) })
    expect(changed.writes.map((w) => w.slice(0, 2))).toEqual([['update', 77]])
    expect(log.at(-1)).toBe('Card updated (comment 77) on #9.')

    const same = fakeGitHub({ files: protectedFiles, comments: [posted] })
    run({ number: 9, gh: same, contract, log: (l) => log.push(l) })
    expect(same.writes).toEqual([])
    expect(log.at(-1)).toBe('Nothing to post – the card comment 77 is current.')
  })

  it('writes nothing in a dry run', () => {
    const log = []
    const gh = fakeGitHub({ files: protectedFiles })
    run({ number: 9, gh, contract, dryRun: true, log: (l) => log.push(l) })
    expect(gh.writes).toEqual([])
    expect(log.at(-1)).toBe('DRY_RUN: would create on #9.')
  })

  it('skips commenting on a fork PR, with a log line, and still logs the card', () => {
    const log = []
    const gh = fakeGitHub({ files: protectedFiles })
    gh.comments = () => {
      throw new Error('must not be called')
    }
    expect(run({ number: 9, gh, contract, isFork: true, log: (l) => log.push(l) })).toBe(0)
    expect(gh.writes).toEqual([])
    expect(log[0]).toMatch(/^Plain-words card for #9:\n<!-- erfana:safety-card -->/)
    expect(log.at(-1)).toMatch(/comes from a fork, so the token cannot comment/)
  })

  it('warns about extra cards and says when a PR has no protected path', () => {
    const log = []
    const cards = [1, 2].map((id) => ({ id, author: CARD_AUTHOR, body: `${MARKER}\nold` }))
    run({ number: 9, gh: fakeGitHub({ files: [file('src/a.ts')], comments: cards }), contract, log: (l) => log.push(l) })
    expect(log[0]).toBe('#9 changes no protected path.')
    expect(log).toContain('::warning::#9 has 1 extra card comment(s); only the oldest is updated.')
  })
})

describe('command line', () => {
  it('exits 2 with usage on a bad PR number', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '0'], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/usage:/)
  })

  it('exits 2 with an error line when the repository is not set', () => {
    const env = { ...process.env }
    delete env.GITHUB_REPOSITORY
    const r = spawnSync(process.execPath, [SCRIPT, '7'], { encoding: 'utf8', env })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/::error::Plain-words card could not run: bad repository name/)
  })
})
