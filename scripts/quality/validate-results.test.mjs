// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { validateFiles } from './validate-results.mjs'

const VALID = {
  schema: 'erfana.quality-result',
  schemaVersion: 1,
  row: 'K0',
  scenario: null,
  identity: {
    config: 'C0',
    tabEngine: 'view',
    engine: { kind: 'stock', tag: null, sha256: null, reason: 'no install marker' },
    versions: { electron: '44.9.3', chrome: '152.0.7977.167', node: '24.22.0', v8: '15.2' },
    os: { key: 'mac', platform: 'darwin', arch: 'arm64', release: '27.2.0', version: '27.2' },
    app: { version: '0.24.1', commit: null },
    surfaceEmbedPresent: null,
    outlineCdpPresent: null,
    screenLocked: false,
    frontApp: 'Electron',
    capturedAt: '2026-12-20T10:00:00.000Z'
  },
  machine: {},
  startedAt: '2026-12-20T10:00:00.000Z',
  finishedAt: '2026-12-20T10:01:00.000Z',
  data: {},
  verdict: { status: 'recorded', notes: [] }
}

let dir
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

function capture() {
  const lines = { log: [], error: [] }
  return { lines, out: { log: (l) => lines.log.push(l), error: (l) => lines.error.push(l) } }
}

describe('validateFiles', () => {
  it('passes a valid file and fails a broken one, naming the problem', () => {
    dir = mkdtempSync(join(tmpdir(), 'quality-results-'))
    const good = join(dir, 'mac-K0.json')
    const bad = join(dir, 'bad.json')
    const notJson = join(dir, 'nope.json')
    writeFileSync(good, JSON.stringify(VALID))
    writeFileSync(bad, JSON.stringify({ ...VALID, row: 'Z9' }))
    writeFileSync(notJson, '{')
    const { lines, out } = capture()
    expect(validateFiles([good], out)).toBe(0)
    expect(lines.log).toEqual(['mac-K0.json: valid (K0, C0, recorded)'])
    expect(validateFiles([good, bad, notJson], out)).toBe(1)
    expect(lines.error).toContainEqual(expect.stringMatching(/bad\.json: row: /))
    expect(lines.error).toContainEqual(expect.stringMatching(/nope\.json: /))
  })

  it('asks for files when given none', () => {
    const { lines, out } = capture()
    expect(validateFiles([], out)).toBe(2)
    expect(lines.error[0]).toMatch(/^usage: /)
  })
})
