// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The protected-path list (operating model v4, appendix A2): load
 * contract/protected-paths.yml and answer "which of these files are protected".
 *
 * The safety-system checks run with a bare `node` on a sparse checkout of the
 * base branch, with no `npm ci`, so js-yaml is not available there. This module
 * reads the small YAML subset the contract uses (block mappings, lists of
 * scalars, comments) and throws on anything else, so an unsupported edit fails
 * loud instead of being misread. protected-paths.test.mjs proves the result
 * equals js-yaml's for the real file.
 */
import { readFileSync } from 'node:fs'
import { URL, fileURLToPath } from 'node:url'

export const CONTRACT_FILE = fileURLToPath(new URL('../../contract/protected-paths.yml', import.meta.url))

const KEY = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/
const PLAIN = /^[A-Za-z0-9_./-][^#]*$/
const RESERVED = /^(?:true|false|null|~|yes|no|on|off)$/i

/** One content line: its indent and text with the comment removed. */
function contentLines(text) {
  const out = []
  text.split(/\r?\n/).forEach((raw, i) => {
    if (/^\s*\t/.test(raw)) throw new Error(`line ${i + 1}: tabs are not allowed`)
    const stripped = stripComment(raw).trimEnd()
    if (stripped.trim() === '') return
    out.push({ n: i + 1, indent: stripped.length - stripped.trimStart().length, text: stripped.trim() })
  })
  return out
}

/** Remove a `#` comment that is outside single or double quotes. */
function stripComment(line) {
  let quote = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quote) {
      if (c === quote) quote = null
    } else if (c === "'" || c === '"') {
      quote = c
    } else if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i)
    }
  }
  return line
}

/** Parse one scalar: a single- or double-quoted string, an integer or a plain word. */
export function parseScalar(raw, n) {
  const s = raw.trim()
  if (/^'(?:[^']|'')*'$/.test(s)) return s.slice(1, -1).replace(/''/g, "'")
  if (/^"[^"\\]*"$/.test(s)) return s.slice(1, -1)
  if (/^-?[0-9]+$/.test(s)) return Number(s)
  if (PLAIN.test(s) && !RESERVED.test(s) && !/:\s|:$/.test(s)) return s
  throw new Error(`line ${n}: unsupported value ${JSON.stringify(s)} – quote it in single quotes`)
}

function parseBlock(lines, start, indent, scalar) {
  return lines[start].text.startsWith('- ') || lines[start].text === '-'
    ? parseList(lines, start, indent, scalar)
    : parseMapping(lines, start, indent, scalar)
}

function parseList(lines, start, indent, scalar) {
  const items = []
  let i = start
  while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('-')) {
    const item = lines[i].text.slice(1).trim()
    if (item === '' || KEY.test(item)) throw new Error(`line ${lines[i].n}: list items must be plain values`)
    items.push(scalar(item, lines[i].n))
    i++
  }
  return [items, i]
}

function parseMapping(lines, start, indent, scalar) {
  const map = {}
  let i = start
  while (i < lines.length && lines[i].indent === indent) {
    const { n, text } = lines[i]
    const m = KEY.exec(text)
    if (!m) throw new Error(`line ${n}: expected "key:" or "key: value", got ${JSON.stringify(text)}`)
    const [, key, value] = m
    if (Object.hasOwn(map, key)) throw new Error(`line ${n}: duplicate key "${key}"`)
    i++
    if (value !== undefined && value !== '') {
      map[key] = scalar(value, n)
      continue
    }
    const next = lines[i]
    const nested = next && (next.indent > indent || (next.indent === indent && next.text.startsWith('-')))
    if (!nested) throw new Error(`line ${n}: "${key}:" has no value`)
    ;[map[key], i] = parseBlock(lines, i, next.indent, scalar)
  }
  return [map, i]
}

/**
 * Parse the contract's YAML subset; throws with a line number on anything
 * outside it. `scalar` parses each value; a file that needs more value types
 * (contract/expected-settings.yml needs booleans) passes a wider one.
 */
export function parseContractYaml(text, { scalar = parseScalar } = {}) {
  const lines = contentLines(text)
  if (lines.length === 0) throw new Error('the file is empty')
  if (lines[0].indent !== 0) throw new Error(`line ${lines[0].n}: the top level must not be indented`)
  const [value, end] = parseBlock(lines, 0, 0, scalar)
  if (end < lines.length) throw new Error(`line ${lines[end].n}: unexpected indentation`)
  return value
}

