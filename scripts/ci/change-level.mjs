// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Says how risky a change is: docs, normal or risky (SDLC.md § Risk levels). The paths are in contract/risk-paths.yml.
//
//   node scripts/ci/change-level.mjs                     this branch against origin/develop
//   node scripts/ci/change-level.mjs --base origin/graph
//
// It reads every commit since the branch left its base, not only the last push, and also the files not committed yet.
// A risky file that a later commit puts back still counts. If the base is unknown, the level is risky.
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import yaml from 'js-yaml'
import { isDocument } from '../check-all.mjs'
import { changedFiles } from '../lib/test-selection.mjs'

const RULES = fileURLToPath(new URL('../../contract/risk-paths.yml', import.meta.url))
const TEST_FILE = /\.test\.[cm]?[jt]sx?$|(?:^|\/)(?:__(?:tests?|test-helpers|test-utils|snapshots|conformance|fixtures)__|test-utils)\//

export function readRules(text = readFileSync(RULES, 'utf8')) {
  const rules = yaml.load(text)
  if (rules?.version !== 1 || !rules.risky) throw new Error('contract/risk-paths.yml: expected version 1 and risky')
  return rules
}

/** `*` does not match a name that starts with a dot, so both sides lose that dot: a hidden file has the level of its folder. */
const undot = (name) => name.replace(/(^|\/)\./g, '$1')
export const matches = (file, globs) => globs.some((glob) => path.posix.matchesGlob(undot(file), undot(glob)))

const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 })

function rulesOnBase(root, base) {
  let text
  try {
    text = git(root, 'show', `${base}:contract/risk-paths.yml`)
  } catch {
    return { risky: {} }
  }
  // Outside the try: a list that is there but cannot be read is not the same as no list.
  return readRules(text)
}

/** The rules of this branch and those of its base together, so that a branch cannot take a path off its own list. */
export function rulesFor(root, base) {
  const own = readRules()
  const before = rulesOnBase(root, base)
  const names = new Set([...Object.keys(own.risky), ...Object.keys(before.risky)])
  const both = (name) => ({ specs: (own.risky[name] ?? before.risky[name]).specs, paths: [...(own.risky[name]?.paths ?? []), ...(before.risky[name]?.paths ?? [])] })
  return { version: 1, risky: Object.fromEntries([...names].map((name) => [name, both(name)])) }
}

/** The level of a list of changed files, with the risky areas and the first file of each. `null`: the change is unknown. */
export function levelOf(files, rules = readRules()) {
  if (files === null || files.length === 0) return { level: 'risky', areas: [], why: 'the change is unknown' }
  const areas = Object.entries(rules.risky).flatMap(([name, { paths, specs }]) => {
    const file = files.find((candidate) => !TEST_FILE.test(candidate) && matches(candidate, paths))
    return file === undefined ? [] : [{ name, file, specs }]
  })
  if (areas.length > 0) return { level: 'risky', areas, why: areas.map(({ name, file }) => `${name}: ${file}`).join('; ') }
  const other = files.find((file) => !isDocument(file))
  return other === undefined ? { level: 'docs', areas, why: 'only documents' } : { level: 'normal', areas, why: `not a document: ${other}` }
}

/** Every file that any commit of the branch touched, plus the files not committed yet; null when the base is unknown. */
export function filesOfBranch(root, base) {
  try {
    // All commits that the base does not have, also those of a branch that was merged into this one. A merge commit
    // itself is left out; the difference of changedFiles still shows what it changed.
    const log = git(root, 'log', '--no-merges', '--name-only', '--no-renames', '--format=', '-z', `${base}..HEAD`)
    const committed = log.split('\0').map((name) => name.replace(/^\n+/, '')).filter(Boolean)
    return [...new Set([...committed, ...changedFiles(root, base)])].sort()
  } catch {
    return null
  }
}

/** The level of the branch that is checked out in `root`. On any doubt it is risky. */
export function levelOfBranch(root, base) {
  const files = filesOfBranch(root, base)
  try {
    return { files, ...levelOf(files, rulesFor(root, base)) }
  } catch (error) {
    return { files, level: 'risky', areas: [], why: error.message }
  }
}

function main() {
  const { values } = parseArgs({ options: { base: { type: 'string', default: 'origin/develop' } } })
  const { files, level, areas, why } = levelOfBranch(fileURLToPath(new URL('../..', import.meta.url)), values.base)
  console.log(`Level: ${level} (${files?.length ?? 0} files since ${values.base}) – ${why}`)
  for (const { name, specs } of areas) console.log(`  ${name}: end-to-end tests ${specs}`)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main()
