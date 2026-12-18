// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Page and document text made safe for a capture prompt's untrusted block –
 * the shared rules of the browser, HTML preview and Markdown preview prompts.
 *
 * - Every line break page text could hide (CR, CRLF, U+2028, U+2029) becomes
 *   `\n`, a tab a space, and every other control character is removed.
 * - Invisible characters – format characters such as zero-width spaces, bidi
 *   marks, overrides and isolates, the BOM and the tag characters, plus
 *   private-use code points and lone surrogates – are shown as a visible
 *   `\uXXXX`, the way the HTML comments feature shows them
 *   (`visibleInline` in `shared/comments/format.ts`).
 * - `<<<` and `>>>` runs are escaped, so no text can open or close a fence.
 *
 * Then a field goes on its line one of two ways, so no page text can start a
 * line of the block and pass for one of Erfana's own labelled lines
 * (`File:`, `Line in the file:`, `Position:` …):
 *
 * - {@link pageLine}: a single-line field (URL, title, tag, selector, path,
 *   name) with every line break folded to a space;
 * - {@link pageBlockLines}: multi-line text (selected text, outer HTML,
 *   source lines), whose every line after the label's is indented by
 *   {@link CONTINUATION_INDENT}, as a context-file list item is.
 *
 * Facts Erfana or main checked (an open file's path and line, a source path
 * main confirmed exists) go on Erfana-written lines above the fence, after
 * {@link isCleanPromptPath} – see {@link fenceUntrusted}.
 */
import { escapePageText, fenceClose, fenceOpen } from '../../../shared/browser/captureFiles'
import { CONTINUATION_INDENT, UNTRUSTED_BLOCK_NOTE, codeFenceFor } from '../../../shared/browser/contextFile'
import { cutAtCodeUnits } from '../../../shared/browser/textCut'
import { visibleInline } from '../../../shared/comments/format'

export { CONTINUATION_INDENT }

/** Longest selected text a prompt carries, in UTF-16 code units. */
export const PROMPT_SELECTION_MAX_CHARS = 2_000
/** Longest element name or heading anchor a prompt carries. */
export const PROMPT_NAME_MAX_CHARS = 200
/** Longest heading trail a prompt carries. */
export const PROMPT_TRAIL_MAX_CHARS = 1_000
/** Longest block text (a Markdown block's source lines or rendered text) a prompt carries. */
export const PROMPT_SOURCE_TEXT_MAX_CHARS = 20_000

/** Every control character (Unicode Cc) except the line feed. */
const CONTROL_EXCEPT_LINE_FEED = /(?!\n)\p{Cc}/gu
/** The line breaks folded to `\n` before anything else: CRLF, CR and the Unicode line and paragraph separators. */
const LINE_BREAKS = /\r\n?|[\u2028\u2029]/g

/**
 * Page text made safe for the block, line breaks kept as `\n`: CR, CRLF,
 * U+2028 and U+2029 folded to `\n`, tabs to a space, every other control
 * character removed (the terminal paste strips them again – this keeps them
 * out of the prompt text itself), invisible characters shown as `\uXXXX`,
 * then escaped so no `<<<` or `>>>` run is left.
 */
export function cleanPageText(text: string): string {
  const folded = text.replace(LINE_BREAKS, '\n').replace(/\t/g, ' ').replace(CONTROL_EXCEPT_LINE_FEED, '')
  return escapePageText(folded.split('\n').map(visibleInline).join('\n'))
}

/** A single-line field of page text: {@link cleanPageText} with every line break folded to a space. */
export function pageLine(text: string): string {
  return cleanPageText(text.replace(LINE_BREAKS, ' ').replace(/\n/g, ' '))
}

/**
 * Multi-line page text under a label: `Label: first line`, then every further
 * line indented by {@link CONTINUATION_INDENT}. With `ownLines`, the label
 * stands alone (`Label:`) and every line of the text is indented.
 */
export function pageBlockLines(label: string, text: string, ownLines = false): string[] {
  const lines = cleanPageText(text).split('\n')
  const indented = (line: string): string => `${CONTINUATION_INDENT}${line}`
  return ownLines ? [`${label}:`, ...lines.map(indented)] : [`${label}: ${lines[0]}`, ...lines.slice(1).map(indented)]
}

/** A `\uXXXX` escape {@link cleanPageText} wrote, or the start of one, at the end of a cut. */
const ESCAPE_TAIL = /\\(?:u[0-9a-f]{0,3})?$/
const WHOLE_ESCAPE = /^\\u[0-9a-f]{4}/

/**
 * A field of page text cleaned ({@link cleanPageText}) and then cut to `max` code units, on a whole character and
 * never inside a `\uXXXX` escape, and whether it was cut. Cleaning first keeps the cap on the text the prompt
 * carries: an invisible character grows to six characters as its escape. Cleaning again ({@link pageLine},
 * {@link pageBlockLines}) changes nothing.
 */
export function cutField(text: string, max: number): { readonly text: string; readonly cut: boolean } {
  const cleaned = cleanPageText(text)
  const cut = cutAtCodeUnits(cleaned, max)
  if (cut.length === cleaned.length) return { text: cleaned, cut: false }
  const tail = ESCAPE_TAIL.exec(cut)
  const split = tail !== null && WHOLE_ESCAPE.test(cleaned.slice(tail.index))
  return { text: split ? cut.slice(0, tail.index) : cut, cut: true }
}

/** The Erfana-written note that says a field was cut, `Note: Erfana cut the selected text to the first 2,000 characters.` */
export function cutNote(what: string, max: number): string {
  return `Note: Erfana cut ${what} to the first ${max.toLocaleString('en-US')} characters.`
}

/** A fence token: 32 lowercase hex characters. */
const TOKEN_PATTERN = /^[0-9a-f]{32}$/

/**
 * One untrusted block, the convention every capture prompt shares (browser,
 * HTML preview, Markdown preview): Erfana's own checked lines (none by
 * default) and a blank line, the two note lines, a blank line, the send's
 * `ERFANA-UNTRUSTED` fence, and a Markdown code fence longer than any
 * backtick run in `body`. `body` must already be cleaned with
 * {@link pageLine} / {@link pageBlockLines}, so it can neither open nor close
 * a fence nor start a line with an Erfana label.
 *
 * @param body - The block's lines, page text cleaned.
 * @param token - The send's fence token (32 lowercase hex characters).
 * @param checked - Erfana-written lines for facts Erfana or main checked; never page text.
 * @returns The lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function fenceUntrusted(body: string, token: string, checked: readonly string[] = []): string {
  if (!TOKEN_PATTERN.test(token)) throw new Error('fence token must be 32 lowercase hex characters')
  const fence = codeFenceFor(body)
  const lead = checked.length === 0 ? [] : [...checked, '']
  return [...lead, ...UNTRUSTED_BLOCK_NOTE, '', fenceOpen(token), `${fence}text`, body, fence, fenceClose(token)].join('\n')
}
