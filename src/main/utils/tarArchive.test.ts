// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Tests for tarArchive.ts — tar-slip + symlink rejection + happy path.
 *
 * Every fixture is a tar stream built header by header, never packed from a
 * staged directory. A staged symlink needs symlink privilege on Windows, and
 * `tar.c` normalises `..` and leading `/` away, so a packed fixture either
 * skipped on Windows or never reached the filter at all. A hand-built header
 * carries the hostile path or entry type verbatim on every platform.
 * A PAX extended header (`paxPath`) is built with tar's own `Pax` encoder.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { access, mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { gzipSync } from 'zlib'
import { Header, Pax } from 'tar'

import { TarSlipError, untarGz } from './tarArchive'

type Entry = {
  path: string
  type?: 'File' | 'Directory' | 'SymbolicLink' | 'Link'
  content?: string
  linkpath?: string
  /** Emit a PAX extended header first whose `path` overrides `path`. */
  paxPath?: string
}

const BLOCK = 512

/** Encode entries as a gzipped ustar stream, headers taken verbatim. */
function buildTarGz(entries: Entry[]): Buffer {
  const blocks: Buffer[] = []
  for (const entry of entries) {
    const type = entry.type ?? 'File'
    const body = Buffer.from(type === 'File' ? (entry.content ?? '') : '')
    if (entry.paxPath !== undefined) {
      // Pax#encode returns the extended header block plus its padded body.
      blocks.push(Buffer.from(new Pax({ path: entry.paxPath, mtime: new Date(0) }).encode()))
    }
    const header = Buffer.alloc(BLOCK)
    new Header({
      path: entry.path,
      type,
      size: body.length,
      mode: type === 'Directory' ? 0o755 : 0o644,
      mtime: new Date(0),
      linkpath: entry.linkpath
    }).encode(header, 0)
    blocks.push(header)
    if (body.length > 0) {
      const padded = Buffer.alloc(Math.ceil(body.length / BLOCK) * BLOCK)
      body.copy(padded)
      blocks.push(padded)
    }
  }
  // End-of-archive marker: two zero blocks.
  blocks.push(Buffer.alloc(BLOCK * 2))
  return gzipSync(Buffer.concat(blocks))
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  )
}

