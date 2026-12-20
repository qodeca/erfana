#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Installs the Electron binary that electron-engine.lock.json pins for this OS.
 *
 * Runs from `postinstall` after the stock `install-electron`, and does nothing
 * unless ERFANA_ENGINE=own is set, so a default `npm ci` is unchanged.
 *
 * With ERFANA_ENGINE=own:
 *   - an "own" entry: download the pinned asset by tag from qodeca/erfana-engine,
 *     check size and SHA-256 against the lock BEFORE unpacking (a mismatch
 *     unpacks nothing), unpack into a staging folder, swap it in as
 *     node_modules/electron/dist, and write node_modules/electron/path.txt the
 *     way the electron package's install.js does;
 *   - a "stock" entry: the normal Electron download (the electron package's
 *     install.js); a dist left by an own install is removed first.
 * The electron npm package itself stays stock (types, `require('electron')`).
 */
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
/* global fetch -- Node 24+ global */
import { LOCK_FILE, validateLock } from './lib/engine-lock.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const MARKER = '.erfana-engine.json'
const STAGING = 'dist.erfana-staging'

/** Executable path inside dist, as the electron package's install.js writes it to path.txt. */
export function platformPath(platformKey) {
  const os = platformKey.split('-')[0]
  if (os === 'darwin') return 'Electron.app/Contents/MacOS/Electron'
  if (os === 'linux') return 'electron'
  if (os === 'win32') return 'electron.exe'
  throw new Error(`no Electron build for platform ${platformKey}`)
}

/** Streams `res` into `file` and returns { sha256, size } of what was written. */
async function saveAndHash(res, file) {
  const hash = createHash('sha256')
  let size = 0
  const tap = new Transform({ transform(chunk, _enc, cb) { hash.update(chunk); size += chunk.length; cb(null, chunk) } })
  await pipeline(Readable.fromWeb(res.body), tap, createWriteStream(file))
  return { sha256: hash.digest('hex'), size }
}

function defaultExtract(electronDir) {
  // the same extractor the electron package's install.js uses (keeps symlinks and file modes)
  const { extract } = createRequire(join(electronDir, 'package.json'))('@electron-internal/extract-zip')
  return (zip, dir) => extract(zip, { dir })
}

function defaultRunStock(electronDir) {
  const r = spawnSync(process.execPath, [join(electronDir, 'install.js')], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`the stock Electron download (node_modules/electron/install.js) failed with exit code ${r.status}`)
}

/**
 * @returns {Promise<{ result: string }>} what was done
 */
export async function installEngine({
  env = process.env, platformKey = `${process.platform}-${process.arch}`, lockText,
  electronDir = join(ROOT, 'node_modules', 'electron'), fetchImpl = fetch,
  extract = null, runStock = defaultRunStock, tmpRoot = tmpdir(), log = (m) => console.log(`[install-engine] ${m}`)
} = {}) {
  if (env.ERFANA_ENGINE !== 'own') return { result: 'off' }
  const lock = JSON.parse(lockText ?? readFileSync(join(ROOT, LOCK_FILE), 'utf8'))
  const errs = validateLock(lock)
  if (errs.length) throw new Error(`${LOCK_FILE} is not valid:\n  ${errs.join('\n  ')}`)
  const entry = lock.platforms[platformKey]
  if (!entry) throw new Error(`${LOCK_FILE} has no entry for ${platformKey}`)
  const dist = join(electronDir, 'dist')
  const exe = platformPath(platformKey)

  if (entry.engine === 'stock') {
    if (existsSync(join(dist, MARKER))) { rmSync(dist, { recursive: true, force: true }); rmSync(join(electronDir, 'path.txt'), { force: true }) }
    log(`${platformKey}: stock Electron`)
    runStock(electronDir)
    return { result: 'stock' }
  }

  try {
    const have = JSON.parse(readFileSync(join(dist, MARKER), 'utf8'))
    if (have.sha256 === entry.sha256 && existsSync(join(dist, exe))) { log(`${platformKey}: ${entry.tag} already installed`); return { result: 'already-installed' } }
  } catch { /* not installed by this script */ }

  const url = `https://github.com/${lock.repo}/releases/download/${encodeURIComponent(entry.tag)}/${encodeURIComponent(entry.asset)}`
  const tmp = mkdtempSync(join(tmpRoot, 'erfana-engine-'))
  const staging = join(electronDir, STAGING)
  try {
    log(`${platformKey}: downloading ${entry.asset} from ${lock.repo} ${entry.tag}`)
    const res = await fetchImpl(url, { headers: { 'user-agent': 'erfana-install-engine' } })
    if (res.status === 404) throw new Error(`release ${entry.tag} on ${lock.repo} has no asset ${entry.asset} (HTTP 404) – check ${LOCK_FILE} and the release`)
    if (!res.ok) throw new Error(`download of ${entry.asset} failed (HTTP ${res.status})`)
    const zip = join(tmp, entry.asset)
    const got = await saveAndHash(res, zip)
    if (got.sha256 !== entry.sha256 || got.size !== entry.size) {
      throw new Error(`${entry.asset} does not match ${LOCK_FILE}: expected sha256 ${entry.sha256} (${entry.size} bytes), got ${got.sha256} (${got.size} bytes) – nothing was unpacked`)
    }
    rmSync(staging, { recursive: true, force: true })
    await (extract ?? defaultExtract(electronDir))(zip, staging)
    if (!existsSync(join(staging, exe))) throw new Error(`${entry.asset} has no ${exe} – not an Electron build for ${platformKey}`)
    writeFileSync(join(staging, MARKER), JSON.stringify({ tag: entry.tag, asset: entry.asset, sha256: entry.sha256 }, null, 2) + '\n')
    rmSync(dist, { recursive: true, force: true })
    renameSync(staging, dist)
    writeFileSync(join(electronDir, 'path.txt'), exe)
    log(`${platformKey}: installed ${entry.tag} (sha256 ${entry.sha256})`)
    return { result: 'installed' }
  } finally {
    rmSync(staging, { recursive: true, force: true })
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  installEngine().catch((e) => { console.error(`[install-engine] ${e.message}`); process.exitCode = 1 })
}
