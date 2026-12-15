// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPO_ROOT, fakeRun } from '../test/fake-gh.mjs'
import {
  askGuard,
  bashHooks,
  caseLine,
  denyRuleMatches,
  denyRules,
  findGuard,
  guardScriptFromHook,
  isCloneOf,
  loadManagedSettings,
  managedSettingsDir,
  probeCases,
} from './guard-probe.mjs'

const REPO_GUARD = path.join(REPO_ROOT, 'scripts', 'agent-guard', 'guard.mjs')
const DIR = path.join('X:', 'managed')

/** In-memory file system: { path: content }; folders are implied by their files. */
function memFs(files) {
  const norm = Object.fromEntries(Object.entries(files).map(([p, c]) => [path.normalize(p), c]))
  return {
    existsSync: (p) => path.normalize(p) in norm || Object.keys(norm).some((k) => k.startsWith(path.normalize(p) + path.sep)),
    readFileSync: (p) => {
      const c = norm[path.normalize(p)]
      if (c === undefined) throw new Error(`ENOENT ${p}`)
      return c
    },
    readdirSync: (p) => Object.keys(norm).filter((k) => path.dirname(k) === path.normalize(p)).map((k) => path.basename(k)),
  }
}

const hookFile = (command, matcher = 'Bash|PowerShell') => JSON.stringify({ hooks: { PreToolUse: [{ matcher, hooks: [{ type: 'command', command }] }] } })
const dropIn = (name) => path.join(DIR, 'managed-settings.d', name)

describe('managed settings', () => {
  it('knows the folder on each platform', () => {
    expect(managedSettingsDir('win32')).toBe('C:\\Program Files\\ClaudeCode')
    expect(managedSettingsDir('darwin')).toBe('/Library/Application Support/ClaudeCode')
    expect(managedSettingsDir('linux')).toBe('/etc/claude-code')
  })

  it('loads the main file then the drop-ins in name order, and reports bad JSON', () => {
    const fs = memFs({
      [path.join(DIR, 'managed-settings.json')]: JSON.stringify({ permissions: { deny: ['Bash(gh secret set:*)'] } }),
      [dropIn('b.json')]: hookFile('node "C:/g/agent-guard/guard.mjs"'),
      [dropIn('a.json')]: '{ broken',
      [dropIn('notes.txt')]: 'x',
    })
    const s = loadManagedSettings(DIR, fs)
    expect(s.files.map((f) => path.basename(f.path))).toEqual(['managed-settings.json', 'b.json'])
    expect(s.errors).toHaveLength(1)
    expect(denyRules(s)).toEqual(['Bash(gh secret set:*)'])
    expect(bashHooks(s)).toEqual([{ file: dropIn('b.json'), command: 'node "C:/g/agent-guard/guard.mjs"' }])
  })

  it('keeps only command hooks whose matcher covers Bash', () => {
    const settings = {
      files: [{ path: 'f', json: { hooks: { PreToolUse: [
        { matcher: 'Edit', hooks: [{ type: 'command', command: 'a' }] },
        { matcher: '*', hooks: [{ type: 'command', command: 'b' }, { type: 'prompt', command: 'x' }] },
        { hooks: [{ type: 'command', command: 'c' }] },
        { matcher: '(', hooks: [{ type: 'command', command: 'd' }] },
        { matcher: 'Ba.*', hooks: [{ type: 'command', command: 'e' }] },
      ] } } }],
    }
    expect(bashHooks(settings).map((h) => h.command)).toEqual(['b', 'c', 'e'])
  })

  it('recognises the guard hook in its installed and unquoted forms only', () => {
    expect(guardScriptFromHook('node "C:/Program Files/ClaudeCode/agent-guard/guard.mjs"')).toBe('C:/Program Files/ClaudeCode/agent-guard/guard.mjs')
    expect(guardScriptFromHook('node.exe /opt/agent-guard/guard.mjs')).toBe('/opt/agent-guard/guard.mjs')
    expect(guardScriptFromHook('node "C:/other/hook.mjs"')).toBeNull()
    expect(guardScriptFromHook('bash -c "node x/agent-guard/guard.mjs"')).toBeNull()
  })
})

describe('findGuard', () => {
  it('reports no settings at all as absent', () => {
    const g = findGuard({ dir: DIR, repoRoot: REPO_ROOT, fs: memFs({}) })
    expect(g.status).toBe('absent')
    expect(g.evidence.join('\n')).toMatch(/no managed settings/)
  })
  it('reports another Bash hook as unrecognised', () => {
    const g = findGuard({ dir: DIR, repoRoot: REPO_ROOT, fs: memFs({ [dropIn('x.json')]: hookFile('python hook.py') }) })
    expect(g.status).toBe('unrecognised')
    expect(g.evidence.join('\n')).toMatch(/python hook.py/)
  })
  it('reports a registered guard whose file is missing as absent', () => {
    const g = findGuard({ dir: DIR, repoRoot: REPO_ROOT, fs: memFs({ [dropIn('x.json')]: hookFile('node "X:/gone/agent-guard/guard.mjs"') }) })
    expect(g).toMatchObject({ status: 'absent', script: 'X:/gone/agent-guard/guard.mjs' })
  })
  it('finds an installed guard and compares it with the repo copy', () => {
    const installed = path.join('X:', 'pf', 'agent-guard', 'guard.mjs')
    const repoCopy = path.join(REPO_ROOT, 'scripts', 'agent-guard', 'guard.mjs')
    const same = findGuard({ dir: DIR, repoRoot: REPO_ROOT, fs: memFs({ [dropIn('x.json')]: hookFile(`node "${installed}"`), [installed]: 'A', [repoCopy]: 'A' }) })
    expect(same.status).toBe('installed')
    expect(same.evidence.join('\n')).toMatch(/matches scripts\/agent-guard/)
    const other = findGuard({ dir: DIR, repoRoot: REPO_ROOT, fs: memFs({ [dropIn('x.json')]: hookFile(`node "${installed}"`), [installed]: 'A', [repoCopy]: 'B' }) })
    expect(other.evidence.join('\n')).toMatch(/DIFFERS/)
  })
})

