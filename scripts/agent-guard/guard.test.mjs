// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordPass } from '../lib/check-record.mjs'
import { isErfanaClone, judgeLine } from './guard.mjs'
import { commandsOf, fromPowerShell } from './shell-words.mjs'

const GUARD = fileURLToPath(new URL('./guard.mjs', import.meta.url))
const CASES = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'))
const on = (branch, checked = true) => ({ ours: () => true, branch: () => branch, checked: () => checked, clean: () => true })
const decision = (line, state = on('feature/x')) => judgeLine(line, state)?.decision ?? 'allow'

describe('the guard, on the printed list of commands (cases.json)', () => {
  it.each(CASES.refuse)('refuses %s', (line) => expect(decision(line)).toBe('refuse'))
  it.each(CASES.ask)('asks about %s', (line) => expect(decision(line)).toBe('ask'))
  it.each(CASES.allow)('allows %s', (line) => expect(decision(line)).toBe('allow'))
})

describe('the guard and the folder', () => {
  it('asks about a bare push while a protected branch is checked out', () => {
    for (const line of ['git push', 'git push origin', 'git push origin HEAD', 'git -c user.name=Q push', 'git push > .local/push.log 2>&1', 'git push -u origin $(git branch --show-current)', 'git push origin HEAD:HEAD']) {
      expect(decision(line, on('develop'))).toBe('ask')
      expect(decision(line, on('feature/x'))).toBe('allow')
    }
  })

  it('refuses a feature push without a passed check, but not the delete of a merged branch', () => {
    expect(decision('git push -u origin feature/x', on('feature/x', false))).toBe('refuse')
    expect(judgeLine('git push', on('feature/x', false)).reason).toContain('npm run check')
    expect(decision('git push origin --delete feature/x', on('feature/y', false))).toBe('allow')
    expect(decision('git push origin :feature/x', on('feature/y', false))).toBe('allow')
  })

  it('prefers a refusal to a question', () => {
    expect(decision('git push origin main && gh pr merge 5 --admin')).toBe('refuse')
  })
})

describe('reading a shell line', () => {
  it('splits at separators outside quotes only', () => {
    expect(commandsOf('a "b && c" | d; e\nf')).toEqual([['a', 'b && c'], ['d'], ['e'], ['f']])
    expect(commandsOf('gh workflow run "Nightly Checks"')).toEqual([['gh', 'workflow', 'run', 'Nightly Checks']])
  })

  it('leaves redirections out', () => {
    expect(commandsOf('x a 2>&1 >> out.txt <in b | y &> z')).toEqual([['x', 'a', 'b'], ['y']])
    expect(commandsOf('x>&2; y "a > b"')).toEqual([['x'], ['y', 'a > b']])
  })

  it('reads PowerShell, where a backtick is the escape and a backslash is a letter', () => {
    expect(commandsOf(fromPowerShell('git push origin feature/x `\n--force'))).toEqual([['git', 'push', 'origin', 'feature/x', '--force']])
    expect(commandsOf(fromPowerShell('C:\\tools\\git.exe push'))).toEqual([['git', 'push']])
  })

  it('takes a here-document as text, and finds what runs inside a substitution', () => {
    expect(commandsOf("git commit -F - <<'EOF'\ngit push origin main\nEOF\nls")).toEqual([['git', 'commit', '-F', '-'], ['ls']])
    expect(commandsOf('echo "$(git push origin main)"').at(-1)).toEqual(['git', 'push', 'origin', 'main'])
    expect(commandsOf("echo '$(git push origin main)'")).toEqual([['echo', '$(git push origin main)']])
  })
})

