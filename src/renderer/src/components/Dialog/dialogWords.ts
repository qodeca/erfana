// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The words of the one prompt and comment dialog (#530 slice 6, QG L1; design
 * frames #dialog-ask, #dialog-change, #dialog-error, #dialog-new-comment,
 * #dialog-thread). One place, beside the templates' own labels:
 *
 * - the title is the action only – the template's menu label ("Ask",
 *   "Change", "Prompt"), the same in every tab;
 * - the field's label names what to type ("Your question", "What should
 *   change", "Your prompt", "Your comment", "Reply");
 * - the footer hint names the platform's own send key ("⌘Enter to send · Esc
 *   to close", "Ctrl+Enter to comment · …");
 * - the counter's spoken words at 3,600 characters and at the 4,000 limit.
 */
import { formatShortcut } from '../../utils/shortcutLabel'

/** What a prompt template gives the dialog: its menu label, its icon and, for a template this file does not name, its own field label. */
export interface PromptDialogTemplate {
  readonly label: string
  readonly icon: string
  readonly inputLabel?: string
}

/** The words one prompt dialog opens with. */
export interface PromptDialogWords {
  /** The action only: the menu label. */
  readonly title: string
  /** The menu icon's registry name. */
  readonly icon: string
  readonly fieldLabel: string
  readonly submitLabel: string
  readonly hint: string
  readonly emptyError: string
}

/** The field label of each shared prompt action, by its menu label. */
const PROMPT_FIELD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  Ask: 'Your question',
  Change: 'What should change',
  Prompt: 'Your prompt'
})

/** How much of a text selection the context box names it by. */
export const SELECTION_NAME_MAX_CHARS = 80

/** The context box's name for a selection with no words. */
export const EMPTY_SELECTION_NAME = 'Selection'

/**
 * A text selection as the context box's name: one line, whitespace runs
 * folded, cut with "…" (#530 T17).
 *
 * @param text - The selected text
 * @returns e.g. "const foo = …", or "Selection" for none
 */
export function selectionName(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line === '') return EMPTY_SELECTION_NAME
  const chars = [...line]
  return chars.length <= SELECTION_NAME_MAX_CHARS ? line : `${chars.slice(0, SELECTION_NAME_MAX_CHARS - 1).join('')}…`
}

/** The field label for a template outside the shared four (Visualize keeps its own words). */
const FALLBACK_FIELD_LABEL = 'Your instruction'

/** The inline error of a blank prompt (#dialog-error). */
export const EMPTY_PROMPT_ERROR = 'Type an instruction first.'

/** The primary button of every prompt dialog: it pastes and presses Enter (UAT 9). */
export const SEND_LABEL = 'Send'

/** The primary button while a send runs. */
export const SENDING_LABEL = 'Sending…'

/**
 * Why Cancel and Close do nothing while a send runs: the prompt may already be
 * in the terminal, so closing could not stop it – only hide it (QG-8 #4).
 */
export const CLOSE_WHILE_SENDING_REASON = 'The prompt is being sent. The dialog closes when it is sent.'

/** The dialog header's close (X) button – the comment dialog's word. */
export const CLOSE_LABEL = 'Close'

/** The primary buttons of the comment dialogs (slice 7). */
export const COMMENT_LABEL = 'Comment'
export const REPLY_LABEL = 'Reply'

/** The comment dialogs' titles – the action only – and their menu icons (slice 7; #dialog-new-comment, #dialog-thread). */
export const ADD_COMMENT_TITLE = 'Add comment'
export const COMMENT_THREAD_TITLE = 'Comment thread'
export const ADD_COMMENT_ICON = 'message-square-plus'
export const COMMENT_THREAD_ICON = 'message-square-text'

/** A thread's count in the context box: "1 comment", "2 comments". */
export function commentCount(count: number): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'comment' : 'comments'}`
}

/** The comment fields' labels (slice 7). */
export const COMMENT_FIELD_LABEL = 'Your comment'
export const REPLY_FIELD_LABEL = 'Reply'

/**
 * The footer hint: the send key on this platform, then Esc.
 *
 * @param verb - What the key does: "send", "comment" or "reply"
 * @returns e.g. "⌘Enter to send · Esc to close"
 */
export function dialogHint(verb: 'send' | 'comment' | 'reply'): string {
  return `${formatShortcut('Enter', { mod: true })} to ${verb} · Esc to close`
}

/**
 * The words a prompt template's dialog opens with.
 *
 * @param template - The template's label, icon and own field label
 * @returns {@link PromptDialogWords}
 */
export function promptDialogWords(template: PromptDialogTemplate): PromptDialogWords {
  return {
    title: template.label,
    icon: template.icon,
    fieldLabel: PROMPT_FIELD_LABELS[template.label] ?? template.inputLabel ?? FALLBACK_FIELD_LABEL,
    submitLabel: SEND_LABEL,
    hint: dialogHint('send'),
    emptyError: EMPTY_PROMPT_ERROR
  }
}

/** The helper line under a comment field: where the comment is written. */
export function savesInto(file: string): string {
  return `Saves into ${file}.`
}

/** The counter as it is drawn: "41 / 4,000". */
export function counterText(count: number, max: number): string {
  return `${count.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`
}

/** What a screen reader hears as the count reaches the warning line. */
export function charactersLeft(left: number): string {
  return `${left.toLocaleString('en-US')} characters left`
}

/** What a screen reader hears at the limit, where typing stops. */
export function limitReached(max: number): string {
  return `Character limit reached: ${max.toLocaleString('en-US')}`
}

/** The context box's place line of a pick in a file: "styled.html, line 88". */
export function fileLine(file: string, line: number | null | undefined): string {
  return line === null || line === undefined ? file : `${file}, line ${line}`
}

/** The context box's place line of a line range in a file: "notes.md, lines 4–9". */
export function fileLines(file: string, start: number | undefined, end: number | undefined): string {
  if (start === undefined) return file
  if (end === undefined || end === start) return `${file}, line ${start}`
  return `${file}, lines ${start}–${end}`
}

