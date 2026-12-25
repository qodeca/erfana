// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Supply-chain rules for a release (engine plan S7, 04-security S11). Pure functions: every
 * input is passed in, so the rules are unit-tested without the network. The I/O lives in
 * `scripts/release-supply-chain.mjs`, which release.yml `prepare` runs.
 *
 * Rules:
 *  1. The Electron version is pinned: `package.json` names one exact version, the lock file's
 *     root entry names the same text, and the installed package is that version.
 *  2. The engine lock file is valid (`validateLock`).
 *  3. For every release platform pinned to the own engine:
 *     - its tag is an erfana-engine tag for the pinned Electron version;
 *     - outside a dry run, no GitHub pre-release (an engine test build) and no upstream alpha or
 *       nightly. An upstream beta is accepted: Erfana's build carries its own fixes and its own
 *       release, so the owner does not count it as a beta (owner-decisions.md, 2026-12-24);
 *     - the downloaded zip has the lock's SHA-256 and size, and the platform's SHASUMS
 *       list names the same hash (a tampered zip or list fails here);
 *     - provenance: BUILD-INFO names this tag, this Electron version and a series commit that
 *       is on erfana-engine's `main` (a build from a side branch fails here);
 *     - the fuse wire inside the binary equals the pinned wire, before Erfana flips any fuse.
 */
import { Buffer } from 'node:buffer'
import { validateLock, parseTag, shasumsName, parseShasums } from './engine-lock.mjs'

/**
 * Platforms whose own-engine files a release checks. release.yml packages all but `linux-x64`,
 * which is here because CI tests Erfana on that engine: a fault in its files stops a release too
 * (owner's decision, 2026-12-25; #688). What Erfana ships is `SHIPPED_PLATFORMS`.
 */
export const RELEASE_PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64']

/** Fuse sentinel of @electron/fuses; the wire follows as version byte, length byte, then '0'/'1' bytes. */
export const FUSE_SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
/** Stock Electron's wire, measured identical on the own build (docs/engine/research/distribution.md). */
export const PINNED_FUSE_WIRE = Object.freeze({ version: 1, wire: '101100011' })

/** Path of the binary that carries the fuse wire, inside each platform's electron zip. */
export const FUSE_BINARY = Object.freeze({
  'darwin-arm64': 'Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
  'darwin-x64': 'Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
  'linux-x64': 'electron',
  'win32-x64': 'electron.exe'
})

/** Platforms Erfana ships an app for: each must be pinned to our own engine. */
export const SHIPPED_PLATFORMS = ['darwin-arm64', 'win32-x64']

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

/**
 * Rule 1. `pkg` is package.json, `lock` is package-lock.json (both parsed).
 * @returns {string[]} problems
 */
export function checkElectronPin(pkg, lock) {
  const spec = pkg?.devDependencies?.electron ?? pkg?.dependencies?.electron
  if (typeof spec !== 'string') return ['package.json names no electron version']
  const errs = []
  if (!EXACT_VERSION.test(spec)) errs.push(`package.json pins electron to "${spec}" – a range, not one exact version`)
  const root = lock?.packages?.['']
  const rootSpec = root?.devDependencies?.electron ?? root?.dependencies?.electron
  if (rootSpec !== spec) errs.push(`package-lock.json's root names electron "${rootSpec}", package.json "${spec}"`)
  const installed = lock?.packages?.['node_modules/electron']?.version
  if (installed !== spec) errs.push(`package-lock.json installs electron ${installed}, package.json pins ${spec}`)
  return errs
}

/**
 * Reads the fuse wire after the sentinel. Null when the sentinel is missing or appears twice
 * (an ambiguous binary is refused, not guessed).
 * @param {Uint8Array} buf
 * @returns {{ version: number, wire: string } | null}
 */
export function readFuseWire(buf) {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)
  const at = b.indexOf(FUSE_SENTINEL, 0, 'latin1')
  if (at < 0 || b.indexOf(FUSE_SENTINEL, at + 1, 'latin1') >= 0) return null
  const start = at + FUSE_SENTINEL.length
  const length = b[start + 1]
  if (length === undefined || start + 2 + length > b.length) return null
  return { version: b[start], wire: b.subarray(start + 2, start + 2 + length).toString('latin1') }
}

