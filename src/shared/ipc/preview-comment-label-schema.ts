// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Select mode label's forms the window sends a preview page
 * (`preview:commentCommand` `label`, #530 QG F14, M7): window copy, longest
 * first, drawn by the page as generated content. A file of its own beside
 * `preview-comment-schema.ts`, which is at the 500-line ratchet.
 */
import { z } from 'zod'
import { SELECT_LABEL_MAX_SHORTENINGS } from '../selectMode/selectModeCopy'

/** The most forms one `label` command carries (`SELECT_LABEL_MAX_SHORTENINGS`). */
export const COMMENT_LABEL_FORMS_MAX = SELECT_LABEL_MAX_SHORTENINGS
/** One form's longest length; the page's own copy of the bound is `LABEL_SHORTENING_MAX_CHARS`. */
export const COMMENT_LABEL_FORM_MAX_CHARS = 200

/** One form: printable text only – no control or format characters, no line breaks. */
const CommentLabelFormSchema = z
  .string()
  .min(1)
  .max(COMMENT_LABEL_FORM_MAX_CHARS)
  .refine(form => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(form), 'no control or format characters')

/** The forms, or `null`: the page words its own label again. An empty list: no label (a dialog). */
export const CommentLabelShorteningsSchema = z.array(CommentLabelFormSchema).max(COMMENT_LABEL_FORMS_MAX).nullable()

/**
 * The longest element label a `menu` pick carries, in UTF-16 units: the page's label is at most 40 characters
 * (`LABEL_MAX_CHARS` in the preload's `constants.ts`), and one character is at most two units.
 */
export const COMMENT_ELEMENT_LABEL_MAX_CHARS = 80

/**
 * An HTML Preview element's kind and name, `Button “Dark mode”` (#530 "The HTML preview", spec frame
 * #dialog-change), as the page's preload words it for a `menu` pick: the Select menu's accessible name and the
 * prompt dialog's context box. Page text – printable only, bounded; drawn as text, never markup, and never
 * logged or announced.
 */
export const CommentElementLabelSchema = z
  .string()
  .min(1)
  .max(COMMENT_ELEMENT_LABEL_MAX_CHARS)
  .refine(label => !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(label), 'no control, format or lone surrogate characters')
