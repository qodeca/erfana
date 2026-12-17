// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * atomicReplaceJSON – the strict variant of atomicWriteJSON for trust anchors
 * (owner decision 72, security review INFO): never writes through a link,
 * always an exclusive temp file renamed over the target. Real temp directory,
 * as `atomicWrite.space.test.ts` (test-file split policy).
 */
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atomicReplaceJSON } from './atomicWrite'

const itPosix = process.platform === 'win32' ? it.skip : it

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'erfana-atomic-replace-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('atomicReplaceJSON', () => {
  it('creates and replaces a plain file, compact, leaving no temp file', async () => {
    const target = join(dir, 'record.json')
    await atomicReplaceJSON(target, { a: 1 })
    await atomicReplaceJSON(target, { a: 2 })
    expect(readFileSync(target, 'utf8')).toBe('{"a":2}')
    expect(readdirSync(dir)).toEqual(['record.json'])
  })

  it('refuses a folder at the name and writes nothing', async () => {
    const target = join(dir, 'record.json')
    mkdirSync(target)
    await expect(atomicReplaceJSON(target, { a: 1 })).rejects.toThrow('Refusing to replace a link or a non-file')
    expect(readdirSync(dir)).toEqual(['record.json'])
  })

  it('replaces a hard-linked file by a rename, never writing through to the other name', async () => {
    const other = join(dir, 'other.json')
    const target = join(dir, 'record.json')
    writeFileSync(other, 'untouched')
    linkSync(other, target)
    await atomicReplaceJSON(target, { a: 1 })
    expect(readFileSync(target, 'utf8')).toBe('{"a":1}')
    expect(readFileSync(other, 'utf8')).toBe('untouched')
  })

  itPosix('refuses a symbolic link at the name and leaves its target untouched', async () => {
    const outside = join(dir, 'outside.json')
    const target = join(dir, 'record.json')
    writeFileSync(outside, 'untouched')
    symlinkSync(outside, target)
    await expect(atomicReplaceJSON(target, { a: 1 })).rejects.toThrow('Refusing to replace a link or a non-file')
    expect(readFileSync(outside, 'utf8')).toBe('untouched')
  })
})
