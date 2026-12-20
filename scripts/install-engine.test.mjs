// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
/* global Response -- Node 24+ global */
import { installEngine, platformPath } from './install-engine.mjs'
import { formatLock } from './lib/engine-lock.mjs'

const ZIP = Buffer.from('pretend this is an Electron zip')
const sha = (b) => createHash('sha256').update(b).digest('hex')
const TAG = 'v46.0.0-beta.6-erfana.0'
const ASSET = 'electron-v46.0.0-beta.6-linux-x64.zip'
const lockWith = (entry) => formatLock({ schema: 1, repo: 'qodeca/erfana-engine', platforms: { 'linux-x64': entry, 'win32-x64': { engine: 'stock' } } })
const OWN = { engine: 'own', tag: TAG, asset: ASSET, sha256: sha(ZIP), size: ZIP.length }

let base, electronDir, tmpRoot, dist
const calls = { fetch: [], extract: [], stock: [] }
const fetchOk = async (url) => { calls.fetch.push(url); return new Response(ZIP, { status: 200 }) }
const fetchStatus = (status) => async (url) => { calls.fetch.push(url); return new Response('nope', { status }) }
// stands in for the zip extractor: writes an Electron-shaped folder
const extractOk = async (zip, dir) => { calls.extract.push({ zip, dir, bytes: readFileSync(zip) }); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'electron'), 'bin'); writeFileSync(join(dir, 'version'), '46.0.0-beta.6') }
const run = (over = {}) => installEngine({
  env: { ERFANA_ENGINE: 'own' }, platformKey: 'linux-x64', lockText: lockWith(OWN), electronDir, fetchImpl: fetchOk,
  extract: extractOk, runStock: (d) => calls.stock.push(d), tmpRoot, log: () => {}, ...over
})
/** Nothing unpacked: no dist, no staging folder, no temp download left behind. */
const expectNothingUnpacked = () => {
  expect(existsSync(dist)).toBe(false)
  expect(existsSync(join(electronDir, 'dist.erfana-staging'))).toBe(false)
  expect(existsSync(join(electronDir, 'path.txt'))).toBe(false)
  expect(readdirSync(tmpRoot)).toEqual([])
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'erfana-install-engine-'))
  electronDir = join(base, 'electron'); tmpRoot = join(base, 'tmp'); dist = join(electronDir, 'dist')
  mkdirSync(electronDir); mkdirSync(tmpRoot)
  for (const k in calls) calls[k] = []
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('switch', () => {
  it('does nothing unless ERFANA_ENGINE=own (default npm ci unchanged)', async () => {
    for (const env of [{}, { ERFANA_ENGINE: 'stock' }, { ERFANA_ENGINE: '1' }]) expect(await run({ env, lockText: '{ broken' })).toEqual({ result: 'off' })
    expect(calls.fetch).toEqual([])
    expect(readdirSync(electronDir)).toEqual([])
  })
})

