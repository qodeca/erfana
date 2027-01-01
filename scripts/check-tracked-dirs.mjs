// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Fails when a tracked file under a guarded root folder is missing from the
// working tree (#486), or when a file is tracked in a retired folder (#735).
//
// `.vale/` was once deleted from this checkout by the app's own project-tree
// Delete command, and nothing noticed until a tool that needs it broke. It is a
// dot-folder, so a file listing hides it. This runs inside
// `npm run lint`, so a missing folder fails the lint run that follows the loss.
//
// `changelog.d/` is retired: the changelog is written from the Git history at
// release. A branch opened before that can bring a fragment back in its merge.
//
// Only git is asked – no directory walk. When git itself is unavailable the
// check cannot decide, so it warns and passes rather than block an unrelated
// lint run.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const GUARDED = ['.vale']
/** Folders that must not come back, and why. */
export const RETIRED = {
  'changelog.d': 'the changelog is written from the Git history at release',
  '.codex': 'this project has no Codex settings, and the folder can start programs on the computer of who opens it'
}

/** Runs `git ls-files -z` with `args` and returns the paths, repository-relative with `/`. */
function lsFiles(root, args) {
  return execFileSync('git', ['ls-files', '-z', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean)
}

/** Tracked files under `dirs` that are deleted in the working tree, repository-relative with `/`. */
export function deletedTracked(root, dirs = GUARDED) {
  return lsFiles(root, ['--deleted', '--', ...dirs])
}

/** Tracked files under the retired `dirs`. */
export function trackedRetired(root, dirs = Object.keys(RETIRED)) {
  return lsFiles(root, ['--', ...dirs])
}

export function main(root = process.cwd(), dirs = GUARDED, log = console) {
  let missing
  let retired
  try {
    missing = deletedTracked(root, dirs)
    retired = trackedRetired(root)
  } catch (err) {
    const reason = err instanceof Error ? err.message.split('\n')[0] : String(err)
    log.warn(`Tracked-folder check skipped – git is unavailable (${reason}).`)
    return 0
  }
  if (missing.length) {
    log.error(`${missing.length} tracked file(s) missing from ${dirs.join(', ')}:`)
    for (const f of missing) log.error(`  ${f}`)
    log.error(`Restore them with: git restore -- ${dirs.join(' ')}`)
  }
  if (retired.length) {
    log.error(`${retired.length} tracked file(s) in a retired folder:`)
    for (const f of retired) log.error(`  ${f}`)
    for (const [d, why] of Object.entries(RETIRED)) if (retired.some((f) => f.startsWith(`${d}/`))) log.error(`Remove ${d}/ with git rm: ${why}.`)
  }
  if (missing.length || retired.length) return 1
  log.log(`Tracked folders present: ${dirs.join(', ')}.`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  process.exitCode = main(root)
}
