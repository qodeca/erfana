// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { checkElectronPin, readFuseWire, checkOwnPlatform, planChecks, FUSE_SENTINEL, PINNED_FUSE_WIRE, FUSE_BINARY, SHIPPED_PLATFORMS } from './lib/release-supply-chain.mjs'
import { main, checkPlatform } from './release-supply-chain.mjs'

const SHA = (c) => c.repeat(64)
const SERIES = 'c'.repeat(40)
const TAG = 'v46.0.1-erfana.1'
const ASSET = 'electron-v46.0.1-darwin-arm64.zip'
const pkg = (spec) => ({ devDependencies: { electron: spec } })
const pkgLock = (spec, installed = spec) => ({ packages: { '': { devDependencies: { electron: spec } }, 'node_modules/electron': { version: installed } } })
const wire = (version = 1, bits = '101100011') => Buffer.concat([Buffer.from('xx'), Buffer.from(FUSE_SENTINEL, 'latin1'), Buffer.from([version, bits.length]), Buffer.from(bits, 'latin1'), Buffer.from('yy')])

/** Facts of a good own-engine platform; tests break one at a time. */
const good = (over = {}) => ({
  platform: 'darwin-arm64',
  entry: { engine: 'own', tag: TAG, asset: ASSET, sha256: SHA('a'), size: 100 },
  electronVersion: '46.0.1',
  dryRun: false,
  release: { prerelease: false },
  shasumsText: `${SHA('a')} *${ASSET}\n`,
  buildInfo: { tag: TAG, platform: 'darwin-arm64', electron_version: '46.0.1', series_repo_commit: SERIES },
  zip: { sha256: SHA('a'), size: 100 },
  fuse: { ...PINNED_FUSE_WIRE },
  seriesOnMain: 'behind',
  ...over
})

describe('checkElectronPin', () => {
  it('accepts one exact version that the lock file installs', () => {
    expect(checkElectronPin(pkg('44.9.3'), pkgLock('44.9.3'))).toEqual([])
    expect(checkElectronPin(pkg('46.0.0-beta.6'), pkgLock('46.0.0-beta.6'))).toEqual([])
  })
  it.each(['^44.9.0', '~44.9.3', '>=44', '44.x', '*', 'latest'])('refuses the unpinned version "%s"', (spec) => {
    expect(checkElectronPin(pkg(spec), pkgLock(spec, '44.9.3')).join('\n')).toMatch(/a range, not one exact version/)
  })
  it('refuses a lock whose root or installed version differs from package.json', () => {
    expect(checkElectronPin(pkg('44.9.3'), pkgLock('^44.9.0', '44.9.3'))).toEqual([`package-lock.json's root names electron "^44.9.0", package.json "44.9.3"`])
    expect(checkElectronPin(pkg('44.9.3'), pkgLock('44.9.3', '44.9.4'))).toEqual(['package-lock.json installs electron 44.9.4, package.json pins 44.9.3'])
  })
  it('refuses a package.json with no electron', () => {
    expect(checkElectronPin({}, pkgLock('44.9.3'))).toEqual(['package.json names no electron version'])
  })
})

describe('readFuseWire', () => {
  it('reads the version and the wire after the sentinel', () => {
    expect(readFuseWire(wire())).toEqual({ version: 1, wire: '101100011' })
  })
  it('returns null with no sentinel, two sentinels, or a cut-off wire', () => {
    expect(readFuseWire(Buffer.from('no fuses here'))).toBeNull()
    expect(readFuseWire(Buffer.concat([wire(), wire()]))).toBeNull()
    expect(readFuseWire(Buffer.concat([Buffer.from(FUSE_SENTINEL, 'latin1'), Buffer.from([1, 9]), Buffer.from('101')]))).toBeNull()
  })
})

