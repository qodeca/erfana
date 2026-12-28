// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The small picture in a prompt or comment dialog shows the start of what was
 * chosen (DT-053). A block wider than the frame was centred, so the frame showed
 * the empty middle of it. jsdom does not lay out, so the guard reads the rules.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declared, parseRules } from '../../test-utils/cssAudit'

const COMPONENTS = resolve(__dirname, '..')
const bodyOf = (file: string, selector: string): string =>
  parseRules({ file, css: readFileSync(resolve(COMPONENTS, file), 'utf8') }).find((rule) => rule.selector.trim() === selector)?.body ?? ''

describe('the picture of the context box', () => {
  it('starts at its left and top edge when it is larger than the frame, and is centred when it fits', () => {
    const frame = bodyOf('Dialog/ContextBox.css', '.erf-context-box__picture')
    // Without `safe`, a flex child that overflows is cut on both sides
    expect(declared(frame, 'justify-content')).toBe('safe center')
    expect(declared(frame, 'align-items')).toBe('safe center')
    expect(declared(frame, 'overflow')).toBe('hidden')
  })

  it('the copy of a page block keeps its size and is scaled from the same corner', () => {
    const block = bodyOf('Comments/overlay/blockPicture.css', '.erf-block-picture.markdown-preview')
    expect(declared(block, 'flex')).toBe('none')
    expect(declared(block, 'transform-origin')).toBe('top left')
  })

  it("the page's own padding does not push the words out of the picture, whatever stylesheet loads last", () => {
    // Two classes: `.markdown-preview-content` alone, with its padding, never wins over this
    const content = bodyOf('Comments/overlay/blockPicture.css', '.erf-block-picture__content.markdown-preview-content')
    expect(declared(content, 'padding')).toBe('0')
    expect(declared(content, 'margin')).toBe('0')
  })
})
