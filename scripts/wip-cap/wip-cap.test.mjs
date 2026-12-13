// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CAP, evaluate, isAgentPr } from './wip-cap.mjs'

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
  it('is 3 at autonomy level 0 (decision 9)', () => {
    expect(CAP).toBe(3)
  })

  it('recognises agent PRs by session link, Claude-Session line or agent label', () => {
    expect(isAgentPr(agent(1, 1))).toBe(true)
    expect(isAgentPr({ body: 'x\nClaude-Session: https://example' })).toBe(true)
    expect(isAgentPr({ body: 'x', labels: [{ name: 'agent' }] })).toBe(true)
    expect(isAgentPr({ body: 'x', labels: [{ name: 'bug' }] })).toBe(false)
    expect(isAgentPr({ body: null })).toBe(false)
  })

  it('passes the oldest three and fails the fourth, drafts included', () => {
    const prs = [agent(14, 4), agent(11, 1), agent(12, 2, { isDraft: true }), agent(13, 3), human(20, 10)]
    expect(evaluate(prs, 11).over).toBe(false)
    expect(evaluate(prs, 12).over).toBe(false)
    expect(evaluate(prs, 13).over).toBe(false)
    expect(evaluate(prs, 14)).toEqual({ agent: true, rank: 4, open: [11, 12, 13, 14], over: true })
  })

  it('ignores human PRs and does not count them', () => {
    const prs = [agent(1, 1), agent(2, 2), human(3, 3), agent(4, 4)]
    expect(evaluate(prs, 3)).toMatchObject({ agent: false, over: false })
    expect(evaluate(prs, 4)).toMatchObject({ rank: 3, over: false })
  })

  it('frees a slot when an older PR is gone', () => {
    const prs = [agent(2, 2), agent(3, 3), agent(4, 4)]
    expect(evaluate(prs, 4).over).toBe(false)
  })

  it('exits 1 over the cap and 0 within it', () => {
    const prs = JSON.stringify([agent(1, 1), agent(2, 2), agent(3, 3), agent(4, 4)])
    const over = spawnSync(process.execPath, [SCRIPT, '4'], { input: prs, encoding: 'utf8' })
    expect(over.status).toBe(1)
    expect(over.stdout).toMatch(/WIP cap reached/)
    const within = spawnSync(process.execPath, [SCRIPT, '3'], { input: prs, encoding: 'utf8' })
    expect(within.status).toBe(0)
  })
})