describe('checkOwnPlatform', () => {
  it('passes a stable, untampered build from main with the pinned fuse wire', () => {
    expect(checkOwnPlatform(good())).toEqual([])
    expect(checkOwnPlatform(good({ seriesOnMain: 'identical' }))).toEqual([])
  })
  it('refuses a tampered zip: hash or size differs from the lock', () => {
    expect(checkOwnPlatform(good({ zip: { sha256: SHA('f'), size: 100 } }))).toEqual([`darwin-arm64: ${ASSET} has SHA-256 ${SHA('f')}, the lock pins ${SHA('a')}`])
    expect(checkOwnPlatform(good({ zip: { sha256: SHA('a'), size: 101 } }))).toEqual([`darwin-arm64: ${ASSET} is 101 bytes, the lock pins 100`])
  })
  it('refuses a lock hash the SHASUMS list does not name', () => {
    expect(checkOwnPlatform(good({ shasumsText: `${SHA('e')} *${ASSET}\n` })).join('\n')).toMatch(/SHASUMS256-macos-arm64\.txt lists e{64}/)
    expect(checkOwnPlatform(good({ shasumsText: null })).join('\n')).toMatch(/lists no hash/)
  })
  it('refuses an engine for another Electron version than package.json pins', () => {
    expect(checkOwnPlatform(good({ electronVersion: '44.9.3' }))).toEqual([`darwin-arm64: the lock pins ${TAG} (Electron 46.0.1), package.json pins Electron 44.9.3`])
  })
  it('refuses an engine test build (a GitHub pre-release), unless it is a dry run; the upstream beta itself is fine', () => {
    const beta = good({ entry: { ...good().entry, tag: 'v46.0.0-beta.6-erfana.2' }, electronVersion: '46.0.0-beta.6', buildInfo: { ...good().buildInfo, tag: 'v46.0.0-beta.6-erfana.2', electron_version: '46.0.0-beta.6' }, release: { prerelease: true } })
    expect(checkOwnPlatform(beta)).toEqual([
      'darwin-arm64: v46.0.0-beta.6-erfana.2 is still a GitHub pre-release; promote it before a release ships it'
    ])
    expect(checkOwnPlatform({ ...beta, dryRun: true })).toEqual([])
    expect(checkOwnPlatform({ ...beta, release: { prerelease: false } })).toEqual([])
  })

  it('refuses a build on an upstream alpha or nightly', () => {
    const at = (v) => good({ entry: { ...good().entry, tag: `v${v}-erfana.1` }, electronVersion: v, buildInfo: { ...good().buildInfo, tag: `v${v}-erfana.1`, electron_version: v } })
    expect(checkOwnPlatform(at('46.0.0-alpha.3'))).toEqual(['darwin-arm64: v46.0.0-alpha.3-erfana.1 is built on an upstream alpha.3; a release ships only a stable or beta Electron'])
    expect(checkOwnPlatform(at('47.0.0-nightly.20261201'))).toHaveLength(1)
  })
  it('refuses provenance that does not match: missing BUILD-INFO, wrong tag, or a series commit off main', () => {
    expect(checkOwnPlatform(good({ buildInfo: null }))).toEqual(['darwin-arm64: BUILD-INFO is missing'])
    expect(checkOwnPlatform(good({ buildInfo: { ...good().buildInfo, tag: 'v46.0.1-erfana.0' } }))).toEqual([`darwin-arm64: BUILD-INFO names tag v46.0.1-erfana.0, the lock ${TAG}`])
    expect(checkOwnPlatform(good({ seriesOnMain: 'diverged' }))).toEqual([`darwin-arm64: series commit ${SERIES} is not on erfana-engine main (diverged); build from main`])
    expect(checkOwnPlatform(good({ seriesOnMain: null })).join('\n')).toMatch(/not on erfana-engine main \(not found\)/)
  })
  it('refuses a fuse wire other than the pinned one, or none', () => {
    expect(checkOwnPlatform(good({ fuse: { version: 1, wire: '111100011' } }))).toEqual(['darwin-arm64: fuse wire is v1 "111100011", pinned v1 "101100011"'])
    expect(checkOwnPlatform(good({ fuse: null })).join('\n')).toMatch(/no single fuse wire/)
  })
  it('refuses a tag that is not an erfana-engine tag, and a missing release or zip', () => {
    const errs = checkOwnPlatform(good({ entry: { ...good().entry, tag: 'latest' }, release: null, zip: null })).join('\n')
    expect(errs).toMatch(/"latest" is not an erfana-engine tag/)
    expect(errs).toMatch(/erfana-engine has no release latest/)
    expect(errs).toMatch(/could not be downloaded/)
  })
})

