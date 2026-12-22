// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Rebuilds the app's native modules (node-pty) for the Electron that is installed. The last step of `postinstall`.
 *
 * - Stock Electron: runs `electron-builder install-app-deps`, unchanged.
 * - No electron-builder in node_modules (an install without dev dependencies): nothing to rebuild with, so it says
 *   so in one line and exits 0.
 * - Erfana's own build (ERFANA_ENGINE=own, and `scripts/install-engine.mjs` put it in, so its marker is there):
 *   `install-app-deps` would build for the wrong Electron on two counts. It takes the version from
 *   `node_modules/electron/package.json` – the stock package, which stays as it is – and @electron/rebuild maps a
 *   version to its ABI through `node-abi`, whose table lags new Electron majors (4.38.0 says 150 for 46.0.0-beta.6,
 *   whose real ABI is 154). Either way `scripts/native-smoke.cjs` then fails on the own build. So this runs
 *   electron-builder's own rebuild step – the options `install-app-deps` gives it, from the project's
 *   electron-builder config – with the own build's version (`dist/version`) and its ABI as the build itself reports
 *   it (`process.versions.modules`, run as Node), passed as `forceABI`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { URL, fileURLToPath } from 'node:url'
import { platformPath } from './install-engine.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
/** The marker `scripts/install-engine.mjs` writes into the own build's dist after its hash check. */
const MARKER = '.erfana-engine.json'
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

/**
 * Erfana's own Electron build in `electronDir`: its version and the path of its executable; null for stock Electron.
 *
 * @returns {{ version: string, exe: string } | null}
 */
export function ownEngine({ env = process.env, electronDir = join(ROOT, 'node_modules', 'electron'), platformKey = `${process.platform}-${process.arch}` } = {}) {
  if (env.ERFANA_ENGINE !== 'own') return null
  const dist = join(electronDir, 'dist')
  if (!existsSync(join(dist, MARKER))) return null
  const versionFile = join(dist, 'version')
  if (!existsSync(versionFile)) throw new Error(`${versionFile} is missing: the own Electron build in ${dist} is incomplete`)
  const version = readFileSync(versionFile, 'utf8').trim()
  if (!VERSION.test(version)) throw new Error(`${versionFile} holds "${version}", not an Electron version`)
  return { version, exe: join(dist, platformPath(platformKey)) }
}

/**
 * Stock Electron of another line than package.json pins, for the C3 lane (`ERFANA_E2E_STOCK_ELECTRON` set, no own-build
 * marker in dist): its version and executable; null otherwise.
 *
 * @returns {{ version: string, exe: string } | null}
 */
export function stockPinned({ env = process.env, electronDir = join(ROOT, 'node_modules', 'electron'), platformKey = `${process.platform}-${process.arch}` } = {}) {
  if (!env.ERFANA_E2E_STOCK_ELECTRON) return null
  const dist = join(electronDir, 'dist')
  if (existsSync(join(dist, MARKER))) return null
  const versionFile = join(dist, 'version')
  if (!existsSync(versionFile)) throw new Error(`${versionFile} is missing: the stock Electron in ${dist} is incomplete`)
  const version = readFileSync(versionFile, 'utf8').trim()
  if (!VERSION.test(version)) throw new Error(`${versionFile} holds "${version}", not an Electron version`)
  return { version, exe: join(dist, platformPath(platformKey)) }
}

/** The ABI the Electron at `exe` reports (`process.versions.modules`), run as Node. */
export function electronAbi(exe, run = spawnSync) {
  const r = run(exe, ['-p', 'process.versions.modules'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 60_000 })
  const abi = String(r.stdout ?? '').trim()
  if (r.status !== 0 || !/^\d+$/.test(abi)) throw new Error(`could not read the ABI of ${exe} (exit ${r.status}): ${String(r.stderr ?? '').trim() || abi}`)
  return abi
}

