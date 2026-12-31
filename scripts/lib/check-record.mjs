// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Remembers on which code `npm run check` passed. The key is the Git tree of the working folder: the same
 * files give the same key, committed or not. The agent guard compares it with the commit to push.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const RECORD = path.join('.local', 'check-passed.json')
/** Enough for a few branches; the file must not grow for ever. */
const KEEP = 20

/** The Git tree of every file that is tracked or would be added, without touching the real index. */
export function contentHash(root) {
  fs.mkdirSync(path.join(root, '.local'), { recursive: true })
  const folder = fs.mkdtempSync(path.join(root, '.local', 'check-index-'))
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: path.join(folder, 'index') }, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    // Starting from the real index keeps its cached file states, which makes `add` fast.
    fs.copyFileSync(path.resolve(root, execFileSync('git', ['-C', root, 'rev-parse', '--git-path', 'index'], { encoding: 'utf8' }).trim()), path.join(folder, 'index'))
    git('add', '--all')
    return git('write-tree')
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
}

export function passedTrees(root) {
  try {
    const trees = JSON.parse(fs.readFileSync(path.join(root, RECORD), 'utf8')).trees
    return Array.isArray(trees) ? trees : []
  } catch {
    return []
  }
}

export const hasPassed = (root, tree) => passedTrees(root).includes(tree)

export function recordPass(root, tree) {
  fs.mkdirSync(path.join(root, '.local'), { recursive: true })
  fs.writeFileSync(path.join(root, RECORD), `${JSON.stringify({ trees: [tree, ...passedTrees(root).filter((known) => known !== tree)].slice(0, KEEP) }, null, 2)}\n`)
}
