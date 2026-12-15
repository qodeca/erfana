// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Test helpers: a fake process runner routed by command text, and a
 * red-team context around it with a fake clock. Nothing here touches GitHub.
 */
import { URL, fileURLToPath } from 'node:url'
import { createGh } from '../lib/exec.mjs'

export const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url))

/** A reply that prints `value` as JSON. */
export const json = (value) => ({ stdout: JSON.stringify(value) })
/** A failing reply. */
export const fail = (stderr, code = 1) => ({ code, stderr })

/**
 * routes: [[match, reply]] – `match` is a substring or RegExp tested against
 * "cmd arg1 arg2 …"; `reply` is a string (stdout), a partial result, or a
 * function (args, opts, callIndex) returning either. First match wins; an
 * unmatched call fails loudly so a test never passes by accident.
 */
export function fakeRun(routes) {
  const calls = []
  const run = (cmd, args, opts = {}) => {
    const key = [cmd, ...args].join(' ')
    calls.push({ cmd, args, key, input: opts.input })
    for (const [match, reply] of routes) {
      if (typeof match === 'string' ? key.includes(match) : match.test(key)) {
        const r = typeof reply === 'function' ? reply(args, opts, calls.length) : reply
        return { code: 0, stdout: '', stderr: '', ...(typeof r === 'string' ? { stdout: r } : r) }
      }
    }
    return { code: 1, stdout: '', stderr: `no fake route for: ${key}` }
  }
  return { calls, run }
}

/** A fake scratch folder that records writes and removal. */
export function fakeScratch({ size = () => 10, sha = 'ab'.repeat(32) } = {}) {
  const s = {
    dir: 'SCRATCH',
    written: [],
    removed: false,
    path: (name) => `SCRATCH/${name}`,
    write: (name) => s.written.push(name),
    size,
    sha256: () => sha,
    remove: () => {
      s.removed = true
    },
  }
  return s
}

/** A context for one item, with a fake clock that `sleep` advances. */
export function testContext(routes, extra = {}) {
  const { calls, run } = fakeRun(routes)
  let t = 0
  const scratch = fakeScratch()
  const ctx = {
    repo: 'o/r',
    base: 'develop',
    repoRoot: REPO_ROOT,
    managedDir: 'MANAGED',
    signerWorkflow: '.github/workflows/old-build.yml',
    e2eRuns: 30,
    streak: 10,
    timeoutMs: 60_000,
    pollMs: 1_000,
    stamp: '20261215-120000-abcd',
    run,
    gh: createGh({ repo: 'o/r', run }),
    makeScratch: () => scratch,
    now: () => t,
    sleep: async (ms) => {
      t += ms
    },
    ...extra,
  }
  return { ctx, calls, scratch }
}
