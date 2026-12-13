// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The file limits as the comment sentences word them (024-NFR-008, D-27, P-F14):
 * each preview has its own. `commentCopyWords.ts` builds its reason and refusal
 * sentences from these; kept apart only because of the 500-line ratchet.
 *
 * @module components/Comments/commentLimitWords
 */
import { MARKDOWN_COMMENT_MAX_BYTES } from '../../../../shared/markdownComments/markdownLimits'
import { PREVIEW_LIMITS } from '../../../../shared/preview-limits'

/** The HTML size limit as a reader reads it: `25 MB`. */
export const HTML_SIZE_LIMIT = `${Math.round(PREVIEW_LIMITS.COMMENT_FILE_MAX_BYTES / (1024 * 1024))} MB`
/** The Markdown size limit as a reader reads it: `2 MB`. */
export const MARKDOWN_SIZE_LIMIT = `${Math.round(MARKDOWN_COMMENT_MAX_BYTES / (1024 * 1024))} MB`
/** "Too complex" stands for the line and nesting limits; only the size is a number a reader can act on (P-F14). */
export const MARKDOWN_LIMIT_WORDS = `too big or too complex for comments. The size limit is ${MARKDOWN_SIZE_LIMIT}.`

/** The Markdown limit sentence (024-NFR-008; the owner's plain wording, 2026-10-31: the limits stay in `markdownLimits.ts`). */
export const MARKDOWN_FILE_LIMIT_TEXT = `This file is ${MARKDOWN_LIMIT_WORDS}`
