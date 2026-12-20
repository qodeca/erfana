// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { URL } from 'node:url'
/* global Response -- Node 24+ global */
import {
  parseTag, assetName, shasumsName, parseShasums, validateLock, formatLock, setEntry, buildPinEntry, PLATFORMS, LOCK_FILE
} from './lib/engine-lock.mjs'
import { main, pin, fetchRelease } from './engine-lock.mjs'

const SHA = (c) => c.repeat(64)
const own = (platform, tag = 'v46.0.0-beta.6-erfana.0', sha = SHA('a'), size = 100) => ({
  engine: 'own', tag, asset: assetName(parseTag(tag).electronVersion, platform), sha256: sha, size
})
const LOCK = {
  schema: 1,
  repo: 'qodeca/erfana-engine',
  platforms: { 'darwin-arm64': own('darwin-arm64'), 'darwin-x64': { engine: 'stock' }, 'linux-x64': own('linux-x64', undefined, SHA('b')), 'win32-x64': own('win32-x64', undefined, SHA('c')) }
}
const withPlat = (key, entry) => ({ ...LOCK, platforms: { ...LOCK.platforms, [key]: entry } })

describe('parseTag', () => {
  it('reads 46.0.1-erfana.1 as a stable 46.0.1, not a beta', () => {
    expect(parseTag('v46.0.1-erfana.1')).toEqual({ electronVersion: '46.0.1', major: 46, upstreamPrerelease: null, prerelease: false, rev: 1 })
  })
  it('reads an upstream beta as a pre-release', () => {
    expect(parseTag('v46.0.0-beta.6-erfana.0')).toMatchObject({ electronVersion: '46.0.0-beta.6', upstreamPrerelease: 'beta.6', prerelease: true, rev: 0 })
  })
  it.each(['latest', 'v46.0.1', 'v46.0.1-erfana', '46.0.1-erfana.1', 'v46.0.1-rc.1-erfana.0', 'v46.0.1-erfana.1 '])('rejects %j', (t) => {
    expect(parseTag(t)).toBeNull()
  })
})

describe('names', () => {
  it('builds the asset and checksum-list names the build scripts publish', () => {
    expect(assetName('46.0.1', 'win32-x64')).toBe('electron-v46.0.1-win32-x64.zip')
    expect(shasumsName('darwin-arm64')).toBe('SHASUMS256-macos-arm64.txt')
    expect(shasumsName('linux-x64')).toBe('SHASUMS256-linux-x64.txt')
    expect(shasumsName('win32-x64')).toBe('SHASUMS256-windows-x64.txt')
  })
  it('parses binary-mode and text-mode checksum lines and skips the rest', () => {
    const m = parseShasums(`${SHA('a')} *a.zip\r\n${SHA('b')}  b.zip\nnot a line\n`)
    expect([...m]).toEqual([['a.zip', SHA('a')], ['b.zip', SHA('b')]])
  })
})

describe('validateLock', () => {
  it('accepts own and stock entries', () => expect(validateLock(LOCK)).toEqual([]))
  it('accepts the committed lock', () => expect(validateLock(JSON.parse(readFileSync(new URL(`../${LOCK_FILE}`, import.meta.url), 'utf8')))).toEqual([]))
  it.each([
    [null, /not a JSON object/],
    [[], /not a JSON object/],
    [{ ...LOCK, schema: 2 }, /schema must be 1/],
    [{ ...LOCK, repo: 'electron/electron' }, /repo must be/],
    [{ ...LOCK, platforms: [] }, /platforms must be an object/],
    [withPlat('linux-arm64', { engine: 'stock' }), /unknown platform "linux-arm64"/],
    [withPlat('linux-x64', 'own'), /platforms.linux-x64 must be an object/],
    [withPlat('linux-x64', { engine: 'stock', tag: 'v46.0.1-erfana.1' }), /stock entry has no other fields, found tag/],
    [withPlat('linux-x64', { engine: 'custom' }), /engine must be "own" or "stock"/],
    [withPlat('linux-x64', { ...own('linux-x64'), url: 'x' }), /unknown field\(s\) url/],
    [withPlat('linux-x64', { ...own('linux-x64'), tag: 'latest' }), /never "latest"/],
    [withPlat('linux-x64', { ...own('linux-x64'), asset: assetName('46.0.0-beta.6', 'darwin-arm64') }), /asset must be "electron-v46.0.0-beta.6-linux-x64.zip"/],
    [withPlat('linux-x64', { ...own('linux-x64'), sha256: SHA('A') }), /sha256 must be 64 lowercase hex/],
    [withPlat('linux-x64', { ...own('linux-x64'), size: 0 }), /size must be a positive whole number/],
    [withPlat('linux-x64', { ...own('linux-x64'), size: 1.5 }), /size must be a positive whole number/]
  ])('rejects %#', (lock, re) => {
    expect(validateLock(lock).join('\n')).toMatch(re)
  })
})

