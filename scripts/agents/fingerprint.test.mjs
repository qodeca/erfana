// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fingerprint, lastRecords, recordFingerprints } from './fingerprint.mjs'

const sha = (text) => createHash('sha256').update(text).digest('hex')

describe('managed-settings fingerprint', () => {
  let dir
  let file
  let log
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-fp-'))
    file = path.join(dir, 'managed-settings.json')
    log = path.join(dir, 'fingerprints.jsonl')
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  const record = (now) => recordFingerprints({ files: [file], logPath: log, slot: 'lead', sessionId: 's1', now })

  it('records the SHA-256 at each start and flags a change against the previous record', () => {
    fs.writeFileSync(file, '{"a":1}')
    expect(record(0)[0]).toMatchObject({ file, sha256: sha('{"a":1}'), changed: false, slot: 'lead', sessionId: 's1' })
    expect(record(1)[0].changed).toBe(false)
    fs.writeFileSync(file, '{"a":2}')
    expect(record(2)[0]).toMatchObject({ sha256: sha('{"a":2}'), changed: true })
    expect(fs.readFileSync(log, 'utf8').trim().split('\n')).toHaveLength(3)
  })

  it('records a missing file as missing, and its removal as a change', () => {
    fs.writeFileSync(file, 'x')
    record(0)
    fs.rmSync(file)
    expect(record(1)[0]).toMatchObject({ sha256: null, error: 'missing', changed: true })
    expect(fingerprint(path.join(dir, 'never'))).toEqual({ sha256: null, error: 'missing' })
  })

  it('skips a torn last line in the log', () => {
    fs.writeFileSync(log, `${JSON.stringify({ file, sha256: 'abc' })}\n{"file":`)
    expect(lastRecords(log).get(file).sha256).toBe('abc')
  })

  it('writes nothing when no files are configured', () => {
    expect(recordFingerprints({ files: [], logPath: log, slot: 'lead', sessionId: 's', now: 0 })).toEqual([])
    expect(fs.existsSync(log)).toBe(false)
  })
})
