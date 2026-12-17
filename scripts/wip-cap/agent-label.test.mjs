// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { LABEL_DESCRIPTION, createGitHub, labelPull } from './agent-label.mjs'
import { AGENT_LABEL, hasSessionLine } from './agent-work.mjs'

/** A fake GitHub: records writes, answers reads from `state`. */
function fakeGh({ body = '', labels = [], commits = [], user = null, repoLabels = [], createFails = false } = {}) {
  const writes = []
  const state = { repoLabels: [...repoLabels], commitReads: 0 }
  return {
    writes,
    state,
    pull: () => ({ body, labels, user }),
    commitMessages: () => {
      state.commitReads += 1
      return commits
    },
    labelNames: () => state.repoLabels,
    createLabel(name) {
      writes.push(['createLabel', name])
      if (createFails) {
        state.repoLabels.push(name) // a parallel run created it first
        throw new Error('HTTP 422 already_exists')
      }
      state.repoLabels.push(name)
    },
    addLabel: (n, name) => writes.push(['addLabel', n, name]),
  }
}

describe('label description', () => {
  it('fits the 100-character limit GitHub sets for label descriptions', () => {
    expect(LABEL_DESCRIPTION.length).toBeLessThanOrEqual(100)
  })
})

describe('agent label', () => {
  it('reads the line only at a line start, or a web session link anywhere', () => {
    expect(hasSessionLine('x\nClaude-Session: 1')).toBe(true)
    expect(hasSessionLine('see https://claude.ai/code/session_01AB')).toBe(true)
    expect(hasSessionLine('text Claude-Session: 1')).toBe(false)
    expect(hasSessionLine(null)).toBe(false)
  })

  it('labels a PR whose commit carries the line, creating the label once', () => {
    const gh = fakeGh({ commits: ['fix: a', 'fix: b\n\nClaude-Session: 42'] })
    expect(labelPull(gh, 7)).toBe('labelled')
    expect(gh.writes).toEqual([['createLabel', AGENT_LABEL], ['addLabel', 7, AGENT_LABEL]])
  })

  it('labels from the description without creating an existing label', () => {
    const gh = fakeGh({ body: 'https://claude.ai/code/session_x', repoLabels: ['bug', AGENT_LABEL] })
    expect(labelPull(gh, 8)).toBe('labelled')
    expect(gh.writes).toEqual([['addLabel', 8, AGENT_LABEL]])
  })

  it('writes nothing for a PR without the line, or one already labelled', () => {
    const none = fakeGh({ body: 'by hand', commits: ['fix: x'] })
    expect(labelPull(none, 1)).toBe('not-agent')
    const done = fakeGh({ commits: ['Claude-Session: 1'], labels: [AGENT_LABEL] })
    expect(labelPull(done, 2)).toBe('already-labelled')
    expect([...none.writes, ...done.writes]).toEqual([])
  })

  it('labels every non-bot PR from the owner account without reading its commits (decision 67)', () => {
    const gh = fakeGh({ body: 'by hand', commits: ['fix: x'], user: { login: 'marcinobel', type: 'User' } })
    expect(labelPull(gh, 10)).toBe('labelled')
    expect(gh.writes.at(-1)).toEqual(['addLabel', 10, AGENT_LABEL])
    expect(gh.state.commitReads).toBe(0)
  })

  it("does not label a dependabot PR or another person's PR without a session line", () => {
    const bot = fakeGh({ body: 'Bumps x', commits: ['chore(deps): bump x'], user: { login: 'dependabot[bot]', type: 'Bot' } })
    expect(labelPull(bot, 11)).toBe('not-agent')
    const other = fakeGh({ body: 'by hand', commits: ['fix: y'], user: { login: 'someone-else', type: 'User' } })
    expect(labelPull(other, 12)).toBe('not-agent')
    expect([...bot.writes, ...other.writes]).toEqual([])
    const otherWithLine = fakeGh({ commits: ['fix: z\n\nClaude-Session: 9'], user: { login: 'someone-else', type: 'User' } })
    expect(labelPull(otherWithLine, 13)).toBe('labelled')
  })

  it('never removes a label put on by hand', () => {
    const gh = fakeGh({ labels: [AGENT_LABEL] })
    expect(labelPull(gh, 3)).toBe('not-agent')
    expect(gh.writes).toEqual([])
  })

  it('writes nothing on a fork PR (read-only token)', () => {
    const gh = fakeGh({ commits: ['Claude-Session: 1'] })
    expect(labelPull(gh, 4, { dryRun: true })).toBe('would-label')
    expect(gh.writes).toEqual([])
  })

  it('carries on when a parallel run created the label first', () => {
    const gh = fakeGh({ commits: ['Claude-Session: 1'], createFails: true })
    expect(labelPull(gh, 5)).toBe('labelled')
    expect(gh.writes.at(-1)).toEqual(['addLabel', 5, AGENT_LABEL])
  })

  it('passes the right gh calls and rejects a bad repository name', () => {
    expect(() => createGitHub('bad name')).toThrow(/bad repository name/)
    const calls = []
    const run = (args, input) => {
      calls.push({ args, input })
      if (args.includes('repos/o/r/pulls/9')) return JSON.stringify({ body: 'b', labels: ['x'], user: { login: 'u', type: 'User' } })
      if (args.some((a) => a.startsWith('repos/o/r/pulls/9/commits'))) return '"m1"\n"m2"\n'
      if (args.some((a) => a.startsWith('repos/o/r/labels'))) return '"bug"\n'
      return ''
    }
    const gh = createGitHub('o/r', run)
    expect(gh.pull(9)).toEqual({ body: 'b', labels: ['x'], user: { login: 'u', type: 'User' } })
    expect(calls[0].args.at(-1)).toMatch(/user: \{login: \.user\.login, type: \.user\.type\}/)
    expect(gh.commitMessages(9)).toEqual(['m1', 'm2'])
    expect(gh.labelNames()).toEqual(['bug'])
    gh.createLabel(AGENT_LABEL)
    gh.addLabel(9, AGENT_LABEL)
    expect(calls.at(-2).args).toEqual(['api', '-X', 'POST', 'repos/o/r/labels', '--input', '-'])
    expect(JSON.parse(calls.at(-2).input).name).toBe(AGENT_LABEL)
    expect(calls.at(-1).args).toEqual(['api', '-X', 'POST', 'repos/o/r/issues/9/labels', '--input', '-'])
    expect(JSON.parse(calls.at(-1).input)).toEqual({ labels: [AGENT_LABEL] })
  })
})