/**
 * Rule 3 for one platform. Every fact is gathered by the caller.
 * @param {object} p
 * @param {string} p.platform
 * @param {{ tag: string, asset: string, sha256: string, size: number }} p.entry lock entry (engine "own")
 * @param {string} p.electronVersion the exact version package.json pins
 * @param {boolean} p.dryRun
 * @param {{ prerelease: boolean } | null} p.release GitHub's release record
 * @param {string | null} p.shasumsText the platform's SHASUMS256 list
 * @param {Record<string, unknown> | null} p.buildInfo the platform's BUILD-INFO
 * @param {{ sha256: string, size: number } | null} p.zip measured from the downloaded asset
 * @param {{ version: number, wire: string } | null} p.fuse read from the binary inside the zip
 * @param {string | null} p.seriesOnMain compare status of the series commit against erfana-engine main
 * @returns {string[]} problems, each prefixed with the platform
 */
export function checkOwnPlatform(p) {
  const errs = []
  const say = (m) => errs.push(`${p.platform}: ${m}`)
  const { entry } = p
  const t = parseTag(entry.tag)
  if (!t) say(`"${entry.tag}" is not an erfana-engine tag`)
  else {
    if (t.electronVersion !== p.electronVersion) say(`the lock pins ${entry.tag} (Electron ${t.electronVersion}), package.json pins Electron ${p.electronVersion}`)
    if (!p.dryRun && t.prerelease && !t.upstreamPrerelease.startsWith('beta.')) say(`${entry.tag} is built on an upstream ${t.upstreamPrerelease}; a release ships only a stable or beta Electron`)
  }
  if (!p.release) say(`erfana-engine has no release ${entry.tag}`)
  else if (!p.dryRun && p.release.prerelease) say(`${entry.tag} is still a GitHub pre-release; promote it before a release ships it`)
  if (!p.zip) say(`${entry.asset} could not be downloaded`)
  else {
    if (p.zip.sha256 !== entry.sha256) say(`${entry.asset} has SHA-256 ${p.zip.sha256}, the lock pins ${entry.sha256}`)
    if (p.zip.size !== entry.size) say(`${entry.asset} is ${p.zip.size} bytes, the lock pins ${entry.size}`)
  }
  const listed = p.shasumsText == null ? null : parseShasums(p.shasumsText).get(entry.asset)
  if (listed !== entry.sha256) say(`${shasumsName(p.platform)} lists ${listed ?? 'no hash'} for ${entry.asset}, the lock pins ${entry.sha256}`)
  const bi = p.buildInfo
  if (!bi) say('BUILD-INFO is missing')
  else {
    if (bi.tag !== entry.tag) say(`BUILD-INFO names tag ${bi.tag}, the lock ${entry.tag}`)
    if (bi.platform !== p.platform) say(`BUILD-INFO names platform ${bi.platform}`)
    if (t && bi.electron_version !== t.electronVersion) say(`BUILD-INFO names Electron ${bi.electron_version}, the tag ${t.electronVersion}`)
    if (typeof bi.series_repo_commit !== 'string' || !/^[0-9a-f]{40}$/.test(bi.series_repo_commit)) say('BUILD-INFO has no series commit')
    else if (p.seriesOnMain !== 'identical' && p.seriesOnMain !== 'behind') {
      say(`series commit ${bi.series_repo_commit} is not on erfana-engine main (${p.seriesOnMain ?? 'not found'}); build from main`)
    }
  }
  if (!p.fuse) say(`no single fuse wire found in ${FUSE_BINARY[p.platform]}`)
  else if (p.fuse.version !== PINNED_FUSE_WIRE.version || p.fuse.wire !== PINNED_FUSE_WIRE.wire) {
    say(`fuse wire is v${p.fuse.version} "${p.fuse.wire}", pinned v${PINNED_FUSE_WIRE.version} "${PINNED_FUSE_WIRE.wire}"`)
  }
  return errs
}

/**
 * Rules 1 and 2, and which platforms need rule 3.
 * @returns {{ errors: string[], ownPlatforms: string[], electronVersion: string | undefined }}
 */
export function planChecks({ pkg, pkgLock, engineLock, engine }) {
  const errors = [...checkElectronPin(pkg, pkgLock), ...validateLock(engineLock).map((e) => `electron-engine.lock.json: ${e}`)]
  const electronVersion = pkg?.devDependencies?.electron ?? pkg?.dependencies?.electron
  const plats = engineLock?.platforms ?? {}
  if (engine === 'own') {
    for (const p of SHIPPED_PLATFORMS) if (plats[p]?.engine !== 'own') errors.push(`${p}: the lock pins no own engine; Erfana ships only on its own engine`)
  }
  const ownPlatforms = engine === 'own' ? RELEASE_PLATFORMS.filter((p) => plats[p]?.engine === 'own') : []
  return { errors, ownPlatforms, electronVersion }
}
