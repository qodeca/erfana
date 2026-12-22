// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Supply-chain checks for a release (engine plan S7). release.yml `prepare` runs it before any
 * signing leg starts; the rules are in `scripts/lib/release-supply-chain.mjs`.
 *
 *   node scripts/release-supply-chain.mjs [--engine stock|own] [--dry-run]
 *
 * `--engine` is the engine the release packages (default: $ERFANA_ENGINE, else stock). With
 * `stock` only the Electron pin and the engine lock are checked, offline. With `own`, every
 * release platform pinned to the own engine is downloaded from qodeca/erfana-engine with `gh`
 * (GH_TOKEN) and checked: hash, size, signed SHASUMS, BUILD-INFO provenance, fuse wire.
 * `--dry-run` allows a pre-release or beta engine; every other rule still fails.
 * Exit 0 = all rules hold; 1 = one line per problem on stderr.
 */
import { readFileSync, mkdtempSync, rmSync, createReadStream, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { URL, fileURLToPath } from 'node:url'
import { LOCK_FILE, ENGINE_REPO, shasumsName } from './lib/engine-lock.mjs'
import { planChecks, checkOwnPlatform, readFuseWire, FUSE_BINARY } from './lib/release-supply-chain.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')

async function sha256File(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

/** The real I/O, through `gh` and `unzip`. Injectable for tests. */
export function ghIo(workDir) {
  const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 26 })
  return {
    release(tag) {
      try { return { prerelease: JSON.parse(gh(['release', 'view', tag, '-R', ENGINE_REPO, '--json', 'isPrerelease'])).isPrerelease } } catch { return null }
    },
    download(tag, name) {
      try { gh(['release', 'download', tag, '-R', ENGINE_REPO, '-p', name, '-D', workDir, '--clobber']); return join(workDir, name) } catch { return null }
    },
    compare(sha) {
      try { return gh(['api', `repos/${ENGINE_REPO}/compare/main...${sha}`, '--jq', '.status']).trim() } catch { return null }
    },
    readFromZip(zip, inner) {
      try { return execFileSync('unzip', ['-p', zip, inner], { maxBuffer: 1 << 30 }) } catch { return null }
    },
    sha256File,
    size: (file) => statSync(file).size,
    readText: (file) => readFileSync(file, 'utf8')
  }
}

/** Gathers the facts for one own-engine platform and applies the rules. */
export async function checkPlatform({ platform, entry, electronVersion, dryRun, io }) {
  const release = io.release(entry.tag)
  const zipPath = io.download(entry.tag, entry.asset)
  const sumsPath = io.download(entry.tag, shasumsName(platform))
  const infoPath = io.download(entry.tag, `BUILD-INFO-${platform}.json`)
  let buildInfo = null
  if (infoPath) { try { buildInfo = JSON.parse(io.readText(infoPath)) } catch { buildInfo = null } }
  const seriesOnMain = typeof buildInfo?.series_repo_commit === 'string' && /^[0-9a-f]{40}$/.test(buildInfo.series_repo_commit)
    ? io.compare(buildInfo.series_repo_commit) : null
  const zip = zipPath ? { sha256: await io.sha256File(zipPath), size: io.size(zipPath) } : null
  const bin = zipPath ? io.readFromZip(zipPath, FUSE_BINARY[platform]) : null
  return checkOwnPlatform({
    platform, entry, electronVersion, dryRun, release, zip, buildInfo, seriesOnMain,
    shasumsText: sumsPath ? io.readText(sumsPath) : null,
    fuse: bin ? readFuseWire(bin) : null
  })
}

export async function main(argv, { root = ROOT, env = process.env, io, out = console } = {}) {
  const dryRun = argv.includes('--dry-run')
  const at = argv.indexOf('--engine')
  const engine = at >= 0 ? argv[at + 1] : (env.ERFANA_ENGINE || 'stock')
  if (engine !== 'stock' && engine !== 'own') { out.error(`--engine must be stock or own, not "${engine}"`); return 1 }
  const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'))
  const { errors, ownPlatforms, electronVersion } = planChecks({ pkg: read('package.json'), pkgLock: read('package-lock.json'), engineLock: read(LOCK_FILE), engine })
  let work = null
  try {
    if (ownPlatforms.length && !io) { work = mkdtempSync(join(tmpdir(), 'erfana-supply-')); io = ghIo(work) }
    const lock = read(LOCK_FILE)
    for (const platform of ownPlatforms) {
      errors.push(...await checkPlatform({ platform, entry: lock.platforms[platform], electronVersion, dryRun, io }))
    }
  } finally {
    if (work) rmSync(work, { recursive: true, force: true })
  }
  const scope = engine === 'own' ? `own engine on ${ownPlatforms.join(', ') || 'no release platform'}` : 'stock engine'
  if (errors.length) {
    for (const e of errors) out.error(`supply-chain: ${e}`)
    out.error(`supply-chain: FAIL (${errors.length} problem${errors.length === 1 ? '' : 's'}; ${scope}${dryRun ? ', dry run' : ''})`)
    return 1
  }
  out.log(`supply-chain: PASS (Electron ${electronVersion} pinned; ${scope}${dryRun ? ', dry run' : ''})`)
  return 0
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }, (e) => { console.error(`supply-chain: ${e.message}`); process.exitCode = 1 })
}
