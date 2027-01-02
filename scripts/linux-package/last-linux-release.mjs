// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
/**
 * Which published release does the update test start from? Reads GitHub's list of releases (JSON) from standard input:
 *
 *   gh api "repos/qodeca/erfana/releases?per_page=100" | node scripts/linux-package/last-linux-release.mjs <version>
 *
 * Prints the tag, or nothing while no release has Linux packages yet. Exit 1 when a release that must have them has none.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The last release without Linux packages. */
const LAST_WITHOUT = '0.30.0-beta.1'
const PACKAGES = ['-amd64.deb', '-x86_64.rpm']

/** `X.Y.Z` or `X.Y.Z-beta.N` as numbers; a final release comes after its betas. Null for any other tag. */
function parts(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version)
  return match && [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? Infinity : Number(match[4])]
}

/** Is version `a` older than version `b`? */
function older(a, b) {
  const [x, y] = [parts(a), parts(b)]
  const at = x.findIndex((number, index) => number !== y[index])
  return at !== -1 && x[at] < y[at]
}

/**
 * The tag of the newest published release older than `version`, or null when Linux packages did not exist then.
 * Older, not last: a fix for 0.30 can come after a beta of 0.31, and a package tool refuses to go back.
 *
 * @throws when that release must have both packages and has not: the test is never skipped in silence
 */
export function lastLinuxRelease(releases, version) {
  if (!parts(version)) throw new Error(`"${version}" is not a version of Erfana`)
  const [last] = releases
    .filter((release) => !release.draft && release.tag_name.startsWith('v') && parts(release.tag_name.slice(1)))
    .filter((release) => older(release.tag_name.slice(1), version))
    .sort((a, b) => (older(a.tag_name.slice(1), b.tag_name.slice(1)) ? 1 : -1))
  if (!last || !older(LAST_WITHOUT, last.tag_name.slice(1))) return null
  const missing = PACKAGES.filter((end) => !last.assets.some((asset) => asset.name.endsWith(end)))
  if (missing.length > 0) throw new Error(`release ${last.tag_name} has no file that ends with ${missing.join(' or ')}`)
  return last.tag_name
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const tag = lastLinuxRelease(JSON.parse(readFileSync(0, 'utf8')), process.argv[2] ?? '')
    if (tag !== null) console.log(tag)
  } catch (error) {
    console.error(`::error::Update test: ${error.message}`)
    process.exit(1)
  }
}
