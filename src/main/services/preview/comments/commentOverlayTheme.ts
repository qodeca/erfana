// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The overlay's colours, sizes, spaces and line height as main sends them in
 * `commentState.theme` (docs/designs/comments/html-preview-comments.md §8, §10.9).
 *
 * The page cannot read Erfana's stylesheet, so every value travels resolved,
 * never as `var()`. These are the values of `design-tokens.css` (dark-only,
 * `docs/ui-style-guide.md`); `commentPins.test.ts` and the renderer's R-012 test
 * (`comments.tokens.test.ts`) pin each one to the token it mirrors, so a token
 * change fails a test instead of drifting.
 */

/** `commentState.theme` – the same fields as the preload's `OverlayTheme`. */
export interface CommentOverlayTheme {
  readonly accent: string
  readonly accentDeep: string
  readonly accentHover: string
  readonly ink: string
  readonly paper: string
  readonly muted: string
  readonly warning: string
  readonly font: string
  /** The UI font: the Select mode label's, as in the other two tabs (#530). */
  readonly sans: string
  readonly size: string
  /** The Select mode label's size (#530). */
  readonly labelSize: string
  readonly ring: string
  readonly pinTarget: string
  readonly hairline: string
  readonly space1: string
  readonly space2: string
  readonly space4: string
  readonly leading: string
  /** The Select mode outline's line (issue #507). */
  readonly select: string
  /** The Select mode outline's translucent fill (issue #507). */
  readonly selectFill: string
}

/** The theme every frame gets. */
export const COMMENT_OVERLAY_THEME: CommentOverlayTheme = Object.freeze({
  accent: '#A0A8FF', // --color-accent-primary (--color-brand-violet)
  accentDeep: '#3F3FBA', // --color-brand-indigo
  accentHover: '#8b94ff', // --color-brand-violet-hover
  ink: '#161312', // --color-brand-black
  paper: '#F8FAF8', // --color-brand-white
  muted: '#cccccc', // --color-text-primary (--color-gray-300)
  warning: '#cca700', // --color-warning
  font: "'Cascadia Mono', 'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace", // --font-mono
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif", // --font-sans
  size: '11px', // --text-sm
  labelSize: '13px', // --text-base
  ring: '2px', // --border-width-thick
  pinTarget: '24px', // --btn-height-sm
  hairline: '1px', // --border-width
  space1: '2px', // --space-1
  space2: '4px', // --space-2
  space4: '8px', // --space-4
  select: '#7680ff', // --color-brand-violet-active
  selectFill: 'rgba(160, 168, 255, 0.2)', // --color-brand-violet-muted
  leading: '1.375' // --leading-snug
})

/** `#rrggbb` as red, green, blue. */
function rgbOf(colour: string): readonly [number, number, number] {
  const hex = colour.replace('#', '')
  return [0, 2, 4].map(at => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as readonly [number, number, number]
}

/** The accent as red, green, blue. */
export function accentRgb(theme: CommentOverlayTheme = COMMENT_OVERLAY_THEME): readonly [number, number, number] {
  return rgbOf(theme.accent)
}

/** The Select mode line as red, green, blue: what the fresh still's ring check looks for (issue #507). */
export function selectRgb(theme: CommentOverlayTheme = COMMENT_OVERLAY_THEME): readonly [number, number, number] {
  return rgbOf(theme.select)
}
