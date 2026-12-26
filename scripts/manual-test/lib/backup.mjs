// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
// Keeps the settings and the saved keys of the tester. The files are copied and never read or printed.
// The first copy always wins: a second backup would save the changes of the tests.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const isKept = (name) => name === 'settings.json' || name.endsWith('-api-key.enc')
const listed = (dir) => (existsSync(dir) ? readdirSync(dir).filter(isKept) : [])

export const backupDir = (erfana) => `${erfana}.before-test`
export const savedKeys = (erfana) => listed(erfana).filter((n) => n.endsWith('.enc'))

/** An empty folder to collect the copies in: files of a stopped run would come back as if they were current. */
function emptyStaging(path) {
  const found = lstatSync(path, { throwIfNoEntry: false })
  if (found) {
    const ours = found.isDirectory() && readdirSync(path, { withFileTypes: true }).every((e) => e.isFile() && isKept(e.name))
    if (!ours) throw new Error(`${path} is not a folder of this tool. Nothing was changed. Move it away and try again.`)
    rmSync(path, { recursive: true })
  }
  mkdirSync(path, { recursive: true, mode: 0o700 })
}

export function backup(erfana) {
  const to = backupDir(erfana)
  if (existsSync(to)) return [`ok       a backup is already there and stays as it is: ${to}`]
  const partial = `${to}.partial`
  emptyStaging(partial)
  const names = listed(erfana)
  for (const n of names) copyFileSync(join(erfana, n), join(partial, n))
  renameSync(partial, to)
  return [`ok       ${names.length} file(s) copied to ${to}`]
}

/** `say` gets the warning before the first write. */
export function restore(erfana, say = console.log) {
  const from = backupDir(erfana)
  if (!existsSync(from)) throw new Error('there is no backup. Nothing was changed.')
  say('NOTE     Close Erfana first. An open Erfana writes its own settings over these files.')
  mkdirSync(erfana, { recursive: true, mode: 0o700 })
  const saved = listed(from)
  const out = saved.map((n) => {
    copyFileSync(join(from, n), join(erfana, n))
    return `ok       ${n} is back`
  })
  for (const n of listed(erfana).filter((x) => !saved.includes(x))) {
    out.push(`LOOK     ${n} was not there before the tests. A person decides: remove it in Erfana, or keep it.`)
  }
  let done = `${from}.restored`
  for (let i = 2; existsSync(done); i++) done = `${from}.restored-${i}`
  renameSync(from, done)
  out.push(`ok       the backup stays in ${done}. Delete it when Erfana works.`)
  out.push(`ok       to restore it again, rename it to ${from} and run: npm run manual -- restore`)
  return out
}
