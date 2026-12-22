// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Shared parts of the engine-switch quality runs (engine PLAN M1, M4, M5;
 * `docs/engine/plan/05-quality-a11y-ime.md`): the identity block every result
 * starts with, the OS input helper, page-element screen points for real
 * clicks, and writing a result file that the schema accepts.
 *
 * The runs are `*.bench.ts` files in the env-gated `bench` project: they
 * record numbers and only assert that a run was valid. Results go to
 * `$ERFANA_QUALITY_OUT` (default `.local/quality/results/<YYYY-MM-DD>/`).
 */
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { engineBuildOf } from '../../scripts/lib/engine-build.mjs'
import { createInjector, type Injector } from '../../scripts/quality/inject/index.mjs'
import {
  RESULT_SCHEMA_ID,
  RESULT_SCHEMA_VERSION,
  resultFileName,
  validateResult,
  type QualityConfig,
  type QualityIdentity,
  type QualityOs,
  type QualityResult,
  type QualityVerdict
} from '../../scripts/quality/result-schema.mjs'
import type { BrowserPagePage } from '../pages/browser-page.page'

const PROJECT_ROOT = path.join(__dirname, '..', '..')
const LOCAL_DIR = path.join(PROJECT_ROOT, '.local', 'quality')

/** The configuration under test; C0 unless `ERFANA_QUALITY_CONFIG` names C1 or C2 (plan § 3.1). */
export const QUALITY_CONFIG: QualityConfig = parseConfig(process.env.ERFANA_QUALITY_CONFIG)

/**
 * The page host the configuration needs, for the app's environment (`test.use({ appEnv })`):
 * C1 the `<webview>` host, C2 the native view. Without it the own engine takes its default host,
 * and a C1 run comes out `void` ("C1 needs the webview tab engine"). C0 pins nothing: stock
 * Electron never picks the `<webview>` host.
 */
export const QUALITY_APP_ENV: Record<string, string> =
  QUALITY_CONFIG === 'C0' ? {} : { ERFANA_BROWSER_ENGINE: QUALITY_CONFIG === 'C1' ? 'webview' : 'view' }

function parseConfig(raw: string | undefined): QualityConfig {
  if (raw === undefined || raw === '') return 'C0'
  if (raw === 'C0' || raw === 'C1' || raw === 'C2') return raw
  throw new Error(`ERFANA_QUALITY_CONFIG must be C0, C1 or C2, not ${raw}`)
}

/** Real OS input is opt-in on top of the bench gate: it takes over the keyboard and pointer of the desktop. */
export const REAL_INPUT_ENABLED = process.env.ERFANA_QUALITY_INPUT === '1'
/** The OSes with an input helper here: macOS and Windows. Linux rows are record-only (plan § 0 Q-X2). */
export const REAL_INPUT_SUPPORTED = process.platform === 'darwin' || process.platform === 'win32'

export function osKey(): QualityOs {
  if (process.platform === 'darwin') return 'mac'
  if (process.platform === 'win32') return 'win'
  return 'lin'
}

function osVersion(): string | null {
  try {
    if (process.platform === 'darwin') return execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim() || null
    return os.version() || null
  } catch {
    return null
  }
}

function gitCommit(): string | null {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: PROJECT_ROOT, encoding: 'utf8' }).trim() || null
  } catch {
    return null
  }
}

let injector: Injector | null = null

/** The OS input helper (compiled once on macOS into `.local/quality/bin/`; Windows PowerShell on Windows). */
export function osInput(): Injector {
  injector ??= createInjector({ helperDir: path.join(PROJECT_ROOT, 'scripts', 'quality', 'inject'), cacheDir: path.join(LOCAL_DIR, 'bin') })
  return injector
}

/** The page engine the window actually uses, from the DOM (plan § 3.3 rule 1). */
async function probeTabEngine(window: Page): Promise<{ tabEngine: 'view' | 'webview'; surfaceEmbedPresent: boolean | null }> {
  const probe = await window.evaluate(() => {
    const webview = document.querySelector('webview')
    if (webview === null) return { webview: false, embed: false }
    return { webview: true, embed: webview.shadowRoot?.querySelector('embed') != null }
  })
  return probe.webview
    ? { tabEngine: 'webview', surfaceEmbedPresent: probe.embed }
    : { tabEngine: 'view', surfaceEmbedPresent: null }
}

/**
 * The identity block (plan § 3.3 rules 1 and 2). Call it while the run's
 * browser tab is open, so the tab-engine probe sees it.
 */
