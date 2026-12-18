// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The built-in browser's Add comment (#530 slice 13, plan T18, QG SEC-7):
 * the held capture's comment item, and `browser-tab:addComment`.
 *
 * - **The item** rides on the capture's summary (`captured`, `refined`):
 *   absent – the page is not a project file, the menu starts with Explain;
 *   `unavailable` – a project file, but the element cannot be tied to the file
 *   as saved (a script made or moved it), so Add comment is greyed out with no
 *   reason line (owner, 2026-12-14); `enabled` – what the comment dialog's
 *   context box shows: the file's project path and the element's tag, line and
 *   start tag as main read them from disk, and an opaque key the typed text is
 *   kept under. Decided once, when the menu opens (QG SEC-8).
 * - **The save** names the tab and the held capture and carries the text and
 *   the chosen words – never a path, an offset or an anchor. Main takes the
 *   file from the capture's own record, re-derives it from the tab's committed
 *   address, refuses when that address changed since the menu opened, confines
 *   it again and writes through the one comment writer. The answer is the
 *   comment save result every preview gets (`CommentSaveResultSchema`).
 */
import { z } from 'zod'
import { BrowserTabIdSchema, CaptureIdSchema } from './browser-tab-base-schema'
import {
  COMMENT_PATH_MAX_CHARS,
  CommentDraftWordsSchema,
  CommentMessageTextSchema,
  CommentSaveResultSchema
} from './comment-common-schema'
import { CommentPickSelSchema } from './preview-comment-page-schema'
import { COMMENT_DRAFT_KEY_PATTERN, CommentDraftTargetViewSchema } from './preview-comment-schema'

/** The capture's comment item: greyed out, or what the dialog shows for it. */
export const BrowserCommentItemSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unavailable') }).strict(),
  z
    .object({
      state: z.literal('enabled'),
      /** Main's opaque digest of the file and the element's place: the draft's key, never a path. */
      draftKey: z.string().regex(COMMENT_DRAFT_KEY_PATTERN),
      /** The file, relative to the project root, as the context box names it. */
      displayPath: z.string().min(1).max(COMMENT_PATH_MAX_CHARS),
      /** The file's absolute path, for "Open in file" only; a save never sends it. */
      filePath: z.string().min(1).max(COMMENT_PATH_MAX_CHARS),
      target: CommentDraftTargetViewSchema,
      /** The element's text and the selected words, when the pick was for words found once in it. */
      words: CommentDraftWordsSchema.optional()
    })
    .strict()
])
export type BrowserCommentItem = z.infer<typeof BrowserCommentItemSchema>

/** `browser-tab:addComment`: the held capture's element gets a new comment. */
export const AddCommentRequestSchema = z
  .object({
    tabId: BrowserTabIdSchema,
    captureId: CaptureIdSchema,
    text: CommentMessageTextSchema,
    /** The words the comment is about; kept only when they are in main's own text of the element once. */
    sel: CommentPickSelSchema.optional()
  })
  .strict()
export type AddCommentRequest = z.infer<typeof AddCommentRequestSchema>

export const AddCommentResponseSchema = CommentSaveResultSchema
export type AddCommentResponse = z.infer<typeof AddCommentResponseSchema>
