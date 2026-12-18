// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which project file a browser tab shows (#530 slice 13, QG SEC-7): only a
 * `file:` address with no host, of an `.html`/`.htm` file whose real path is
 * inside the project – translated from the committed loopback address by
 * main's own server table, never taken from the page or the renderer.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { localHtmlPathOf, projectHtmlFileOf, withoutFragment } from './browserCommentFile'

const posix = process.platform === 'win32' ? it.skip : it

describe('localHtmlPathOf', () => {
  posix('takes a file: address with no host and an HTML name', () => {
    expect(localHtmlPathOf('file:///p/site/a.html')).toBe('/p/site/a.html')
    expect(localHtmlPathOf('file:///p/A%20b.HTM')).toBe('/p/A b.HTM')
    // The URL standard writes a `localhost` file host as none: the same local file.
    expect(localHtmlPathOf('file://localhost/p/a.html')).toBe('/p/a.html')
  })

  it('refuses a host (UNC, SMB), another scheme, another file kind and a malformed address', () => {
    expect(localHtmlPathOf('file://server/share/a.html')).toBeNull()
    expect(localHtmlPathOf('http://127.0.0.1:4000/t/a.html')).toBeNull()
    expect(localHtmlPathOf('file:///p/a.md')).toBeNull()
    expect(localHtmlPathOf('file:///p/a.html.txt')).toBeNull()
    expect(localHtmlPathOf('not a url')).toBeNull()
    expect(localHtmlPathOf(null)).toBeNull()
  })

  it('reads a Windows drive path with the Windows rules', () => {
    expect(localHtmlPathOf('file:///C:/p/a.html', 'win32')).toBe('C:\\p\\a.html')
  })
})

describe('withoutFragment', () => {
  it('drops the fragment only', () => {
    expect(withoutFragment('http://h/a.html?x=1#top')).toBe('http://h/a.html?x=1')
    expect(withoutFragment('http://h/a.html')).toBe('http://h/a.html')
  })
})

describe('projectHtmlFileOf', () => {
  let base: string
  let project: string
  const served = 'http://127.0.0.1:4100/tok/page.html'
  const table = (shown: string | null) => (url: string) => (url === served ? shown : null)

  beforeEach(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'erfana-browser-comment-')))
    project = join(base, 'project')
    mkdirSync(join(project, 'site'), { recursive: true })
    writeFileSync(join(project, 'site', 'page.html'), '<p>x</p>')
    writeFileSync(join(base, 'outside.html'), '<p>x</p>')
  })

  afterEach(() => {
    rmSync(base, { recursive: true, force: true })
  })

  it('answers the real path of a served project file', async () => {
    const shown = pathToFileURL(join(project, 'site', 'page.html')).href
    expect(await projectHtmlFileOf(served, project, table(shown))).toBe(join(project, 'site', 'page.html'))
  })

  it('answers null with no project, an address the table does not know, or a file outside the project', async () => {
    const shown = pathToFileURL(join(project, 'site', 'page.html')).href
    expect(await projectHtmlFileOf(served, null, table(shown))).toBeNull()
    expect(await projectHtmlFileOf('https://example.com/page.html', project, table(shown))).toBeNull()
    expect(await projectHtmlFileOf(served, project, table(pathToFileURL(join(base, 'outside.html')).href))).toBeNull()
    expect(await projectHtmlFileOf(served, project, table(`${pathToFileURL(join(project, 'site')).href}/../../outside.html`))).toBeNull()
  })

  posix('refuses a link in the project that leads out of it', async () => {
    symlinkSync(join(base, 'outside.html'), join(project, 'site', 'escape.html'))
    const shown = pathToFileURL(join(project, 'site', 'escape.html')).href
    expect(await projectHtmlFileOf(served, project, table(shown))).toBeNull()
  })

  it('answers null for a missing file', async () => {
    const shown = pathToFileURL(join(project, 'site', 'gone.html')).href
    expect(await projectHtmlFileOf(served, project, table(shown))).toBeNull()
  })
})
