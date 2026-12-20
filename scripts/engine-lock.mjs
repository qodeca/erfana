#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * electron-engine.lock.json tool.
 *
 *   node scripts/engine-lock.mjs check
 *       Validates the lock; exit 1 with one line per problem.
 *   node scripts/engine-lock.mjs pin <platform> <tag>
 *       Sets <platform>'s entry to the "own" build of release <tag> on qodeca/erfana-engine:
 *       asset name, size and the SHA-256 from that platform's signed SHASUMS256 list
 *       (cross-checked against GitHub's digest). Never resolves "latest".
 *   node scripts/engine-lock.mjs stock <platform>
 *       Sets <platform>'s entry to { "engine": "stock" }.
 * Only the named platform's entry changes; the rest of the file stays byte-identical.
 * GITHUB_TOKEN, when set, is sent to the GitHub API (rate limits); the repo is public.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { URL, fileURLToPath } from 'node:url'
/* global fetch -- Node 24+ global */
import { LOCK_FILE, ENGINE_REPO, validateLock, setEntry, buildPinEntry, shasumsName, parseTag } from './lib/engine-lock.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')

/** Fetches what `pin` needs. Injectable for tests. */
export async function fetchRelease(tag, { fetchImpl = fetch, token = process.env.GITHUB_TOKEN } = {}) {
  if (!parseTag(tag)) throw new Error(`"${tag}" is not an erfana-engine release tag (v<electron version>-erfana.<n>); "latest" is never used`)
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'erfana-engine-lock' }
  if (token) headers.authorization = `Bearer ${token}`
  const res = await fetchImpl(`https://api.github.com/repos/${ENGINE_REPO}/releases/tags/${encodeURIComponent(tag)}`, { headers })
  if (!res.ok) throw new Error(`GitHub has no release ${tag} on ${ENGINE_REPO} (HTTP ${res.status})`)
  return res.json()
}

async function fetchText(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { 'user-agent': 'erfana-engine-lock' } })
  if (!res.ok) throw new Error(`download failed: ${url} (HTTP ${res.status})`)
  return res.text()
}

/** `pin <platform> <tag>`: returns the new lock text. */
export async function pin(lockText, platform, tag, { fetchImpl = fetch, token } = {}) {
  const release = await fetchRelease(tag, { fetchImpl, token })
  const sums = shasumsName(platform)
  if (!(release.assets || []).some((a) => a.name === sums)) throw new Error(`release ${tag} has no ${sums}`)
  const shasumsText = await fetchText(`https://github.com/${ENGINE_REPO}/releases/download/${encodeURIComponent(tag)}/${sums}`, fetchImpl)
  return setEntry(lockText, platform, buildPinEntry({ tag, platform, release, shasumsText }))
}

export async function main(argv, { root = ROOT, fetchImpl = fetch, out = console } = {}) {
  const file = join(root, LOCK_FILE)
  const [cmd, platform, tag] = argv
  const text = readFileSync(file, 'utf8')
  if (cmd === 'check') {
    let lock
    try { lock = JSON.parse(text) } catch (e) { out.error(`${LOCK_FILE}: not valid JSON – ${e.message}`); return 1 }
    const errs = validateLock(lock)
    for (const e of errs) out.error(`${LOCK_FILE}: ${e}`)
    if (!errs.length) out.log(`${LOCK_FILE}: valid`)
    return errs.length ? 1 : 0
  }
  if (cmd === 'pin' && platform && tag) {
    writeFileSync(file, await pin(text, platform, tag, { fetchImpl }))
    out.log(`${LOCK_FILE}: ${platform} → ${tag}`)
    return 0
  }
  if (cmd === 'stock' && platform) {
    writeFileSync(file, setEntry(text, platform, { engine: 'stock' }))
    out.log(`${LOCK_FILE}: ${platform} → stock`)
    return 0
  }
  out.error('usage: engine-lock.mjs check | pin <platform> <tag> | stock <platform>')
  return 2
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code }, (e) => { console.error(e.message); process.exitCode = 1 })
}
