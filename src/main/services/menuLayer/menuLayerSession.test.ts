// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, expect, it, vi } from 'vitest'
import { pathToFileURL } from 'url'
import { join, resolve } from 'path'

vi.mock('electron', () => ({ session: { fromPartition: vi.fn() } }))
vi.mock('../LoggingService', () => ({ logger: { warn: vi.fn() } }))
vi.mock('@electron-toolkit/utils', () => ({ is: { dev: false } }))

import { isAllowedLayerUrl, MENU_LAYER_PARTITION, menuLayerWebPreferences } from './menuLayerSession'
import { menuLayerSupported } from './menuLayerSupport'

const RENDERER = resolve('/app/out/renderer')
const prod = { devServerUrl: null, rendererDir: RENDERER }
const dev = { devServerUrl: 'http://localhost:5173', rendererDir: RENDERER }

describe('isAllowedLayerUrl (#530 slice 12, QG SEC-5)', () => {
  it.each([
    [pathToFileURL(join(RENDERER, 'menuLayer.html')).href + '?surface=menu', true],
    [pathToFileURL(join(RENDERER, 'assets', 'menuLayer-1.js')).href, true],
    [pathToFileURL(resolve('/app/out/main/index.js')).href, false],
    [pathToFileURL(resolve('/etc/passwd')).href, false],
    ['https://example.com/x.js', false],
    ['http://localhost:5173/menuLayer.html', false],
    ['data:font/woff2;base64,AAAA', true],
    ['not a url', false]
  ])('production: %s → %s', (url, allowed) => {
    expect(isAllowedLayerUrl(url, prod)).toBe(allowed)
  })

  it.each([
    ['http://localhost:5173/menuLayer.html?surface=toast', true],
    ['http://localhost:5173/src/menuLayer/main.tsx', true],
    ['http://localhost:5173/@vite/client', true],
    ['http://localhost:5173/index.html', false],
    ['http://evil.test:5173/menuLayer.html', false],
    [pathToFileURL(join(RENDERER, 'menuLayer.html')).href, false]
  ])('development: %s → %s', (url, allowed) => {
    expect(isAllowedLayerUrl(url, dev)).toBe(allowed)
  })
})

describe('menuLayerWebPreferences', () => {
  it('is sandboxed, isolated, Node-free and on its own in-memory partition', () => {
    const prefs = menuLayerWebPreferences('/p/menuLayer.js')
    expect(prefs).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, partition: MENU_LAYER_PARTITION })
    expect(MENU_LAYER_PARTITION.startsWith('persist:')).toBe(false)
  })
})

describe('menuLayerSupported (go/no-go per platform)', () => {
  it.each<[NodeJS.Platform, Record<string, string>, boolean]>([
    ['darwin', {}, true],
    ['linux', {}, true],
    ['win32', {}, false],
    ['win32', { ERFANA_MENU_LAYER: '1' }, true],
    ['darwin', { ERFANA_MENU_LAYER: '0' }, false]
  ])('%s %o → %s', (platform, env, expected) => {
    expect(menuLayerSupported(platform, env)).toBe(expected)
  })
})