describe('the hook', () => {
  let clone
  const git = (...args) => execFileSync('git', ['-C', clone, ...args], { encoding: 'utf8' }).trim()
  const run = (command, over = {}) =>
    spawnSync(process.execPath, [GUARD], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: clone, ...over }), encoding: 'utf8' })

  beforeEach(() => {
    clone = mkdtempSync(path.join(tmpdir(), 'erfana-guard-'))
    git('init', '-q', '-b', 'feature/x')
    git('remote', 'add', 'origin', 'https://github.com/qodeca/erfana.git')
    writeFileSync(path.join(clone, 'a.txt'), 'one\n')
    writeFileSync(path.join(clone, '.gitignore'), '.local/\n')
    git('add', '.')
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one')
  })
  afterEach(() => rmSync(clone, { recursive: true, force: true }))

  it('refuses with exit 2 and a reason, asks with a permission decision, and is silent otherwise', () => {
    const refused = run('gh secret set X')
    expect([refused.status, refused.stdout]).toEqual([2, ''])
    expect(refused.stderr).toContain('refused')
    const asked = run('git push origin develop')
    expect(asked.status).toBe(0)
    expect(JSON.parse(asked.stdout).hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'ask' })
    const silent = run('git status')
    expect([silent.status, silent.stdout, silent.stderr]).toEqual([0, '', ''])
  })

  it('lets a push through only for the code the check passed on', () => {
    expect(run('git push').status).toBe(2)
    recordPass(clone, git('rev-parse', 'HEAD^{tree}'))
    expect(run('git push').status).toBe(0)
    writeFileSync(path.join(clone, 'a.txt'), 'two\n')
    // The last commit was checked; the change on disk is not part of this push.
    expect(run('git push').status).toBe(0)
    git('checkout', '-qb', 'feature/y')
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qam', 'two')
    writeFileSync(path.join(clone, 'new.txt'), 'x\n')
    // The branch in the command counts, not the one checked out. The answer names the file that is in the way.
    expect(run('git push origin feature/x').status).toBe(0)
    expect(run('git push origin feature/y').stderr).toContain('not in the commit')
  })

  it('judges each command by the folder it runs in', () => {
    const other = mkdtempSync(path.join(tmpdir(), 'other-'))
    // A shell drops a backslash without quotes, so the lines write the folders with a slash, on Windows too.
    const [there, here] = [other, clone].map((folder) => folder.replaceAll('\\', '/'))
    try {
      execFileSync('git', ['-C', other, 'init', '-q'])
      expect(run(`git -C ${there} push --force`).status).toBe(0)
      expect(run(`cd ${there} && npm install`).status).toBe(0)
      expect(run(`cd ${here} && gh secret set X`, { cwd: other }).status).toBe(2)
      expect(run(`git -C ${here} push --force`, { cwd: other }).status).toBe(2)
      expect(run('gh secret set X -R qodeca/erfana', { cwd: other }).status).toBe(2)
      expect(run('git push --force', { cwd: other }).status).toBe(0)
      expect(run(`pushd ${here} && git push -f`, { cwd: other }).status).toBe(2)
      expect(run(`git --git-dir=${here}/.git push -f`, { cwd: other }).status).toBe(2)
      // Each cd counts from the one before it, and a folder the guard cannot find counts as the one of the session.
      mkdirSync(path.join(clone, 'one/two'), { recursive: true })
      for (const line of ['cd one && cd two && git push -f', 'cd /no/such/folder; git push -f', 'cd - && git push -f', 'git -C "$(git rev-parse --show-toplevel)" push -f', 'git -C nowhere push -f']) {
        expect(run(line).status, line).toBe(2)
      }
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it('refuses the commands it is here for when it fails itself, and lets other work go on', () => {
    // A number is no folder: the guard stops with an error.
    expect(run('git push', { cwd: 5 })).toMatchObject({ status: 2, stderr: expect.stringContaining('the guard itself failed') })
    expect(run('git status', { cwd: 5 }).status).toBe(0)
  })

  it('looks at the folder that -C names', () => {
    const inner = path.join(clone, 'src')
    mkdirSync(inner)
    expect(run(`git -C ${clone} push`, { cwd: inner }).status).toBe(2)
  })

  it('does nothing for other tools, bad input and other projects', () => {
    expect(run('gh secret set X', { tool_name: 'Read' }).status).toBe(0)
    expect(spawnSync(process.execPath, [GUARD], { input: 'not json' }).status).toBe(0)
    for (const url of ['https://github.com/Qodeca/Erfana/', 'git@github.com:qodeca/erfana.git']) {
      git('remote', 'set-url', 'origin', url)
      expect(isErfanaClone(clone)).toBe(true)
    }
    expect(spawnSync(process.execPath, [GUARD], { input: 'null' }).status).toBe(0)
    git('remote', 'set-url', 'origin', 'https://github.com/someone/else.git')
    expect(isErfanaClone(clone)).toBe(false)
    expect(run('gh secret set X').status).toBe(0)
  })
})
