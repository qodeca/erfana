// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Issue #507 (507-5b): the Select mode outline's line, `--color-brand-violet-active`,
 * clears 3:1 (WCAG 2.2 SC 1.4.11, non-text contrast) against white and black
 * pages. The colour is read from the real token, so a token change that
 * breaks the criterion fails here. Mid-tone and violet pages fall below it –
 * accepted debt, recorded on the Element picker card (M15).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const TOKENS = readFileSync(resolve(__dirname, 'design-tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** A token's `#rrggbb` value, following `var()` chains. */
function tokenHex(name: string, depth = 0): string {
  if (depth > 8) throw new Error(`${name}: var() chain too deep`)
  const match = new RegExp(`(?:^|[\\s;{])${name.replace(/-/g, '\\-')}\\s*:\\s*([^;]+);`).exec(TOKENS)
  if (match === null) throw new Error(`${name} is not in design-tokens.css`)
  const value = match[1].trim()
  const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)
  return ref === null ? value.toLowerCase() : tokenHex(ref[1], depth + 1)
}

/** WCAG relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  const lin = (c: number): number => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 0xff) + 0.0722 * lin(n & 0xff)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('Select mode outline contrast (#507)', () => {
  const line = tokenHex('--color-brand-violet-active')

  it('the line is #7680ff', () => {
    expect(line).toBe('#7680ff')
  })

  it.each([
    ['white', '#ffffff'],
    ['black', '#000000'],
    ['--color-white', tokenHex('--color-white')],
    ['--color-brand-black', tokenHex('--color-brand-black')]
  ])('clears 3:1 on a %s page', (_name, page) => {
    expect(contrast(line, page)).toBeGreaterThanOrEqual(3)
  })

  it('matches the ratios the Focus card bakes (3.33:1 on white, 5.54:1 on brand black)', () => {
    // The card's baker rounds its own way; the ratios agree to a tenth.
    expect(contrast(line, tokenHex('--color-white'))).toBeCloseTo(3.33, 1)
    expect(contrast(line, tokenHex('--color-brand-black'))).toBeCloseTo(5.54, 1)
  })
})
