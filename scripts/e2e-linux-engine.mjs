// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Stops a Linux e2e run that would test the wrong engine (called by e2e/docker/run-suite.sh).
 *
 *   node scripts/e2e-linux-engine.mjs --pinned     before npm ci: does the lock pin Erfana's own
 *                                                  build for this machine's platform?
 *   node scripts/e2e-linux-engine.mjs --installed  after npm ci: is that build the installed one?
 *
 * The version number alone proves nothing: the own build reports stock's version, and on a
 * platform the lock does not pin (linux-arm64) npm ci installs stock Electron without an error.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ENGINE_LOCK_FILE, engineBuildOf } from './lib/engine-build.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HELP = 'On an Apple Silicon Mac, use the amd64 setup in docs/testing/e2e-testing.md § On an Apple Silicon Mac.'

/** @returns {string} the pinned tag; throws when the lock pins no own build for `platformKey`. */
export function requirePinned(root, platformKey) {
  const entry = JSON.parse(readFileSync(join(root, ENGINE_LOCK_FILE), 'utf8')).platforms?.[platformKey]
  if (entry?.engine !== 'own') {
    throw new Error(`${ENGINE_LOCK_FILE} pins no build of Erfana's engine for ${platformKey}, so this run would test stock Electron. ${HELP}`)
  }
  return entry.tag
}

/** @returns {string} the installed tag; throws unless the installed engine is the pinned own build. */
export function requireInstalled(root, platformKey) {
  requirePinned(root, platformKey)
  return engineBuildOf(root, platformKey, { ERFANA_REQUIRE_ENGINE: 'own' }).tag
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = new Map([['--pinned', requirePinned], ['--installed', requireInstalled]]).get(process.argv[2])
  if (!check) {
    console.error('usage: node scripts/e2e-linux-engine.mjs --pinned | --installed')
    process.exit(2)
  }
  try {
    const tag = check(ROOT, `${process.platform}-${process.arch}`)
    console.log(process.argv[2] === '--installed' ? `ENGINE: own, ${tag}` : `Engine pinned for this platform: ${tag}`)
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\nStopping before the tests.`)
    process.exit(4)
  }
}
