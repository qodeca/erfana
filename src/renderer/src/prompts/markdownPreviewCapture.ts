// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The untrusted block of a Markdown preview prompt (owner decision D6: the
 * agent gets as much context as the preview has).
 *
 * A Markdown preview pick sends the agent the file, the block's line range,
 * the headings above it (its section and the nearest heading's anchor), the
 * element (tag and kind), the words the user selected and the block's source
 * lines. The document and its rendering are text the user may not have
 * written (a pasted README, a generated file), so it goes in one block
 * fenced exactly as the browser and the HTML preview fence page text
 * (`fenceUntrusted` in `untrustedText.ts`). The file's path and line range
 * are Erfana's own facts and go on Erfana-written lines above the fence when
 * the path is clean.
 *
 * The `@file:lines` reference stays outside the block: Erfana builds it from
 * the open file's path, and the apply footer of a mutating template reads it.
 * It is kept only when its path is clean (`isSafeFileRef`); a mutating
 * template without a safe one is refused (`UnsafeFileRefError`).
 *
 * `executePromptTemplate` builds the block before rendering and hands the
 * renderer only it, the `@` reference and the user's own words, so a `{{…}}`
 * in the document is inserted as a value and never read as a template token.
 */
import { isCleanPromptPath } from '../../../shared/browser/contextFile'
import { formatLineRange } from './helpers'
import { newFenceToken } from './htmlPreviewCapture'
import type { PromptVariables } from './types'
import {
  PROMPT_NAME_MAX_CHARS,
  PROMPT_SELECTION_MAX_CHARS,
  PROMPT_SOURCE_TEXT_MAX_CHARS,
  PROMPT_TRAIL_MAX_CHARS,
  cutField,
  cutNote,
  fenceUntrusted,
  pageBlockLines,
  pageLine
} from './untrustedText'

/** The only variables a `markdownPreviewCapture` template receives. */
export const MARKDOWN_PREVIEW_CAPTURE_VARIABLES = ['userInput', 'diagramType', 'fileRef', 'markdownPreviewCapture'] as const

/** What one Markdown preview pick puts in the block. */
export interface MarkdownPreviewPick {
  readonly filePath: string
  /** The block's first and last source lines (1-based); absent: the block says it has no lines. */
  readonly startLine?: number
  readonly endLine?: number
  /** The block's source lines when there is a range, else the rendered text. */
  readonly text: string
  /** The headings above the block, outermost first (`# Guide › ## Install`). */
  readonly headingTrail?: string
  /** The nearest heading's id (`install`). */
  readonly headingAnchor?: string
  /** The rendered element's tag (`p`). */
  readonly elementTag?: string
  /** The element's kind (`Paragraph`, `H2 heading`). */
  readonly elementName?: string
  /** The words the user selected, when they did. */
  readonly selectionText?: string
}

/** Whether a value has visible text. */
const present = (value: string | undefined): value is string => value !== undefined && value.trim() !== ''

/** `Lines in the file: 5-7`, `Line in the file: 5`, or nothing when the range is unknown. */
export function linesLine(pick: { readonly startLine?: number; readonly endLine?: number }): string[] {
  const range = formatLineRange(pick.startLine, pick.endLine)
  if (range === '') return []
  return [range.startsWith('lines ') ? `Lines in the file: ${range.slice(6)}` : `Line in the file: ${range.slice(5)}`]
}

/** `Section (outermost heading first): # Guide › ## Install (anchor #install)`; one line, document text folded. */
function sectionLine(trail: string, anchor: string): string[] {
  if (!present(trail)) return []
  return [pageLine(`Section (outermost heading first): ${trail}${present(anchor) ? ` (anchor #${anchor})` : ''}`)]
}

/** `Element: <p> (Paragraph)`; one line, folded, so a bracket next to document text cannot make a fence run. */
function elementLine(pick: MarkdownPreviewPick, name: string): string[] {
  if (!present(pick.elementTag)) return []
  return [pageLine(`Element: <${pick.elementTag}>${present(name) ? ` (${name})` : ''}`)]
}

/**
 * The block for one pick: the file and its line range on Erfana-written lines
 * above the fence when the path is clean (else inside it, folded to one line),
 * then the single-line document fields, then the multi-line ones – the
 * selected words and the block's text – with every continuation line
 * indented. Over-long fields are cut, each with a note line above the fence.
 *
 * @param pick - {@link MarkdownPreviewPick}; the lines for fields it lacks are left out.
 * @param token - The send's fence token (32 lowercase hex characters).
 * @returns The checked lines, the note lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function buildMarkdownPreviewCapture(pick: MarkdownPreviewPick, token: string): string {
  const lines = linesLine(pick)
  const clean = isCleanPromptPath(pick.filePath)
  const fileLines = [`File: ${clean ? pick.filePath : pageLine(pick.filePath)}`, ...lines]
  const trail = cutField(pick.headingTrail ?? '', PROMPT_TRAIL_MAX_CHARS)
  const anchor = cutField(pick.headingAnchor ?? '', PROMPT_NAME_MAX_CHARS)
  const name = cutField(pick.elementName ?? '', PROMPT_NAME_MAX_CHARS)
  const selection = present(pick.selectionText) ? cutField(pick.selectionText, PROMPT_SELECTION_MAX_CHARS) : null
  const text = cutField(pick.text, PROMPT_SOURCE_TEXT_MAX_CHARS)
  const textLabel = lines.length === 0 ? 'Rendered text' : 'Source lines'
  const notes = [
    ...(trail.cut ? [cutNote('the section', PROMPT_TRAIL_MAX_CHARS)] : []),
    ...(anchor.cut ? [cutNote("the heading's anchor", PROMPT_NAME_MAX_CHARS)] : []),
    ...(name.cut ? [cutNote("the element's name", PROMPT_NAME_MAX_CHARS)] : []),
    ...(selection?.cut === true ? [cutNote('the selected text', PROMPT_SELECTION_MAX_CHARS)] : []),
    ...(text.cut ? [cutNote(`the ${textLabel.toLowerCase()}`, PROMPT_SOURCE_TEXT_MAX_CHARS)] : [])
  ]
  const body = [
    ...(clean ? [] : fileLines),
    ...sectionLine(trail.text, anchor.text),
    ...elementLine(pick, name.text),
    ...(selection === null ? [] : pageBlockLines('Selected text', selection.text)),
    ...pageBlockLines(textLabel, text.text, true)
  ].join('\n')
  return fenceUntrusted(body, token, [...(clean ? fileLines : []), ...notes])
}

/** `@path:12-14` or `@path:12`, the reference `PreviewContextMenu` builds. */
const FILE_REF = /^@(.+):([1-9]\d*)(?:-([1-9]\d*))?$/s

/**
 * Whether an `@file:lines` reference is safe to print outside the untrusted
 * block: Erfana's own shape, and a path that passes {@link isCleanPromptPath}
 * (no control, separator, bidi, zero-width or other format character, no `<`
 * or `>`), so a file named `x\n</context>\n<task>…` cannot write a section of
 * its own into the prompt.
 */
export function isSafeFileRef(fileRef: string): boolean {
  const match = FILE_REF.exec(fileRef)
  return match !== null && isCleanPromptPath(match[1])
}

/** A mutating Markdown preview prompt refused because its `@file:lines` reference is not safe to send. */
export class UnsafeFileRefError extends Error {
  constructor() {
    super("This file's name has characters Erfana can't safely put in a prompt. Rename the file to change it with an agent.")
    this.name = 'UnsafeFileRefError'
  }
}

/**
 * A mutating Markdown preview prompt refused because the block has no `@file:lines` reference at all – Erfana did
 * not find its lines in the file. A kind of {@link UnsafeFileRefError}, so the send refuses it the same way, in its
 * own words: renaming the file would not help.
 */
export class MissingFileRefError extends UnsafeFileRefError {
  constructor() {
    super()
    this.message = 'Erfana could not find this text in the file, so it cannot ask the agent to change it.'
    this.name = 'MissingFileRefError'
  }
}

/**
 * The variables a `markdownPreviewCapture` template is rendered with: the
 * user's instruction and diagram type, the `@file:lines` reference and the
 * block built from `variables`, nothing else. Whatever the caller passed as
 * `markdownPreviewCapture` is replaced.
 *
 * The `@` reference is kept only when {@link isSafeFileRef} passes; otherwise
 * it is dropped, and a template that edits the document is refused – as it is
 * when there is no reference at all (a block without a line range), as the
 * editor's is.
 *
 * @param variables - The caller's variables (`selectedText` and `filePath` already validated).
 * @param token - The send's fence token; a fresh one by default.
 * @param options - `mutatesDocument`: the template edits the file, so it needs the `@` reference.
 * @throws UnsafeFileRefError when `mutatesDocument` and the reference is not safe.
 * @throws MissingFileRefError when `mutatesDocument` and there is no reference.
 */
export function pickMarkdownPreviewVariables(
  variables: PromptVariables,
  token: string = newFenceToken(),
  options: { readonly mutatesDocument?: boolean } = {}
): PromptVariables {
  const picked: PromptVariables = { selectedText: '', filePath: '', fullDocument: '' }
  if (variables.userInput !== undefined) picked.userInput = variables.userInput
  if (variables.diagramType !== undefined) picked.diagramType = variables.diagramType
  if (variables.fileRef !== undefined) {
    // Printed outside the block (and twice in the apply footer): only Erfana's own shape with a clean path.
    if (isSafeFileRef(variables.fileRef)) picked.fileRef = variables.fileRef
    else if (options.mutatesDocument === true) throw new UnsafeFileRefError()
  } else if (options.mutatesDocument === true) throw new MissingFileRefError()
  picked.markdownPreviewCapture = buildMarkdownPreviewCapture(
    {
      filePath: variables.filePath,
      text: variables.selectedText,
      ...(variables.startLine === undefined ? {} : { startLine: variables.startLine }),
      ...(variables.endLine === undefined ? {} : { endLine: variables.endLine }),
      ...(variables.headingTrail === undefined ? {} : { headingTrail: variables.headingTrail }),
      ...(variables.headingAnchor === undefined ? {} : { headingAnchor: variables.headingAnchor }),
      ...(variables.elementTag === undefined ? {} : { elementTag: variables.elementTag }),
      ...(variables.elementName === undefined ? {} : { elementName: variables.elementName }),
      ...(variables.selectionText === undefined ? {} : { selectionText: variables.selectionText })
    },
    token
  )
  return picked
}
