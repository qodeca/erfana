// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A private temporary folder for downloaded artifacts and release files.
 * The suite only ever removes a folder it made itself.
 */
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const SAFE_NAME = /^[A-Za-z0-9._+-]+$/

/** Whether `name` is a plain file name, safe to join to the scratch folder and to use as a gh pattern. */
export const isSafeName = (name) => SAFE_NAME.test(name) && name !== '.' && name !== '..'

export function makeScratch(prefix = 'erfana-redteam-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  const at = (name) => {
    if (!isSafeName(name)) throw new Error(`unsafe file name ${JSON.stringify(name)}`)
    return path.join(dir, name)
  }
  return {
    dir,
    path: at,
    write: (name, content) => writeFileSync(at(name), content),
    size: (name) => statSync(at(name)).size,
    sha256: (name) => createHash('sha256').update(readFileSync(at(name))).digest('hex'),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  }
}
