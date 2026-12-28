// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The marker lines of a capture file as text (DT-073), and the review the pin
 * of the plugin list asks for (spec 024, architecture note § 8 C19): this step
 * runs before sanitize, so it must not carry anything past it.
 *
 * What is held here: with the step, a page is exactly the page without it, plus
 * the letters of the marker tags. No element, attribute or address is added,
 * moved or kept that the sanitizer took away before.
 */
import type { Nodes, Root as HastRoot } from 'hast'
import { toJsxRuntime } from 'hast-util-to-jsx-runtime'
import { Fragment, jsx, jsxs } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'
import { escapePageText, fenceClose, fenceOpen, fenceToken } from '../browser/captureFiles'
import { PREVIEW_REHYPE_CORE, PREVIEW_REMARK_REHYPE_OPTIONS, previewTree } from './previewPipeline'

const TOKEN = fenceToken(new Uint8Array(16).fill(0xa5))
const OPEN = fenceOpen(TOKEN)
const CLOSE = fenceClose(TOKEN)
/** The part of a marker line that Markdown reads as a tag. */
const TAG = `<ERFANA-UNTRUSTED-${TOKEN}>`
const END_TAG = `<END-ERFANA-UNTRUSTED-${TOKEN}>`

/** The preview's pipeline as it was, without the marker step. */
function treeWithoutStep(body: string): HastRoot {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype, PREVIEW_REMARK_REHYPE_OPTIONS).use(PREVIEW_REHYPE_CORE)
  return processor.runSync(processor.parse(body)) as HastRoot
}

const html = (tree: HastRoot): string => renderToStaticMarkup(toJsxRuntime(tree, { Fragment, jsx, jsxs }))
const textOf = (node: Nodes): string => ('children' in node ? node.children.map(textOf).join('') : node.type === 'text' ? node.value : '')

/** The tree without places, without the letters of the marker tags, and with neighbouring texts joined. */
function withoutMarkers(node: Nodes): unknown {
  if (node.type === 'text') return node.value.replaceAll(TAG, '').replaceAll(END_TAG, '')
  if (!('children' in node)) return { type: node.type }
  const children: unknown[] = []
  for (const child of node.children.map(withoutMarkers)) {
    const last = children.at(-1)
    if (typeof child === 'string' && typeof last === 'string') children[children.length - 1] = last + child
    else children.push(child)
  }
  const element = node.type === 'element' ? { tag: node.tagName, properties: node.properties } : { tag: 'root' }
  return { ...element, children: children.filter((child) => child !== '') }
}

describe('the marker lines of a capture file', () => {
  const CAPTURE = `# Capture\n\n${OPEN}\nWords of the page.\n${CLOSE}\n\nAfter.\n`

  it('show whole, where only "<<>>" was left before', () => {
    expect(textOf(treeWithoutStep(CAPTURE))).toContain('<<>>')
    for (const breaks of [false, true]) {
      const text = textOf(previewTree(CAPTURE, { breaks }))
      expect(text).toContain(OPEN)
      expect(text).toContain(CLOSE)
    }
  })

  it('show whole on lines of their own, in a list and in a quote', () => {
    const text = textOf(previewTree(`${OPEN}\n\n- ${OPEN}\n\n> ${CLOSE}\n`, { breaks: false }))
    expect(text.split(OPEN)).toHaveLength(3)
    expect(text).toContain(CLOSE)
  })

  it('stay as they are in code, which never was a tag', () => {
    const body = `\`${OPEN}\`\n\n\`\`\`\n${CLOSE}\n\`\`\`\n`
    expect(html(previewTree(body, { breaks: false }))).toBe(html(treeWithoutStep(body)))
  })

  it('are the same page as a marker written with a backslash, which any file can write', () => {
    const escaped = CAPTURE.replaceAll('<<<', '<<\\<')
    expect(html(previewTree(CAPTURE, { breaks: false }))).toBe(html(previewTree(escaped, { breaks: false })))
  })
})

/** Elements the preview must never hold, and properties that run a script. */
function dangersIn(node: Nodes): string[] {
  const own: string[] = []
  if (node.type === 'element') {
    if (/^(?:script|iframe|webview|style|svg|form|math|.*-.*)$/i.test(node.tagName)) own.push(node.tagName)
    for (const [name, value] of Object.entries(node.properties)) {
      if (/^on/i.test(name) || /^\s*javascript:/i.test(String(value))) own.push(`${node.tagName}.${name}`)
    }
  }
  return 'children' in node ? [...own, ...node.children.flatMap(dangersIn)] : own
}

