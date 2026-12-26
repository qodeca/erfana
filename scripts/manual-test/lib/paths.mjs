// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Where the manual tests keep their data, and the guard that keeps every write and delete there.

import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARKER = '.erfana-manual-test'
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** The base folder, in the git-ignored `.local/` of this checkout. `ERFANA_MANUAL_DIR` moves it; the cases then need the same change by hand. */
export function baseDir(env = process.env, root = ROOT) {
  return resolve(env.ERFANA_MANUAL_DIR || join(root, '.local/erfana-manual'))
}

/** Makes the base folder, or refuses one that holds files this tool did not put there. */
export function claimBase(base) {
  if (!existsSync(base)) {
    mkdirSync(base, { recursive: true })
    writeFileSync(join(base, MARKER), 'Made by npm run manual. Everything in this folder can be deleted.\n')
  }
  assertBase(base)
}

/** Throws unless `base` is a real folder that carries the marker. Every delete goes through this. */
export function assertBase(base) {
  if (!existsSync(base)) throw new Error(`${base} does not exist. Run: npm run manual -- setup`)
  if (lstatSync(base).isSymbolicLink()) throw new Error(`${base} is a link. Stop: this tool works only in a real folder.`)
  if (!existsSync(join(base, MARKER))) {
    throw new Error(`${base} has no ${MARKER} file, so this tool did not make it. Move it away, or set ERFANA_MANUAL_DIR.`)
  }
}

/** Joins `parts` below `base` and throws when the result, links followed, is outside of it. */
export function inside(base, ...parts) {
  const target = resolve(base, ...parts)
  if (!isBelow(base, target)) throw new Error(`${target} is outside ${base}`)
  let parent = resolve(target, '..')
  while (!existsSync(parent)) parent = resolve(parent, '..')
  const realBase = realpathSync(base)
  const realParent = realpathSync(parent)
  if (realParent !== realBase && !isBelow(realBase, realParent)) {
    throw new Error(`${target} leaves ${base} through a link`)
  }
  return target
}

function isBelow(base, target) {
  const rel = relative(base, target)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}
