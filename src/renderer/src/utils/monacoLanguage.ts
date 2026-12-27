// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Monaco language resolution
 *
 * Maps a file path to the Monaco language id used to open it in the source
 * code tab. Unknown or extension-less paths are plain text.
 */

import { getBasename } from './fileUtils'

/** Language id used when an extension is unknown or absent. */
const DEFAULT_LANGUAGE = 'plaintext'

/**
 * Lowercase file extension (without the leading dot) → Monaco language id.
 *
 * Only extensions with a tokenizer in the bundled Monaco are listed; everything else falls through to {@link DEFAULT_LANGUAGE}.
 */
const EXTENSION_TO_LANGUAGE: Readonly<Record<string, string>> = {
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  jsonc: 'json',
  xml: 'xml',
  svg: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'mdx',
  bash: 'shell',
  sh: 'shell',
  zsh: 'shell',
  bat: 'bat',
  cmd: 'bat',
  ps1: 'powershell',
  psm1: 'powershell',
  py: 'python',
  pyi: 'python',
  rb: 'ruby',
  php: 'php',
  pl: 'perl',
  pm: 'perl',
  lua: 'lua',
  r: 'r',
  jl: 'julia',
  go: 'go',
  rs: 'rust',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hh: 'cpp',
  hpp: 'cpp',
  m: 'objective-c',
  cs: 'csharp',
  fs: 'fsharp',
  vb: 'vb',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  scala: 'scala',
  swift: 'swift',
  dart: 'dart',
  ex: 'elixir',
  exs: 'elixir',
  clj: 'clojure',
  sql: 'sql',
  graphql: 'graphql',
  gql: 'graphql',
  proto: 'proto',
  tf: 'hcl',
  hcl: 'hcl',
  sol: 'sol',
  hbs: 'handlebars',
  pug: 'pug',
  cfg: 'ini',
  conf: 'ini',
  ini: 'ini',
  properties: 'ini',
  toml: 'ini',
  plist: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  dockerfile: 'dockerfile'
}

/** Whole file names (lowercase) that say the language without an extension. */
const NAME_TO_LANGUAGE: Readonly<Record<string, string>> = {
  dockerfile: 'dockerfile',
  gemfile: 'ruby',
  rakefile: 'ruby',
  '.bashrc': 'shell',
  '.bash_profile': 'shell',
  '.profile': 'shell',
  '.zshrc': 'shell',
  '.zprofile': 'shell',
  '.editorconfig': 'ini',
  '.gitconfig': 'ini',
  '.npmrc': 'ini'
}

/**
 * Extract the lowercase extension (without the leading dot) from a file path.
 *
 * Uses the cross-platform {@link getBasename} so Windows `\` separators are
 * handled, and treats dot-files (`.gitignore`) and trailing dots as having no
 * extension.
 */
function getExtension(filePath: string): string {
  const name = getBasename(filePath)
  const dot = name.lastIndexOf('.')
  // No dot, a leading-dot dotfile, or a trailing dot => no usable extension.
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toLowerCase()
}

/** The table's own entry: a file may be called `constructor`, a name every object inherits. */
function ownEntry(table: Readonly<Record<string, string>>, key: string): string | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined
}

/**
 * Resolve the Monaco language id for a file path.
 *
 * @param filePath - The file path (native separators are accepted).
 * @returns The Monaco language id, or `'plaintext'` for unknown/absent extensions.
 */
export function getMonacoLanguage(filePath: string): string {
  return (
    ownEntry(NAME_TO_LANGUAGE, getBasename(filePath).toLowerCase()) ??
    ownEntry(EXTENSION_TO_LANGUAGE, getExtension(filePath)) ??
    DEFAULT_LANGUAGE
  )
}
