// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which page host draws browser pages in a window. Chosen once per window at its creation:
 * `webviewTag` is a window preference and cannot change later.
 *
 * Erfana runs on its own Electron build and hosts each page in a `<webview>`, on every OS, packaged or
 * not (owner decision 2026-12-24: the old engine is dropped). There is no setting, variable or switch.
 * Fail-closed (G-15): a binary that is not Erfana's own build – a platform Erfana has none for – never gets
 * `webviewTag`, because stock Electron lacks the fixes the attach gate relies on.
 */
import type { BrowserEngine } from './BrowserSurface'
import type { EngineIdentity } from '../../engine/engineIdentity'

export interface EngineChoice {
  readonly engine: BrowserEngine
  readonly reason: string
}

export function selectEngine(identity: Pick<EngineIdentity, 'engine'>): EngineChoice {
  return identity.engine === 'own' ? { engine: 'webview', reason: "Erfana's own Electron build" } : { engine: 'view', reason: 'stock Electron' }
}

/** The main window's `webviewTag`: on only for the `<webview>` engine. */
export const webviewTagFor = (choice: EngineChoice): boolean => choice.engine === 'webview'
