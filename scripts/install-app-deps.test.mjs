// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { electronAbi, installAppDeps, ownEngine } from './install-app-deps.mjs'

let base, electronDir, dist
const calls = { stock: 0, own: [], abi: [] }
const run = (over = {}) => installAppDeps({
  env: { ERFANA_ENGINE: 'own' }, projectDir: base, electronDir,
  readAbi: (exe) => { calls.abi.push(exe); return '154' },
  runStock: () => { calls.stock += 1 }, runOwn: async (target, dir) => { calls.own.push({ target, dir }) }, log: () => {},
  hasBuilder: () => true, ...over
})
/** An own build as scripts/install-engine.mjs leaves it: its marker and its version file. */
const ownDist = (version = '46.0.0-beta.6') => {
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, '.erfana-engine.json'), '{}')
  if (version !== null) writeFileSync(join(dist, 'version'), `${version}\n`)
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'erfana-install-app-deps-'))
  electronDir = join(base, 'electron'); dist = join(electronDir, 'dist')
  calls.stock = 0; calls.own = []; calls.abi = []
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('installAppDeps', () => {
  it('stock Electron: runs electron-builder install-app-deps, unchanged', async () => {
    expect(await run({ env: {} })).toEqual({ result: 'stock' })
    expect(calls).toEqual({ stock: 1, own: [], abi: [] })
  })

  it('ERFANA_ENGINE=own without an own build in dist (a stock lock entry): the stock path', async () => {
    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, 'version'), '44.9.3')
    expect(await run()).toEqual({ result: 'stock' })
    expect(calls.stock).toBe(1)
  })

  it('an own build without ERFANA_ENGINE=own: the stock path', async () => {
    ownDist()
    expect(await run({ env: {} })).toEqual({ result: 'stock' })
    expect(calls.own).toEqual([])
  })

  it("the own build: rebuilds for its dist/version and the ABI the build reports, never the stock package's", async () => {
    ownDist()
    expect(await run()).toEqual({ result: 'own', version: '46.0.0-beta.6', abi: '154' })
    expect(calls.stock).toBe(0)
    expect(calls.own).toEqual([{ target: { version: '46.0.0-beta.6', abi: '154' }, dir: base }])
    expect(calls.abi).toEqual([join(dist, process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron')])
  })

  it('ERFANA_E2E_STOCK_ELECTRON (the C3 lane): stock Electron of another line is built for its dist/version and reported ABI', async () => {
    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, 'version'), '46.0.0-beta.6\n')
    expect(await run({ env: { ERFANA_E2E_STOCK_ELECTRON: '46.0.0-beta.6' } })).toEqual({ result: 'stock-pinned', version: '46.0.0-beta.6', abi: '154' })
    expect(calls.stock).toBe(0)
    expect(calls.own).toEqual([{ target: { version: '46.0.0-beta.6', abi: '154' }, dir: base }])
  })

  it('ERFANA_E2E_STOCK_ELECTRON never takes over an own build, and needs dist/version', async () => {
    ownDist()
    expect(await run({ env: { ERFANA_E2E_STOCK_ELECTRON: '46.0.0-beta.6' } })).toEqual({ result: 'stock' })
    rmSync(dist, { recursive: true, force: true })
    mkdirSync(dist, { recursive: true })
    await expect(run({ env: { ERFANA_E2E_STOCK_ELECTRON: '46.0.0-beta.6' } })).rejects.toThrow(/version is missing/)
  })

  it('an own build without dist/version, or with junk in it, fails instead of building for a guess', async () => {
    ownDist(null)
    await expect(run()).rejects.toThrow(/version is missing/)
    writeFileSync(join(dist, 'version'), 'not a version')
    await expect(run()).rejects.toThrow(/not an Electron version/)
    expect(calls.own).toEqual([])
  })

  it('no electron-builder installed: says so and rebuilds nothing, on either engine', async () => {
    const lines = []
    expect(await run({ env: {}, hasBuilder: () => false, log: (m) => lines.push(m) })).toEqual({ result: 'no-builder' })
    ownDist()
    expect(await run({ hasBuilder: () => false, log: (m) => lines.push(m) })).toEqual({ result: 'no-builder' })
    expect(calls).toEqual({ stock: 0, own: [], abi: [] })
    expect(lines).toEqual(Array(2).fill('electron-builder is not installed: native modules were not rebuilt'))
  })

  it('a failed rebuild fails the install', async () => {
    ownDist()
    await expect(run({ runOwn: async () => { throw new Error('node-gyp failed') } })).rejects.toThrow('node-gyp failed')
  })
})

describe('ownEngine', () => {
  it('names the executable for the platform', () => {
    ownDist()
    expect(ownEngine({ env: { ERFANA_ENGINE: 'own' }, electronDir, platformKey: 'win32-x64' })).toEqual({ version: '46.0.0-beta.6', exe: join(dist, 'electron.exe') })
    expect(ownEngine({ env: { ERFANA_ENGINE: 'own' }, electronDir, platformKey: 'linux-x64' })?.exe).toBe(join(dist, 'electron'))
  })
})

describe('electronAbi', () => {
  it('reads process.versions.modules with ELECTRON_RUN_AS_NODE=1', () => {
    let seen
    const abi = electronAbi('/x/electron', (exe, args, opts) => { seen = { exe, args, node: opts.env.ELECTRON_RUN_AS_NODE }; return { status: 0, stdout: '154\n', stderr: '' } })
    expect(abi).toBe('154')
    expect(seen).toEqual({ exe: '/x/electron', args: ['-p', 'process.versions.modules'], node: '1' })
  })

  it('fails on a non-zero exit or output that is not a number', () => {
    expect(() => electronAbi('/x/electron', () => ({ status: 1, stdout: '', stderr: 'boom' }))).toThrow(/exit 1\): boom/)
    expect(() => electronAbi('/x/electron', () => ({ status: 0, stdout: 'v154', stderr: '' }))).toThrow(/could not read the ABI/)
  })
})
