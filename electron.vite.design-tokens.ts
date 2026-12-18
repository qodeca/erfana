// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { readFileSync } from 'fs'
import { resolve } from 'path'

/**
 * Design-token values the main process needs, resolved from the renderer's
 * `design-tokens.css` at build time and inlined by `define` (spec 025,
 * 025-FR-034: the screenshot outline is `--color-accent-primary`, "resolved
 * from design-tokens.css at build time").
 *
 * Main may not import the renderer's stylesheet (the layer rule in
 * `eslint.config.mjs`), so the build reads it here and hands main the literal. The
 * vitest main projects use the same {@link mainDesignTokenDefines}, so unit
 * tests see what the build inlines.
 */

/** The stylesheet the tokens are declared in (relative to the repository root, where every build and test run starts). */
export const DESIGN_TOKENS_CSS = resolve('src/renderer/src/styles/design-tokens.css')

/** Longest `var()` chain followed before giving up (a loop, or a typo). */
const MAX_VAR_DEPTH = 8

/**
 * The `#rrggbb` value of token `name` in `css`, following `var(--…)` chains,
 * in lower case.
 *
 * @throws when the token is missing, its chain is too deep, or it does not end
 *   in a six-digit hex colour (a build must not inline a colour it cannot draw)
 */
export function resolveTokenHex(css: string, name: string): string {
  const raw = resolveTokenValue(css, name)
  if (!/^#[0-9a-f]{6}$/i.test(raw)) throw new Error(`${name} resolves to "${raw}", not a #rrggbb colour`)
  return raw.toLowerCase()
}

/** `rgba(r, g, b, a)` with 0–255 channels and a 0–1 alpha. */
const RGBA = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0|1|0?\.\d+|1\.0+)\s*\)$/i

/**
 * The `#aarrggbb` value of token `name` in `css` – the form Electron's
 * `View.setBackgroundColor` takes for a translucent colour – following
 * `var(--…)` chains, in lower case. A `#rrggbb` token is opaque (`ff`).
 *
 * @throws when the token is missing, its chain is too deep, or it is neither
 *   `#rrggbb` nor `rgba(r, g, b, a)` with channels in range
 */
export function resolveTokenArgb(css: string, name: string): string {
  const raw = resolveTokenValue(css, name)
  if (/^#[0-9a-f]{6}$/i.test(raw)) return `#ff${raw.slice(1)}`.toLowerCase()
  const match = RGBA.exec(raw)
  const channels = match === null ? [] : match.slice(1, 4).map(Number)
  if (match === null || channels.some((c) => c > 255)) throw new Error(`${name} resolves to "${raw}", not a #rrggbb or rgba() colour`)
  const byte = (v: number): string => Math.round(v).toString(16).padStart(2, '0')
  return `#${byte(Number(match[4]) * 255)}${channels.map(byte).join('')}`
}

/** The raw value of token `name` in `css`, following `var(--…)` chains, comments removed. */
function resolveTokenValue(css: string, name: string): string {
  let value = name
  for (let depth = 0; depth <= MAX_VAR_DEPTH; depth += 1) {
    const escaped = value.replace(/[-]/g, '\\-')
    const match = new RegExp(`(?:^|[\\s;{])${escaped}\\s*:\\s*([^;]+);`).exec(css)
    if (match === null) throw new Error(`${value} is not declared in design-tokens.css`)
    const raw = match[1].replace(/\/\*[\s\S]*?\*\//g, '').trim()
    const ref = /^var\(\s*(--[\w-]+)\s*\)$/.exec(raw)
    if (ref === null) return raw
    value = ref[1]
  }
  throw new Error(`${name}: var() chain deeper than ${MAX_VAR_DEPTH}`)
}

/**
 * The `define` entries for the main process: `__ERFANA_ACCENT_PRIMARY__` =
 * `--color-accent-primary` as `#rrggbb` (the screenshot outline), and the
 * Select mode outline (issue #507; ADR 0007 decision 6) –
 * `__ERFANA_OUTLINE_LINE__` = `--color-brand-violet-active` as `#rrggbb` and
 * `__ERFANA_OUTLINE_FILL__` = `--color-brand-violet-muted` as `#aarrggbb` –
 * and the ink of Select mode's "…" bubble, `__ERFANA_BUBBLE_INK__` =
 * `--color-brand-black` as `#rrggbb`.
 */
export function mainDesignTokenDefines(css: string = readFileSync(DESIGN_TOKENS_CSS, 'utf-8')): Record<string, string> {
  return {
    __ERFANA_ACCENT_PRIMARY__: JSON.stringify(resolveTokenHex(css, '--color-accent-primary')),
    __ERFANA_OUTLINE_LINE__: JSON.stringify(resolveTokenHex(css, '--color-brand-violet-active')),
    __ERFANA_OUTLINE_FILL__: JSON.stringify(resolveTokenArgb(css, '--color-brand-violet-muted')),
    __ERFANA_BUBBLE_INK__: JSON.stringify(resolveTokenHex(css, '--color-brand-black'))
  }
}