describe('tarArchive.untarGz', () => {
  let workDir: string
  let destDir: string
  let src: string

  beforeEach(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'erfana-tarArchive-'))
    destDir = join(workDir, 'dest')
    src = join(workDir, 'src.tar.gz')
  })

  afterEach(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  async function writeArchive(entries: Entry[]): Promise<void> {
    await writeFile(src, buildTarGz(entries))
  }

  /** workDir holds only the archive and destDir unless something escaped. */
  async function expectNothingOutsideDest(): Promise<void> {
    expect((await readdir(workDir)).sort()).toEqual(['dest', 'src.tar.gz'])
  }

  it('extracts a well-formed tarball', async () => {
    await writeArchive([
      { path: 'nested', type: 'Directory' },
      { path: 'hello.txt', content: 'world' },
      { path: 'nested/deep.txt', content: 'deep' }
    ])
    await untarGz(src, destDir)
    expect(await readFile(join(destDir, 'hello.txt'), 'utf8')).toBe('world')
    expect(await readFile(join(destDir, 'nested', 'deep.txt'), 'utf8')).toBe('deep')
  })

  it('rejects archives containing symlinks', async () => {
    await writeArchive([
      { path: 'benign.txt', content: 'ok' },
      { path: 'evil-link', type: 'SymbolicLink', linkpath: '/etc/passwd' }
    ])
    const result = untarGz(src, destDir)
    await expect(result).rejects.toThrow(TarSlipError)
    await expect(result).rejects.toThrow(/disallowed entry type: SymbolicLink/)
    expect(await exists(join(destDir, 'evil-link'))).toBe(false)
  })

  it('rejects archives containing hardlinks', async () => {
    await writeArchive([{ path: 'evil-hardlink', type: 'Link', linkpath: 'benign.txt' }])
    await expect(untarGz(src, destDir)).rejects.toThrow(/disallowed entry type: Link/)
  })

  it('rejects entries with `..` traversal and writes nothing outside destDir', async () => {
    await writeArchive([{ path: '../escape.txt', content: 'evil' }])
    const result = untarGz(src, destDir)
    await expect(result).rejects.toThrow(TarSlipError)
    await expect(result).rejects.toThrow(/resolves outside destDir/)
    expect(await exists(join(workDir, 'escape.txt'))).toBe(false)
  })

  it.each([
    ['a POSIX absolute path', '/etc/passwd'],
    ['a drive-letter absolute path', 'C:/evil.txt'],
    ['a drive-relative path', 'C:evil.txt']
  ])('rejects %s', async (_label, entryPath) => {
    await writeArchive([{ path: entryPath, content: 'evil' }])
    await expect(untarGz(src, destDir)).rejects.toThrow(/absolute path/)
  })

  it('throws the first rejection when several entries are hostile', async () => {
    await writeArchive([
      { path: '../first.txt', content: 'x' },
      { path: 'second-link', type: 'SymbolicLink', linkpath: '/etc/passwd' }
    ])
    await expect(untarGz(src, destDir)).rejects.toMatchObject({ entryName: '../first.txt' })
  })

  // Attack patterns from the tar 7.x advisories fixed in tar 8. Our filter
  // must stop each one on its own, whatever tar's own containment does.
  describe('tar 7.x advisory patterns', () => {
    it('rejects a symlink followed by a file written through it (GHSA-4pf9-5fpx-xmr6, GHSA-3wwj-8j6r-q339)', async () => {
      await writeArchive([
        { path: 'link', type: 'SymbolicLink', linkpath: '..' },
        { path: 'link/escape.txt', content: 'evil' }
      ])
      await expect(untarGz(src, destDir)).rejects.toThrow(/disallowed entry type: SymbolicLink/)
      await expectNothingOutsideDest()
    })

    it('rejects a symlink entry whose path ends in "/." (GHSA-jmj2-9c5q-vw73)', async () => {
      await writeArchive([
        { path: 'sub', type: 'Directory' },
        { path: 'sub/.', type: 'SymbolicLink', linkpath: '../..' },
        { path: 'sub/escape.txt', content: 'evil' }
      ])
      await expect(untarGz(src, destDir)).rejects.toThrow(/disallowed entry type: SymbolicLink/)
      await expectNothingOutsideDest()
    })

    it('rejects a symlink whose linkpath uses backslash separators (GHSA-hqgx-p3r3-2cfg)', async () => {
      await writeArchive([
        { path: 'link', type: 'SymbolicLink', linkpath: '..\\..' },
        { path: 'link/escape.txt', content: 'evil' }
      ])
      await expect(untarGz(src, destDir)).rejects.toThrow(/disallowed entry type: SymbolicLink/)
      await expectNothingOutsideDest()
    })

    it('checks the PAX-forged path, not the ustar name (GHSA-rgjp-p5j7-w36x, GHSA-mpg7-vg3p-wc3m)', async () => {
      await writeArchive([{ path: 'benign.txt', paxPath: '../pax-escape.txt', content: 'evil' }])
      const result = untarGz(src, destDir)
      await expect(result).rejects.toThrow(TarSlipError)
      await expect(result).rejects.toMatchObject({ entryName: '../pax-escape.txt' })
      await expectNothingOutsideDest()
      expect(await exists(join(destDir, 'benign.txt'))).toBe(false)
    })

    it('rejects a hardlink to a file outside destDir and leaves that file untouched', async () => {
      const outside = join(workDir, 'outside.txt')
      await writeFile(outside, 'original')
      await writeArchive([
        { path: 'hl', type: 'Link', linkpath: '../outside.txt' },
        { path: 'hl', content: 'evil' }
      ])
      await expect(untarGz(src, destDir)).rejects.toThrow(/disallowed entry type: Link/)
      expect(await readFile(outside, 'utf8')).toBe('original')
    })
  })
})
