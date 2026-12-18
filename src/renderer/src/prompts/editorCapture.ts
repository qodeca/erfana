// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The untrusted block of an editor prompt (SEC-2 follow-up of #530): the
 * editor's Explain, Ask, Change, Prompt and Visualize.
 *
 * The words a user selects in the editor can be file content they did not
 * write (a pasted README, a generated file, a dependency's source), so they
 * go in one block fenced exactly as the browser and the previews fence page
 * text (`fenceUntrusted` in `untrustedText.ts`), cleaned with
 * `cleanPageText`. The file's path and line range are Erfana's own facts and
 * go on Erfana-written lines above the fence when the path is clean
 * (`isCleanPromptPath`); otherwise the path goes inside the block, folded to
 * one line.
 *
 * The `@file:lines` reference stays outside the block: Erfana builds it from
 * the open file's path, and the apply footer of a mutating template reads it.
 * It is kept only when it passes `isSafeFileRef`; a mutating template without
 * a safe one is refused (`UnsafeFileRefError`), as the Markdown preview's is.
 *
 * `executePromptTemplate` builds the block before rendering and hands the
 * renderer only it, the `@` reference and the user's own words, so a `{{…}}`
 * in the file is inserted as a value and never read as a template token.
 */
import { isCleanPromptPath } from '../../../shared/browser/contextFile'
import { newFenceToken } from './htmlPreviewCapture'
import { MissingFileRefError, UnsafeFileRefError, isSafeFileRef, linesLine } from './markdownPreviewCapture'
import type { PromptVariables } from './types'
import { PROMPT_SOURCE_TEXT_MAX_CHARS, cutField, cutNote, fenceUntrusted, pageBlockLines, pageLine } from './untrustedText'

/** The only variables an `editorCapture` template receives. */
export const EDITOR_CAPTURE_VARIABLES = ['userInput', 'diagramType', 'fileRef', 'editorCapture'] as const

/** What one editor selection puts in the block. */
export interface EditorSelection {
  readonly filePath: string
  /** The selection's first and last lines (1-based); absent: no line line. */
  readonly startLine?: number
  readonly endLine?: number
  /** The selected text, as the editor holds it. */
  readonly text: string
}

/**
 * The block for one selection: the file and its line range on Erfana-written
 * lines above the fence when the path is clean (else inside it, folded to one
 * line), then the selected text on its own indented lines. Text over
 * {@link PROMPT_SOURCE_TEXT_MAX_CHARS} is cut, with a note line above the fence.
 *
 * @param selection - {@link EditorSelection}
 * @param token - The send's fence token (32 lowercase hex characters).
 * @returns The checked lines, the note lines and the fenced block, ready to insert as one value.
 * @throws Error when `token` is not 32 lowercase hex characters.
 */
export function buildEditorCapture(selection: EditorSelection, token: string): string {
  const clean = isCleanPromptPath(selection.filePath)
  const fileLines = [`File: ${clean ? selection.filePath : pageLine(selection.filePath)}`, ...linesLine(selection)]
  const text = cutField(selection.text, PROMPT_SOURCE_TEXT_MAX_CHARS)
  const notes = text.cut ? [cutNote('the selected text', PROMPT_SOURCE_TEXT_MAX_CHARS)] : []
  const body = [...(clean ? [] : fileLines), ...pageBlockLines('Selected text', text.text, true)].join('\n')
  return fenceUntrusted(body, token, [...(clean ? fileLines : []), ...notes])
}

/**
 * The variables an `editorCapture` template is rendered with: the user's
 * instruction and diagram type, the `@file:lines` reference and the block
 * built from `variables`, nothing else. Whatever the caller passed as
 * `editorCapture` is replaced.
 *
 * @param variables - The caller's variables (`selectedText` and `filePath` already validated).
 * @param token - The send's fence token; a fresh one by default.
 * @param options - `mutatesDocument`: the template edits the file, so it needs the `@` reference.
 * @throws UnsafeFileRefError when `mutatesDocument` and the reference is not safe.
 * @throws MissingFileRefError when `mutatesDocument` and there is no reference.
 */
export function pickEditorVariables(
  variables: PromptVariables,
  token: string = newFenceToken(),
  options: { readonly mutatesDocument?: boolean } = {}
): PromptVariables {
  const picked: PromptVariables = { selectedText: '', filePath: '', fullDocument: '' }
  if (variables.userInput !== undefined) picked.userInput = variables.userInput
  if (variables.diagramType !== undefined) picked.diagramType = variables.diagramType
  const safeRef = variables.fileRef !== undefined && isSafeFileRef(variables.fileRef)
  // Printed outside the block (and twice in the apply footer): only Erfana's own shape with a clean path.
  if (safeRef) picked.fileRef = variables.fileRef
  else if (options.mutatesDocument === true) {
    throw variables.fileRef === undefined ? new MissingFileRefError() : new UnsafeFileRefError()
  }
  picked.editorCapture = buildEditorCapture(
    {
      filePath: variables.filePath,
      text: variables.selectedText,
      ...(variables.startLine === undefined ? {} : { startLine: variables.startLine }),
      ...(variables.endLine === undefined ? {} : { endLine: variables.endLine })
    },
    token
  )
  return picked
}
