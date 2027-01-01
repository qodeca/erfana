// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Look for passwords and keys in the Git history: gitleaks (anything that looks like one) and trufflehog (only keys
// that still work). Both are the pinned, hash-checked builds of `scripts/tools.mjs`.
//
//   node scripts/secret-scan.mjs --own    the commits that no main branch holds yet (develop, main, graph)
//   node scripts/secret-scan.mjs --all    every commit of every branch
//
// CI scans a branch with --own, so a false alarm on one branch does not block the others, and everything on develop,
// main and tags, and at night. A made-up key in a test: docs/testing/README.md § Made-up keys.
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { install } from './tools.mjs'

/** The branches whose commits are scanned in full when they arrive there. */
export const SCANNED_BRANCHES = ['origin/develop', 'origin/main', 'origin/graph']

/**
 * The arguments of both tools. `known` are the scanned branches this checkout has; without one there is nothing to
 * leave out, so everything is scanned. `base` is the newest commit the branch shares with them.
 */
export function scanArgs(scope, root, known = [], base = null) {
  const own = scope === '--own' && known.length > 0 && base !== null
  return {
    gitleaks: ['detect', '--source', root, `--log-opts=${own ? `HEAD --not ${known.join(' ')}` : '--all'}`, '--redact', '-v'],
    trufflehog: ['git', `file://${root}`, '--results=verified', '--fail', '--no-update', ...(own ? ['--since-commit', base, '--branch', 'HEAD'] : [])]
  }
}

/** Run Git; null when it says no. */
function git(root, ...args) {
  const run = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  return run.status === 0 ? run.stdout.trim() : null
}

/** The oldest of the merge bases: trufflehog takes one start commit, and too many commits are better than too few. */
export function ownBase(root, known) {
  const bases = known.map((branch) => git(root, 'merge-base', 'HEAD', branch)).filter(Boolean)
  if (bases.length === 0) return null
  return git(root, 'merge-base', '--octopus', ...bases) || null
}

async function main() {
  const scope = process.argv[2]
  if (scope !== '--own' && scope !== '--all') {
    console.error('usage: node scripts/secret-scan.mjs --own | --all')
    process.exit(2)
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const known = SCANNED_BRANCHES.filter((branch) => git(root, 'rev-parse', '--verify', '--quiet', `${branch}^{commit}`) !== null)
  const args = scanArgs(scope, root, known, ownBase(root, known))
  let failed = false
  for (const tool of ['gitleaks', 'trufflehog']) {
    const run = spawnSync(await install(tool), args[tool], { cwd: root, stdio: 'inherit' })
    console.log(`${tool} (${args[tool].join(' ')}): ${run.status === 0 ? 'nothing found' : `exit ${run.status}`}`)
    if (run.status !== 0) failed = true
  }
  if (failed) console.error('A made-up key in a test? See docs/testing/README.md § Made-up keys. A real key: tell the owner now.')
  process.exit(failed ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