const REGEX_SPECIAL = /[.+^${}()|[\]\\]/

/**
 * Turn a glob into an anchored RegExp over a repo-relative path with `/`
 * separators. `*` matches inside one folder, `**` across folders (zero or
 * more), `?` one character. Braces, brackets and a leading `!` throw.
 */
export function globToRegExp(glob) {
  if (typeof glob !== 'string' || glob === '') throw new Error('a glob must be a non-empty string')
  if (/[[\]{}]/.test(glob) || glob.startsWith('!') || glob.startsWith('/') || glob.includes('\\')) {
    throw new Error(`unsupported glob ${JSON.stringify(glob)}`)
  }
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      const slashAfter = glob[i + 2] === '/'
      const atSegmentStart = i === 0 || glob[i - 1] === '/'
      if (!atSegmentStart || (!slashAfter && i + 2 !== glob.length)) {
        throw new Error(`"**" must be a whole path segment in ${JSON.stringify(glob)}`)
      }
      re += slashAfter ? '(?:.*/)?' : '.*'
      i += slashAfter ? 2 : 1
    } else if (c === '*') {
      re += '[^/]*'
    } else if (c === '?') {
      re += '[^/]'
    } else {
      re += REGEX_SPECIAL.test(c) ? `\\${c}` : c
    }
  }
  return new RegExp(`^${re}$`)
}

function stringList(value, where) {
  if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== 'string' || v === '')) {
    throw new Error(`${where} must be a non-empty list of strings`)
  }
  return value
}

function assertMapping(obj, where) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(`${where} must be a mapping`)
}

function onlyKeys(obj, keys, where) {
  assertMapping(obj, where)
  const extra = Object.keys(obj).filter((k) => !keys.includes(k))
  if (extra.length) throw new Error(`${where} has unknown key(s): ${extra.join(', ')}`)
}

/**
 * Validate the parsed contract and compile its globs.
 * @returns {{ groups: {id: string, label: string, globs: string[], res: RegExp[]}[],
 *   loosening: {globs: string[], res: RegExp[], keys: string[]} }}
 */
export function compileContract(doc) {
  onlyKeys(doc, ['version', 'protected', 'loosening'], 'the contract')
  if (doc.version !== 1) throw new Error(`unsupported contract version ${JSON.stringify(doc.version)}`)
  assertMapping(doc.protected, 'protected')
  const groups = Object.entries(doc.protected).map(([id, group]) => {
    onlyKeys(group, ['label', 'paths'], `protected.${id}`)
    if (typeof group.label !== 'string' || group.label === '') throw new Error(`protected.${id}.label must be text`)
    const globs = stringList(group.paths, `protected.${id}.paths`)
    return { id, label: group.label, globs, res: globs.map(globToRegExp) }
  })
  if (groups.length === 0) throw new Error('protected must list at least one group')
  onlyKeys(doc.loosening, ['paths', 'keys'], 'loosening')
  const globs = stringList(doc.loosening.paths, 'loosening.paths')
  const keys = stringList(doc.loosening.keys, 'loosening.keys')
  if (keys.some((k) => !/^[A-Za-z]+$/.test(k))) throw new Error('loosening.keys must be single words')
  return { groups, loosening: { globs, res: globs.map(globToRegExp), keys } }
}

/** Read, parse and compile a contract file (default: the repo's own). */
export function loadContract(file = CONTRACT_FILE) {
  return compileContract(parseContractYaml(readFileSync(file, 'utf8')))
}

/**
 * Classify one repo-relative path.
 * @returns {{ protected: boolean, group: string|null, label: string|null, loosening: string|null }}
 *   `loosening` is the loosening glob the path matches, or null.
 */
export function classifyPath(contract, path) {
  const p = String(path).replace(/^\.\//, '')
  const group = contract.groups.find((g) => g.res.some((re) => re.test(p))) ?? null
  const li = contract.loosening.res.findIndex((re) => re.test(p))
  const loosening = li >= 0 ? contract.loosening.globs[li] : null
  if (!group && !loosening) return { protected: false, group: null, label: null, loosening: null }
  return { protected: true, group: group?.id ?? null, label: group?.label ?? 'Loosening list', loosening }
}

/** The subset of `paths` that is protected, in input order. */
export function protectedFiles(contract, paths) {
  return paths.filter((p) => classifyPath(contract, p).protected)
}
