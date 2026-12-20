// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { ENGINE_DEFAULT, WEBVIEW_BACKEND_READY, engineDefaultFor, selectEngine, webviewTagFor } from './engineSelector'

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
  it('reads no inherited key as an OS default', () => {
    for (const platform of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(engineDefaultFor(platform)).toBeUndefined()
      expect(selectEngine({ identity: { engine: 'own' }, platform, isPackaged: true, env: {}, webviewReady: true })).toEqual({ engine: 'view', reason: `no default for ${platform}` })
    }
  })
  it('turns webviewTag on only for the <webview> engine', () => {
    expect(webviewTagFor({ engine: 'webview', reason: '' })).toBe(true)
    expect(webviewTagFor({ engine: 'view', reason: '' })).toBe(false)
  })
})

// Engine plan A11: the per-OS default table is the internal switch – there is no user setting (Q-5).
describe('ENGINE_DEFAULT (per-OS default table)', () => {
  it('covers exactly macOS, Windows and Linux', () => {
    expect(Object.keys(ENGINE_DEFAULT).sort()).toEqual(['darwin', 'linux', 'win32'])
  })
  // O-5 (plan/03 § 11): filled from the K/W rows; none is measured yet (PLAN M11), so every OS keeps the native view.
  // Flip an OS here only with its rows, and say which rows in the commit.
  it('keeps the native view on every OS until its K/W rows are measured', () => {
    expect(ENGINE_DEFAULT).toEqual({ darwin: 'view', win32: 'view', linux: 'view' })
    for (const platform of ['darwin', 'win32', 'linux']) expect(engineDefaultFor(platform)).toBe('view')
  })
  it('cannot be changed at run time', () => {
    expect(Object.isFrozen(ENGINE_DEFAULT)).toBe(true)
    expect(() => { (ENGINE_DEFAULT as Record<string, string>).linux = 'webview' }).toThrow(TypeError)
    expect(engineDefaultFor('linux')).toBe('view')
  })
  it('is what an own build with the back end ready picks, whatever the table says per OS', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      expect(selectEngine({ identity: { engine: 'own' }, platform, isPackaged: true, env: {}, webviewReady: true }))
        .toEqual({ engine: ENGINE_DEFAULT[platform], reason: `default for ${platform}` })
    }
  })
})
