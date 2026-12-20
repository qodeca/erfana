// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CAP, evaluate, isAgentPr, withOwnCommits } from './wip-cap.mjs'

const SCRIPT = fileURLToPath(new URL('./wip-cap.mjs', import.meta.url))
const agent = (number, day, extra = {}) => ({
  number,
  createdAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00Z`,
  body: `text\n\nhttps://claude.ai/code/session_abc${number}`,
  labels: [],
  isDraft: false,
  ...extra,
})
const human = (number, day) => ({ number, createdAt: `2026-12-${day}T10:00:00Z`, body: 'by hand', labels: [] })

describe('WIP cap', () => {
  it('is 8 open agent PRs (decision 74, raising decisions 9 and 48 from 3)', () => {
    expect(CAP).toBe(8)
  })

  it('recognises agent PRs by session link, Claude-Session line or agent label', () => {
    expect(isAgentPr(agent(1, 1))).toBe(true)
    expect(isAgentPr({ body: 'x\nClaude-Session: https://example' })).toBe(true)
    expect(isAgentPr({ body: 'x', labels: [{ name: 'agent' }] })).toBe(true)
    expect(isAgentPr({ body: 'x', labels: [{ name: 'bug' }] })).toBe(false)
    expect(isAgentPr({ body: null })).toBe(false)
  })

  it('counts every non-bot PR from an agent account, with no session line or label (decision 67)', () => {
    const owner = { login: 'marcinobel', is_bot: false }
    expect(isAgentPr({ body: 'by hand', author: owner })).toBe(true)
    expect(isAgentPr({ body: 'x', author: { login: 'MarcinObel', is_bot: false } })).toBe(true)
    expect(isAgentPr({ body: 'x', user: { login: 'marcinobel', type: 'User' } })).toBe(true)
    // A bot or another person does not count through the author rule …
    expect(isAgentPr({ body: 'bump', author: { login: 'app/dependabot', is_bot: true } })).toBe(false)
    expect(isAgentPr({ body: 'bump', user: { login: 'dependabot[bot]', type: 'Bot' } })).toBe(false)
    expect(isAgentPr({ body: 'by hand', author: { login: 'someone-else', is_bot: false } })).toBe(false)
    expect(isAgentPr({ body: 'x', author: null })).toBe(false)
    // … but still does through a session line or the label.
    expect(isAgentPr({ body: 'x', author: { login: 'someone-else' }, labels: ['agent'] })).toBe(true)
    // The account list is a parameter, so the constant is the only place it is set.
    expect(isAgentPr({ body: 'x', author: owner }, [])).toBe(false)
    expect(isAgentPr({ body: 'x', author: { login: 'other' } }, ['other'])).toBe(true)
  })

  it('ranks owner PRs with the other agent PRs and skips dependabot and other people', () => {
    const owner = (number, day) => ({ ...human(number, day), author: { login: 'marcinobel', is_bot: false } })
    const bot = { ...human(5, 5), author: { login: 'app/dependabot', is_bot: true } }
    const other = { ...human(6, 6), author: { login: 'someone-else', is_bot: false } }
    const prs = [agent(1, 1), owner(2, 2), bot, other, owner(7, 7), owner(8, 8)]
    expect(evaluate(prs, 5)).toMatchObject({ agent: false, over: false })
    expect(evaluate(prs, 6)).toMatchObject({ agent: false, over: false })
    expect(evaluate(prs, 7, 3)).toEqual({ agent: true, rank: 3, open: [1, 2, 7, 8], over: false })
    expect(evaluate(prs, 8, 3)).toMatchObject({ rank: 4, over: true })
  })

  it('passes the oldest eight and fails the ninth, drafts and human PRs in the mix', () => {
    // Created out of order; one draft; a human PR in between that must not take a slot.
    const prs = [agent(19, 9), human(30, 5), ...[11, 12, 13, 14, 15, 16, 17, 18].map((n) => agent(n, n - 10, { isDraft: n === 12 }))]
    for (const n of [11, 12, 13, 14, 15, 16, 17]) expect(evaluate(prs, n).over).toBe(false)
    expect(evaluate(prs, 18)).toMatchObject({ agent: true, rank: 8, over: false })
    expect(evaluate(prs, 19)).toEqual({ agent: true, rank: 9, open: [11, 12, 13, 14, 15, 16, 17, 18, 19], over: true })
  })

  it('still honours a smaller cap passed in, drafts included', () => {
    const prs = [agent(14, 4), agent(11, 1), agent(12, 2, { isDraft: true }), agent(13, 3)]
    expect(evaluate(prs, 13, 3).over).toBe(false)
    expect(evaluate(prs, 14, 3)).toEqual({ agent: true, rank: 4, open: [11, 12, 13, 14], over: true })
  })

  it('ignores human PRs and does not count them', () => {
    const prs = [agent(1, 1), agent(2, 2), human(3, 3), agent(4, 4)]
    expect(evaluate(prs, 3)).toMatchObject({ agent: false, over: false })
    expect(evaluate(prs, 4)).toMatchObject({ rank: 3, over: false })
  })

  it('frees a slot when an older PR is gone', () => {
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => agent(n, n))
    expect(evaluate(nine, 9).over).toBe(true)
    expect(evaluate(nine.slice(1), 9)).toMatchObject({ rank: 8, over: false })
  })

  it('exits 1 for the ninth open agent PR and 0 for the eighth', () => {
    const prs = JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => agent(n, n)))
    const over = spawnSync(process.execPath, [SCRIPT, '9'], { input: prs, encoding: 'utf8' })
    expect(over.status).toBe(1)
    expect(over.stdout).toMatch(/WIP cap reached: 9 open agent PRs, cap 8/)
    const within = spawnSync(process.execPath, [SCRIPT, '8'], { input: prs, encoding: 'utf8' })
    expect(within.status).toBe(0)
    expect(within.stdout).toMatch(/#8 is number 8; the cap is 8 \(decisions 9, 48 and 74\)/)
    expect(within.stdout).not.toMatch(/WIP cap reached/)
  })

  it('counts a PR whose commits carry the line, as strings or gh commit objects', () => {
    expect(isAgentPr({ body: 'x', commits: ['fix: a\n\nClaude-Session: 0b1c'] })).toBe(true)
    expect(
      isAgentPr({ body: 'x', commits: [{ messageHeadline: 'fix: a', messageBody: 'Claude-Session: https://claude.ai/code/session_1' }] }),
    ).toBe(true)
    expect(isAgentPr({ body: 'x', commits: ['fix: mentions Claude-Session: mid-line only'] })).toBe(false)
    expect(isAgentPr({ body: 'x', commits: [] })).toBe(false)
  })

  it("attaches only this PR's commits and rejects a commits file that is not an array", () => {
    const prs = [human(1, 1), human(2, 2)]
    const out = withOwnCommits(prs, 2, ['Claude-Session: s'])
    expect(evaluate(out, 2)).toMatchObject({ agent: true, rank: 1, over: false })
    expect(evaluate(out, 1).agent).toBe(false)
    expect(() => withOwnCommits(prs, 2, { a: 1 })).toThrow(/JSON array/)
  })

  it('counts this PR through the commits file on the command line', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wip-cap-'))
    try {
      const file = path.join(dir, 'commits.json')
      writeFileSync(file, JSON.stringify(['feat: x\n\nClaude-Session: 1234']))
      const prs = JSON.stringify([...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => agent(n, n)), human(9, 9)])
      const withCommits = spawnSync(process.execPath, [SCRIPT, '9', file], { input: prs, encoding: 'utf8' })
      expect(withCommits.status).toBe(1)
      expect(withCommits.stdout).toMatch(/#9 is number 9/)
      const without = spawnSync(process.execPath, [SCRIPT, '9'], { input: prs, encoding: 'utf8' })
      expect(without.status).toBe(0)
      expect(without.stdout).toMatch(/not agent work/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