describe('own entry', () => {
  it('downloads by tag, checks the hash, unpacks into dist and writes path.txt', async () => {
    expect(await run()).toEqual({ result: 'installed' })
    expect(calls.fetch).toEqual([`https://github.com/qodeca/erfana-engine/releases/download/${TAG}/${ASSET}`])
    expect(calls.extract[0].bytes.equals(ZIP)).toBe(true)
    expect(readFileSync(join(dist, 'electron'), 'utf8')).toBe('bin')
    expect(readFileSync(join(electronDir, 'path.txt'), 'utf8')).toBe('electron')
    expect(JSON.parse(readFileSync(join(dist, '.erfana-engine.json'), 'utf8'))).toEqual({ tag: TAG, asset: ASSET, sha256: OWN.sha256 })
    expect(existsSync(join(electronDir, 'dist.erfana-staging'))).toBe(false)
    expect(readdirSync(tmpRoot)).toEqual([])
  })
  it('replaces an earlier (stock) dist', async () => {
    mkdirSync(dist); writeFileSync(join(dist, 'old-file'), 'x')
    await run()
    expect(existsSync(join(dist, 'old-file'))).toBe(false)
  })
  it('skips the download when the same build is already installed', async () => {
    await run(); calls.fetch = []
    expect(await run()).toEqual({ result: 'already-installed' })
    expect(calls.fetch).toEqual([])
  })
  it('a wrong hash fails the install and leaves no unpacked files', async () => {
    await expect(run({ lockText: lockWith({ ...OWN, sha256: 'f'.repeat(64) }) })).rejects.toThrow(/does not match electron-engine.lock.json: expected sha256 f{64}.*nothing was unpacked/)
    expect(calls.extract).toEqual([])
    expectNothingUnpacked()
  })
  it('a wrong size fails the same way', async () => {
    await expect(run({ lockText: lockWith({ ...OWN, size: ZIP.length + 1 }) })).rejects.toThrow(/does not match/)
    expect(calls.extract).toEqual([])
    expectNothingUnpacked()
  })
  it('a wrong hash keeps an existing dist untouched', async () => {
    mkdirSync(dist); writeFileSync(join(dist, 'keep'), 'x'); writeFileSync(join(electronDir, 'path.txt'), 'electron')
    await expect(run({ lockText: lockWith({ ...OWN, sha256: 'f'.repeat(64) }) })).rejects.toThrow(/does not match/)
    expect(readFileSync(join(dist, 'keep'), 'utf8')).toBe('x')
  })
  it('a missing asset fails with a clear message', async () => {
    await expect(run({ fetchImpl: fetchStatus(404) })).rejects.toThrow(`release ${TAG} on qodeca/erfana-engine has no asset ${ASSET} (HTTP 404) – check electron-engine.lock.json and the release`)
    expectNothingUnpacked()
  })
  it('another HTTP error fails with its status', async () => {
    await expect(run({ fetchImpl: fetchStatus(503) })).rejects.toThrow(/download of .* failed \(HTTP 503\)/)
    expectNothingUnpacked()
  })
  it('a failed unpack leaves no staging folder', async () => {
    await expect(run({ extract: async (zip, dir) => { mkdirSync(dir); writeFileSync(join(dir, 'half'), ''); throw new Error('bad zip') } })).rejects.toThrow('bad zip')
    expectNothingUnpacked()
  })
  it('a zip without the Electron executable is refused', async () => {
    await expect(run({ extract: async (zip, dir) => { mkdirSync(dir) } })).rejects.toThrow(/has no electron – not an Electron build for linux-x64/)
    expectNothingUnpacked()
  })
})

describe('stock entry and lock problems', () => {
  it('runs the normal Electron download', async () => {
    expect(await run({ platformKey: 'win32-x64' })).toEqual({ result: 'stock' })
    expect(calls.stock).toEqual([electronDir])
    expect(calls.fetch).toEqual([])
  })
  it('removes a dist that an own install left before the stock download', async () => {
    await run()
    await run({ platformKey: 'win32-x64' })
    expect(existsSync(dist)).toBe(false)
    expect(existsSync(join(electronDir, 'path.txt'))).toBe(false)
  })
  it('keeps a stock dist (no marker) for the stock download to judge', async () => {
    mkdirSync(dist); writeFileSync(join(dist, 'version'), '44.9.3')
    await run({ platformKey: 'win32-x64' })
    expect(existsSync(join(dist, 'version'))).toBe(true)
  })
  it('fails on a platform with no entry', async () => {
    await expect(run({ platformKey: 'darwin-x64' })).rejects.toThrow('electron-engine.lock.json has no entry for darwin-x64')
  })
  it('fails on an invalid lock', async () => {
    await expect(run({ lockText: lockWith({ ...OWN, tag: 'latest' }) })).rejects.toThrow(/is not valid/)
  })
  it('logs what it does', async () => {
    const log = vi.fn()
    await run({ log })
    expect(log.mock.calls.map((c) => c[0])).toEqual([`linux-x64: downloading ${ASSET} from qodeca/erfana-engine ${TAG}`, `linux-x64: installed ${TAG} (sha256 ${OWN.sha256})`])
  })
})

describe('platformPath', () => {
  it('matches the electron package install.js', () => {
    expect(platformPath('darwin-arm64')).toBe('Electron.app/Contents/MacOS/Electron')
    expect(platformPath('linux-x64')).toBe('electron')
    expect(platformPath('win32-x64')).toBe('electron.exe')
    expect(() => platformPath('aix-ppc64')).toThrow(/no Electron build/)
  })
})
