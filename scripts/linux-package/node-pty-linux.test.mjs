// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * node-pty in a Linux bundle. It ships no Linux prebuild: the package carries
 * the `build/Release/pty.node` that the build compiled, and without that file
 * no terminal starts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { pruneForeignNodePtyPrebuilds } = require('../fuses.js')
const { Arch } = require('electron-builder')

describe('node-pty in a Linux bundle', () => {
  let resources
  let nodePty

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    resources = mkdtempSync(join(tmpdir(), 'node-pty-linux-'))
    nodePty = join(resources, 'app', 'node_modules', 'node-pty')
    mkdirSync(join(nodePty, 'prebuilds', 'darwin-arm64'), { recursive: true })
    mkdirSync(join(nodePty, 'prebuilds', 'win32-x64'), { recursive: true })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(resources, { recursive: true, force: true })
  })

  const prune = () => pruneForeignNodePtyPrebuilds(resources, 'linux', Arch.x64, { requireMatch: true })

  it('drops the other systems’ prebuilds and accepts the compiled addon', () => {
    mkdirSync(join(nodePty, 'build', 'Release'), { recursive: true })
    writeFileSync(join(nodePty, 'build', 'Release', 'pty.node'), 'addon')

    prune()

    expect(existsSync(join(nodePty, 'prebuilds', 'darwin-arm64'))).toBe(false)
    expect(existsSync(join(nodePty, 'prebuilds', 'win32-x64'))).toBe(false)
    expect(existsSync(join(nodePty, 'build', 'Release', 'pty.node'))).toBe(true)
  })

  it('refuses a bundle without the compiled addon', () => {
    expect(prune).toThrow(/pty\.node/)
  })

  it('refuses a bundle whose addon is a folder', () => {
    mkdirSync(join(nodePty, 'build', 'Release', 'pty.node'), { recursive: true })

    expect(prune).toThrow(/pty\.node/)
  })
})
