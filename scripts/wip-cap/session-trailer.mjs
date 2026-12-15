// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * `Claude-Session:` commit line for local Claude Code sessions (operating
 * model v4, M0, finding G28).
 *
 * Claude Code on the web adds `Claude-Session: <link>` to its commits; a local
 * session adds nothing, so its PRs are invisible to the WIP cap. As git's
 * `prepare-commit-msg` hook, this adds `Claude-Session: <id>` when the commit
 * is made inside a Claude Code session (CLAUDE_CODE_SESSION_ID is set) and
 * the message has no such line yet. Outside a session it does nothing.
 *
 * A label for counting, never proof (plan section 5): anyone can remove the
 * hook or the line. It never blocks a commit – any error is a warning.
 *
 *   node scripts/wip-cap/session-trailer.mjs <message-file> [source] [sha]   (the hook)
 *   node scripts/wip-cap/session-trailer.mjs install                         (once per clone)
 *
 * `install` writes a small shim to the clone's shared hooks folder, so every
 * worktree of the clone gets it; it refuses to replace a different hook.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const TRAILER_KEY = 'Claude-Session'

/** Session ids are UUIDs today; anything outside this set is not written into a commit. */
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/

export const HOOK_SHIM = `#!/bin/sh
# Installed by scripts/wip-cap/session-trailer.mjs install (operating model G28).
# Adds a Claude-Session line to commits made in a Claude Code session.
[ -f scripts/wip-cap/session-trailer.mjs ] || exit 0
exec node scripts/wip-cap/session-trailer.mjs "$@"
`

/** The session id to record, or null outside a session or for a malformed id. */
export function sessionId(env) {
  const id = env.CLAUDE_CODE_SESSION_ID?.trim()
  return id && SESSION_ID.test(id) ? id : null
}

/** True when the message has text besides comment lines and blank lines. */
export function hasContent(message, commentChar = '#') {
  return message.split('\n').some((l) => l.trim() !== '' && !l.startsWith(commentChar))
}

/**
 * Add the trailer to the message file. Returns 'added' or the reason it did
 * not: 'no-session' | 'empty-message'. An existing `Claude-Session:` line is
 * kept as it is (`--if-exists doNothing`).
 */
export function addTrailer(file, env, run = execFileSync) {
  const id = sessionId(env)
  if (!id) return 'no-session'
  if (!hasContent(readFileSync(file, 'utf8'))) return 'empty-message'
  run('git', ['interpret-trailers', '--in-place', '--if-exists', 'doNothing', '--trailer', `${TRAILER_KEY}: ${id}`, file], {
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  return 'added'
}

/** Write the hook shim into `hooksDir`. Returns 'installed' | 'already-installed'; throws on a different hook. */
export function install(hooksDir) {
  const target = path.join(hooksDir, 'prepare-commit-msg')
  if (existsSync(target)) {
    if (readFileSync(target, 'utf8') === HOOK_SHIM) return 'already-installed'
    throw new Error(`${target} already holds a different hook; merge the two by hand`)
  }
  mkdirSync(hooksDir, { recursive: true })
  writeFileSync(target, HOOK_SHIM, { mode: 0o755 })
  return 'installed'
}

function gitHooksDir() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  const configured = (() => {
    try {
      return git('config', '--get', 'core.hooksPath')
    } catch {
      return '' // not set: git exits 1
    }
  })()
  if (configured) throw new Error(`core.hooksPath is set to ${configured}; add the shim there by hand`)
  return path.join(path.resolve(git('rev-parse', '--git-common-dir')), 'hooks')
}

function main() {
  const [arg] = process.argv.slice(2)
  if (arg === 'install') {
    const dir = gitHooksDir()
    console.log(`${install(dir)}: ${path.join(dir, 'prepare-commit-msg')}`)
    return
  }
  if (!arg) throw new Error('usage: session-trailer.mjs <message-file> [source] [sha] | install')
  try {
    addTrailer(arg, process.env)
  } catch (err) {
    // A hook that fails aborts the commit; a missing count line must not.
    console.warn(`session-trailer: no Claude-Session line added (${err.message})`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
