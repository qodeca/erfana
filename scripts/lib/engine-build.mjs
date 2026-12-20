// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Engine identity at build time (engine plan S3, `docs/engine/plan/04-security.md` § 4.10).
 *
 * `electron-vite build` inlines the result as `__ERFANA_ENGINE_BUILD__` into the
 * main bundle, which ships inside `app.asar` (covered by ASAR integrity). The main
 * process trusts "own" only when this constant says so AND the running Electron
 * version matches (`src/main/services/engine/engineIdentity.ts`).
 *
 * Inputs: `electron-engine.lock.json` (the per-OS pin) and the marker
 * `scripts/install-engine.mjs` writes into `node_modules/electron/dist` after it
 * checked the zip's SHA-256. Fail-closed:
 *   - no lock, a "stock" entry, or no marker → "stock";
 *   - a marker whose hash differs from the lock, an installed version that differs
 *     from the tag, or an own build installed while the lock says stock → the build
 *     FAILS (an unexpected binary is never shipped as either engine);
 *   - with `ERFANA_REQUIRE_ENGINE=own` (release CI), an own-pinned platform whose
 *     marker is missing FAILS too, instead of falling back to stock.
 *
 * Build on the target OS: the platform key is the build machine's
 * (`process.platform`-`process.arch`), so packaging for another OS stamps this
 * machine's record. The version match at run time is a sanity check, not an
 * identity proof – the own build reports stock's version; the proof is the hash
 * recorded here, and packaging must ship the engine it names (plan P3).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const ENGINE_LOCK_FILE = 'electron-engine.lock.json'
export const ENGINE_MARKER = '.erfana-engine.json'

const TAG_RE = /^v(\d+\.\d+\.\d+(?:-(?:alpha|beta|nightly)\.\d+)?)-erfana\.\d+$/

const stock = (reason) => ({ engine: 'stock', tag: null, sha256: null, electronVersion: null, reason })

/** JSON.parse that names the file it read in its error. */
function parseJson(text, file) {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * @param {{ lockText: string | null, markerText: string | null, distVersion: string | null, platformKey: string, requireOwn?: boolean }} input
 * @returns {{ engine: 'own' | 'stock', tag: string | null, sha256: string | null, electronVersion: string | null, reason: string }}
 * @throws when the installed engine contradicts the lock
 */
export function resolveEngineBuild({ lockText, markerText, distVersion, platformKey, requireOwn = false }) {
  const marker = markerText === null ? null : parseJson(markerText, `node_modules/electron/dist/${ENGINE_MARKER}`)
  if (lockText === null) {
    if (marker) throw new Error(`an own engine (${marker.tag}) is installed but there is no ${ENGINE_LOCK_FILE}`)
    return stock(`no ${ENGINE_LOCK_FILE}`)
  }
  const entry = parseJson(lockText, ENGINE_LOCK_FILE)?.platforms?.[platformKey]
  if (!entry || entry.engine !== 'own') {
    if (marker) throw new Error(`an own engine (${marker.tag}) is installed but ${ENGINE_LOCK_FILE} pins ${platformKey} to ${entry ? 'stock' : 'nothing'}`)
    return stock(`${ENGINE_LOCK_FILE} pins ${platformKey} to ${entry ? 'stock' : 'nothing'}`)
  }
  if (!marker) {
    if (requireOwn) throw new Error(`ERFANA_REQUIRE_ENGINE=own, but ${ENGINE_LOCK_FILE} pins ${platformKey} to ${entry.tag} and it is not installed – run ERFANA_ENGINE=own npm ci`)
    return stock('the own engine is not installed (run with ERFANA_ENGINE=own)')
  }
  const m = TAG_RE.exec(String(entry.tag))
  if (!m) throw new Error(`${ENGINE_LOCK_FILE}: ${platformKey}.tag ${JSON.stringify(entry.tag)} is not v<electron version>-erfana.<n>`)
  if (marker.sha256 !== entry.sha256 || marker.tag !== entry.tag) {
    throw new Error(`node_modules/electron/dist holds ${marker.tag} (sha256 ${marker.sha256}), but ${ENGINE_LOCK_FILE} pins ${entry.tag} (sha256 ${entry.sha256}) – run ERFANA_ENGINE=own node scripts/install-engine.mjs`)
  }
  if (distVersion !== m[1]) throw new Error(`node_modules/electron/dist/version is ${distVersion}, but ${entry.tag} is Electron ${m[1]}`)
  return { engine: 'own', tag: entry.tag, sha256: entry.sha256, electronVersion: m[1], reason: `${ENGINE_LOCK_FILE} and the installed marker agree` }
}

const readOrNull = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null)

/**
 * {@link resolveEngineBuild} on a checkout: `root` holds the lock and `node_modules/electron`.
 * `platformKey` defaults to this machine's – build on the target OS.
 */
export function engineBuildOf(root, platformKey = `${process.platform}-${process.arch}`, env = process.env) {
  const dist = join(root, 'node_modules', 'electron', 'dist')
  const version = readOrNull(join(dist, 'version'))
  return resolveEngineBuild({
    lockText: readOrNull(join(root, ENGINE_LOCK_FILE)),
    markerText: readOrNull(join(dist, ENGINE_MARKER)),
    distVersion: version === null ? null : version.trim().replace(/^v/, ''),
    platformKey,
    requireOwn: env.ERFANA_REQUIRE_ENGINE === 'own'
  })
}
