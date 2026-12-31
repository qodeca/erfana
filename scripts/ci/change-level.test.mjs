// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { levelOf, levelOfBranch, matches, readRules } from './change-level.mjs'

const PROJECT = path.resolve(import.meta.dirname, '..', '..')

describe('the level of a list of files', () => {
  it.each([
    ['docs', ['docs/ci.md', 'README.md', 'specs/registry.json']],
    ['normal', ['docs/ci.md', 'src/renderer/src/components/Toast/Toast.tsx']],
    ['normal', ['AGENTS.md']],
    ['normal', ['docs/claude-code/agent-guard.md']],
    ['normal', ['src/main/services/prompts/templates/a.md']],
    ['normal', ['some/new/folder/file.txt']],
    ['normal', ['src/main/services/TerminalService.test.ts']],
    ['risky', ['src/main/services/TerminalService.ts']],
    ['risky', ['src/main/utils/atomicWrite.ts']],
    ['risky', ['src/preload/index.ts']],
    ['risky', ['src/main/services/browser/pick/pickHighlight.ts', 'docs/ci.md']],
    ['risky', ['src/main/services/ApiKeyService.ts']],
    ['risky', ['electron-builder.yml']],
    ['risky', ['.github/workflows/checks.yml']],
    ['risky', ['src/main/ipc/file-handlers.ts']],
    ['risky', ['src/main/ipc/file-watcher-handlers.ts']],
    ['risky', ['src/main/ipc/new-domain-handlers.ts']],
    ['risky', ['src/main/ipc/new-domain/handlers.ts']],
    ['normal', ['src/shared/freshness/__test__/fakeClock.ts']],
    ['risky', ['.claude/agents/reviewer.md']],
    ['risky', ['package-lock.json']],
    ['risky', ['.claude/settings.json']],
    ['risky', ['docs/release-pubkey.txt', 'docs/security.md']],
    ['risky', ['src/preload/.hidden.ts']],
    ['normal', ['docs/claude-code/.hidden.md']]
  ])('is %s for %j', (level, files) => expect(levelOf(files).level).toBe(level))

  it('is risky when the change is unknown or empty', () => {
    expect(levelOf(null).level).toBe('risky')
    expect(levelOf([]).level).toBe('risky')
  })

  it('has no pattern that matches no file of the project, so a renamed folder cannot drop out unseen', () => {
    const files = execFileSync('git', ['-C', PROJECT, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')
    // Each name between the brackets counts on its own.
    const expand = (glob) => {
      const [all, names] = /\{([^{}]*)\}/.exec(glob) ?? []
      return all === undefined ? [glob] : names.split(',').flatMap((name) => expand(glob.replace(all, () => name)))
    }
    const globs = Object.values(readRules().risky).flatMap(({ paths }) => paths.flatMap(expand))
    expect(globs.filter((glob) => !files.some((file) => matches(file, [glob])))).toEqual([])
  })

  it('refuses a rule file of another shape', () => {
    expect(() => readRules('version: 2')).toThrow('version 1')
    expect(() => readRules(readFileSync(path.join(PROJECT, 'contract/risk-paths.yml'), 'utf8'))).not.toThrow()
  })
})

describe('the files of a branch', () => {
  let root
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' })
  const commit = (file, text = 'x\n') => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
    git('add', '.')
    git('commit', '-qm', file)
  }
  const level = (base = 'develop') => levelOfBranch(root, base).level

  beforeEach(() => {
    mkdirSync(path.join(PROJECT, '.local'), { recursive: true })
    root = mkdtempSync(path.join(PROJECT, '.local', 'level-'))
    git('init', '-q', '-b', 'develop')
    commit('README.md')
    commit('src/main/services/TerminalService.ts', 'old\n')
    git('checkout', '-qb', 'feature/x')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('gives docs, normal and risky branches their level', () => {
    commit('docs/a.md')
    expect(level()).toBe('docs')
    commit('src/renderer/src/a.ts')
    expect(level()).toBe('normal')
    commit('src/preload/index.ts')
    expect(level()).toBe('risky')
  })

  it('stays risky when only an early commit was risky, also when a later one put the file back', () => {
    commit('src/main/services/TerminalService.ts', 'new\n')
    commit('docs/a.md')
    commit('docs/b.md')
    expect(level()).toBe('risky')
    commit('src/main/services/TerminalService.ts', 'old\n')
    expect(level()).toBe('risky')
  })

  it('does not count what others changed on the base', () => {
    commit('docs/a.md')
    git('checkout', '-q', 'develop')
    commit('src/preload/index.ts')
    git('checkout', '-q', 'feature/x')
    git('merge', '-q', '--no-edit', 'develop')
    expect(level()).toBe('docs')
  })

  it('counts a branch that was merged into this one, also when it put the file back', () => {
    git('checkout', '-qb', 'side')
    commit('src/preload/index.ts')
    git('rm', '-q', 'src/preload/index.ts')
    git('commit', '-qm', 'back')
    git('checkout', '-q', 'feature/x')
    commit('docs/a.md')
    git('merge', '-q', '--no-edit', 'side')
    expect(level()).toBe('risky')
  })

  it('counts files that are not committed yet', () => {
    commit('docs/a.md')
    writeFileSync(path.join(root, 'electron-builder.yml'), 'x\n')
    expect(level()).toBe('risky')
  })

  it('also counts the paths that the base lists, so a branch cannot take a path off', () => {
    git('checkout', '-q', 'develop')
    commit('contract/risk-paths.yml', 'version: 1\nrisky:\n  old:\n    specs: none\n    paths: [old/**]\n')
    git('checkout', '-q', '-b', 'feature/y')
    commit('old/a.ts')
    expect(levelOf(['old/a.ts']).level).toBe('normal')
    expect(level()).toBe('risky')
  })

  it('is risky when the list of the base cannot be read', () => {
    git('checkout', '-q', 'develop')
    commit('contract/risk-paths.yml', 'version: 7\n')
    git('checkout', '-q', '-b', 'feature/y')
    commit('docs/a.md')
    expect(level()).toBe('risky')
  })

  it('is risky when the base is unknown', () => {
    commit('docs/a.md')
    expect(level('origin/nowhere')).toBe('risky')
  })
})

describe('the command', () => {
  const run = (script, cwd) => execFileSync(process.execPath, [script, '--base', 'origin/nowhere'], { cwd, encoding: 'utf8' })

  it('answers from any folder, and through a linked path', () => {
    const script = path.join(import.meta.dirname, 'change-level.mjs')
    expect(run(script, path.join(PROJECT, 'docs'))).toContain('Level: risky')
    mkdirSync(path.join(PROJECT, '.local'), { recursive: true })
    const dir = mkdtempSync(path.join(PROJECT, '.local', 'level-link-'))
    try {
      symlinkSync(PROJECT, path.join(dir, 'project'), 'junction')
      expect(run(path.join(dir, 'project/scripts/ci/change-level.mjs'), dir)).toContain('Level: risky')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
