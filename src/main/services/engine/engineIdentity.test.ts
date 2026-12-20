// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../LoggingService', () => ({ logger: { info: vi.fn() } }))

import { logger } from '../LoggingService'
import { engineIdentity, engineLine, logEngineIdentity, parseEngineBuild, resolveEngineIdentity, type EngineBuild } from './engineIdentity'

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

describe('engineIdentity', () => {
  beforeEach(() => vi.mocked(logger.info).mockClear())
  it('reads the inlined build record (stock in unit tests) and logs it once per call', () => {
    expect(engineIdentity().engine).toBe('stock')
    expect(engineIdentity()).toBe(engineIdentity())
    logEngineIdentity()
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/^ENGINE: stock \(Electron .*; unit tests\)$/))
  })
})
