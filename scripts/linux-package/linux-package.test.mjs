// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Linux package's configuration: what a .deb and an .rpm must be built
 * with. What the built packages do is checked by `verify-packages.sh`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const ROOT = path.join(import.meta.dirname, '..', '..')
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8')
const config = require('js-yaml').load(read('electron-builder.yml'))
// The matcher electron-builder itself uses.
const { minimatch } = createRequire(require.resolve('app-builder-lib/package.json'))('minimatch')

/** The last pattern that names `file` decides, as electron-builder reads its list. */
const isPacked = (file) =>
  config.files.reduce((packed, raw) => {
    const excludes = raw.startsWith('!')
    return minimatch(file, excludes ? raw.slice(1) : raw, { dot: true }) ? !excludes : packed
  }, true)

describe('the Linux package configuration', () => {
  it('builds a .deb and an .rpm for x64 only', () => {
    expect(config.linux.target).toEqual([
      { target: 'deb', arch: ['x64'] },
      { target: 'rpm', arch: ['x64'] }
    ])
  })

  it('has one script that builds both', () => {
    expect(JSON.parse(read('package.json')).scripts['build:linux']).toBe('bash scripts/linux-package/build.sh')
    const script = read('scripts/linux-package/build.sh')
    expect(script).toMatch(/electron-builder --linux deb rpm --x64 --publish never/)
    // As in the release workflows: never pack the stock engine when Erfana's own is missing.
    expect(script).toMatch(/ERFANA_REQUIRE_ENGINE=own .*electron-vite build/)
  })

  // Regression: with these two left out, every PDF import fails in the installed app.
  it('packs the document parser that Linux loads', () => {
    const dir = 'node_modules/@llamaindex/liteparse-linux-x64-gnu'
    expect(isPacked(`${dir}/liteparse.linux-x64-gnu.node`)).toBe(true)
    expect(isPacked(`${dir}/libpdfium.so`)).toBe(true)
  })

  it('still leaves out the unused Linux copy that every platform would carry', () => {
    const dir = 'node_modules/@llamaindex/liteparse'
    expect(isPacked(`${dir}/liteparse.linux-x64-gnu.node`)).toBe(false)
    expect(isPacked(`${dir}/libpdfium.so`)).toBe(false)
  })

  it('pins the ffmpeg it ships', () => {
    const { FFMPEG_SHA256 } = require('../ensure-media-binaries.js')
    expect(FFMPEG_SHA256['linux-x64']).toMatch(/^[0-9a-f]{64}$/)
  })

  it('never turns the Chromium sandbox off', () => {
    expect(config.linux.executableArgs ?? []).toEqual([])
    expect(JSON.stringify(config.linux)).not.toContain('no-sandbox')
  })

  // Regression: a name that differs from the window's app id gives the dock a nameless second icon.
  it('names its menu entry as the window names itself', () => {
    expect(config.linux.executableName).toBe('erfana')
    expect(config.linux.desktop.entry.StartupWMClass).toBe('erfana')
    expect(JSON.parse(read('package.json')).desktopName).toBe('erfana.desktop')
  })

  it('offers "New Window" on the app icon, as the macOS dock and the Windows taskbar do', () => {
    // GNOME adds a "New Window" of its own unless the action has exactly this name: then the menu shows it two times.
    expect(config.linux.desktop.entry.Actions).toBe('new-window;')
    const action = config.linux.desktop.desktopActions['new-window']
    expect(action.Name).toBe('New Window')
    expect(action.Exec).toMatch(/erfana --new-window$/)
  })

  // Regression: an .rpm that does not own its folders leaves them, empty, in /opt after the app is removed.
  it('makes the .rpm own its folders', () => {
    expect(config.rpm.fpm).toEqual(['--directories=/opt/Erfana'])
  })

  it('has a maintainer and a category, which both package formats need', () => {
    expect(config.linux.maintainer).toMatch(/^.+ <[^@\s]+@qodeca\.com>$/)
    expect(config.linux.category).toBeTruthy()
  })
})
