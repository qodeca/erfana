// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { describe, it, expect } from 'vitest'
import { getMonacoLanguage } from './monacoLanguage'

describe('getMonacoLanguage', () => {
  it.each([
    ['index.html', 'html'],
    ['page.htm', 'html'],
    ['doc.xhtml', 'html'],
    ['styles.css', 'css'],
    ['styles.scss', 'scss'],
    ['styles.less', 'less'],
    ['app.js', 'javascript'],
    ['app.mjs', 'javascript'],
    ['app.cjs', 'javascript'],
    ['app.jsx', 'javascript'],
    ['app.ts', 'typescript'],
    ['app.mts', 'typescript'],
    ['app.cts', 'typescript'],
    ['app.tsx', 'typescript'],
    ['data.json', 'json'],
    ['tsconfig.jsonc', 'json'],
    ['feed.xml', 'xml'],
    ['icon.svg', 'xml'],
    ['config.yaml', 'yaml'],
    ['config.yml', 'yaml'],
    ['readme.md', 'markdown'],
    ['readme.markdown', 'markdown']
  ])('maps %s to %s', (path, expected) => {
    expect(getMonacoLanguage(path)).toBe(expected)
  })

  it('shows an unknown extension as plain text', () => {
    expect(getMonacoLanguage('archive.zip')).toBe('plaintext')
    expect(getMonacoLanguage('binary.exe')).toBe('plaintext')
  })

  it('shows a path with no extension as plain text', () => {
    expect(getMonacoLanguage('Makefile')).toBe('plaintext')
    expect(getMonacoLanguage('/Users/name/notes')).toBe('plaintext')
  })

  it('treats a leading-dot dotfile as having no extension', () => {
    expect(getMonacoLanguage('.gitignore')).toBe('plaintext')
  })

  it.each([
    ['/p/main.py', 'python'],
    ['/p/main.go', 'go'],
    ['/p/lib.rs', 'rust'],
    ['/p/run.sh', 'shell'],
    ['/p/logo.svg', 'xml'],
    ['/p/Cargo.toml', 'ini'],
    ['/p/Dockerfile', 'dockerfile'],
    ['/p/Gemfile', 'ruby'],
    ['/home/me/.zshrc', 'shell']
  ])('%s is %s', (path, language) => {
    expect(getMonacoLanguage(path)).toBe(language)
  })

  it('is case-insensitive on the extension', () => {
    expect(getMonacoLanguage('INDEX.HTML')).toBe('html')
    expect(getMonacoLanguage('App.TS')).toBe('typescript')
    expect(getMonacoLanguage('Data.JSON')).toBe('json')
  })

  it('resolves the extension from a Windows-separated path', () => {
    expect(getMonacoLanguage('C:\\Users\\name\\site\\index.html')).toBe('html')
    expect(getMonacoLanguage('C:\\project\\src\\main.ts')).toBe('typescript')
  })

  it('uses the extension of the final segment for a POSIX path', () => {
    expect(getMonacoLanguage('/var/www/site/styles.css')).toBe('css')
  })
})
