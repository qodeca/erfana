// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The untrusted block of an HTML preview prompt (#509, plan D18, QG-4b M21,
 * M23, M35).
 *
 * An HTML preview pick sends the agent the file path, the element's DOM path
 * and an excerpt of its outer HTML. The DOM path and the excerpt come from the
 * page, so all three go in one block fenced exactly as the built-in browser
 * fences a capture's page content: the browser's two note lines, a random
 * per-send `ERFANA-UNTRUSTED` fence (`captureFiles.ts`), page text escaped so
 * it can neither open nor close a fence, and a Markdown code fence longer than
 * any backtick run inside (`contextFile.ts`). No fence code of its own.
 *
 * `executePromptTemplate` builds the block before rendering and hands the
 * renderer only it and the user's instruction, so a `{{…}}` in page text is
 * inserted as a value and never read as a template token.
 */
import { escapePageText, fenceClose, fenceOpen, fenceToken } from '../../../shared/browser/captureFiles'
import { UNTRUSTED_BLOCK_NOTE, codeFenceFor } from '../../../shared/browser/contextFile'
import { cutAtCodeUnits } from '../../../shared/browser/textCut'
import { PROMPT_FACTS_OUTER_HTML_MAX_CHARS } from '../../../shared/comments/promptFacts'
import type { PromptVariables } from './types'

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
}

/** Every control character (Unicode Cc) except the line feed. */
const CONTROL_EXCEPT_LINE_FEED = /(?!\n)\p{Cc}/gu

/**
 * Page text made safe for the block: line breaks folded to `\n`, tabs to a
 * space, every other control character removed (the terminal paste strips
 * them again – this keeps them out of the prompt text itself), then escaped
 * so no `<<<` or `>>>` run is left.
 */
export function cleanPageText(text: string): string {
  const folded = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(CONTROL_EXCEPT_LINE_FEED, '')
  return escapePageText(folded)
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

/**
 * The fenced block for one pick.
 *
 * @param pick - The file path, DOM path and optional excerpt.
 * @param token - The send's fence token (32 lowercase hex characters).
 * @returns The note lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function buildHtmlPreviewCapture(pick: HtmlPreviewPick, token: string): string {
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Error('fence token must be 32 lowercase hex characters')
  const excerpt = pick.outerHtmlExcerpt?.trim() ? cutAtCodeUnits(pick.outerHtmlExcerpt, PROMPT_FACTS_OUTER_HTML_MAX_CHARS) : null
  const body = [
    `File: ${cleanPageText(pick.filePath)}`,
    `DOM path: ${cleanPageText(pick.domPath)}`,
    excerpt === null ? `Outer HTML: ${EXCERPT_NOT_AVAILABLE}` : 'Outer HTML:',
    ...(excerpt === null ? [] : [cleanPageText(excerpt)])
  ].join('\n')
  const fence = codeFenceFor(body)
  return [...UNTRUSTED_BLOCK_NOTE, '', fenceOpen(token), `${fence}text`, body, fence, fenceClose(token)].join('\n')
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
      ...(variables.outerHtmlExcerpt === undefined ? {} : { outerHtmlExcerpt: variables.outerHtmlExcerpt })
    },
    token
  )
  return picked
}
