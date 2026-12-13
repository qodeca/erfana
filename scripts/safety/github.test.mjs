// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { createGitHub } from './github.mjs'

function fakeRun(outputs) {
  const calls = []
  const run = (args, input) => {
    calls.push({ args, input })
    return outputs.shift() ?? ''
  }
  return { calls, run }
}

describe('createGitHub', () => {
  it.each([undefined, '', 'no-slash', 'a/b/c', 'a/b;rm'])('rejects the repository name %j', (repo) => {
    expect(() => createGitHub(repo, () => '')).toThrow(/bad repository name/)
  })

  it('reads paginated lists one JSON object per line', () => {
    const { calls, run } = fakeRun(['{"number":1,"isDraft":false}\n\n{"number":2,"isDraft":true}\n'])
    expect(createGitHub('o/r', run).openPulls()).toEqual([{ number: 1, isDraft: false }, { number: 2, isDraft: true }])
    expect(calls[0].args.slice(0, 3)).toEqual(['api', '--paginate', 'repos/o/r/pulls?state=open&per_page=100'])
    expect(calls[0].args[4]).toMatch(/^\.\[\] \| .* \| @json$/)
  })

  it('asks for the files, comments and one PR at the right paths', () => {
    const { calls, run } = fakeRun(['', '', '{"number":5,"body":null}'])
    const gh = createGitHub('o/r', run)
    expect(gh.pullFiles(5)).toEqual([])
    expect(gh.comments(5)).toEqual([])
    expect(gh.pull(5)).toEqual({ number: 5, body: null })
    expect(calls.map((c) => c.args[c.args[1] === '--paginate' ? 2 : 1])).toEqual([
      'repos/o/r/pulls/5/files?per_page=100',
      'repos/o/r/issues/5/comments?per_page=100',
      'repos/o/r/pulls/5',
    ])
  })

  it('sends comment bodies as JSON on stdin, never on the command line', () => {
    const { calls, run } = fakeRun([])
    const gh = createGitHub('o/r', run)
    gh.createComment(5, 'hello `x`')
    gh.updateComment(42, 'again')
    expect(calls[0].args).toEqual(['api', '-X', 'POST', 'repos/o/r/issues/5/comments', '--input', '-'])
    expect(JSON.parse(calls[0].input)).toEqual({ body: 'hello `x`' })
    expect(calls[1].args).toEqual(['api', '-X', 'PATCH', 'repos/o/r/issues/comments/42', '--input', '-'])
    expect(JSON.parse(calls[1].input)).toEqual({ body: 'again' })
  })
})
