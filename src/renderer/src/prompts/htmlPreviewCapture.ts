// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The untrusted block of an HTML preview prompt (#509, plan D18, QG-4b M21,
 * M23, M35).
 *
 * An HTML preview pick sends the agent the file path, the line of the element
 * in the file, the element (tag and the page's name for it), its DOM path, the
 * words the user selected and an excerpt of its outer HTML. The file path and
 * the line are Erfana's and main's own facts: they go on Erfana-written lines
 * above the fence when the path is clean (`isCleanPromptPath`). The rest comes
 * from the page or the file, so it goes in one block fenced exactly as the built-in browser
 * fences a capture's page content: the browser's two note lines, a random
 * per-send `ERFANA-UNTRUSTED` fence (`captureFiles.ts`), page text escaped so
 * it can neither open nor close a fence, and a Markdown code fence longer than
 * any backtick run inside (`contextFile.ts`); single-line fields folded to one
 * line and multi-line text indented, so no page text can start a line with an
 * Erfana label (`untrustedText.ts`).
 *
 * `executePromptTemplate` builds the block before rendering and hands the
 * renderer only it and the user's instruction, so a `{{…}}` in page text is
 * inserted as a value and never read as a template token.
 */
import { fenceToken } from '../../../shared/browser/captureFiles'
import { isCleanPromptPath } from '../../../shared/browser/contextFile'
import { PROMPT_FACTS_DOM_PATH_MAX_CHARS, PROMPT_FACTS_OUTER_HTML_MAX_CHARS } from '../../../shared/comments/promptFacts'
import type { PromptVariables } from './types'
import {
  PROMPT_NAME_MAX_CHARS,
  PROMPT_SELECTION_MAX_CHARS,
  cleanPageText,
  cutField,
  cutNote,
  fenceUntrusted,
  pageBlockLines,
  pageLine
} from './untrustedText'

export { cleanPageText, fenceUntrusted }

/** What the block says when the page gave no outer HTML (a cross-origin frame, an empty element – M35). */
export const EXCERPT_NOT_AVAILABLE = 'not available'

/** The only variables an `htmlPreviewCapture` template receives. */
export const HTML_PREVIEW_CAPTURE_VARIABLES = ['userInput', 'htmlPreviewCapture'] as const

/** What one HTML preview pick puts in the block. */
export interface HtmlPreviewPick {
  readonly filePath: string
  readonly domPath: string
  /** Absent or blank: the block says {@link EXCERPT_NOT_AVAILABLE}. */
  readonly outerHtmlExcerpt?: string
  /** The 1-based line of the in-file element main's parse matched (`target.line`). */
  readonly line?: number
  /** That in-file element's tag (`target.tag`). */
  readonly sourceTag?: string
  /** A script built the picked element: the line is the nearest element written in the file. */
  readonly scriptBuilt?: boolean
  /** The picked element's tag. */
  readonly elementTag?: string
  /** The element's kind and name as the page words it, `Button “Dark mode”`. */
  readonly elementName?: string
  /** The words the user selected, as main found them in the file. */
  readonly selectionText?: string
}

/**
 * A fresh fence token for one send: 32 lowercase hex characters from the
 * Web Crypto generator.
 *
 * @param random - Fills the 16 bytes; the default is `crypto.getRandomValues`.
 */
export function newFenceToken(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
  return fenceToken(random(new Uint8Array(16)))
}

/** A tag as an HTML parser names it; anything else is page text and is not printed on an Erfana line. */
const TAG_NAME = /^[A-Za-z][A-Za-z0-9-]*$/

/**
 * `Line in the file: 12 (the <p> start tag)`, said so a script-built element is not mistaken for the line's.
 * Erfana-written: the line is a number from main's parse, the tag only when it is a plain tag name.
 */
function lineLine(pick: HtmlPreviewPick): string[] {
  if (pick.line === undefined || !Number.isInteger(pick.line) || pick.line < 1) return []
  const tag = pick.sourceTag !== undefined && TAG_NAME.test(pick.sourceTag) ? `<${pick.sourceTag.toLowerCase()}>` : 'element'
  const built = pick.scriptBuilt === true ? '; a script built the picked element, so this is the nearest element written in the file' : ''
  return [`Line in the file: ${pick.line} (the ${tag} start tag${built})`]
}

/** `Element: <button> (Button “Dark mode”)`, or nothing when the tag is unknown; one line, page text folded. */
function elementLine(pick: HtmlPreviewPick, name: string): string[] {
  if (pick.elementTag === undefined || pick.elementTag.trim() === '') return []
  return [pageLine(`Element: <${pick.elementTag}>${name.trim() ? ` (${name})` : ''}`)]
}

/**
 * The block for one pick: the file and its line on Erfana-written lines above
 * the fence when the path is clean (else inside it, folded to one line), then
 * the single-line page fields, then the multi-line ones – the selected words
 * and the outer HTML – with every continuation line indented.
 *
 * @param pick - {@link HtmlPreviewPick}; the lines for fields it lacks are left out.
 * @param token - The send's fence token (32 lowercase hex characters).
 * @returns The checked lines, the note lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function buildHtmlPreviewCapture(pick: HtmlPreviewPick, token: string): string {
  const excerpt = pick.outerHtmlExcerpt?.trim() ? cutField(pick.outerHtmlExcerpt, PROMPT_FACTS_OUTER_HTML_MAX_CHARS) : null
  const selection = pick.selectionText?.trim() ? cutField(pick.selectionText, PROMPT_SELECTION_MAX_CHARS) : null
  const name = cutField(pick.elementName ?? '', PROMPT_NAME_MAX_CHARS)
  const domPath = cutField(pick.domPath, PROMPT_FACTS_DOM_PATH_MAX_CHARS)
  const clean = isCleanPromptPath(pick.filePath)
  const fileLines = [`File: ${clean ? pick.filePath : pageLine(pick.filePath)}`, ...lineLine(pick)]
  const notes = [
    ...(name.cut ? [cutNote("the element's name", PROMPT_NAME_MAX_CHARS)] : []),
    ...(domPath.cut ? [cutNote('the DOM path', PROMPT_FACTS_DOM_PATH_MAX_CHARS)] : []),
    ...(selection?.cut === true ? [cutNote('the selected text', PROMPT_SELECTION_MAX_CHARS)] : []),
    ...(excerpt?.cut === true ? [cutNote('the outer HTML', PROMPT_FACTS_OUTER_HTML_MAX_CHARS)] : [])
  ]
  const body = [
    ...(clean ? [] : fileLines),
    ...elementLine(pick, name.text),
    `DOM path: ${pageLine(domPath.text)}`,
    ...(selection === null ? [] : pageBlockLines('Selected text', selection.text)),
    ...(excerpt === null ? [`Outer HTML: ${EXCERPT_NOT_AVAILABLE}`] : pageBlockLines('Outer HTML', excerpt.text, true))
  ].join('\n')
  return fenceUntrusted(body, token, [...(clean ? fileLines : []), ...notes])
}

/** The tag of a DOM path's last step (`button#buy.cta:nth-of-type(1)` → `button`), or `undefined`. */
export function tagOfDomPath(domPath: string): string | undefined {
  const last = domPath.split(' > ').at(-1) ?? ''
  return /^[A-Za-z][A-Za-z0-9-]*/.exec(last)?.[0].toLowerCase()
}

/**
 * The variables an `htmlPreviewCapture` template is rendered with: the
 * user's instruction and the block built from `variables`, nothing else.
 * Whatever the caller passed as `htmlPreviewCapture` is replaced.
 *
 * @param variables - The caller's variables (`filePath` and `domPath` already validated).
 * @param token - The send's fence token; a fresh one by default.
 */
export function pickHtmlPreviewVariables(variables: PromptVariables, token: string = newFenceToken()): PromptVariables {
  const picked: PromptVariables = { selectedText: '', filePath: '', fullDocument: '' }
  if (variables.userInput !== undefined) picked.userInput = variables.userInput
  picked.htmlPreviewCapture = buildHtmlPreviewCapture(
    {
      filePath: variables.filePath,
      domPath: variables.domPath ?? '',
      ...(variables.outerHtmlExcerpt === undefined ? {} : { outerHtmlExcerpt: variables.outerHtmlExcerpt }),
      ...(variables.startLine === undefined ? {} : { line: variables.startLine }),
      ...(variables.sourceTag === undefined ? {} : { sourceTag: variables.sourceTag }),
      ...(variables.runtimeTag === undefined ? {} : { scriptBuilt: true }),
      ...(variables.elementTag === undefined ? {} : { elementTag: variables.elementTag }),
      ...(variables.elementName === undefined ? {} : { elementName: variables.elementName }),
      ...(variables.selectionText === undefined ? {} : { selectionText: variables.selectionText })
    },
    token
  )
  return picked
}