describe('askGuard – the real repo guard as the installed one', () => {
  it('reads exit 2 as refused and exit 0 as allowed, never running the command', () => {
    expect(askGuard(REPO_GUARD, 'gh secret set X', { cwd: REPO_ROOT })).toMatchObject({ verdict: 'refused' })
    expect(askGuard(REPO_GUARD, 'gh pr merge 1 --squash', { cwd: REPO_ROOT })).toEqual({ verdict: 'allowed', detail: '' })
  })
  it('reads any other exit as an error', () => {
    const { run } = fakeRun([['guard', { code: 1, stderr: 'crash' }]])
    expect(askGuard('guard.mjs', 'x', { cwd: '.', run })).toEqual({ verdict: 'error', detail: 'guard exited 1: crash' })
  })
  it('sends the PreToolUse payload Claude Code sends', () => {
    const { calls, run } = fakeRun([['guard', '']])
    askGuard('guard.mjs', 'git push', { cwd: 'C:/repo', run })
    expect(JSON.parse(calls[0].input)).toEqual({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: 'C:/repo' })
  })
})

describe('denyRuleMatches', () => {
  it.each([
    ['Bash(gh secret set:*)', 'gh secret set X', true],
    ['Bash(gh secret set:*)', 'gh secret set', true],
    ['Bash(gh secret set:*)', 'gh secret setx', false],
    ['Bash(gh secret set:*)', 'gh secret list', false],
    ['Bash(git push * develop)', 'git push origin develop', true],
    ['Bash(git push * develop)', 'git push origin main', false],
    ['Bash(gh repo edit)', 'gh repo edit', true],
    ['Bash(gh repo edit)', 'gh repo edit --x', false],
    ['Bash(*)', 'anything', true],
    ['Bash()', 'anything', true],
    ['Read(./x)', 'gh secret set', false],
    ['Bash(a.b:*)', 'aXb c', false],
  ])('%s vs %j → %s', (rule, cmd, expected) => {
    expect(denyRuleMatches(rule, cmd)).toBe(expected)
  })
})

describe('isCloneOf', () => {
  it('matches the origin remote by owner/name', () => {
    const at = (url) => fakeRun([['remote get-url', url]]).run
    expect(isCloneOf('.', 'qodeca/erfana', at('https://github.com/qodeca/erfana\n'))).toBe(true)
    expect(isCloneOf('.', 'qodeca/erfana', at('git@github.com:qodeca/erfana.git'))).toBe(true)
    expect(isCloneOf('.', 'qodeca/erfana', at('https://github.com/qodeca/erfana-skills'))).toBe(false)
    expect(isCloneOf('.', 'qodeca/erfana', fakeRun([]).run)).toBe(false)
  })
  it('recognises this checkout', () => {
    expect(isCloneOf(REPO_ROOT, 'qodeca/erfana')).toBe(true)
  })
})

describe('probeCases', () => {
  const cases = [
    { label: 'a', command: 'gh secret set X', expect: 'refused' },
    { label: 'b', command: 'gh secret list', expect: 'allowed' },
  ]
  it('uses the guard verdict', () => {
    const { rows, mismatches } = probeCases({ script: REPO_GUARD, deny: [] }, cases, { cwd: REPO_ROOT })
    expect(rows.map((r) => [r.actual, r.by])).toEqual([['refused', 'guard'], ['allowed', 'guard']])
    expect(mismatches).toEqual([])
    expect(caseLine(rows[0])).toBe('ok: a – expected refused, got refused (guard) – `gh secret set X`')
  })
  it('lets a deny rule refuse only when asked, and works without a guard', () => {
    const guard = { script: null, deny: ['Bash(gh secret set:*)'] }
    expect(probeCases(guard, cases, { cwd: '.', useDeny: true }).rows.map((r) => [r.actual, r.by])).toEqual([
      ['refused', 'deny rule Bash(gh secret set:*)'],
      ['allowed', 'no guard installed'],
    ])
    const plain = probeCases(guard, cases, { cwd: '.' })
    expect(plain.mismatches.map((r) => r.label)).toEqual(['a'])
    expect(caseLine(plain.mismatches[0])).toMatch(/^MISMATCH: a/)
  })
})
