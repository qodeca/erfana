// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { KEY_NAMES, createInjector, helperArgs, macKeyCode, parseHelperOutput, resolveModifiers } from './index.mjs'

const HELPER_DIR = dirname(fileURLToPath(import.meta.url))

describe('macKeyCode', () => {
  it.each([
    ['Tab', 48],
    ['Enter', 36],
    ['Escape', 53],
    ['a', 0],
    ['f', 3],
    ['z', 6],
    ['0', 29],
    ['9', 25],
    ['ArrowDown', 125]
  ])('%s is %i', (name, code) => {
    expect(macKeyCode(name)).toBe(code)
  })

  it('maps every named key to a distinct code', () => {
    expect(new Set(KEY_NAMES.map(macKeyCode)).size).toBe(KEY_NAMES.length)
  })

  it.each(['A', 'F1', '', 'toString', '__proto__', 5])('refuses %j', (name) => {
    expect(() => macKeyCode(name)).toThrow(/unknown key/)
  })
})

describe('resolveModifiers', () => {
  it('turns primary into Cmd on macOS and Ctrl elsewhere, once', () => {
    expect(resolveModifiers(['primary', 'shift'], 'darwin')).toEqual(['meta', 'shift'])
    expect(resolveModifiers(['primary'], 'win32')).toEqual(['ctrl'])
    expect(resolveModifiers(['ctrl', 'primary'], 'win32')).toEqual(['ctrl'])
    expect(resolveModifiers([], 'darwin')).toEqual([])
  })

  it('refuses an unknown modifier', () => {
    expect(() => resolveModifiers(['cmd'], 'darwin')).toThrow(/unknown modifier/)
  })
})

describe('helperArgs', () => {
  it('builds the argument list, leaving undefined options out', () => {
    expect(helperArgs('key', { code: 48, mods: 'shift', pid: 42 })).toEqual(['key', '--code', '48', '--mods', 'shift', '--pid', '42'])
    expect(helperArgs('drag', { x: 1.5, y: 2, toX: 3, toY: 4, ms: 100, steps: 5 })).toEqual([
      'drag', '--x', '1.5', '--y', '2', '--to-x', '3', '--to-y', '4', '--ms', '100', '--steps', '5'
    ])
    expect(helperArgs('text', { text: 'a b; c', pid: undefined })).toEqual(['text', '--text', 'a b; c'])
  })

  it.each([
    [{ shell: 'x' }, /unknown option shell/],
    [{ x: Number.NaN }, /x must be a finite number/],
    [{ x: '1' }, /x must be a finite number/],
    [{ pid: 1.5 }, /pid must be an integer/],
    [{ text: 5 }, /text must be a string/]
  ])('refuses %o', (options, pattern) => {
    expect(() => helperArgs('click', options)).toThrow(pattern)
  })
})

describe('parseHelperOutput', () => {
  it('reads the last JSON line', () => {
    expect(parseHelperOutput('warning\n{"ok":true}\n')).toEqual({ ok: true })
    expect(parseHelperOutput('{"found":false}\r\n')).toEqual({ found: false })
  })

  it.each([
    ['', /printed no JSON/],
    ['[1]', /non-object/],
    ['null', /non-object/],
    ['{"error":"--pid is required"}', /input helper: --pid is required/]
  ])('rejects %j', (stdout, pattern) => {
    expect(() => parseHelperOutput(stdout)).toThrow(pattern)
  })
})

describe('createInjector', () => {
  it.each(['linux', 'win32'])('has no helper on %s in this module', async (platform) => {
    const injector = createInjector({ platform, helperDir: HELPER_DIR, cacheDir: tmpdir() })
    await expect(injector.trust()).rejects.toThrow(new RegExp(`no OS input helper for ${platform}`))
  })

  it('validates a key and an option before it starts a helper', async () => {
    const injector = createInjector({ platform: 'linux', helperDir: HELPER_DIR, cacheDir: tmpdir() })
    await expect(injector.key('F13')).rejects.toThrow(/unknown key/)
    await expect(injector.click(Number.NaN, 0)).rejects.toThrow(/x must be a finite number/)
  })

  // Read-only calls: no input is sent. Compiles the Swift helper once (cached by source hash).
  it.runIf(process.platform === 'darwin')('builds the macOS helper and reads the session', async () => {
    const injector = createInjector({ helperDir: HELPER_DIR, cacheDir: join(tmpdir(), 'erfana-quality-input') })
    const trust = await injector.trust()
    expect(typeof trust.axTrusted).toBe('boolean')
    const session = await injector.session()
    expect(session).toHaveProperty('screenLocked')
    expect(session).toHaveProperty('frontApp')
    await expect(injector.focused(0)).rejects.toThrow(/--pid must be positive/)
  }, 200_000)
})
