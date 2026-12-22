// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { assertPackagedName } = require('./packagedName.js')
const { removeDefaultApp } = require('./electron-extract.js')

const NAMES = { productName: 'Erfana', productFilename: 'Erfana', appId: 'com.erfana.app' }

function plist(entries) {
  const body = Object.entries(entries).map(([k, v]) => `<key>${k}</key>\n<string>${v}</string>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n${body}\n</dict></plist>\n`
}

/** A packed macOS tree as electron-builder leaves it; `over` changes one part. */
function macTree(dir, over = {}) {
  const app = over.app ?? 'Erfana.app'
  const contents = path.join(dir, app, 'Contents')
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true })
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true })
  fs.mkdirSync(path.join(contents, 'Frameworks', over.helper ?? 'Erfana Helper.app'), { recursive: true })
  fs.mkdirSync(path.join(contents, 'Frameworks', 'Electron Framework.framework'), { recursive: true })
  fs.writeFileSync(path.join(contents, 'MacOS', over.exe ?? 'Erfana'), '')
  fs.writeFileSync(path.join(contents, 'Info.plist'), plist({
    CFBundleName: 'Erfana', CFBundleDisplayName: 'Erfana', CFBundleExecutable: over.exe ?? 'Erfana',
    CFBundleIdentifier: over.id ?? 'com.erfana.app', CFBundleIconFile: over.icon ?? 'icon.icns',
    ...over.plist
  }))
  if (over.demo) fs.writeFileSync(path.join(contents, 'Resources', 'default_app.asar'), '')
}

describe('the packaged app is Erfana, not Electron (engine plan E6)', () => {
  let dir
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-e6-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('accepts a macOS bundle with Erfana name, id, icon and helpers (Electron Framework stays as upstream)', () => {
    macTree(dir)
    expect(() => assertPackagedName(dir, 'darwin', NAMES)).not.toThrow()
  })

  it.each([
    ['the bundle is still Electron.app', { app: 'Electron.app' }, /expected exactly Erfana\.app/],
    ['CFBundleName says Electron', { plist: { CFBundleName: 'Electron' } }, /CFBundleName is "Electron"/],
    ['the bundle id is Electron\'s', { id: 'com.github.Electron' }, /CFBundleIdentifier is "com\.github\.Electron"/],
    ['the icon is Electron\'s', { icon: 'electron.icns' }, /CFBundleIconFile is "electron\.icns"/],
    ['a helper is named Electron Helper', { helper: 'Electron Helper.app' }, /helper Electron Helper\.app/],
    ['Electron\'s demo app is in the bundle', { demo: true }, /default_app\.asar/]
  ])('refuses a macOS bundle where %s', (_label, over, message) => {
    macTree(dir, over)
    expect(() => assertPackagedName(dir, 'darwin', NAMES)).toThrow(message)
  })

  it('refuses a Windows tree whose binary or leftover is electron.exe, and accepts Erfana.exe', () => {
    fs.writeFileSync(path.join(dir, 'Erfana.exe'), '')
    expect(() => assertPackagedName(dir, 'win32', { executable: 'Erfana.exe' })).not.toThrow()
    expect(() => assertPackagedName(dir, 'win32', { executable: 'electron.exe' })).toThrow(/binary is named electron\.exe/)
    fs.writeFileSync(path.join(dir, 'electron.exe'), '')
    expect(() => assertPackagedName(dir, 'win32', { executable: 'Erfana.exe' })).toThrow(/electron\.exe is still/)
  })
})

describe('afterExtract removes Electron\'s demo app from a custom engine dist', () => {
  let dir
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erfana-e6x-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('on macOS, from every .app in the output', () => {
    const res = path.join(dir, 'Electron.app', 'Contents', 'Resources')
    fs.mkdirSync(res, { recursive: true })
    fs.writeFileSync(path.join(res, 'default_app.asar'), 'demo')
    expect(removeDefaultApp(dir, 'darwin')).toEqual([path.join(res, 'default_app.asar')])
    expect(fs.existsSync(path.join(res, 'default_app.asar'))).toBe(false)
  })

  it('on Windows and Linux, from resources/; nothing to do is fine', () => {
    fs.mkdirSync(path.join(dir, 'resources'))
    fs.writeFileSync(path.join(dir, 'resources', 'default_app.asar'), 'demo')
    expect(removeDefaultApp(dir, 'win32')).toHaveLength(1)
    expect(removeDefaultApp(dir, 'linux')).toEqual([])
  })
})