describe('planChecks', () => {
  const lock = { schema: 1, repo: 'qodeca/erfana-engine', platforms: { 'darwin-arm64': good().entry, 'darwin-x64': { engine: 'stock' }, 'linux-x64': good().entry, 'win32-x64': { engine: 'stock' } } }
  it('checks every platform on the own engine, Linux included, and only when the release packages the own engine', () => {
    expect(planChecks({ pkg: pkg('46.0.1'), pkgLock: pkgLock('46.0.1'), engineLock: lock, engine: 'stock' }).ownPlatforms).toEqual([])
    expect(planChecks({ pkg: pkg('46.0.1'), pkgLock: pkgLock('46.0.1'), engineLock: lock, engine: 'own' }).ownPlatforms).toEqual(['darwin-arm64', 'linux-x64'])
  })
  it('ships for macOS, Linux and Windows: a stock entry for any of them stops a release', () => {
    expect(SHIPPED_PLATFORMS).toEqual(['darwin-arm64', 'linux-x64', 'win32-x64'])
    const own = (platform) => ({ ...good().entry, asset: ASSET.replace('darwin-arm64', platform) })
    const all = { ...lock.platforms, ...Object.fromEntries(SHIPPED_PLATFORMS.map((platform) => [platform, own(platform)])) }
    const errors = (platforms) => planChecks({ pkg: pkg('46.0.1'), pkgLock: pkgLock('46.0.1'), engineLock: { ...lock, platforms }, engine: 'own' }).errors
    expect(errors(all)).toEqual([])
    for (const platform of SHIPPED_PLATFORMS) {
      expect(errors({ ...all, [platform]: { engine: 'stock' } })).toEqual([`${platform}: the lock pins no own engine; Erfana ships only on its own engine`])
    }
  })
  it('asks for the own engine only when the release packages it', () => {
    const stock = { ...lock, platforms: { ...lock.platforms, 'linux-x64': { engine: 'stock' } } }
    const errors = (engine) => planChecks({ pkg: pkg('46.0.1'), pkgLock: pkgLock('46.0.1'), engineLock: stock, engine }).errors
    expect(errors('stock')).toEqual([])
    expect(errors('own')).toEqual([
      'linux-x64: the lock pins no own engine; Erfana ships only on its own engine',
      'win32-x64: the lock pins no own engine; Erfana ships only on its own engine'
    ])
  })
  it('reports an invalid engine lock', () => {
    expect(planChecks({ pkg: pkg('46.0.1'), pkgLock: pkgLock('46.0.1'), engineLock: { schema: 2 }, engine: 'stock' }).errors.join('\n')).toMatch(/electron-engine\.lock\.json: schema must be 1/)
  })
})