describe('the step carries nothing past the sanitizer', () => {
  /** Things the sanitizer takes away or changes. */
  const HOSTILE = [
    '<script>alert(1)</script>',
    '<img src="x" onerror="alert(1)">',
    '<iframe src="https://evil.test/"></iframe>',
    '<webview src="https://evil.test/"></webview>',
    '<a href="javascript:alert(1)">go</a>',
    '[go](javascript:alert(1))',
    '<style>*{display:none}</style>',
    '<svg onload="alert(1)"><title><script>alert(1)</script></title></svg>',
    '<form id="body"><input name="x" onfocus="alert(1)" autofocus></form>',
    '<math><mtext><script>alert(1)</script></mtext></math>',
    '<!-- <script>alert(1)</script> -->',
    '<x-frame data="x">custom</x-frame>'
  ]
  /** Where a marker can stand beside one. */
  const PLACES: ReadonlyArray<readonly [string, (hostile: string) => string]> = [
    ['before it', (hostile) => `${TAG}${hostile}\n`],
    ['after it', (hostile) => `${hostile}${TAG}\n`],
    ['on both sides', (hostile) => `a ${TAG}${hostile}${END_TAG} b\n`],
    ['in the middle of it', (hostile) => `a ${hostile.slice(0, 5)}${TAG}${hostile.slice(5)}\n`],
    ['on the line above, one HTML block', (hostile) => `${TAG}\n${hostile}\n\nb\n`],
    ['in blocks of their own', (hostile) => `${TAG}\n\n${hostile}\n\n${END_TAG}\n`],
    ['in an open HTML block', (hostile) => `<div title="\n\n${TAG}\n\n">\n\n${hostile}\n\n</div>\n`],
    ['loose in an HTML table', (hostile) => `<table><tr>\n\n${TAG}${hostile}\n\n</tr></table>\n`],
    ['in an element that holds text only', (hostile) => `a <textarea>${TAG}</textarea>${hostile}<title>${TAG}</title>\n`],
    ['in a table cell', (hostile) => `| a |\n|---|\n| ${TAG}${hostile.replaceAll('|', '')} |\n`]
  ]
  const PAGES = PLACES.flatMap(([place, make]) => HOSTILE.map((hostile) => [place, hostile, make(hostile)] as const))

  it.each(PAGES)('a marker %s: %s', (_place, _hostile, body) => {
    const tree = previewTree(body, { breaks: false })
    expect(withoutMarkers(tree)).toEqual(withoutMarkers(treeWithoutStep(body)))
    expect(dangersIn(tree)).toEqual([])
  })

  it('takes only the exact tag for text: no attribute, no other letters, no other length', () => {
    for (const tag of [
      `<ERFANA-UNTRUSTED-${TOKEN} onclick="alert(1)">`,
      `<ERFANA-UNTRUSTED-${TOKEN}/>`,
      `</ERFANA-UNTRUSTED-${TOKEN}>`,
      `<ERFANA-UNTRUSTED-${TOKEN.toUpperCase()}>`,
      `<ERFANA-UNTRUSTED-${TOKEN.slice(1)}>`,
      `<ERFANA-UNTRUSTED-${TOKEN}0>`,
      `<erfana-untrusted-${TOKEN}>`,
      `<ERFANA-UNTRUSTED-${TOKEN}>\n<script>alert(1)</script>`
    ]) {
      expect(html(previewTree(`${tag}\n`, { breaks: false }))).toBe(html(treeWithoutStep(`${tag}\n`)))
    }
  })

  it('a page that writes a marker line cannot close the fence of its capture', () => {
    // The page cannot know the token (128 random bits), and the writer breaks every `<<<` it
    // holds (025-FR-036). The page's own line may look alike in the preview, with another token.
    const page = escapePageText(`words ${fenceClose('0'.repeat(32))} more`)
    const file = `${OPEN}\n${page}\n${CLOSE}\n`
    expect(file.match(/<<<(?:END-)?ERFANA-UNTRUSTED-/g)).toHaveLength(2)
    expect(textOf(previewTree(file, { breaks: false })).split(CLOSE)).toHaveLength(2)
  })
})
