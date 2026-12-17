// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * HTML Preview comments – what the comment window says about its request: the
 * context box's name and place and the note (#530 slice 7), and the new
 * comment a pin's draft stands for (docs/designs/comments/html-preview-comments.md
 * §10.10 "Context line"). Pure: no React, no bridge.
 *
 * @module HtmlPreviewPanel/comments/commentWindowHeading
 */
import { COPY, SCRIPT_BUILT_TEXT, frameFileText } from './commentCopy'
import { HTML_WORDS, capitalise, type CommentWords } from './commentCopyWords'
import { nounTagOf } from './commentTargetNoun'
import { htmlKindWord } from '../../../../shared/comments/overlayCore/elementKind'
import { WINDOW_COPY, headingQuote } from './commentWindowCopy'
import type { CommentWindowRequest } from './commentWindowTypes'
import type { selectThreads } from './ThreadsView'

/**
 * What the window says about its target, under its title (#530 slice 7): the
 * context box's name and place, and a note. The title itself is the action
 * only ("Add comment", "Comment thread"), so it is not here.
 */
export interface Heading {
  /**
   * The context box's name: the kind of target, a heading with its text – "Paragraph", 'H2 heading “Next steps”'.
   * In the HTML Preview a thread adds its stored words to any kind – 'Button “Dark mode”' (#530).
   */
  readonly name: string
  /** The context box's place: "README.md, line 14". */
  readonly context: string | null
  readonly note: string | null
  /** The HTML target's code, for tests and tooling (`data-target`): the reader never sees it. */
  readonly target?: string
}

/**
 * The new comment a pin's draft stands for: the pick that carries the panel's
 * typed text opens it (C-14.1). The thread dialog offers no "New comment" of
 * its own (#530 slice 7).
 *
 * @param request - The window's request.
 * @returns The request, or `null` when it carries no whole draft.
 */
export function newCommentOnPin(request: CommentWindowRequest): Extract<CommentWindowRequest, { kind: 'new' }> | null {
  if (request.kind !== 'threads') return null
  const { draftToken, draftKey, file, target } = request
  if (draftToken === undefined || draftKey === undefined || file === undefined || target === undefined) {
    return null
  }
  return {
    kind: 'new',
    panelId: request.panelId,
    draftToken,
    draftKey,
    target,
    file,
    opener: request.opener
  }
}

/**
 * The context box's name and place, and the note, for a request (§10.10
 * "Context line"; #530 #dialog-new-comment, #dialog-thread).
 *
 * @param request - The window's request.
 * @param selection - What the list holds for it.
 * @param words - The preview's words; the Markdown Preview names a kind, never a tag (C-03, A-02).
 * @returns The heading; the window draws its text with `VisibleText`.
 */
export function headingOf(
  request: CommentWindowRequest,
  selection: ReturnType<typeof selectThreads>,
  words: CommentWords = HTML_WORDS
): Heading {
  if (request.kind === 'new') {
    const { target, file } = request
    if (words.preview !== 'html') {
      const name = capitalise(words.noun(target)) + headingText(target.tag, request.words?.text)
      return { name, context: words.context(target, file.displayPath), note: null }
    }
    const note = target.runtime
      ? SCRIPT_BUILT_TEXT
      : file.frame
        ? frameFileText(file.displayPath)
        : null
    // The owner's plain wording, 2026-10-31: no tag or selector in the window – its kind word (#530); the pick's
    // own kind and name when it carries one, as the prompt dialog shows it (#530 #dialog-new-comment).
    return {
      name: request.label ?? htmlKindWord(nounTagOf(target)),
      context: `${file.displayPath}, line ${target.line}`,
      note,
      target: words.code(target)
    }
  }
  if (selection === null) return { name: 'Comments', context: null, note: null }
  const file = selection.file.displayPath
  const first = selection.threads[0]
  if (first === undefined) {
    const line = selection.damaged[0]?.line ?? selection.newer[0]?.line ?? 1
    return { name: COPY.damagedComment, context: `${file}, line ${line}`, note: null }
  }
  // C-05: a lost target says so on the context line; where the comment itself is follows the banner.
  const lost = selection.threads.length > 0 && selection.threads.every(thread => !thread.attached && thread.status === 'open')
  const context = lost ? WINDOW_COPY.notFoundContext(capitalise(words.noun(first)), file) : words.context(first, file)
  if (words.preview !== 'html') {
    const name = capitalise(words.noun(first)) + headingText(first.tag, first.quote)
    return { name, context, note: null }
  }
  // #530 #dialog-thread: its kind and the words the comment stored – 'Section “Layered gradients”'.
  return {
    name: htmlKindWord(nounTagOf(first)) + headingQuote(first.quote),
    context,
    note: selection.file.frame ? frameFileText(file) : null
  }
}

/**
 * C-03: a Markdown name names a heading by its text, cut at 40 characters –
 * 'H2 heading “Next steps”'. Other kinds add nothing.
 *
 * @param tag - The target's tag.
 * @param text - The heading's text, as stored or as rendered.
 * @returns ` “text”`, or `''`.
 */
export function headingText(tag: string, text: string | undefined): string {
  return /^h[1-6]$/i.test(tag) ? headingQuote(text) : ''
}
