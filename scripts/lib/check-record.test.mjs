// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { contentHash, hasPassed, recordPass } from './check-record.mjs'

let root
const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim()
const write = (name, text) => fs.writeFileSync(path.join(root, name), text)

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'check-record-'))
  git('init', '--quiet')
  write('.gitignore', '.local/\n')
  write('a.txt', 'one\n')
  git('add', '.')
  git('commit', '--quiet', '-m', 'first')
})
afterEach(() => fs.rmSync(root, { recursive: true, force: true }))

it('gives the same key before and after a commit, so the guard can compare it with the commit to push', () => {
  write('b.txt', 'new\n')
  const before = contentHash(root)
  git('add', '.')
  git('commit', '--quiet', '-m', 'second')
  expect(contentHash(root)).toBe(before)
  expect(git('rev-parse', 'HEAD^{tree}')).toBe(before)
})

it('forgets a pass when a file changes, a new file included', () => {
  recordPass(root, contentHash(root))
  expect(hasPassed(root, contentHash(root))).toBe(true)
  write('c.txt', 'later\n')
  expect(hasPassed(root, contentHash(root))).toBe(false)
})

it('leaves the real index alone', () => {
  write('d.txt', 'not staged\n')
  contentHash(root)
  expect(git('diff', '--cached', '--name-only')).toBe('')
})

it('reads a broken record as "never passed"', () => {
  fs.mkdirSync(path.join(root, '.local'))
  write('.local/check-passed.json', 'not json')
  expect(hasPassed(root, contentHash(root))).toBe(false)
})