describe('formatLock and setEntry', () => {
  it('writes platforms in a fixed order with a final newline', () => {
    const shuffled = { ...LOCK, platforms: Object.fromEntries(Object.entries(LOCK.platforms).reverse()) }
    const text = formatLock(shuffled)
    expect(Object.keys(JSON.parse(text).platforms)).toEqual(PLATFORMS)
    expect(text.endsWith('}\n')).toBe(true)
  })
  it('a Windows-only change leaves the macOS (and Linux) entries byte-identical', () => {
    const before = formatLock(LOCK)
    const after = setEntry(before, 'win32-x64', own('win32-x64', 'v46.0.1-erfana.1', SHA('d'), 200))
    const cut = before.indexOf('"win32-x64"')
    expect(cut).toBeGreaterThan(before.indexOf('"darwin-x64"'))
    expect(after.slice(0, cut)).toBe(before.slice(0, cut))
    expect(after).not.toBe(before)
    expect(JSON.parse(after).platforms['win32-x64'].tag).toBe('v46.0.1-erfana.1')
  })
  it('a change in the middle leaves the entries before and after it byte-identical', () => {
    const before = formatLock(LOCK)
    const after = setEntry(before, 'darwin-x64', own('darwin-x64'))
    const head = before.indexOf('"darwin-x64"'), tailBefore = before.indexOf('"linux-x64"'), tailAfter = after.indexOf('"linux-x64"')
    expect(after.slice(0, head)).toBe(before.slice(0, head))
    expect(after.slice(tailAfter)).toBe(before.slice(tailBefore))
  })
  it('refuses an unknown platform or an invalid entry', () => {
    expect(() => setEntry(formatLock(LOCK), 'linux-arm64', { engine: 'stock' })).toThrow(/unknown platform/)
    expect(() => setEntry(formatLock(LOCK), 'linux-x64', { engine: 'own' })).toThrow(/not valid/)
  })
})

const release = (assets, tag = 'v46.0.1-erfana.1') => ({ tag_name: tag, assets })
describe('buildPinEntry', () => {
  const name = 'electron-v46.0.1-linux-x64.zip'
  const sums = `${SHA('e')} *${name}\n`
  it('takes the SHA-256 from the checksum list and the size from the release', () => {
    const e = buildPinEntry({ tag: 'v46.0.1-erfana.1', platform: 'linux-x64', release: release([{ name, size: 42, digest: `sha256:${SHA('e')}` }]), shasumsText: sums })
    expect(e).toEqual({ engine: 'own', tag: 'v46.0.1-erfana.1', asset: name, sha256: SHA('e'), size: 42 })
  })
  it('works without a GitHub digest', () => {
    expect(buildPinEntry({ tag: 'v46.0.1-erfana.1', platform: 'linux-x64', release: release([{ name, size: 42 }]), shasumsText: sums }).sha256).toBe(SHA('e'))
  })
  it.each([
    [{ tag: 'latest' }, /not an erfana-engine release tag/],
    [{ release: release([{ name, size: 1 }], 'v46.0.2-erfana.1') }, /the release is v46.0.2-erfana.1/],
    [{ release: release([]) }, /has no asset electron-v46.0.1-linux-x64.zip/],
    [{ shasumsText: `${SHA('e')} *other.zip\n` }, /does not list/],
    [{ release: release([{ name, size: 1, digest: `sha256:${SHA('f')}` }]) }, /digest .* does not match/]
  ])('refuses %#', (over, re) => {
    const args = { tag: 'v46.0.1-erfana.1', platform: 'linux-x64', release: release([{ name, size: 1 }]), shasumsText: sums, ...over }
    expect(() => buildPinEntry(args)).toThrow(re)
  })
})