describe('the prepare step (dry runs against a temporary checkout)', () => {
  let dir
  let zipBytes
  const logs = { out: [], err: [] }
  const out = { log: (m) => logs.out.push(m), error: (m) => logs.err.push(m) }
  const write = (spec, lockSha) => {
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg(spec)))
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(pkgLock(spec, spec.replace(/^[\^~]/, ''))))
    writeFileSync(join(dir, 'electron-engine.lock.json'), JSON.stringify({
      schema: 1, repo: 'qodeca/erfana-engine',
      platforms: { 'darwin-arm64': { ...good().entry, sha256: lockSha, size: zipBytes.length }, 'darwin-x64': { engine: 'stock' }, 'linux-x64': { ...good().entry, asset: ASSET.replace('darwin-arm64', 'linux-x64'), sha256: lockSha, size: zipBytes.length }, 'win32-x64': { ...good().entry, asset: ASSET.replace('darwin-arm64', 'win32-x64'), sha256: lockSha, size: zipBytes.length } }
    }))
  }
  /** Stands in for gh/unzip: serves one fake zip, its SHASUMS line and BUILD-INFO. */
  const fakeIo = (realSha) => ({
    release: () => ({ prerelease: true }),
    download: (_tag, name) => name,
    compare: () => 'behind',
    readFromZip: () => wire(),
    sha256File: async () => createHash('sha256').update(zipBytes).digest('hex'),
    size: () => zipBytes.length,
    readText: (name) => name.startsWith('SHASUMS')
      ? ['darwin-arm64', 'linux-x64', 'win32-x64'].map((platform) => `${realSha} *${ASSET.replace('darwin-arm64', platform)}\n`).join('')
      : JSON.stringify({ ...good().buildInfo, platform: /win32-x64|linux-x64/.exec(name)?.[0] ?? 'darwin-arm64' }),
  })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'supply-test-'))
    zipBytes = wire()
    logs.out.length = 0; logs.err.length = 0
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('passes on a pinned stock release, offline', async () => {
    write('44.9.3', SHA('a'))
    expect(await main(['--engine', 'stock', '--dry-run'], { root: dir, out })).toBe(0)
    expect(logs.out).toEqual(['supply-chain: PASS (Electron 44.9.3 pinned; stock engine, dry run)'])
  })
  it('fails a dry run on an unpinned version', async () => {
    write('^44.9.3', SHA('a'))
    expect(await main(['--engine', 'stock', '--dry-run'], { root: dir, out })).toBe(1)
    expect(logs.err[0]).toMatch(/package\.json pins electron to "\^44\.9\.3" – a range/)
  })
  it('passes a dry run on an untampered own engine, and fails it on a tampered zip hash', async () => {
    const real = createHash('sha256').update(zipBytes).digest('hex')
    write('46.0.1', real)
    expect(await main(['--engine', 'own', '--dry-run'], { root: dir, out, io: fakeIo(real) })).toBe(0)
    write('46.0.1', SHA('0'))
    expect(await main(['--engine', 'own', '--dry-run'], { root: dir, out, io: fakeIo(SHA('0')) })).toBe(1)
    expect(logs.err.join('\n')).toMatch(new RegExp(`${ASSET} has SHA-256 ${real}, the lock pins 0{64}`))
  })
  it('refuses an unknown engine', async () => {
    write('46.0.1', SHA('a'))
    expect(await main(['--engine', 'other'], { root: dir, out })).toBe(1)
    expect(logs.err).toEqual(['--engine must be stock or own, not "other"'])
  })
  it('checks the repository itself: develop pins Electron exactly and its lock is valid', async () => {
    const root = join(import.meta.dirname, '..')
    expect(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).devDependencies.electron).toMatch(/^\d+\.\d+\.\d+/)
    expect(await main(['--engine', 'stock'], { root, out })).toBe(0)
  })
})

