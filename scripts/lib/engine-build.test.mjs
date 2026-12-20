// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { URL, fileURLToPath } from 'node:url'
import { engineBuildOf, resolveEngineBuild, ENGINE_LOCK_FILE, ENGINE_MARKER } from './engine-build.mjs'

const TAG = 'v46.0.0-beta.6-erfana.0'
const SHA = '6'.repeat(64)
const lock = (entry) => JSON.stringify({ schema: 1, repo: 'qodeca/erfana-engine', platforms: { 'linux-x64': entry } })
const OWN = { engine: 'own', tag: TAG, asset: 'electron-v46.0.0-beta.6-linux-x64.zip', sha256: SHA, size: 1 }
const marker = (over = {}) => JSON.stringify({ tag: TAG, asset: OWN.asset, sha256: SHA, ...over })
const run = (over) => resolveEngineBuild({ lockText: lock(OWN), markerText: marker(), distVersion: '46.0.0-beta.6', platformKey: 'linux-x64', ...over })

describe('resolveEngineBuild', () => {
  it('is own when the lock and the install marker agree', () => {
    expect(run()).toEqual({ engine: 'own', tag: TAG, sha256: SHA, electronVersion: '46.0.0-beta.6', reason: `${ENGINE_LOCK_FILE} and the installed marker agree` })
  })
  it.each([
    [{ lockText: null, markerText: null }, /no electron-engine.lock.json/],
    [{ lockText: lock({ engine: 'stock' }), markerText: null }, /pins linux-x64 to stock/],
    [{ platformKey: 'win32-x64', markerText: null }, /pins win32-x64 to nothing/],
    [{ markerText: null }, /not installed/]
  ])('is stock without an own install (%#)', (over, reason) => {
    const r = run(over)
    expect(r.engine).toBe('stock')
    expect(r.sha256).toBeNull()
    expect(r.reason).toMatch(reason)
  })
  it.each([
    [{ markerText: marker({ sha256: 'f'.repeat(64) }) }, /holds .* but electron-engine.lock.json pins/],
    [{ markerText: marker({ tag: 'v46.0.1-erfana.0' }) }, /holds v46.0.1-erfana.0/],
    [{ distVersion: '44.9.3' }, /dist\/version is 44.9.3, but .* is Electron 46.0.0-beta.6/],
    [{ lockText: lock({ engine: 'stock' }) }, /installed but electron-engine.lock.json pins linux-x64 to stock/],
    [{ lockText: null }, /installed but there is no electron-engine.lock.json/],
    [{ lockText: lock({ ...OWN, tag: 'latest' }) }, /is not v<electron version>-erfana/],
    [{ markerText: '{not json' }, /node_modules\/electron\/dist\/.erfana-engine.json is not valid JSON/],
    [{ lockText: '{"platforms":' }, /electron-engine.lock.json is not valid JSON/],
    [{ markerText: null, requireOwn: true }, /ERFANA_REQUIRE_ENGINE=own, but .* pins linux-x64 to v46.0.0-beta.6-erfana.0 and it is not installed/]
  ])('fails the build when the installed engine contradicts the lock (%#)', (over, msg) => {
    expect(() => run(over)).toThrow(msg)
  })
})

describe('engineBuildOf', () => {
  let root
  afterEach(() => root && rmSync(root, { recursive: true, force: true }))
  const checkout = ({ lockText, markerText, version }) => {
    root = mkdtempSync(join(tmpdir(), 'erfana-engine-build-'))
    const dist = join(root, 'node_modules', 'electron', 'dist')
    mkdirSync(dist, { recursive: true })
    if (lockText) writeFileSync(join(root, ENGINE_LOCK_FILE), lockText)
    if (markerText) writeFileSync(join(dist, ENGINE_MARKER), markerText)
    if (version) writeFileSync(join(dist, 'version'), version)
    return root
  }
  it('reads the lock, the marker and dist/version (a leading v and newline are ignored)', () => {
    expect(engineBuildOf(checkout({ lockText: lock(OWN), markerText: marker(), version: 'v46.0.0-beta.6\n' }), 'linux-x64').engine).toBe('own')
  })
  it('is stock on a default install', () => {
    expect(engineBuildOf(checkout({ version: '44.9.3' }), 'linux-x64').engine).toBe('stock')
  })
  it('reads ERFANA_REQUIRE_ENGINE=own: a stock pin still builds stock, an own pin without the engine fails', () => {
    const require = { ERFANA_REQUIRE_ENGINE: 'own' }
    expect(engineBuildOf(checkout({ lockText: lock({ engine: 'stock' }), version: '44.9.3' }), 'linux-x64', require).engine).toBe('stock')
    rmSync(root, { recursive: true, force: true })
    expect(() => engineBuildOf(checkout({ lockText: lock(OWN), version: '44.9.3' }), 'linux-x64', require)).toThrow(/ERFANA_REQUIRE_ENGINE=own/)
    rmSync(root, { recursive: true, force: true })
    expect(engineBuildOf(checkout({ lockText: lock(OWN), version: '44.9.3' }), 'linux-x64', {}).engine).toBe('stock')
  })
  // Test-time identity check (04-security § 4.10 check 2): the engine this checkout has
  // installed agrees with its lock, or the suite fails – the same rule the build applies.
  it('this checkout: the installed engine agrees with the lock', () => {
    const repo = fileURLToPath(new URL('../..', import.meta.url))
    expect(() => engineBuildOf(repo)).not.toThrow()
  })
})