/** A fetch stand-in that serves a release JSON and a checksum list. */
function fakeGitHub({ tag = 'v46.0.1-erfana.1', status = 200, assets, sumsText } = {}) {
  const calls = []
  const name = 'electron-v46.0.1-win32-x64.zip'
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts })
    if (url.includes('/releases/tags/')) return new Response(JSON.stringify({ tag_name: tag, assets: assets ?? [{ name, size: 7 }, { name: 'SHASUMS256-windows-x64.txt', size: 1 }] }), { status })
    if (url.endsWith('SHASUMS256-windows-x64.txt')) return new Response(sumsText ?? `${SHA('9')} *${name}\n`, { status: sumsText === null ? 404 : 200 })
    return new Response('', { status: 404 })
  }
  return { fetchImpl, calls }
}

describe('engine-lock CLI', () => {
  let root
  const out = { lines: [], log: (m) => out.lines.push(m), error: (m) => out.lines.push(m) }
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'erfana-engine-lock-')); writeFileSync(join(root, LOCK_FILE), formatLock(LOCK)); out.lines = [] })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('check: 0 for a valid lock', async () => {
    expect(await main(['check'], { root, out })).toBe(0)
    expect(out.lines).toEqual([`${LOCK_FILE}: valid`])
  })
  it('check: 1 and one line per problem', async () => {
    writeFileSync(join(root, LOCK_FILE), JSON.stringify({ ...LOCK, schema: 3, repo: 'x' }))
    expect(await main(['check'], { root, out })).toBe(1)
    expect(out.lines).toHaveLength(2)
  })
  it('check: 1 for broken JSON', async () => {
    writeFileSync(join(root, LOCK_FILE), '{')
    expect(await main(['check'], { root, out })).toBe(1)
    expect(out.lines[0]).toMatch(/not valid JSON/)
  })
  it('usage: 2', async () => expect(await main(['pin', 'linux-x64'], { root, out })).toBe(2))
  it('stock: sets one platform to stock', async () => {
    expect(await main(['stock', 'linux-x64'], { root, out })).toBe(0)
    expect(JSON.parse(readFileSync(join(root, LOCK_FILE), 'utf8')).platforms['linux-x64']).toEqual({ engine: 'stock' })
  })
  it('pin: fills tag, asset, sha256 and size from the release by tag, and changes nothing else', async () => {
    const before = readFileSync(join(root, LOCK_FILE), 'utf8')
    const gh = fakeGitHub()
    expect(await main(['pin', 'win32-x64', 'v46.0.1-erfana.1'], { root, out, fetchImpl: gh.fetchImpl })).toBe(0)
    const after = readFileSync(join(root, LOCK_FILE), 'utf8')
    expect(JSON.parse(after).platforms['win32-x64']).toEqual({ engine: 'own', tag: 'v46.0.1-erfana.1', asset: 'electron-v46.0.1-win32-x64.zip', sha256: SHA('9'), size: 7 })
    const cut = before.indexOf('"win32-x64"')
    expect(after.slice(0, cut)).toBe(before.slice(0, cut))
    expect(gh.calls[0].url).toBe('https://api.github.com/repos/qodeca/erfana-engine/releases/tags/v46.0.1-erfana.1')
    expect(gh.calls.some((c) => /latest/.test(c.url))).toBe(false)
  })
  it('pin: refuses "latest" before any network call', async () => {
    const gh = fakeGitHub()
    await expect(pin(formatLock(LOCK), 'win32-x64', 'latest', { fetchImpl: gh.fetchImpl })).rejects.toThrow(/"latest" is never used/)
    expect(gh.calls).toHaveLength(0)
  })
  it('pin: a missing release, checksum list or download fails with a clear message', async () => {
    await expect(pin(formatLock(LOCK), 'win32-x64', 'v46.0.1-erfana.1', fakeGitHub({ status: 404 }))).rejects.toThrow(/no release v46.0.1-erfana.1 .*HTTP 404/)
    await expect(pin(formatLock(LOCK), 'win32-x64', 'v46.0.1-erfana.1', fakeGitHub({ assets: [] }))).rejects.toThrow(/has no SHASUMS256-windows-x64.txt/)
    await expect(pin(formatLock(LOCK), 'win32-x64', 'v46.0.1-erfana.1', fakeGitHub({ sumsText: null }))).rejects.toThrow(/download failed.*HTTP 404/)
  })
  it('fetchRelease sends GITHUB_TOKEN when given', async () => {
    const gh = fakeGitHub()
    await fetchRelease('v46.0.1-erfana.1', { fetchImpl: gh.fetchImpl, token: 'test-token' })
    expect(gh.calls[0].opts.headers.authorization).toBe('Bearer test-token')
  })
})