export async function collectIdentity(app: ElectronApplication, window: Page): Promise<QualityIdentity> {
  const versions = await app.evaluate(({ app: electronApp }) => ({
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    v8: process.versions.v8,
    appVersion: electronApp.getVersion()
  }))
  const build = engineBuildOf(PROJECT_ROOT)
  const session = REAL_INPUT_SUPPORTED ? await osInput().session() : { screenLocked: null, frontApp: null }
  const platform = process.platform
  if (platform !== 'darwin' && platform !== 'win32' && platform !== 'linux') throw new Error(`no OS key for ${platform}`)
  return {
    config: QUALITY_CONFIG,
    ...(await probeTabEngine(window)),
    engine: { kind: build.engine, tag: build.tag, sha256: build.sha256, reason: build.reason },
    versions: { electron: versions.electron, chrome: versions.chrome, node: versions.node, v8: versions.v8 },
    os: { key: osKey(), platform, arch: process.arch, release: os.release(), version: osVersion() },
    app: { version: versions.appVersion, commit: gitCommit() },
    // Fix 4's outline command is probed by the outline rows (P4), not here.
    outlineCdpPresent: null,
    screenLocked: session.screenLocked,
    frontApp: session.frontApp,
    capturedAt: new Date().toISOString()
  }
}

/** Where results are written. */
export function qualityOutDir(): string {
  return process.env.ERFANA_QUALITY_OUT ?? path.join(LOCAL_DIR, 'results', new Date().toISOString().slice(0, 10))
}

export interface ResultDraft {
  row: string
  scenario: string | null
  identity: QualityIdentity
  machine: Record<string, string | number>
  startedAt: string
  data: Record<string, unknown>
  verdict: { status: QualityVerdict; notes: string[] }
  /** Evidence file name: `<os>-<config>-<row>` (true, the default) or `<os>-<row>` (false). */
  perConfig?: boolean
  suffix?: string
}

/**
 * Validate and write one result file; a result the schema refuses is not
 * written, and the problems are thrown.
 */
export async function writeQualityResult(draft: ResultDraft): Promise<string> {
  const result: QualityResult = {
    schema: RESULT_SCHEMA_ID,
    schemaVersion: RESULT_SCHEMA_VERSION,
    row: draft.row,
    scenario: draft.scenario,
    identity: draft.identity,
    machine: draft.machine,
    startedAt: draft.startedAt,
    finishedAt: new Date().toISOString(),
    data: draft.data,
    verdict: draft.verdict
  }
  const checked = validateResult(result)
  if (!checked.ok) throw new Error(`result ${draft.row} does not match the schema:\n${checked.problems.join('\n')}`)
  const dir = qualityOutDir()
  await fs.promises.mkdir(dir, { recursive: true })
  const name = resultFileName({ os: draft.identity.os.key, config: draft.perConfig === false ? null : draft.identity.config, row: draft.row, suffix: draft.suffix })
  const file = path.join(dir, name)
  await fs.promises.writeFile(file, JSON.stringify(result, null, 2) + '\n', 'utf-8')
  console.log(`[quality] ${name} ${draft.verdict.status}`)
  return file
}

/**
 * The verdict a run must take when its identity is inconsistent (wrong engine
 * for the config, a locked screen): `void`, with the reasons; otherwise `null`.
 */
export function voidVerdict(problems: readonly string[]): { status: 'void'; notes: string[] } | null {
  return problems.length > 0 ? { status: 'void', notes: [...problems] } : null
}

/**
 * The screen point, in the units the OS input helper takes, of the centre of
 * the page element `#id`: the page rect inside the page area, the page area
 * inside Erfana's window, the window's content origin on the screen, in
 * Electron's DIP – the points macOS input takes. On Windows the helper takes
 * physical pixels, so main converts the point with `screen.dipToScreenPoint`.
 */
export async function pageElementScreenPoint(
  app: ElectronApplication,
  pageArea: Locator,
  page: BrowserPagePage,
  id: string
): Promise<{ x: number; y: number }> {
  const rect = await page.eval<{ x: number; y: number; width: number; height: number } | null>(`window.__quality.rect(${JSON.stringify(id)})`)
  if (rect === null) throw new Error(`the page has no #${id}`)
  const area = await pageArea.boundingBox()
  if (area === null) throw new Error('the page area is not laid out')
  const inWindow = { x: area.x + rect.x + rect.width / 2, y: area.y + rect.y + rect.height / 2 }
  return app.evaluate(({ BrowserWindow, screen }, point) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
    if (win === undefined) throw new Error('no visible window')
    const content = win.getContentBounds()
    const zoom = win.webContents.getZoomFactor()
    const dip = { x: Math.round(content.x + point.x * zoom), y: Math.round(content.y + point.y * zoom) }
    if (process.platform !== 'win32') return dip
    const physical = screen.dipToScreenPoint(dip)
    return { x: Math.round(physical.x), y: Math.round(physical.y) }
  }, inWindow)
}
