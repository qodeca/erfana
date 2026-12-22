// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The e2e run's engine check (engine plan T2, identity check I1 in
 * `docs/engine/plan/06-test-and-rollout.md` § identity).
 *
 * Every Playwright run prints one `ENGINE:` line and stops before the first test when
 * the set-up differs from what the run asked for:
 *   - `ERFANA_ENGINE=own` asks for the own engine: the lock must pin this platform to
 *     an own build, its marker hash must equal the lock's, and the built main bundle
 *     (`out/main/index.js`) must carry that hash – otherwise the app would run stock
 *     (or an old own build) and every own-engine result would be about the wrong binary;
 *   - anything else asks for stock: an installed own engine, or a main bundle built
 *     with an own record, stops the run too.
 * The lock-and-marker half reuses `resolveEngineBuild`, which already refuses a marker
 * that contradicts the lock.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineBuildOf } from './engine-build.mjs'

const OWN_RECORD_RE = /["']?engine["']?\s*:\s*["']own["']\s*,\s*["']?tag["']?\s*:\s*["']v[^"']*-erfana\.\d+["']\s*,\s*["']?sha256["']?\s*:\s*["']([0-9a-f]{64})["']/

/**
 * @param {{ expected: 'own' | 'stock', build: { engine: 'own' | 'stock', tag: string | null, sha256: string | null, reason: string }, bundleText: string | null }} input
 * @returns {string} the `ENGINE:` line
 * @throws when the set-up differs from `expected`
 */
export function checkEngineSetup({ expected, build, bundleText }) {
  const line = build.engine === 'own'
    ? `ENGINE: own ${build.tag} (sha256 ${build.sha256}), expected ${expected}`
    : `ENGINE: stock (${build.reason}), expected ${expected}`
  if (build.engine !== expected) {
    throw new Error(`${line} – the run asked for ${expected} but node_modules/electron holds ${build.engine}. ${expected === 'own' ? 'Run ERFANA_ENGINE=own npm ci.' : 'Run npm ci without ERFANA_ENGINE, or set ERFANA_ENGINE=own.'}`)
  }
  if (bundleText !== null) {
    // The inlined build-time record (`__ERFANA_ENGINE_BUILD__`, minified): `{engine:"own",tag:"v…-erfana.N",sha256:"…"`.
    // Anchored on engine + tag, because the bundle holds other sha256 fields (whisper downloads).
    const ownSha = OWN_RECORD_RE.exec(bundleText)?.[1] ?? null
    if (build.engine === 'own' && ownSha !== build.sha256) {
      throw new Error(`${line} – but out/main/index.js was built for ${ownSha ? `sha256 ${ownSha}` : 'stock'}. Rebuild it (npm run build:e2e).`)
    }
    if (build.engine === 'stock' && ownSha !== null) {
      throw new Error(`${line} – but out/main/index.js was built for the own engine (sha256 ${ownSha}). Rebuild it (npm run build:e2e).`)
    }
  }
  return line
}

/** {@link checkEngineSetup} on a checkout, with the run's environment. */
export function engineSetupOf(root, env = process.env) {
  const expected = env.ERFANA_ENGINE === 'own' ? 'own' : 'stock'
  const build = engineBuildOf(root, undefined, env)
  const bundle = join(root, 'out', 'main', 'index.js')
  return checkEngineSetup({ expected, build, bundleText: existsSync(bundle) ? readFileSync(bundle, 'utf8') : null })
}
