// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { identityProblems, resultFileName, validateResult, RESULT_SCHEMA_ID } from './result-schema.mjs'

const SHA = 'c'.repeat(64)
const TAG = 'v46.0.0-beta.6-erfana.0'

/** A valid C0 identity on macOS; `over` replaces top-level keys. */
const identity = (over = {}) => ({
  config: 'C0',
  tabEngine: 'view',
  engine: { kind: 'stock', tag: null, sha256: null, reason: 'no install marker' },
  versions: { electron: '44.9.3', chrome: '152.0.7977.167', node: '24.22.0', v8: '15.2.1-electron.0' },
  os: { key: 'mac', platform: 'darwin', arch: 'arm64', release: '27.2.0', version: '27.2' },
  app: { version: '0.24.1', commit: '53147e6d' },
  surfaceEmbedPresent: null,
  outlineCdpPresent: null,
  screenLocked: false,
  frontApp: 'Electron',
  capturedAt: '2026-12-20T10:00:00.000Z',
  ...over
})

const OWN = { kind: 'own', tag: TAG, sha256: SHA, reason: 'lock and marker agree' }

const result = (over = {}) => ({
  schema: RESULT_SCHEMA_ID,
  schemaVersion: 1,
  row: 'P9',
  scenario: 'S2',
  identity: identity(),
  machine: { platform: 'darwin-arm64', cores: 12 },
  startedAt: '2026-12-20T10:00:00.000Z',
  finishedAt: '2026-12-20T10:07:00.000Z',
  data: { samples: [] },
  verdict: { status: 'recorded', notes: ['C0 baseline'] },
  ...over
})

const problemsOf = (value) => {
  const checked = validateResult(value)
  return checked.ok ? [] : checked.problems
}

describe('result schema', () => {
  it('accepts a consistent C0, C1 and C2 result', () => {
    expect(validateResult(result()).ok).toBe(true)
    const c1 = identity({ config: 'C1', tabEngine: 'webview', engine: OWN, surfaceEmbedPresent: true, outlineCdpPresent: true })
    expect(validateResult(result({ identity: c1 })).ok).toBe(true)
    expect(validateResult(result({ identity: identity({ config: 'C2', engine: OWN }) })).ok).toBe(true)
  })

  it('requires the identity block and every field in it', () => {
    const noIdentity = result()
    delete noIdentity.identity
    expect(problemsOf(noIdentity)).toContainEqual(expect.stringMatching(/^identity: /))
    for (const key of ['config', 'tabEngine', 'engine', 'versions', 'os', 'app', 'screenLocked', 'frontApp', 'capturedAt']) {
      const partial = identity()
      delete partial[key]
      expect(problemsOf(result({ identity: partial })), key).toContainEqual(expect.stringMatching(new RegExp(`^identity\\.${key}: `)))
    }
  })

  it('rejects unknown keys in the envelope and the identity (no silent typos)', () => {
    expect(problemsOf(result({ verdcit: 'pass' }))).toContainEqual(expect.stringMatching(/verdcit/))
    expect(problemsOf(result({ identity: identity({ screenlocked: false }) }))).toContainEqual(expect.stringMatching(/screenlocked/))
  })

  it.each([
    ['electron version', { versions: { electron: 'stock', chrome: '1.2.3', node: '24.0.0', v8: 'x' } }, /identity\.versions\.electron/],
    ['SHA-256 shape', { engine: { ...OWN, sha256: 'abc' }, config: 'C2' }, /identity\.engine\.sha256/],
    ['OS key', { os: { key: 'macos', platform: 'darwin', arch: 'arm64', release: '1', version: null } }, /identity\.os\.key/],
    ['capture time', { capturedAt: 'yesterday' }, /identity\.capturedAt/],
    ['app commit', { app: { version: '0.24.1', commit: 'not-a-sha' } }, /identity\.app\.commit/]
  ])('rejects a malformed %s', (_name, over, pattern) => {
    expect(problemsOf(result({ identity: identity(over) }))).toContainEqual(expect.stringMatching(pattern))
  })

  it.each([
    ['C0 on the own engine', identity({ engine: OWN }), /C0 needs the stock engine/],
    ['C1 on the native view', identity({ config: 'C1', engine: OWN }), /C1 needs the webview tab engine/],
    ['C2 on stock', identity({ config: 'C2' }), /C2 needs the own engine/],
    ['own engine without its hash', identity({ config: 'C2', engine: { ...OWN, sha256: null } }), /lock tag and zip SHA-256/],
    ['<webview> without Surface Embed', identity({ config: 'C1', tabEngine: 'webview', engine: OWN, surfaceEmbedPresent: false }), /Surface Embed present/],
    ['a locked screen', identity({ screenLocked: true }), /screen was locked/],
    ['os key against platform', identity({ os: { key: 'win', platform: 'darwin', arch: 'arm64', release: '1', version: null } }), /does not match platform/]
  ])('a run with %s must be void', (_name, id, pattern) => {
    expect(identityProblems(id)).toContainEqual(expect.stringMatching(pattern))
    expect(problemsOf(result({ identity: id }))).toContainEqual(expect.stringMatching(/verdict\.status: identity problems require the verdict void/))
    expect(validateResult(result({ identity: id, verdict: { status: 'void', notes: ['identity mismatch'] } })).ok).toBe(true)
  })

  it('has no identity problems for a consistent identity', () => {
    expect(identityProblems(identity())).toEqual([])
  })

  it('rejects a bad row id, verdict, empty note and a finish before the start', () => {
    expect(problemsOf(result({ row: 'X1' }))).toContainEqual(expect.stringMatching(/^row: /))
    expect(problemsOf(result({ verdict: { status: 'ok', notes: [] } }))).toContainEqual(expect.stringMatching(/^verdict\.status: /))
    expect(problemsOf(result({ verdict: { status: 'pass', notes: [''] } }))).toContainEqual(expect.stringMatching(/^verdict\.notes\.0: /))
    expect(problemsOf(result({ finishedAt: '2026-12-20T09:00:00.000Z' }))).toContainEqual('finishedAt: finishedAt is before startedAt')
  })

  it('rejects a wrong schema id or version', () => {
    expect(problemsOf(result({ schema: 'other' }))).toContainEqual(expect.stringMatching(/^schema: /))
    expect(problemsOf(result({ schemaVersion: 2 }))).toContainEqual(expect.stringMatching(/^schemaVersion: /))
  })

  it('reports a non-object as a root problem', () => {
    expect(problemsOf(null)).toEqual([expect.stringMatching(/^\(root\): /)])
  })
})

describe('resultFileName', () => {
  it('names files as plan § 3.3 rule 5 does', () => {
    expect(resultFileName({ os: 'mac', config: 'C0', row: 'K8' })).toBe('mac-C0-K8.json')
    expect(resultFileName({ os: 'win', config: null, row: 'K0' })).toBe('win-K0.json')
    expect(resultFileName({ os: 'lin', config: 'C1', row: 'K1', suffix: 'ja' })).toBe('lin-C1-K1-ja.json')
  })

  it.each([
    [{ os: 'macos', config: 'C0', row: 'K8' }, /unknown OS key/],
    [{ os: 'mac', config: 'C3', row: 'K8' }, /unknown config/],
    [{ os: 'mac', config: 'C0', row: '../K8' }, /not a row id/],
    [{ os: 'mac', config: 'C0', row: 'K8', suffix: '../x' }, /suffix must be/]
  ])('refuses %o', (parts, pattern) => {
    expect(() => resultFileName(parts)).toThrow(pattern)
  })
})
