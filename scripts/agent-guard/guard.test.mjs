// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { checkCommand, checkLine, isErfanaClone, splitCommands, words } from './guard.mjs'

const GUARD = fileURLToPath(new URL('./guard.mjs', import.meta.url))
const REPO = fileURLToPath(new URL('../..', import.meta.url))

describe('agent guard – refuses safety-system actions', () => {
  it.each([
    ['git push origin develop'],
    ['git push origin main'],
    ['git push origin HEAD:develop'],
    ['git push origin HEAD:refs/heads/main'],
    ['git push --force origin feature/x:graph'],
    ['git push origin +HEAD:develop'],
    ['git push origin :graph'],
    ['git push --tags'],
    ['git push origin v0.25.0'],
    ['git push origin refs/tags/approve/abc123'],
    ['git tag v0.25.0'],
    ['git tag -s approve/0123abcd'],
    ['gh secret set FOO'],
    ['gh secret delete MINISIGN_KEY_PASSWORD'],
    ['gh variable set X --body 1'],
    ['gh ruleset create'],
    ['gh workflow disable "E2E Tests"'],
    ['gh workflow enable checks.yml'],
    ['gh release upload v0.24.1 file.dmg'],
    ['gh release edit v0.24.1 --draft'],
    ['gh release delete v0.24.1'],
    ['gh pr merge 510 --admin --squash'],
    ['gh api -X PUT repos/qodeca/erfana/pulls/510/merge -f merge_method=squash'],
    ['gh pr edit 510 --add-label owner-approved'],
    ['gh issue edit 12 --add-label=ready-for-agent'],
    ['gh repo edit --enable-auto-merge'],
    ['gh api -X PUT repos/qodeca/erfana/branches/develop/protection --input p.json'],
    ['gh api --method POST repos/qodeca/erfana/rulesets --input r.json'],
    ['gh api -X DELETE repos/qodeca/erfana/environments/production-signing'],
    ['gh api repos/qodeca/erfana/actions/secrets/FOO -X PUT -f encrypted_value=x'],
    ['gh api -XPATCH repos/qodeca/erfana -f allow_auto_merge=true'],
    ['gh api repos/qodeca/erfana/collaborators/someone -X PUT -f permission=admin'],
    ['gh api -X PATCH repos/qodeca/erfana/git/refs/heads/develop -f sha=abc'],
    ['gh api -X POST repos/qodeca/erfana/releases -f tag_name=v1'],
    ['gh api repos/qodeca/erfana/issues/5/labels -f labels[]=owner-approved'],
    ['gh api graphql -f query="mutation { updateBranchProtectionRule(input:{}) { clientMutationId } }"'],
  ])('refuses %s', (command) => {
    expect(checkLine(command)).toBeTruthy()
  })

  it('refuses a bare git push while on a protected branch', () => {
    expect(checkLine('git push', 'develop')).toMatch(/develop/)
    expect(checkLine('git push origin', 'main')).toMatch(/main/)
  })

  it('finds a refused command inside a chain', () => {
    expect(checkLine('npm run lint && git push origin develop')).toBeTruthy()
    expect(checkLine('echo ok; gh secret set X')).toBeTruthy()
  })

  it('looks past environment assignments', () => {
    expect(checkCommand('GIT_TRACE=1 git push origin main')).toBeTruthy()
  })
})

describe('agent guard – lets normal work through', () => {
  it.each([
    ['git push'],
    ['git push -u origin feature/m0-agent-guard'],
    ['git push origin feature/develop-notes'],
    ['git push origin HEAD:feature/main-menu'],
    ['git tag -d v0.25.0'],
    ['git status'],
    ['gh pr create --base develop --title x'],
    ['gh pr edit 510 --add-label documentation'],
    ['gh pr checks 510'],
    ['gh pr view 510 --json mergeable'],
    // Decision 52: merging through the merge queue is allowed.
    ['gh pr merge 510 --squash'],
    ['gh api graphql -f query="mutation { enqueuePullRequest(input:{pullRequestId:\\"x\\"}) { clientMutationId } }"'],
    ['gh secret list'],
    ['gh api repos/qodeca/erfana/rulesets'],
    ['gh api repos/qodeca/erfana/branches/develop/protection'],
    ['gh api user --jq .login'],
    ['gh api -X POST repos/qodeca/erfana/issues -f title=bug'],
    ['gh api -X POST repos/qodeca/erfana/issues/5/comments -f body=hi'],
    ['gh api graphql -f query="{ viewer { login } }"'],
    ['gh release list'],
    ['gh release view v0.24.1'],
    ['gh workflow run checks.yml'],
    ['npm run test:cov'],
  ])('allows %s', (command) => {
    expect(checkLine(command, 'feature/m0-agent-guard')).toBeNull()
  })
})

describe('agent guard – helpers', () => {
  it('splits chains', () => {
    expect(splitCommands('a && b || c; d | e\nf')).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
  })
  it('keeps quoted words together', () => {
    expect(words('gh workflow disable "E2E Tests"')).toEqual(['gh', 'workflow', 'disable', 'E2E Tests'])
  })
  it('recognises this checkout as an Erfana clone', () => {
    expect(isErfanaClone(REPO)).toBe(true)
  })
})

describe('agent guard – hook protocol', () => {
  const run = (payload) =>
    spawnSync(process.execPath, [GUARD], { input: JSON.stringify(payload), encoding: 'utf8', timeout: 20000 })

  it('blocks with exit 2 and a reason inside an Erfana clone', () => {
    const r = run({ tool_name: 'Bash', tool_input: { command: 'gh secret set X' }, cwd: REPO })
    expect(r.status).toBe(2)
    expect(r.stderr).toMatch(/Erfana agent guard refused/)
  })
  it('allows with exit 0 for a normal command', () => {
    const r = run({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: REPO })
    expect(r.status).toBe(0)
  })
  it('ignores other tools and bad input', () => {
    expect(run({ tool_name: 'Read', tool_input: { file_path: 'x' }, cwd: REPO }).status).toBe(0)
    const r = spawnSync(process.execPath, [GUARD], { input: 'not json', encoding: 'utf8', timeout: 20000 })
    expect(r.status).toBe(0)
  })
  it('does nothing outside an Erfana clone', () => {
    const r = run({ tool_name: 'Bash', tool_input: { command: 'gh secret set X' }, cwd: fileURLToPath(new URL('/', import.meta.url)) })
    expect(r.status).toBe(0)
  })
})

describe('agent guard – managed settings drop-in', () => {
  it('is valid JSON with a PreToolUse hook on Bash and PowerShell that runs the installed guard', async () => {
    const { readFileSync } = await import('node:fs')
    const settings = JSON.parse(readFileSync(new URL('./erfana-agent-guard.json', import.meta.url), 'utf8'))
    const entry = settings.hooks.PreToolUse[0]
    expect(entry.matcher).toBe('Bash|PowerShell')
    expect(entry.hooks[0].type).toBe('command')
    expect(entry.hooks[0].command).toBe('node "C:/Program Files/ClaudeCode/agent-guard/guard.mjs"')
  })
})
