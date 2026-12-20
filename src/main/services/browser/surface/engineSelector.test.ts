// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { ENGINE_DEFAULT, WEBVIEW_BACKEND_READY, selectEngine, webviewTagFor } from './engineSelector'

const PLATFORMS = ['darwin', 'win32', 'linux', 'freebsd']
const ENVS = [{}, { ERFANA_BROWSER_ENGINE: 'webview' }, { ERFANA_BROWSER_ENGINE: 'view' }, { ERFANA_BROWSER_ENGINE: 'WEBVIEW' }, { ERFANA_BROWSER_ENGINE: '1' }]

describe('selectEngine', () => {
  // G-15 (docs/engine/plan/04-security.md § 6): on stock Electron every window reads back
  // webviewTag false, whatever the platform, packaging, environment or back-end readiness.
  it('G-15: stock Electron never gets webviewTag', () => {
    let combos = 0
    for (const platform of PLATFORMS) for (const isPackaged of [true, false]) for (const env of ENVS) for (const webviewReady of [true, false]) {
      const choice = selectEngine({ identity: { engine: 'stock' }, platform, isPackaged, env, webviewReady })
      expect(choice).toEqual({ engine: 'view', reason: 'stock Electron' })
      expect(webviewTagFor(choice)).toBe(false)
      combos++
    }
    expect(combos).toBe(80)
  })
  it('G-15: a packaged app or stock Electron never reaches webview while the back end is not released (today)', () => {
    expect(WEBVIEW_BACKEND_READY).toBe(false)
    let combos = 0
    for (const engine of ['own', 'stock'] as const) for (const isPackaged of [true, false]) for (const platform of PLATFORMS) for (const env of ENVS) {
      if (engine === 'own' && !isPackaged) continue // the developer switch, below
      const choice = selectEngine({ identity: { engine }, platform, isPackaged, env })
      expect(choice.engine).toBe('view')
      expect(webviewTagFor(choice)).toBe(false)
      combos++
    }
    expect(combos).toBe(60)
  })
  it('lets an unpackaged own-engine run choose webview with ERFANA_BROWSER_ENGINE before release (the A3 page host)', () => {
    const dev = { identity: { engine: 'own' as const }, platform: 'linux', isPackaged: false }
    expect(selectEngine({ ...dev, env: { ERFANA_BROWSER_ENGINE: 'webview' } })).toEqual({ engine: 'webview', reason: 'ERFANA_BROWSER_ENGINE (unpackaged app)' })
    expect(selectEngine({ ...dev, env: {} })).toEqual({ engine: 'view', reason: 'the <webview> back end is not released yet' })
    expect(selectEngine({ ...dev, env: { ERFANA_BROWSER_ENGINE: 'WEBVIEW' } }).engine).toBe('view')
  })
  it('takes ERFANA_BROWSER_ENGINE only in an unpackaged app', () => {
    const own = { identity: { engine: 'own' as const }, platform: 'linux', webviewReady: true }
    expect(selectEngine({ ...own, isPackaged: false, env: { ERFANA_BROWSER_ENGINE: 'webview' } })).toEqual({ engine: 'webview', reason: 'ERFANA_BROWSER_ENGINE (unpackaged app)' })
    expect(selectEngine({ ...own, isPackaged: true, env: { ERFANA_BROWSER_ENGINE: 'webview' } })).toEqual({ engine: 'view', reason: 'default for linux' })
    expect(selectEngine({ ...own, isPackaged: false, env: { ERFANA_BROWSER_ENGINE: 'bogus' } }).reason).toBe('default for linux')
  })
  it('falls back to the per-OS default, and to view on an OS without one', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      expect(selectEngine({ identity: { engine: 'own' }, platform, isPackaged: true, env: {}, webviewReady: true }).engine).toBe(ENGINE_DEFAULT[platform])
    }
    expect(selectEngine({ identity: { engine: 'own' }, platform: 'freebsd', isPackaged: true, env: {}, webviewReady: true })).toEqual({ engine: 'view', reason: 'no default for freebsd' })
  })
  it('turns webviewTag on only for the <webview> engine', () => {
    expect(webviewTagFor({ engine: 'webview', reason: '' })).toBe(true)
    expect(webviewTagFor({ engine: 'view', reason: '' })).toBe(false)
  })
})
