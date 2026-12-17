// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview element label on a `menu` pick and its menu event (#530 Fix D): page text, so bounded,
 * printable only, and carried by a menu and nothing else.
 */
import { describe, expect, it } from 'vitest'
import { COMMENT_ELEMENT_LABEL_MAX_CHARS, CommentElementLabelSchema } from './preview-comment-label-schema'
import { CommentPickSchema } from './preview-comment-page-schema'
import { CommentDraftOpenedSchema } from './preview-comment-schema'

const VIEW = { w: 800, h: 600, dpr: 2, x: 0, y: 120 }
const PANEL = 'html-preview-/p/index.html'
const LABEL = 'Button “Dark mode”'

const pick = (patch: Record<string, unknown>): boolean =>
  CommentPickSchema.safeParse({ kind: 'menu', via: 'pointer', token: 'abcdefghijk2', view: VIEW, ...patch }).success

const event = (patch: Record<string, unknown>): boolean =>
  CommentDraftOpenedSchema.safeParse({
    panelId: PANEL,
    point: { x: 10, y: 20 },
    displayPath: 'index.html',
    filePath: '/p/index.html',
    frame: false,
    fileKey: 'f1',
    kind: 'menu',
    ...patch
  }).success

describe('CommentElementLabelSchema', () => {
  it('takes a kind and name, and a kind alone', () => {
    expect(CommentElementLabelSchema.safeParse(LABEL).success).toBe(true)
    expect(CommentElementLabelSchema.safeParse('Section').success).toBe(true)
  })

  it('takes up to the bound (0, 1, max) and refuses past it', () => {
    expect(CommentElementLabelSchema.safeParse('').success).toBe(false)
    expect(CommentElementLabelSchema.safeParse('B').success).toBe(true)
    expect(CommentElementLabelSchema.safeParse('a'.repeat(COMMENT_ELEMENT_LABEL_MAX_CHARS)).success).toBe(true)
    expect(CommentElementLabelSchema.safeParse('a'.repeat(COMMENT_ELEMENT_LABEL_MAX_CHARS + 1)).success).toBe(false)
  })

  it('refuses control, format (bidi), line-separator and lone surrogate characters', () => {
    for (const bad of ['Button\n“x”', 'Button\u0000', 'Button “‮evil”', 'Button x', 'Button x', 'Button \uD800']) {
      expect(CommentElementLabelSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('#530 the element label on a pick and its menu event', () => {
  it('a menu pick may carry it; no other pick does', () => {
    expect(pick({ label: LABEL })).toBe(true)
    expect(pick({})).toBe(true)
    expect(pick({ kind: 'open', label: LABEL })).toBe(false)
    expect(pick({ kind: 'context', label: LABEL })).toBe(false)
    expect(pick({ label: 'Button‮' })).toBe(false)
  })

  it('a menu event carries it through; an open or icon event does not', () => {
    expect(event({ label: LABEL })).toBe(true)
    expect(event({ label: 'x'.repeat(COMMENT_ELEMENT_LABEL_MAX_CHARS + 1) })).toBe(false)
    expect(event({ kind: 'open', label: LABEL })).toBe(false)
    expect(event({ kind: 'icon', threadKeys: [], blockKeys: [], label: LABEL })).toBe(false)
  })
})
