// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which engine draws browser pages in a window (engine plan A2 task T1.3,
 * `docs/engine/plan/03-app-migration.md` § 3.2). Chosen once per window at its
 * creation: `webviewTag` is a window preference and cannot change later.
 *
 * Rule, each step fail-closed to `'view'`:
 *   1. the engine identity (S3) must be `own` – stock Electron never gets `webviewTag` (G-15);
 *   2. an unpackaged app may be told `ERFANA_BROWSER_ENGINE=webview|view` (developers and tests: the
 *      A3 page host runs behind it, with A3's minimal attach guard, before the full gate S4 exists);
 *   3. the `<webview>` back end must be released ({@link WEBVIEW_BACKEND_READY}, false until S4);
 *   4. else the per-OS default ({@link ENGINE_DEFAULT}).
 * A packaged app therefore reaches `'webview'` only once S4 sets the flag.
 * There is no user setting (owner decision Q-5).
 */
import type { BrowserEngine } from './BrowserSurface'
import type { EngineIdentity } from '../../engine/engineIdentity'

/** The per-OS default once the `<webview>` back end exists (owner decision D-14: per OS). */
export const ENGINE_DEFAULT: Readonly<Record<'darwin' | 'win32' | 'linux', BrowserEngine>> = { darwin: 'view', win32: 'view', linux: 'view' }

/** Whether the `<webview>` back end is released for packaged apps; flipped by the attach gate (plan S4). */
export const WEBVIEW_BACKEND_READY = false

export interface EngineChoiceInputs {
  readonly identity: Pick<EngineIdentity, 'engine'>
  readonly platform: string
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly webviewReady?: boolean
}

export interface EngineChoice {
  readonly engine: BrowserEngine
  readonly reason: string
}

export function selectEngine({ identity, platform, isPackaged, env, webviewReady = WEBVIEW_BACKEND_READY }: EngineChoiceInputs): EngineChoice {
  if (identity.engine !== 'own') return { engine: 'view', reason: 'stock Electron' }
  const override = isPackaged ? undefined : env.ERFANA_BROWSER_ENGINE
  if (override === 'view' || override === 'webview') return { engine: override, reason: 'ERFANA_BROWSER_ENGINE (unpackaged app)' }
  if (!webviewReady) return { engine: 'view', reason: 'the <webview> back end is not released yet' }
  const byOs = (ENGINE_DEFAULT as Record<string, BrowserEngine | undefined>)[platform]
  return byOs === undefined ? { engine: 'view', reason: `no default for ${platform}` } : { engine: byOs, reason: `default for ${platform}` }
}

/** The main window's `webviewTag`: on only for the `<webview>` engine. */
export const webviewTagFor = (choice: EngineChoice): boolean => choice.engine === 'webview'
