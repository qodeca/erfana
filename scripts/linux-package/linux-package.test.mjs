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
import { lastLinuxRelease } from './last-linux-release.mjs'
import { appWindow } from './shell-windows.mjs'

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

describe('the Linux part of a release', () => {
  const yaml = require('js-yaml')
  const release = yaml.load(read('.github/workflows/release.yml')).jobs
  const build = yaml.load(read('.github/workflows/build_linux.yml'))

  it('stops the release when a Linux package is bad', () => {
    for (const job of ['build_mac', 'build_win', 'build_linux', 'upload_linux']) {
      expect(release.finalize.needs).toContain(job)
      expect(release.cleanup.needs).toContain(job)
      expect(release.cleanup.if).toContain(`needs.${job}.result != 'success'`)
    }
  })

  it('tests the packages after the build and before it hands them on', () => {
    const steps = build.jobs.build.steps
    const at = (text) => steps.findIndex((step) => JSON.stringify(step).includes(text))
    expect(at('npm run build:linux')).toBeGreaterThan(-1)
    expect(at('verify-packages.sh')).toBeGreaterThan(at('npm run build:linux'))
    expect(at('sha256sum --strict -c')).toBeGreaterThan(at('verify-packages.sh'))
    expect(at('"name":"linux-packages"')).toBeGreaterThan(at('sha256sum --strict -c'))
    expect(steps.some((step) => step['continue-on-error'])).toBe(false)
  })

  it('uploads only files with the hashes of the tested ones', () => {
    const { steps } = release.upload_linux
    const compare = steps.findIndex((step) => step.env?.SUMS === '${{ needs.build_linux.outputs.sha256sums }}' && step.run.includes('sha256sum --strict -c'))
    expect(compare).toBeGreaterThan(-1)
    expect(steps.findIndex((step) => step.run?.includes('gh release upload'))).toBeGreaterThan(compare)
  })

  it('can be started alone by hand, and leaves the night run and the Windows run as they were', () => {
    const jobs = yaml.load(read('.github/workflows/e2e-nightly.yml')).jobs
    const running = (part) => Object.keys(jobs).filter((name) => {
      const condition = String(jobs[name].if ?? '')
      if (condition.includes("(inputs.part || 'all') == 'all'")) return part === 'all'
      if (condition.includes("inputs.part == 'linux-packages'")) return part === 'linux-packages'
      if (condition.includes("inputs.part != 'linux-packages'")) return part !== 'linux-packages'
      return !condition.includes("github.event_name == 'schedule'") // the report: only after a night
    })
    expect(running('all')).toEqual(['e2e-nightly', 'windows-part', 'windows-checks', 'secrets', 'links'])
    expect(running('windows')).toEqual(['windows-part', 'windows-checks'])
    expect(running('linux-packages')).toEqual(['linux-packages'])
  })

  it('starts the app it built without a token that can change a release, and without a secret', () => {
    expect(build.permissions).toEqual({ contents: 'read' })
    expect(build.jobs.build.permissions).toBeUndefined()
    expect(release.build_linux.permissions).toEqual({ contents: 'read' })
    expect(release.build_linux.secrets).toBeUndefined()
    expect(read('.github/workflows/build_linux.yml')).not.toMatch(/\$\{\{\s*secrets\./)
  })

  it('checks the signature of an older package before it runs it', () => {
    const { run } = build.jobs.build.steps.find((step) => step.run?.includes('gh release download'))
    expect(run.indexOf('minisign -V')).toBeGreaterThan(run.indexOf('gh release download'))
    expect(run.indexOf('ERFANA_VERIFY_UPDATE_FROM')).toBeGreaterThan(run.indexOf('sha256sum --ignore-missing -c'))
    expect(run.indexOf('sha256sum --ignore-missing -c')).toBeGreaterThan(run.indexOf('minisign -V'))
  })

  it('also starts the app without a graphics card, where the window once never came', () => {
    const script = read('scripts/linux-package/verify-packages.sh')
    expect(script).toMatch(/start_app --count 30 --out/)
    expect(script).toMatch(/start_app --count 5 --app-arg=--disable-gpu/)
  })

  it('runs no install script of a package in the build container', () => {
    expect(read('scripts/linux-package/build.sh')).toMatch(/^ {2}npm ci .*--ignore-scripts$/m)
  })
})

describe('the window list of GNOME Shell', () => {
  // As GNOME Shell 51 printed it with Erfana open.
  const erfana = "{'app-id': <'erfana.desktop'>, 'client-type': <uint32 0>, 'is-hidden': <false>, 'title': <'ERFANA v0.30.0-beta.1'>, 'wm-class': <'erfana'>}"

  it('has no Erfana window on an empty desktop, or beside another app', () => {
    expect(appWindow('(@a{ta{sv}} {},)')).toBeNull()
    expect(appWindow("({uint64 1: {'title': <'erfana'>, 'wm-class': <'org.gnome.TextEditor'>}},)")).toBeNull()
  })

  it('does not take a message box or a hidden window for the main window', () => {
    expect(appWindow(`({uint64 1: ${erfana.replace('ERFANA v0.30.0-beta.1', 'Erfana started with problems')}},)`)).toBeNull()
    expect(appWindow(`({uint64 1: ${erfana.replace('<false>', '<true>')}},)`)).toBeNull()
  })

  it('has the Erfana window, and says how it talks to the desktop', () => {
    expect(appWindow(`({uint64 3373178973: ${erfana}},)`)).toEqual({ protocol: 'Wayland' })
    expect(appWindow(`({uint64 1: {'wm-class': <'other'>}, 2: ${erfana.replace('uint32 0', 'uint32 1')}},)`)).toEqual({ protocol: 'X11' })
  })
})

describe('the release an update test starts from', () => {
  const release = (version, { linux = true, draft = false } = {}) => ({
    tag_name: `v${version}`,
    draft,
    assets: [`erfana-${version}-setup.exe`, ...(linux ? [`erfana-${version}-amd64.deb`, `erfana-${version}-x86_64.rpm`] : [])].map((name) => ({ name }))
  })
  const before = [release('0.30.0-beta.1', { linux: false }), release('0.24.1', { linux: false })]

  it('is none before the first release with Linux packages', () => {
    expect(lastLinuxRelease(before, '0.30.0-beta.2')).toBeNull()
  })

  it('is the newest older one, not the last published one', () => {
    const list = [release('0.31.0-beta.1'), release('0.30.0'), release('0.30.0-beta.10'), release('0.30.0-beta.9'), ...before]
    expect(lastLinuxRelease(list, '0.30.1')).toBe('v0.30.0')
    expect(lastLinuxRelease(list, '0.30.0')).toBe('v0.30.0-beta.10')
    expect(lastLinuxRelease(list, '0.31.0')).toBe('v0.31.0-beta.1')
  })

  it('is no draft and no other kind of tag', () => {
    const list = [release('0.30.1', { draft: true }), { tag_name: 'whisper-build-v1.8.4', draft: false, assets: [] }, release('0.30.0'), ...before]
    expect(lastLinuxRelease(list, '0.31.0')).toBe('v0.30.0')
  })

  it('stops when a release that must have Linux packages has none', () => {
    expect(() => lastLinuxRelease([release('0.30.0', { linux: false }), ...before], '0.30.1')).toThrow(/v0\.30\.0 has no file .*amd64\.deb/)
  })
})
