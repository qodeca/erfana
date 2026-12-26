// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { info: vi.fn() } }))

import { logger } from '../LoggingService'
import { aboutEngineText, announceEngineIdentity, engineIdentity, engineLine, parseEngineBuild, resolveEngineIdentity, type EngineBuild } from './engineIdentity'

const OWN: EngineBuild = { engine: 'own', tag: 'v46.0.0-beta.6-erfana.0', sha256: 'ab'.repeat(32), electronVersion: '46.0.0-beta.6', reason: 'lock and marker agree' }

describe('parseEngineBuild', () => {
  it('keeps a complete own record', () => expect(parseEngineBuild({ ...OWN })).toEqual(OWN))
  it.each([undefined, null, 'own', 42, {}])('reads %j as stock', (raw) => expect(parseEngineBuild(raw).engine).toBe('stock'))
  it.each(['tag', 'sha256', 'electronVersion'] as const)('reads an own record without %s as stock', (key) => {
    const b = parseEngineBuild({ ...OWN, [key]: '' })
    expect(b).toMatchObject({ engine: 'stock', tag: null, reason: 'incomplete build-time engine record' })
  })
  it('keeps a stock record’s reason', () => expect(parseEngineBuild({ engine: 'stock', reason: 'no lock' }).reason).toBe('no lock'))
  it('names a missing reason', () => expect(parseEngineBuild({ engine: 'stock' }).reason).toBe('no reason recorded'))
})

describe('resolveEngineIdentity', () => {
  it('is own only when the build says own and the running Electron matches', () => {
    expect(resolveEngineIdentity(OWN, '46.0.0-beta.6')).toMatchObject({ engine: 'own', runningElectron: '46.0.0-beta.6' })
  })
  it('is stock when the running Electron is another version (a stock binary swapped in)', () => {
    expect(resolveEngineIdentity(OWN, '46.0.0-beta.5')).toMatchObject({ engine: 'stock', reason: 'built for Electron 46.0.0-beta.6, running 46.0.0-beta.5' })
    expect(resolveEngineIdentity(OWN, undefined)).toMatchObject({ engine: 'stock', runningElectron: 'unknown' })
  })
  it('is stock for a stock build whatever runs', () => {
    expect(resolveEngineIdentity(parseEngineBuild({ engine: 'stock', reason: 'no lock' }), '46.0.0-beta.6')).toMatchObject({ engine: 'stock', reason: 'no lock' })
  })
})

describe('the ENGINE line', () => {
  it('names the tag and hash for own, the reason for stock', () => {
    expect(engineLine(resolveEngineIdentity(OWN, '46.0.0-beta.6'))).toBe(`ENGINE: own v46.0.0-beta.6-erfana.0 (Electron 46.0.0-beta.6, sha256 ${OWN.sha256})`)
    expect(engineLine(resolveEngineIdentity(parseEngineBuild({ engine: 'stock', reason: 'no lock' }), '44.9.3'))).toBe('ENGINE: stock (Electron 44.9.3; no lock)')
  })
})

describe('the About box engine text', () => {
  it('shows the own version with its visible -erfana.N suffix and the upstream Electron version', () => {
    expect(aboutEngineText(resolveEngineIdentity(OWN, '46.0.0-beta.6'))).toBe("Engine: Erfana's own Electron build 46.0.0-beta.6-erfana.0 (Electron 46.0.0-beta.6)")
  })
  it('shows the tag unchanged when it lacks the suffix (fail-visible, never a made-up version)', () => {
    expect(aboutEngineText(resolveEngineIdentity({ ...OWN, tag: 'custom' }, '46.0.0-beta.6'))).toBe("Engine: Erfana's own Electron build custom (Electron 46.0.0-beta.6)")
  })
  it('shows the stock text, without the log reason, on stock Electron', () => {
    expect(aboutEngineText(resolveEngineIdentity(parseEngineBuild({ engine: 'stock', reason: 'no lock' }), '44.9.3'))).toBe('Engine: stock Electron 44.9.3')
  })
  it('shows stock when an own record runs on another Electron version', () => {
    expect(aboutEngineText(resolveEngineIdentity(OWN, '46.0.0-beta.5'))).toBe('Engine: stock Electron 46.0.0-beta.5')
  })
})

describe('engineIdentity', () => {
  beforeEach(() => vi.mocked(logger.info).mockClear())
  it.each(['darwin', 'win32'] as const)('reads the inlined build record (stock in unit tests) and announces it to the log and, on %s, only as credits to the About panel', (platform) => {
    expect(engineIdentity().engine).toBe('stock')
    expect(engineIdentity()).toBe(engineIdentity())
    const about = { setAboutPanelOptions: vi.fn(), getVersion: () => '1.2.3' }
    announceEngineIdentity(about, platform)
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/^ENGINE: stock \(Electron .*; unit tests\)$/))
    expect(about.setAboutPanelOptions).toHaveBeenCalledTimes(1)
    expect(about.setAboutPanelOptions).toHaveBeenCalledWith({ credits: expect.stringMatching(/^Engine: stock Electron \S+$/) })
  })

  // Regression: Linux has no Info.plist, so without these the About box says only "erfana".
  it('gives the Linux About box the name, the version and the installed icon', () => {
    const about = { setAboutPanelOptions: vi.fn(), getVersion: () => '1.2.3' }
    announceEngineIdentity(about, 'linux', () => true)
    expect(about.setAboutPanelOptions).toHaveBeenCalledWith(
      expect.objectContaining({ applicationName: 'Erfana', applicationVersion: '1.2.3', iconPath: '/usr/share/icons/hicolor/512x512/apps/erfana.png' })
    )
  })
  it('names no icon when the app is not installed from a package', () => {
    const about = { setAboutPanelOptions: vi.fn(), getVersion: () => '1.2.3' }
    announceEngineIdentity(about, 'linux', () => false)
    expect(about.setAboutPanelOptions.mock.calls[0][0]).not.toHaveProperty('iconPath')
  })
})