describe('the Linux engine files (qodeca/erfana#688)', () => {
  const PLATS = ['darwin-arm64', 'linux-x64', 'win32-x64']
  const asset = (p) => ASSET.replace('darwin-arm64', p)
  const SUMS = 'SHASUMS256-linux-x64.txt'
  const INFO = 'BUILD-INFO-linux-x64.json'
  let dir
  const logs = { out: [], err: [] }
  const out = { log: (m) => logs.out.push(m), error: (m) => logs.err.push(m) }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'supply-linux-'))
    logs.out.length = 0; logs.err.length = 0
    const own = (p) => ({ ...good().entry, asset: asset(p) })
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg('46.0.1')))
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(pkgLock('46.0.1')))
    writeFileSync(join(dir, 'electron-engine.lock.json'), JSON.stringify({
      schema: 1, repo: 'qodeca/erfana-engine',
      platforms: { 'darwin-arm64': own('darwin-arm64'), 'darwin-x64': { engine: 'stock' }, 'linux-x64': own('linux-x64'), 'win32-x64': own('win32-x64') }
    }))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  /** Good files for all three platforms; `fault` breaks only the Linux ones. */
  const run = (fault = {}) => main(['--engine', 'own', '--dry-run'], {
    root: dir, out,
    io: {
      release: () => ({ prerelease: true }),
      download: (_tag, name) => (name === fault.missing ? null : name),
      compare: () => 'behind',
      readFromZip: (zip, inner) => {
        const platform = PLATS.find((p) => zip === asset(p))
        if (inner !== FUSE_BINARY[platform]) return null
        return platform === 'linux-x64' && fault.fuse ? wire(1, fault.fuse) : wire()
      },
      sha256File: async (name) => (name === asset('linux-x64') && fault.sha) || SHA('a'),
      size: (name) => (name === asset('linux-x64') && fault.size) || 100,
      readText: (name) => {
        if (name === SUMS && fault.sums) return fault.sums
        if (name.startsWith('SHASUMS')) return PLATS.map((p) => `${SHA('a')} *${asset(p)}\n`).join('')
        const platform = PLATS.find((p) => name === `BUILD-INFO-${p}.json`)
        return JSON.stringify({ ...good().buildInfo, platform, ...(platform === 'linux-x64' ? fault.info : {}) })
      }
    }
  })

  it('reads the fuses from the program at the root of the Linux zip', () => {
    expect(FUSE_BINARY['linux-x64']).toBe('electron')
  })
  it('passes good files and names Linux in the output', async () => {
    expect(await run()).toBe(0)
    expect(logs.out).toEqual(['supply-chain: PASS (Electron 46.0.1 pinned; own engine on darwin-arm64, linux-x64, win32-x64, dry run)'])
  })
  it.each([
    ['a wrong hash', { sha: SHA('f') }, `linux-x64: ${asset('linux-x64')} has SHA-256 ${SHA('f')}, the lock pins ${SHA('a')}`],
    ['a wrong size', { size: 101 }, `linux-x64: ${asset('linux-x64')} is 101 bytes, the lock pins 100`],
    ['a wrong checksum list', { sums: `${SHA('e')} *${asset('linux-x64')}\n` }, `linux-x64: ${SUMS} lists ${SHA('e')} for ${asset('linux-x64')}, the lock pins ${SHA('a')}`],
    ['a build record of another platform', { info: { platform: 'win32-x64' } }, 'linux-x64: BUILD-INFO names platform win32-x64'],
    ['a wrong fuse', { fuse: '111100011' }, 'linux-x64: fuse wire is v1 "111100011", pinned v1 "101100011"'],
    ['a missing zip', { missing: asset('linux-x64') }, `linux-x64: ${asset('linux-x64')} could not be downloaded`],
    ['a missing checksum list', { missing: SUMS }, `linux-x64: ${SUMS} lists no hash for ${asset('linux-x64')}, the lock pins ${SHA('a')}`],
    ['a missing build record', { missing: INFO }, 'linux-x64: BUILD-INFO is missing']
  ])('fails on %s', async (_name, fault, message) => {
    expect(await run(fault)).toBe(1)
    expect(logs.err).toContain(`supply-chain: ${message}`)
    expect(logs.err.filter((e) => /darwin-arm64:|win32-x64:/.test(e))).toEqual([])
  })
})

describe('checkPlatform', () => {
  it('feeds the downloaded facts into the rules', async () => {
    const zipBytes = wire(1, '111111111')
    const io = {
      release: () => ({ prerelease: false }), download: (_t, n) => n, compare: () => 'behind', readFromZip: () => zipBytes,
      sha256File: async () => SHA('a'), size: () => 100,
      readText: (n) => n.startsWith('SHASUMS') ? `${SHA('a')} *${ASSET}\n` : JSON.stringify(good().buildInfo)
    }
    expect(await checkPlatform({ platform: 'darwin-arm64', entry: good().entry, electronVersion: '46.0.1', dryRun: false, io }))
      .toEqual(['darwin-arm64: fuse wire is v1 "111111111", pinned v1 "101100011"'])
  })
})
