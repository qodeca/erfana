// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveTokenArgb, resolveTokenHex } from '../../../../../electron.vite.design-tokens'
import { argbOf, forcedOutline, hexOf, OUTLINE_COLOURS, OUTLINE_FILL_TOKEN, OUTLINE_LINE_TOKEN } from './pickOutlineColours'

const TOKENS_CSS = readFileSync(join(__dirname, '../../../../renderer/src/styles/design-tokens.css'), 'utf8')

describe('pickOutlineColours (#507)', () => {
  it('is --color-brand-violet-active and --color-brand-violet-muted of the real design tokens, as the build inlines them', () => {
    expect(OUTLINE_LINE_TOKEN).toBe('--color-brand-violet-active')
    expect(OUTLINE_FILL_TOKEN).toBe('--color-brand-violet-muted')
    expect(OUTLINE_COLOURS).toEqual({ line: resolveTokenHex(TOKENS_CSS, OUTLINE_LINE_TOKEN), fill: resolveTokenArgb(TOKENS_CSS, OUTLINE_FILL_TOKEN) })
    expect(Object.isFrozen(OUTLINE_COLOURS)).toBe(true)
  })

  it('the line is #7680ff and the fill a translucent #aarrggbb (rgba(160, 168, 255, 0.2) → #33a0a8ff)', () => {
    expect(OUTLINE_COLOURS.line).toBe('#7680ff')
    expect(OUTLINE_COLOURS.fill).toBe('#33a0a8ff')
  })

  it('in forced colours the line takes the system highlight, alpha dropped, and the fill goes', () => {
    expect(forcedOutline('#0078D7FF')).toEqual({ line: '#0078d7', fill: null })
    expect(forcedOutline('#1aebff')).toEqual({ line: '#1aebff', fill: null })
    // Not a colour it can draw: the product line, still with no fill.
    for (const bad of ['', 'highlight', '#abc', '#0078d7f', 'rgb(0, 120, 215)']) expect(forcedOutline(bad)).toEqual({ line: OUTLINE_COLOURS.line, fill: null })
  })

  it('writes a test colour as #rrggbb and #aarrggbb, rounding and clamping each channel', () => {
    expect(hexOf({ r: 255, g: 0, b: 255 })).toBe('#ff00ff')
    expect(hexOf({ r: 1.4, g: 254.6, b: 16 })).toBe('#01ff10')
    expect(hexOf({ r: -5, g: 300, b: Number.NaN })).toBe('#00ff00')
    expect(argbOf({ r: 255, g: 255, b: 0, a: 1 })).toBe('#ffffff00')
    expect(argbOf({ r: 160, g: 168, b: 255, a: 0.2 })).toBe('#33a0a8ff')
    expect(argbOf({ r: 1, g: 2, b: 3 })).toBe('#ff010203')
    expect(argbOf({ r: 1, g: 2, b: 3, a: 2 })).toBe('#ff010203')
    expect(argbOf({ r: 1, g: 2, b: 3, a: -1 })).toBe('#00010203')
  })
})
