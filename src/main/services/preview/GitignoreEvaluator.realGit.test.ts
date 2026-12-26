// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * GitignoreEvaluator against the real `git` program.
 *
 * The other test file uses a stand-in for git, so it could not see that git
 * refuses `check-ignore --literal-pathspecs` (exit 128): every ignored page was
 * reported as not ignored, and it ran instead of opening as source.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GitignoreEvaluator } from './GitignoreEvaluator'

describe('GitignoreEvaluator with real git', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'erfana-gitignore-'))
    execFileSync('git', ['init', '-q', root])
    writeFileSync(join(root, '.gitignore'), 'ignored/\n*.secret.html\n')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it.each([
    ['a page in an ignored folder', 'ignored/page.html', true],
    ['a page that matches a pattern', 'pages/a.secret.html', true],
    ['a page that git tracks', 'pages/about.html', false],
    ['an ignored name that looks like pathspec magic', ':(top)a.secret.html', true],
    ['a tracked name that looks like pathspec magic', ':(exclude)about.html', false],
    ['a tracked name with wildcard letters', '[ab]*.html', false]
  ])('%s', async (_name, page, expected) => {
    expect(await new GitignoreEvaluator().isIgnored(root, page)).toBe(expected)
  })
})
