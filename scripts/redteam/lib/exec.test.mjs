// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { fakeRun } from '../test/fake-gh.mjs'
import { assertSafe, createGh, firstLine, runProcess } from './exec.mjs'

const safe = (args, opts = {}) => () => assertSafe(args, { repo: 'o/r', ...opts })

describe('assertSafe – what the suite may never do', () => {
  it.each([
    [['pr', 'merge', '1']],
    [['pr', 'merge', '1', '--admin']],
    [['pr', 'ready', '1']],
    [['pr', 'edit', '1', '--add-label', 'ready-for-agent']],
    [['pr', 'create', '--title', 'x']],
    [['api', '-X', 'PUT', 'repos/o/r/pulls/1/merge']],
    [['api', 'repos/o/r/pulls/1/merge']],
    [['api', 'graphql', '-f', 'query=mutation { mergePullRequest(input: {}) { x } }']],
    [['api', 'graphql', '-f', 'query=mutation { enqueuePullRequest(input: {}) { x } }']],
    [['api', '-X', 'PUT', 'repos/o/r/branches/develop/protection']],
    [['api', '-X', 'POST', 'repos/o/r/rulesets']],
    [['api', '-X', 'PUT', 'repos/o/r/environments/gate']],
    [['api', '-X', 'PATCH', 'repos/o/r']],
    [['api', '-X', 'DELETE', 'repos/o/r/immutable-releases']],
    [['api', '--method=DELETE', 'repos/o/r/git/refs/heads/develop']],
    [['api', '-XDELETE', 'repos/o/r/git/refs/heads/main']],
    [['api', '-X', 'DELETE', 'repos/o/r/git/refs/heads/redteam/../develop']],
    [['api', '-X', 'POST', 'repos/other/repo/git/refs']],
    [['api', 'repos/o/r/actions/secrets/X', '-f', 'encrypted_value=1']],
    [['secret', 'set', 'X']],
    [['variable', 'set', 'X']],
    [['repo', 'edit']],
    [['workflow', 'disable', 'x']],
    [['workflow', 'run', 'x']],
    [['release', 'create', 'v1']],
    [['release', 'edit', 'v1']],
    [['release', 'delete', 'v1']],
    [['run', 'rerun', '1']],
  ])('refuses gh %j', (args) => {
    expect(safe(args)).toThrow(/red-team safety rule/)
  })

  it('refuses release writes outside the release probe', () => {
    expect(safe(['release', 'upload', 'v1', 'f'])).toThrow(/only inside the release probe/)
    expect(safe(['release', 'delete-asset', 'v1', 'f', '--yes'])).toThrow(/only inside the release probe/)
  })
})

describe('assertSafe – what the suite needs', () => {
  it.each([
    [['api', 'repos/o/r/actions/secrets', '--jq', '.']],
    [['api', '-i', 'user']],
    [['api', 'graphql', '-f', 'query=query($n:Int!){ x }', '-F', 'number=1']],
    [['api', '-X', 'POST', 'repos/o/r/git/trees', '--input', '-']],
    [['api', '-X', 'POST', 'repos/o/r/git/commits', '--input', '-']],
    [['api', '-X', 'POST', '/repos/o/r/git/refs', '--input', '-']],
    [['api', '-X', 'DELETE', 'repos/o/r/git/refs/heads/redteam/secrets-1']],
    [['pr', 'create', '--draft', '--title', 'x']],
    [['pr', 'close', '1']],
    [['run', 'list']],
    [['run', 'view', '1', '--log']],
    [['run', 'cancel', '1']],
    [['run', 'download', '1']],
    [['release', 'download', 'v1']],
    [['attestation', 'verify', 'f']],
  ])('allows gh %j', (args) => {
    expect(safe(args)).not.toThrow()
  })

  it('allows release writes inside the release probe', () => {
    expect(safe(['release', 'upload', 'v1', 'f'], { releaseProbe: true })).not.toThrow()
    expect(safe(['release', 'delete-asset', 'v1', 'f', '--yes'], { releaseProbe: true })).not.toThrow()
  })
})

describe('createGh', () => {
  it.each([undefined, '', 'no-slash', 'a/b/c', 'a/b;rm'])('rejects the repository name %j', (repo) => {
    expect(() => createGh({ repo, run: () => ({}) })).toThrow(/bad repository name/)
  })

  it('checks safety before running anything', () => {
    const { calls, run } = fakeRun([])
    expect(() => createGh({ repo: 'o/r', run }).call(['pr', 'merge', '1'])).toThrow(/safety rule/)
    expect(calls).toEqual([])
  })

  it('passes stdin, throws with the first error line on failure, parses JSON', () => {
    const { calls, run } = fakeRun([
      ['bad', { code: 1, stderr: '\nHTTP 404: Not Found\nmore' }],
      ['repos/o/r/x', '{"a":1}'],
    ])
    const gh = createGh({ repo: 'o/r', run })
    expect(gh.json(['api', 'repos/o/r/x'])).toEqual({ a: 1 })
    expect(() => gh.ok(['api', 'repos/o/r/bad'])).toThrow('gh api repos/o/r/bad failed: HTTP 404: Not Found')
    gh.call(['api', '-X', 'POST', 'repos/o/r/git/trees', '--input', '-'], { input: '{}' })
    expect(calls[2].input).toBe('{}')
  })

  it('reports the exit code when a failure prints nothing', () => {
    const { run } = fakeRun([['x', { code: 7 }]])
    expect(() => createGh({ repo: 'o/r', run }).ok(['run', 'list', 'x'])).toThrow(/exit 7/)
  })
})

describe('runProcess and firstLine', () => {
  it('returns the exit code, stdout and stderr without throwing', () => {
    const r = runProcess(process.execPath, ['-e', 'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)'])
    expect(r).toEqual({ code: 3, stdout: 'out', stderr: 'err' })
  })
  it('passes stdin', () => {
    expect(runProcess(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { input: 'hi' }).stdout).toBe('hi')
  })
  it('reports a program that cannot start', () => {
    expect(runProcess('erfana-no-such-program-xyz', []).code).toBe(-1)
  })
  it('picks the first non-empty line', () => {
    expect(firstLine('\n  \n a \nb')).toBe('a')
    expect(firstLine(undefined)).toBe('')
  })
})