/** electron-builder's rebuild step with the options `install-app-deps` gives it, for `version` at ABI `abi`. */
async function rebuildFor({ version, abi }, projectDir) {
  const builder = createRequire(join(projectDir, 'node_modules', 'electron-builder', 'package.json'))
  const { getConfig, computeDefaultAppDirectory } = builder('app-builder-lib/out/util/config/config')
  const { orNullIfFileNotExist } = builder('app-builder-lib/out/util/config/load')
  const { determinePackageManagerEnv } = builder('app-builder-lib/out/node-module-collector')
  const { rebuild } = builder('app-builder-lib/out/util/rebuild')
  const { Lazy } = builder('lazy-val')
  const { readJson } = builder('fs-extra')
  const packageMetadata = new Lazy(() => orNullIfFileNotExist(readJson(join(projectDir, 'package.json'))))
  const config = await getConfig(projectDir, null, { electronVersion: version }, packageMetadata)
  const appDir = await computeDefaultAppDirectory(projectDir, config.directories?.app)
  // As install-app-deps does: `workspaceRoot` is itself a promise.
  const workspaceRoot = await (await determinePackageManagerEnv({ projectDir, appDir, workspaceRoot: undefined }).value).workspaceRoot
  // The options of app-builder-lib's `yarn.rebuild` (the path install-app-deps takes with node_modules present), plus forceABI.
  await rebuild({
    buildPath: appDir,
    electronVersion: version,
    forceABI: Number(abi),
    arch: process.arch === 'arm' ? 'armv7l' : process.arch,
    platform: process.platform,
    buildFromSource: config.buildDependenciesFromSource === true,
    projectRootPath: workspaceRoot || projectDir || appDir,
    mode: config.nativeRebuilder === 'legacy' || !config.nativeRebuilder ? 'sequential' : config.nativeRebuilder,
    disablePreGypCopy: true
  })
}

/**
 * @returns {Promise<{ result: 'stock' | 'no-builder' } | { result: 'own' | 'stock-pinned', version: string, abi: string }>} which Electron the modules were built for
 */
export async function installAppDeps({
  env = process.env, projectDir = ROOT, electronDir = join(projectDir, 'node_modules', 'electron'),
  readAbi = electronAbi,
  runStock = () => {
    const cli = join(projectDir, 'node_modules', 'electron-builder', 'cli.js')
    const r = spawnSync(process.execPath, [cli, 'install-app-deps'], { cwd: projectDir, stdio: 'inherit' })
    if (r.status !== 0) throw new Error(`electron-builder install-app-deps failed with exit code ${r.status}`)
  },
  runOwn = rebuildFor, log = (m) => console.log(`[install-app-deps] ${m}`),
  hasBuilder = () => existsSync(join(projectDir, 'node_modules', 'electron-builder', 'package.json'))
} = {}) {
  if (!hasBuilder()) {
    log('electron-builder is not installed: native modules were not rebuilt')
    return { result: 'no-builder' }
  }
  const own = ownEngine({ env, electronDir })
  if (own === null) {
    const pinned = stockPinned({ env, electronDir })
    if (pinned !== null) {
      // The C3 lane (engine plan T4): stock Electron of a newer line put in with `npm install --no-save`. node-abi
      // may not know that line's ABI yet, so it is built as the own build is: for dist/version at the ABI it reports.
      const abi = readAbi(pinned.exe)
      log(`rebuilding native modules for stock Electron ${pinned.version} (ABI ${abi}), ERFANA_E2E_STOCK_ELECTRON`)
      await runOwn({ version: pinned.version, abi }, projectDir)
      return { result: 'stock-pinned', version: pinned.version, abi }
    }
    runStock()
    return { result: 'stock' }
  }
  const abi = readAbi(own.exe)
  log(`rebuilding native modules for Erfana's own Electron ${own.version} (ABI ${abi})`)
  await runOwn({ version: own.version, abi }, projectDir)
  return { result: 'own', version: own.version, abi }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  installAppDeps().catch((e) => { console.error(`[install-app-deps] ${e.message}`); process.exitCode = 1 })
}
