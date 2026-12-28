// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which Electron engine this app runs on: stock, or Erfana's own build from
 * qodeca/erfana-engine (engine plan S3, `docs/engine/plan/04-security.md` § 4.10).
 *
 * The own build reports the same `process.versions` as stock, so they cannot be
 * told apart at run time. The answer comes from `__ERFANA_ENGINE_BUILD__`, a
 * constant `electron-vite build` computes from `electron-engine.lock.json` and
 * the install marker (`scripts/lib/engine-build.mjs`) and inlines into the main
 * bundle inside `app.asar`. "own" holds only when that constant says so AND the
 * running Electron version is the one it was built for; anything else is stock.
 * No setting, environment variable or switch can change it.
 *
 * The version match is not an identity proof: a stock binary of the same version
 * passes it. Packaging ships the installed build (`electronDist` in
 * electron-builder.yml). See docs/engine/identity.md.
 */
import { existsSync } from 'node:fs'
import type { App } from 'electron'
import { logger } from '../LoggingService'

export type EngineKind = 'own' | 'stock'

/** The build-time half (`scripts/lib/engine-build.mjs` `resolveEngineBuild`). */
export interface EngineBuild {
  readonly engine: EngineKind
  readonly tag: string | null
  readonly sha256: string | null
  readonly electronVersion: string | null
  readonly reason: string
}

export interface EngineIdentity {
  readonly engine: EngineKind
  readonly build: EngineBuild
  /** `process.versions.electron` of the running app. */
  readonly runningElectron: string
  readonly reason: string
}

const STOCK_BUILD: EngineBuild = { engine: 'stock', tag: null, sha256: null, electronVersion: null, reason: 'no build-time engine record' }

/** Reads the inlined constant; anything malformed is stock (fail-closed). */
export function parseEngineBuild(raw: unknown): EngineBuild {
  if (!raw || typeof raw !== 'object') return STOCK_BUILD
  const b = raw as Record<string, unknown>
  const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
  const reason = str(b.reason) ?? 'no reason recorded'
  if (b.engine === 'own' && str(b.tag) && str(b.sha256) && str(b.electronVersion)) {
    return { engine: 'own', tag: str(b.tag), sha256: str(b.sha256), electronVersion: str(b.electronVersion), reason }
  }
  return { ...STOCK_BUILD, reason: b.engine === 'own' ? 'incomplete build-time engine record' : reason }
}

/** The run-time half: own only when the build says own and the running Electron matches. */
export function resolveEngineIdentity(build: EngineBuild, runningElectron: string | undefined): EngineIdentity {
  const running = runningElectron ?? 'unknown'
  if (build.engine !== 'own') return { engine: 'stock', build, runningElectron: running, reason: build.reason }
  if (build.electronVersion !== running) {
    return { engine: 'stock', build, runningElectron: running, reason: `built for Electron ${build.electronVersion}, running ${running}` }
  }
  return { engine: 'own', build, runningElectron: running, reason: build.reason }
}

/** The one `ENGINE:` line for logs; the About box shows `aboutEngineText` (plan A13). */
export function engineLine(id: EngineIdentity): string {
  if (id.engine === 'own') return `ENGINE: own ${id.build.tag} (Electron ${id.runningElectron}, sha256 ${id.build.sha256})`
  return `ENGINE: stock (Electron ${id.runningElectron}; ${id.reason})`
}

/** `v46.0.0-beta.6-erfana.0` → `46.0.0-beta.6-erfana.0`; the `-erfana.N` suffix is what marks our build. */
const OWN_TAG_RE = /^v?(\d.*-erfana\.\d+)$/

/**
 * The engine line people see in the About box (plan A13, E6). The own engine shows
 * its version with the visible `-erfana.N` suffix; `process.versions.electron` stays
 * the upstream text and is shown next to it. Stock shows the stock Electron version.
 * No hash and no reason: those are for the log line, not for a reader.
 */
export function aboutEngineText(id: EngineIdentity): string {
  if (id.engine === 'own') {
    const version = OWN_TAG_RE.exec(id.build.tag ?? '')?.[1] ?? id.build.tag
    return `Engine: Erfana's own Electron build ${version} (Electron ${id.runningElectron})`
  }
  return `Engine: stock Electron ${id.runningElectron}`
}

/** Where the .deb and the .rpm put the icon. The About box needs a real file, not one inside app.asar. */
const LINUX_ICON = '/usr/share/icons/hicolor/512x512/apps/erfana.png'

let cached: EngineIdentity | null = null

/** This app's engine, decided once per process. */
export function engineIdentity(): EngineIdentity {
  cached ??= resolveEngineIdentity(parseEngineBuild(__ERFANA_ENGINE_BUILD__), process.versions.electron)
  return cached
}

/**
 * Called once at startup: writes the `ENGINE:` line to the log and the engine text
 * into the native About panel (opened by the macOS app menu's `role: 'about'`).
 * On macOS only `credits` is set, so name, version and copyright keep their
 * Info.plist values. Linux ignores `credits` and has no Info.plist: its About box
 * (File > About) shows only what is set here.
 */
export function announceEngineIdentity(
  about: Pick<App, 'setAboutPanelOptions' | 'getVersion'>,
  platform: NodeJS.Platform = process.platform,
  exists: (path: string) => boolean = existsSync
): void {
  const id = engineIdentity()
  logger.info(engineLine(id))
  about.setAboutPanelOptions({
    credits: aboutEngineText(id),
    ...(platform === 'linux' && {
      applicationName: 'Erfana',
      applicationVersion: about.getVersion(),
      ...(exists(LINUX_ICON) && { iconPath: LINUX_ICON })
    })
  })
}
