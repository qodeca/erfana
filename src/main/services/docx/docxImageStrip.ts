// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { parseFragment, serialize, type DefaultTreeAdapterMap } from 'parse5'

/**
 * Remove image elements that reference a remote resource, before the HTML is
 * handed to `@turbodocx/html-to-docx`.
 *
 * The library fetches any `http(s)` image URL at export time (bundled axios), so
 * a user-authored `<img src="http://internal-host/...">` in an exported document
 * becomes a server-side request from the main process (SSRF). We strip those
 * images here so the library never issues the request.
 *
 * This uses a real HTML parser (parse5) rather than a tag regex: a regex over
 * `<img[^>]*>` desynchronises from the library's own quote-aware parser (a legal
 * `>` inside a quoted attribute, or a decoy `data-src` attribute, defeats it),
 * which reopens the SSRF bypass. Parsing once, inspecting parsed attribute
 * values, closes that class of bypass by construction.
 *
 * Preserved: empty, `data:` URI, and relative-path sources (incl. pre-rendered
 * Mermaid diagrams, which arrive as `data:` PNGs). Stripped: any explicit URL
 * scheme other than `data:` (http, https, file, ftp, ...) and protocol-relative
 * `//host` sources — fail-closed.
 *
 * The library parses the result again, with another parser. So nothing may stay
 * that the serializer writes as text and that parser can read as markup: see
 * {@link canTurnIntoMarkup}.
 */

type ChildNode = DefaultTreeAdapterMap['childNode']
type ParentNode = DefaultTreeAdapterMap['parentNode']
type Element = DefaultTreeAdapterMap['element']
type Template = DefaultTreeAdapterMap['template']

/** Elements whose text the serializer writes back unescaped. */
const RAW_TEXT_TAGS: ReadonlySet<string> = new Set([
  'iframe',
  'noembed',
  'noframes',
  'noscript',
  'plaintext',
  'script',
  'style',
  'xmp'
])

/** The address as a URL parser reads it: no leading control characters, no tabs or line breaks. */
function normalizeSrc(src: string): string {
  let start = 0
  while (start < src.length && src.charCodeAt(start) <= 0x20) start++
  return src.slice(start).replace(/[\t\n\r]/g, '').trim()
}

/**
 * Fail-closed classifier: a src is "remote" (strip it) unless it is clearly
 * local — empty, a `data:` URI, or a relative path.
 */
export function isRemoteImageSrc(src: string): boolean {
  const s = normalizeSrc(src)
  if (s === '') return false
  if (/^data:/i.test(s)) return false
  if (/^[\\/]{2}/.test(s)) return true // protocol-relative, or a Windows network path
  // Any explicit URL scheme (other than the data: handled above) is remote.
  return /^[a-z][a-z0-9+.-]*:/i.test(s)
}

function isElement(node: ChildNode): node is Element {
  return 'tagName' in node
}

function getAttr(el: Element, name: string): string | undefined {
  return el.attrs.find((a) => a.name === name)?.value
}

function isTemplate(node: Element): node is Template {
  return 'content' in node
}

/**
 * True when the serialized element can hold markup this filter did not see: a `<`
 * in raw text, or in an element or attribute name. Everywhere else the serializer
 * escapes it.
 */
function canTurnIntoMarkup(el: Element): boolean {
  if (el.tagName.includes('<') || el.attrs.some((a) => a.name.includes('<'))) return true
  return (
    RAW_TEXT_TAGS.has(el.tagName) &&
    el.childNodes.some((child) => 'value' in child && child.value.includes('<'))
  )
}

function hasRemoteImage(el: Element): boolean {
  if (el.tagName !== 'img' && el.tagName !== 'source') return false
  const srcset = getAttr(el, 'srcset') ?? ''
  return isRemoteImageSrc(getAttr(el, 'src') ?? '') || (srcset !== '' && srcsetHasRemote(srcset))
}

/** A `srcset` is remote if any of its candidate URLs is remote. */
function srcsetHasRemote(srcset: string): boolean {
  return srcset.split(',').some((candidate) => {
    const url = candidate.trim().split(/\s+/)[0] ?? ''
    return isRemoteImageSrc(url)
  })
}

/**
 * Strip remote `<img>` / `<source>` elements from an HTML fragment, and elements that
 * could hide one from this parser.
 *
 * @param html - inner HTML fragment (markdown-preview content, pre-wrapping)
 * @returns the sanitized HTML and the number of elements removed
 */
export function stripRemoteImages(html: string): { html: string; removed: number } {
  const fragment = parseFragment(html)
  let removed = 0

  const visit = (parent: ParentNode): void => {
    // Snapshot the list: we mutate childNodes while iterating.
    for (const node of [...parent.childNodes]) {
      if (!isElement(node)) continue

      if (hasRemoteImage(node) || canTurnIntoMarkup(node)) {
        parent.childNodes.splice(parent.childNodes.indexOf(node), 1)
        removed++
        continue
      }

      visit(node)
      if (isTemplate(node)) visit(node.content)
    }
  }

  visit(fragment)
  return { html: serialize(fragment), removed }
}
