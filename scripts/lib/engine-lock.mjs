// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * electron-engine.lock.json – which Electron binary Erfana uses on each OS.
 *
 * Per platform (`<process.platform>-<process.arch>`) the lock holds either
 *   { "engine": "stock" }  – the normal Electron download of the `electron` npm package, or
 *   { "engine": "own", "tag", "asset", "sha256", "size" } – a zip from a release of
 *   qodeca/erfana-engine, pinned by tag (never "latest") and checked by SHA-256 before it is unpacked.
 *
 * Pure functions only: the CLI (scripts/engine-lock.mjs) and the installer
 * (scripts/install-engine.mjs) do the file and network work.
 */

export const LOCK_FILE = 'electron-engine.lock.json'
export const ENGINE_REPO = 'qodeca/erfana-engine'
export const PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64']
const OWN_FIELDS = ['engine', 'tag', 'asset', 'sha256', 'size']

// Tag of an erfana-engine release: v<upstream Electron version>-erfana.<rev>.
// The upstream version may carry its own pre-release part (46.0.0-beta.6).
const TAG_RE = /^v(\d+)\.(\d+)\.(\d+)(?:-((?:alpha|beta|nightly)\.\d+))?-erfana\.(\d+)$/

/**
 * Splits a release tag. `prerelease` reflects only the UPSTREAM part: a plain
 * semver parser reads `46.0.1-erfana.1` as a pre-release because of the
 * `-erfana.1` suffix, which is wrong – that is a stable 46.0.1 with our patches.
 * @returns {{ electronVersion: string, major: number, upstreamPrerelease: string | null, prerelease: boolean, rev: number } | null}
 */
export function parseTag(tag) {
  const m = TAG_RE.exec(String(tag))
  if (!m) return null
  const [, major, minor, patch, pre, rev] = m
  const electronVersion = `${major}.${minor}.${patch}${pre ? '-' + pre : ''}`
  return { electronVersion, major: Number(major), upstreamPrerelease: pre ?? null, prerelease: !!pre, rev: Number(rev) }
}

/** The zip name an erfana-engine release uses for one platform. */
export const assetName = (electronVersion, platform) => `electron-v${electronVersion}-${platform}.zip`

/** The signed checksum list the build scripts publish per platform (SHASUMS256-<os>-<arch>.txt). */
export function shasumsName(platform) {
  const [os, arch] = platform.split('-')
  const osName = { darwin: 'macos', linux: 'linux', win32: 'windows' }[os]
  return `SHASUMS256-${osName}-${arch}.txt`
}

/** Parses `<sha256> *<name>` (or two spaces) lines into a Map name → sha256. */
export function parseShasums(text) {
  const out = new Map()
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim())
    if (m) out.set(m[2], m[1])
  }
  return out
}

/**
 * Checks a parsed lock. Returns a list of problems; an empty list means valid.
 * @param {unknown} lock
 * @returns {string[]}
 */
export function validateLock(lock) {
  const errs = []
  if (!lock || typeof lock !== 'object' || Array.isArray(lock)) return ['the lock is not a JSON object']
  if (lock.schema !== 1) errs.push(`schema must be 1, found ${JSON.stringify(lock.schema)}`)
  if (lock.repo !== ENGINE_REPO) errs.push(`repo must be "${ENGINE_REPO}", found ${JSON.stringify(lock.repo)}`)
  const plats = lock.platforms
  if (!plats || typeof plats !== 'object' || Array.isArray(plats)) return [...errs, 'platforms must be an object']
  for (const key of Object.keys(plats)) if (!PLATFORMS.includes(key)) errs.push(`unknown platform "${key}" (known: ${PLATFORMS.join(', ')})`)
  for (const key of PLATFORMS.filter((p) => p in plats)) errs.push(...validateEntry(key, plats[key]))
  return errs
}

function validateEntry(key, e) {
  const at = `platforms.${key}`
  if (!e || typeof e !== 'object' || Array.isArray(e)) return [`${at} must be an object`]
  if (e.engine === 'stock') {
    const extra = Object.keys(e).filter((k) => k !== 'engine')
    return extra.length ? [`${at}: a stock entry has no other fields, found ${extra.join(', ')}`] : []
  }
  if (e.engine !== 'own') return [`${at}.engine must be "own" or "stock", found ${JSON.stringify(e.engine)}`]
  const errs = []
  const extra = Object.keys(e).filter((k) => !OWN_FIELDS.includes(k))
  if (extra.length) errs.push(`${at}: unknown field(s) ${extra.join(', ')}`)
  const t = parseTag(e.tag)
  if (!t) errs.push(`${at}.tag ${JSON.stringify(e.tag)} is not v<electron version>-erfana.<n> (a release tag, never "latest")`)
  else if (e.asset !== assetName(t.electronVersion, key)) errs.push(`${at}.asset must be "${assetName(t.electronVersion, key)}" for tag ${e.tag}, found ${JSON.stringify(e.asset)}`)
  if (typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256)) errs.push(`${at}.sha256 must be 64 lowercase hex characters`)
  if (!Number.isSafeInteger(e.size) || e.size <= 0) errs.push(`${at}.size must be a positive whole number of bytes`)
  return errs
}

/** The lock as written to disk: 2-space JSON plus a final newline, platforms in PLATFORMS order. */
export function formatLock(lock) {
  const platforms = {}
  for (const key of PLATFORMS) if (lock.platforms && key in lock.platforms) platforms[key] = lock.platforms[key]
  return JSON.stringify({ ...lock, platforms }, null, 2) + '\n'
}

/**
 * Replaces one platform's entry and returns the new file text. Every other
 * entry is written exactly as before, so a Windows-only change leaves the
 * macOS lines byte-identical (the lock is always written by formatLock).
 */
export function setEntry(lockText, platform, entry) {
  if (!PLATFORMS.includes(platform)) throw new Error(`unknown platform "${platform}" (known: ${PLATFORMS.join(', ')})`)
  const lock = JSON.parse(lockText)
  lock.platforms = { ...lock.platforms, [platform]: entry }
  const errs = validateLock(lock)
  if (errs.length) throw new Error(`the new lock is not valid:\n  ${errs.join('\n  ')}`)
  return formatLock(lock)
}

/**
 * Builds an "own" entry for one platform from a release (GitHub API shape:
 * { tag_name, assets: [{ name, size, digest? }] }) and that platform's checksum list text.
 * The SHA-256 comes from the checksum list; GitHub's own digest, when present, must agree.
 */
export function buildPinEntry({ tag, platform, release, shasumsText }) {
  const t = parseTag(tag)
  if (!t) throw new Error(`"${tag}" is not an erfana-engine release tag (v<electron version>-erfana.<n>)`)
  if (release.tag_name !== tag) throw new Error(`the release is ${release.tag_name}, not ${tag}`)
  const name = assetName(t.electronVersion, platform)
  const asset = (release.assets || []).find((a) => a.name === name)
  if (!asset) throw new Error(`release ${tag} has no asset ${name}`)
  const sha256 = parseShasums(shasumsText).get(name)
  if (!sha256) throw new Error(`${shasumsName(platform)} on ${tag} does not list ${name}`)
  if (asset.digest && asset.digest !== `sha256:${sha256}`) throw new Error(`GitHub's digest for ${name} (${asset.digest}) does not match ${shasumsName(platform)} (${sha256})`)
  return { engine: 'own', tag, asset: name, sha256, size: asset.size }
}
