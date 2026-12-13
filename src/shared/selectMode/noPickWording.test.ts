// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * No user-facing text says the old mode names (#507 "Renaming"; plan D26,
 * QG-4b M36; ac-map 507-10). The browser's pick mode and the previews'
 * comment mode are one Select mode now, and the words a person reads must say
 * so in all three tabs.
 *
 * Every non-test source file under `src/` is parsed with TypeScript, and every
 * string literal, template text and JSX text in it is checked for the banned
 * phrases. Comments are never read: code identifiers, IPC channels, test ids
 * and log keys keep their names by decision (D26), so only text that can reach
 * a screen or a screen reader counts. Not checked, because they are not user
 * text: module specifiers, literal types, property names, `data-testid`
 * values and the arguments of a logger call.
 *
 * {@link ALLOWED} names each literal that keeps an old phrase on purpose, with
 * the reason. It may only shrink: an entry that matches nothing fails.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO = resolve(__dirname, '../../..')
const SRC = join(REPO, 'src')

/** The phrases #507 retires, matched case-insensitively on word boundaries. */
const BANNED: readonly RegExp[] = [
  /\bpick element\b/i,
  /\bpick mode\b/i,
  /\bpicking –/i,
  /\bstop picking\b/i,
  /\bpick this element\b/i,
  /\bcomment mode\b/i,
  /\bpick again\b/i,
  /\bpick the element again\b/i
]

/**
 * Literals that keep a banned phrase on purpose, as `repo/path.ts: literal`,
 * each with its reason. Empty means every user-facing literal is renamed.
 */
const ALLOWED: ReadonlyMap<string, string> = new Map<string, string>([
  [
    'src/main/services/browser/cdp/BrowserCdpSession.ts: pick mode is off',
    'the reason inside a CdpRefusedError: a log line for the engine, never shown (D26 keeps log text)'
  ]
])

const SOURCE = /\.(ts|tsx)$/
const TEST = /\.(test|spec|bench)\.(ts|tsx)$/
/** Calls whose string arguments are log keys or log lines, never shown (D26). */
const LOGGER_OBJECTS: ReadonlySet<string> = new Set(['logger', 'log', 'console'])

const toRepoPath = (absolute: string): string => relative(REPO, absolute).split(sep).join('/')

/** Every non-test source file under `dir`; folders named `__…__` hold tests, helpers and fixtures. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return /^__.*__$/.test(name) ? [] : sources(path)
    return SOURCE.test(name) && !TEST.test(name) && !name.endsWith('.d.ts') ? [path] : []
  })
}

/** Whether `node` is a call on a logger (`logger.info(…)`, `log.warn(…)`, `console.error(…)`). */
function isLoggerCall(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee)) return false
  const target = callee.expression
  const name = ts.isIdentifier(target) ? target.text : ts.isPropertyAccessExpression(target) ? target.name.text : ''
  return LOGGER_OBJECTS.has(name)
}

/** Whether a string at `node` is code, not text: a specifier, a type, a key, a test id or a log argument. */
function isNotUserText(node: ts.Node): boolean {
  const parent = node.parent
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isExternalModuleReference(parent)) return true
  if (ts.isLiteralTypeNode(parent)) return true
  if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node) return true
  if (ts.isJsxAttribute(parent) && parent.name.getText() === 'data-testid') return true
  for (let at: ts.Node = node; at !== undefined && !ts.isSourceFile(at); at = at.parent) {
    if (isLoggerCall(at)) return true
  }
  return false
}

/** The text of a node that carries user-visible words, or `null`. */
function textOf(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return node.text
  if (ts.isJsxText(node)) return node.text.replace(/\s+/g, ' ').trim()
  return null
}

interface Hit {
  readonly key: string
  readonly line: number
}

/** Every literal in `path` that holds a banned phrase. */
function hitsIn(path: string): Hit[] {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, kind)
  const found: Hit[] = []
  const visit = (node: ts.Node): void => {
    const text = textOf(node)
    if (text !== null && BANNED.some(re => re.test(text)) && !isNotUserText(node)) {
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
      found.push({ key: `${toRepoPath(path)}: ${text}`, line })
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

describe('#507 Renaming: no old mode name in user-facing text (D26, M36)', () => {
  const hits = sources(SRC).flatMap(hitsIn)

  it('no string literal, template or JSX text in src/** says a banned phrase', () => {
    const unexpected = hits.filter(hit => !ALLOWED.has(hit.key)).map(hit => `${hit.key} (line ${hit.line})`)
    expect(unexpected).toEqual([])
  })

  it('every allow-list entry still matches a literal (the list only shrinks)', () => {
    const seen = new Set(hits.map(hit => hit.key))
    expect([...ALLOWED.keys()].filter(key => !seen.has(key))).toEqual([])
  })

  it.each([
    ['Pick element'],
    ['Pick mode on'],
    ['Picking – click an element'],
    ['Stop picking'],
    ['Pick this element'],
    ['Comment mode'],
    ['Pick again'],
    ['pick the element again']
  ])('the banned list catches %j', phrase => {
    expect(BANNED.some(re => re.test(phrase))).toBe(true)
  })

  it.each([['Select mode'], ['picked element'], ['Picker'], ['comment window'], ['Select this element']])(
    'the banned list leaves %j alone',
    phrase => {
      expect(BANNED.some(re => re.test(phrase))).toBe(false)
    }
  )
})
