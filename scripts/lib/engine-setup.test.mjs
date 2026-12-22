// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { checkEngineSetup } from './engine-setup.mjs'

const SHA = 'ab'.repeat(32)
const OTHER = 'cd'.repeat(32)
const OWN = { engine: 'own', tag: 'v46.0.0-beta.6-erfana.1', sha256: SHA, reason: 'lock and marker agree' }
const STOCK = { engine: 'stock', tag: null, sha256: null, reason: 'the own engine is not installed (run with ERFANA_ENGINE=own)' }
// As electron-vite inlines the record (minified), next to an unrelated sha256 field the main bundle also holds.
const WHISPER = `{filename:"whisper-cli",sha256:"${'ef'.repeat(32)}"}`
const bundle = (sha) => `${WHISPER};var r={engine:"own",tag:"v46.0.0-beta.6-erfana.1",sha256:"${sha}",electronVersion:"46.0.0-beta.6",reason:"agree"};`

describe('checkEngineSetup (engine plan T2, identity check I1)', () => {
  it('prints one ENGINE: line when the set-up is what the run asked for', () => {
    expect(checkEngineSetup({ expected: 'own', build: OWN, bundleText: bundle(SHA) })).toBe(`ENGINE: own v46.0.0-beta.6-erfana.1 (sha256 ${SHA}), expected own`)
    expect(checkEngineSetup({ expected: 'stock', build: STOCK, bundleText: `${WHISPER};var r={engine:"stock",reason:"the own engine is not installed"};` }))
      .toBe('ENGINE: stock (the own engine is not installed (run with ERFANA_ENGINE=own)), expected stock')
    // No built bundle yet: the lock-and-marker half alone decides.
    expect(checkEngineSetup({ expected: 'own', build: OWN, bundleText: null })).toMatch(/^ENGINE: own /)
  })

  it('a wrong-engine run fails: own asked, stock installed, and the reverse', () => {
    expect(() => checkEngineSetup({ expected: 'own', build: STOCK, bundleText: null })).toThrow(/asked for own but node_modules\/electron holds stock/)
    expect(() => checkEngineSetup({ expected: 'stock', build: OWN, bundleText: null })).toThrow(/asked for stock but node_modules\/electron holds own/)
  })

  it('a main bundle built for another engine fails the run', () => {
    expect(() => checkEngineSetup({ expected: 'own', build: OWN, bundleText: bundle(OTHER) })).toThrow(`out/main/index.js was built for sha256 ${OTHER}`)
    expect(() => checkEngineSetup({ expected: 'own', build: OWN, bundleText: `${WHISPER};var r={engine:"stock",reason:"x"};` })).toThrow('out/main/index.js was built for stock')
    expect(() => checkEngineSetup({ expected: 'stock', build: STOCK, bundleText: bundle(SHA) })).toThrow(`built for the own engine (sha256 ${SHA})`)
  })
})
