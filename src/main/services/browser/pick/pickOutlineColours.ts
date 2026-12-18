// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The Select mode outline's colours in the built-in browser (issue #507;
 * spec 025, 025-FR-026; ADR 0007 decision 6): a 2 DIP
 * `--color-brand-violet-active` line just outside the element's border box
 * and a `--color-brand-violet-muted` fill over the box – the same look as the
 * Markdown and HTML previews. In forced colours the line takes the system
 * highlight colour and the fill goes ({@link forcedOutline}).
 *
 * Main may not import the renderer's stylesheet, so the build resolves the
 * tokens (`electron.vite.design-tokens.ts`) and inlines them as
 * `__ERFANA_OUTLINE_LINE__` (`#rrggbb`) and `__ERFANA_OUTLINE_FILL__`
 * (`#aarrggbb`, the form `View.setBackgroundColor` takes for a translucent
 * colour); this module is the one place main reads them. The still image's
 * outline (`PickRow.css`, `.erf-brw-still__outline`) uses the same two tokens
 * by name.
 */

/** The token of the outline's line. */
export const OUTLINE_LINE_TOKEN = '--color-brand-violet-active'
/** The token of the outline's fill. */
export const OUTLINE_FILL_TOKEN = '--color-brand-violet-muted'

/** The outline's colours. */
export interface OutlineColours {
  /** The line, `#rrggbb` (opaque). */
  readonly line: string
  /** The fill over the border box, `#aarrggbb`; `null` draws none (forced colours). */
  readonly fill: string | null
}

/** `--color-brand-violet-active` and `--color-brand-violet-muted`, as the build resolved them. */
export const OUTLINE_COLOURS: OutlineColours = Object.freeze({ line: __ERFANA_OUTLINE_LINE__, fill: __ERFANA_OUTLINE_FILL__ })

/**
 * The ink of Select mode's "…" bubble (`pickBubble.ts`): `--color-brand-black`, as the build resolved it. The
 * bubble's body is the outline's line colour, as the previews' bubble is ink on violet-active.
 */
export const BUBBLE_INK: string = __ERFANA_BUBBLE_INK__

/**
 * The outline in forced colours: the line in the system's highlight colour,
 * no fill. `highlight` is what `systemPreferences.getColor('highlight')`
 * gives (`#rrggbbaa`, or `#rrggbb`); its alpha is dropped, because the line
 * is opaque. A value that is neither keeps the product line, still without a fill.
 */
export function forcedOutline(highlight: string): OutlineColours {
  const match = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(highlight.trim())
  return Object.freeze({ line: match === null ? OUTLINE_COLOURS.line : `#${match[1].toLowerCase()}`, fill: null })
}

/** A 0–255 colour channel triple, with an optional 0–1 alpha. */
export interface RgbChannels {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a?: number
}

/** One channel as two hex digits, rounded and clamped to 0–255 (not a number: 0). */
function channel(v: number): string {
  return Math.min(255, Math.max(0, Math.round(Number.isFinite(v) ? v : 0))).toString(16).padStart(2, '0')
}

/** `colour` as `#rrggbb`, each channel rounded and clamped to 0–255; alpha, if any, is ignored. */
export function hexOf(colour: RgbChannels): string {
  return `#${channel(colour.r)}${channel(colour.g)}${channel(colour.b)}`
}

/** `colour` as `#aarrggbb`; alpha 0–1 (clamped; absent: opaque). */
export function argbOf(colour: RgbChannels): string {
  const alpha = colour.a === undefined ? 1 : colour.a
  return `#${channel(alpha * 255)}${hexOf(colour).slice(1)}`
}
