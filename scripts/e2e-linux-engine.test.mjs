// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { requireInstalled, requirePinned } from './e2e-linux-engine.mjs'
import { ENGINE_LOCK_FILE, ENGINE_MARKER } from './lib/engine-build.mjs'

const TAG = 'v46.0.0-beta.7-erfana.1'
const SHA = 'a'.repeat(64)
let root

const install = ({ marker, version = '46.0.0-beta.7' }) => {
  const dist = join(root, 'node_modules/electron/dist')
  mkdirSync(dist, { recursive: true })
  writeFileSync(join(dist, 'version'), version)
  if (marker) writeFileSync(join(dist, ENGINE_MARKER), JSON.stringify(marker))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'e2e-linux-engine-'))
  writeFileSync(join(root, ENGINE_LOCK_FILE), JSON.stringify({
    platforms: { 'linux-x64': { engine: 'own', tag: TAG, sha256: SHA }, 'darwin-x64': { engine: 'stock' } }
  }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('e2e-linux-engine', () => {
  it('accepts the platform the lock pins and refuses one it pins to stock or not at all', () => {
    expect(requirePinned(root, 'linux-x64')).toBe(TAG)
    expect(() => requirePinned(root, 'linux-arm64')).toThrow(/no build of Erfana's engine for linux-arm64/)
    expect(() => requirePinned(root, 'darwin-x64')).toThrow(/would test stock Electron/)
  })

  it('accepts the pinned build when it is installed', () => {
    install({ marker: { tag: TAG, sha256: SHA } })
    expect(requireInstalled(root, 'linux-x64')).toBe(TAG)
  })

  it('refuses stock Electron although its version number is the same', () => {
    install({ marker: null })
    expect(() => requireInstalled(root, 'linux-x64')).toThrow(/is not installed/)
    expect(() => requireInstalled(root, 'linux-arm64')).toThrow(/no build of Erfana's engine/)
  })

  it('refuses another own build', () => {
    install({ marker: { tag: TAG, sha256: 'b'.repeat(64) } })
    expect(() => requireInstalled(root, 'linux-x64')).toThrow(/pins/)
  })
})
