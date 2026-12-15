// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Managed-settings fingerprint (operating model v4, section 5 "Local
 * guardrails", finding G29): at every session start the supervisor records
 * the SHA-256 of each guard file the owner installed under
 * `C:\Program Files\ClaudeCode\`, so a change shows in the monthly report.
 *
 * The record is agent-made, so it is a deterrent, not proof (plan section 5).
 * One JSON line per file per start, appended to `fingerprints.jsonl`:
 *   { at, slot, sessionId, file, sha256 | null, changed }
 * `sha256` is null when the file is missing or unreadable (`error` says
 * why); `changed` is true when the value differs from the file's previous
 * record, and false for a file's first record.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'

export const FINGERPRINT_LOG = 'fingerprints.jsonl'

/** SHA-256 of `file`, or null with the reason. */
export function fingerprint(file) {
  try {
    return { sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') }
  } catch (err) {
    return { sha256: null, error: err.code === 'ENOENT' ? 'missing' : err.code || err.message }
  }
}

/** The latest record per file in the log at `logPath`. */
export function lastRecords(logPath) {
  const last = new Map()
  let text = ''
  try {
    text = fs.readFileSync(logPath, 'utf8')
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line)
      last.set(r.file, r)
    } catch {
      // A torn last line (power cut mid-write) is skipped, not fatal.
    }
  }
  return last
}

/** Fingerprint `files`, append one line each to `logPath`, and return the records. */
export function recordFingerprints({ files, logPath, slot, sessionId, now }) {
  const previous = lastRecords(logPath)
  const records = files.map((file) => {
    const fp = fingerprint(file)
    const before = previous.get(file)
    return { at: new Date(now).toISOString(), slot, sessionId, file, ...fp, changed: before ? before.sha256 !== fp.sha256 : false }
  })
  if (records.length) fs.appendFileSync(logPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  return records
}
