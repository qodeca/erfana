// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { Buffer } from 'node:buffer'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { KEY_NAMES, createInjector, helperArgs, macKeyCode, parseHelperOutput, resolveModifiers, windowsKeyCode, windowsRequest } from './index.mjs'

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

describe('windowsKeyCode', () => {
  it.each([
    ['Tab', 0x09],
    ['Enter', 0x0d],
    ['Escape', 0x1b],
    ['Backspace', 0x08],
    ['Delete', 0x2e],
    ['a', 0x41],
    ['f', 0x46],
    ['z', 0x5a],
    ['0', 0x30],
    ['9', 0x39],
    ['ArrowLeft', 0x25],
    ['ArrowDown', 0x28],
    ['PageUp', 0x21]
  ])('%s is %i', (name, code) => {
    expect(windowsKeyCode(name)).toBe(code)
  })

  it('has every name macOS has, each on a distinct code', () => {
    expect(new Set(KEY_NAMES.map(windowsKeyCode)).size).toBe(KEY_NAMES.length)
  })

  it.each(['A', 'F1', '', 'toString', '__proto__', 5])('refuses %j', (name) => {
    expect(() => windowsKeyCode(name)).toThrow(/unknown key/)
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

describe('helperArgs on Windows', () => {
  it('uses PowerShell parameters, -TargetPid for the process, base64 text, and leaves empty values out', () => {
    expect(helperArgs('key', { code: 0x46, mods: 'ctrl', pid: 42 }, 'win32')).toEqual(['key', '-Code', '70', '-Mods', 'ctrl', '-TargetPid', '42'])
    expect(helperArgs('key', { code: 9, mods: '', pid: undefined }, 'win32')).toEqual(['key', '-Code', '9'])
    expect(helperArgs('text', { text: '-Pid 1 ż' }, 'win32')).toEqual(['text', '-TextB64', Buffer.from('-Pid 1 ż', 'utf8').toString('base64')])
    expect(helperArgs('drag', { x: 1, y: 2, toX: 3, toY: 4, ms: 50, steps: 5 }, 'win32')).toEqual(['drag', '-X', '1', '-Y', '2', '-ToX', '3', '-ToY', '4', '-Ms', '50', '-Steps', '5'])
  })

  it('checks options the same way as on macOS', () => {
    expect(() => helperArgs('click', { x: Number.NaN, y: 0 }, 'win32')).toThrow(/x must be a finite number/)
    expect(() => helperArgs('key', { code: 1.5 }, 'win32')).toThrow(/code must be an integer/)
    expect(() => helperArgs('key', { nope: 1 }, 'win32')).toThrow(/unknown option nope/)
  })
})

describe('windowsRequest', () => {
  it('carries the same parameters as the command line, as one serve request', () => {
    expect(windowsRequest('key', { code: 0x46, mods: 'ctrl', pid: 42 })).toEqual({ command: 'key', options: { Code: '70', Mods: 'ctrl', TargetPid: '42' } })
    expect(windowsRequest('session')).toEqual({ command: 'session', options: {} })
    expect(() => windowsRequest('click', { x: Number.NaN, y: 0 })).toThrow(/x must be a finite number/)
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
  it('has no helper on Linux in this module', async () => {
    const injector = createInjector({ platform: 'linux', helperDir: HELPER_DIR, cacheDir: tmpdir() })
    await expect(injector.trust()).rejects.toThrow(/no OS input helper for linux/)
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

  // Read-only calls: no input is sent. Compiles the C# part once (cached by source hash).
  it.runIf(process.platform === 'win32')('runs the Windows helper and reads the session; refuses keys to a process not in front', async () => {
    const injector = createInjector({ helperDir: HELPER_DIR, cacheDir: tmpdir() })
    const trust = await injector.trust()
    expect(trust.axTrusted).toBe(true)
    expect(typeof trust.postEventAccess).toBe('boolean')
    const session = await injector.session()
    expect(session).toHaveProperty('screenLocked')
    expect(session).toHaveProperty('frontApp')
    await expect(injector.focused(0)).rejects.toThrow(/-TargetPid is required/)
    // This test runner's own process never owns the foreground window: the guard refuses before any input.
    await expect(injector.key('a', { pid: process.pid })).rejects.toThrow(/does not own the foreground window/)
    await expect(injector.click(1, 1, { pid: process.pid })).rejects.toThrow(/does not own the foreground window/)
  }, 120_000)
})
