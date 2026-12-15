// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXAMPLE_CONFIG, LEVEL_CAPS, fillArgs, loadConfig, normaliseConfig, validateConfig } from './config.mjs'

const example = () => JSON.parse(fs.readFileSync(EXAMPLE_CONFIG, 'utf8'))

describe('supervisor config', () => {
  it('the tracked example is valid and holds no secret-looking value', () => {
    expect(validateConfig(example())).toEqual([])
    expect(fs.readFileSync(EXAMPLE_CONFIG, 'utf8')).not.toMatch(/token|secret|password|ghp_|github_pat_/i)
  })

  it('caps builders per autonomy level as plan section 13 says', () => {
    expect(LEVEL_CAPS).toEqual({ 0: 3, 1: 3, 2: 5, 3: 8 })
  })

  it('resolves relative paths against the root and fills defaults', () => {
    const c = normaliseConfig(example(), path.resolve('/repo'))
    expect(c.stateDir).toBe(path.resolve('/repo', '.local/agents'))
    expect(c.sessions[1].cwd).toBe(path.resolve('/repo', '.local/worktrees/builder-1'))
    const { restart, ...rest } = example()
    expect(normaliseConfig(rest).restart.maxCrashes).toBe(5)
    expect(restart).toBeDefined()
  })

  it('rejects a slot id that could leave the state folder, and duplicate ids', () => {
    const bad = example()
    bad.sessions[1].id = '../evil'
    expect(validateConfig(bad).join('\n')).toMatch(/sessions\[1\]\.id must match/)
    const dup = example()
    dup.sessions[1].id = 'lead'
    expect(validateConfig(dup).join('\n')).toMatch(/"lead" is used twice/)
  })

  it('allows only one lead, a known level and known placeholders', () => {
    const c = example()
    c.sessions[1].role = 'lead'
    c.level = 7
    c.session.freshArgs = ['-p', '{secretToken}']
    const errors = validateConfig(c).join('\n')
    expect(errors).toMatch(/only one session may have the role "lead"/)
    expect(errors).toMatch(/level must be one of/)
    expect(errors).toMatch(/unknown placeholder \{secretToken\}/)
  })

  it('refuses a lease that could lapse between two renewals', () => {
    expect(validateConfig({ ...example(), tickSeconds: 300, leaseMinutes: 10 }).join('\n')).toMatch(/at least three ticks/)
  })

  it('lists every problem at once when loading', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-cfg-'))
    try {
      const file = path.join(dir, 'c.json')
      fs.writeFileSync(file, JSON.stringify({ sessions: [] }))
      expect(() => loadConfig(file)).toThrow(/session\.command[\s\S]*sessions must list/)
      fs.writeFileSync(file, '{')
      expect(() => loadConfig(file)).toThrow(/not valid JSON/)
      expect(() => loadConfig(path.join(dir, 'none.json'))).toThrow(/Copy .*supervisor\.example\.json/)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('fills placeholders and leaves other text alone', () => {
    expect(fillArgs(['-p', '{prompt}', '--x={sessionId}', 'plain'], { prompt: 'hi there', sessionId: 'u1' })).toEqual(['-p', 'hi there', '--x=u1', 'plain'])
  })
})
