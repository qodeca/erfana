// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Which tab a file opens in, and whether its source can be shown – by name alone. */
import { describe, expect, it } from 'vitest'
import { defaultPanelKind, isSvgFile, isTextFile } from './fileKinds'

describe('defaultPanelKind', () => {
  it.each([
    ['/p/notes.md', 'markdown'],
    ['/p/NOTES.Markdown', 'markdown'],
    ['/p/logo.svg', 'image'],
    ['/p/photo.PNG', 'image'],
    ['/p/main.py', 'editor'],
    ['/p/data.json', 'editor'],
    ['/p/notes.txt', 'editor'],
    ['/p/Makefile', 'editor'],
    ['/p/.gitignore', 'editor'],
    // Main decides whether a page may run (`resolvePanelKind`)
    ['/p/page.html', 'editor']
  ])('%s opens as %s', (path, kind) => {
    expect(defaultPanelKind(path)).toBe(kind)
  })
})

describe('isTextFile', () => {
  it.each(['a.md', 'a.html', 'a.svg', 'a.py', 'a.csv', 'a.log', 'Makefile', '.env.example', 'a.unknown', 'C:\\p\\a.ts'])('%s can show its source', (name) => {
    expect(isTextFile(name)).toBe(true)
  })

  it.each(['a.png', 'a.JPG', 'a.pdf', 'a.docx', 'a.zip', 'a.mp3', 'a.woff2', 'a.sqlite'])('%s cannot', (name) => {
    expect(isTextFile(name)).toBe(false)
  })

  it('a dot-file named like a binary type is text', () => {
    expect(isTextFile('/p/.zip')).toBe(true)
  })
})

describe('isSvgFile', () => {
  it('knows an SVG in any letter case, and nothing else', () => {
    expect(isSvgFile('/p/Logo.SVG')).toBe(true)
    expect(isSvgFile('/p/logo.svgz')).toBe(false)
    expect(isSvgFile('/p/svg')).toBe(false)
  })
})
