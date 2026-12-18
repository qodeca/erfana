// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The overlay's stylesheet (docs/designs/comments/html-preview-comments.md §10.2,
 * §10.5, §10.9, §19 R3-7).
 *
 * Applied ONLY through a constructable stylesheet adopted by the closed
 * shadow root, plus `el.style` for positions: a page's own CSP can block a
 * `<style>` element and a `style` attribute (spike S5), and the failure would
 * be visible to the page. Every colour, size, space and the line height come
 * from the resolved theme (`state.ts`), never `var()` – the page cannot see
 * Erfana's tokens. The few literals left (fill mixes, SVG stroke widths, the
 * label's `1ch` gap, the count's weight and geometry percentages) have no
 * token of their own; each is a row of the overlay card's Exceptions. Corners
 * are square (`border-radius: 0`), forced colours map to system colours, and
 * the overlay never prints, so pins cannot land in a PDF. Every word it shows
 * is generated content from a `data-text` attribute (`.erf-hpc-text`), which
 * Find in page does not count (E-022).
 *
 * The design-system card `docs/designs/comments/html-comments/overlay.css`
 * mirrors these rules with each theme field written back as its token: change
 * both together.
 */
import type { OverlayTheme } from './state'

/** While main prints the page (M-064): nothing of the overlay is drawn, whatever the media. */
const HIDDEN_CSS = '.erf-hpc-root { display: none !important; }'

/*
 * deviates: docs/designs/comments/html-comments/overlay.html — in forced
 * colours the theme gives way to system colours, written as literals; a
 * selected pin inverts (Canvas body, Highlight stroke and content) so it still
 * differs from an open one (card Exceptions, "Forced colours").
 */
const FORCED_COLOURS_CSS = `@media (forced-colors: active) {
  .erf-hpc-outline, .erf-hpc-flash, .erf-hpc-frame { border-color: Highlight; outline-color: CanvasText; }
  .erf-hpc-outline { outline-color: Highlight; background: transparent; }
  .erf-hpc-tab, .erf-hpc-bubble { background: Highlight; color: HighlightText; }
  .erf-hpc-pin .erf-hpc-pin__body { fill: Highlight; stroke: HighlightText; }
  .erf-hpc-pin .erf-hpc-pin__line, .erf-hpc-pin .erf-hpc-pin__count { fill: HighlightText; color: HighlightText; }
  .erf-hpc-pin--changed::before { background: CanvasText; box-shadow: 0 0 0 1px Canvas; }
  .erf-hpc-pin.erf-hpc-pin--selected .erf-hpc-pin__body { fill: Canvas; stroke: Highlight; }
  .erf-hpc-pin.erf-hpc-pin--selected .erf-hpc-pin__line, .erf-hpc-pin.erf-hpc-pin--selected .erf-hpc-pin__count { fill: Highlight; color: Highlight; }
  .erf-hpc-mark, .erf-hpc-mark.erf-hpc-mark--light { background: Mark; border-bottom-color: CanvasText; }
  .erf-hpc-mark.erf-hpc-mark--changed:not(.erf-hpc-mark--active) { background: transparent; }
}`

/*
 * deviates: docs/designs/comments/html-comments/overlay.html — every
 * colour and size is a literal interpolated from `commentState.theme`, never
 * `var()`: a `var()` in the page would read the page's own custom properties
 * (card Exceptions, "Every colour and size").
 */
/*
 * deviates: docs/design-system/system/foundations/focus.html – the Select mode
 * outline is a violet-active line with a muted fill, not the focus ring: it
 * marks the element Select mode acts on (issue #507).
 */
/*
 * deviates: docs/designs/comments/html-comments/overlay.html — no tag label at
 * the outline; the mode tab in the UI font on violet-active and a solid
 * violet-active frame, as in the other two tabs (card Exceptions, "Select mode
 * label and frame", issue #530).
 */
/**
 * The CSS text of the overlay for `theme`; `hidden` draws none of it.
 *
 * Select mode looks as in the other two tabs (#530 "The HTML preview"): the
 * mode frame is a solid `ring` line in `select` (violet-active) in every
 * state; the one label is the mode tab, top centre, in the UI font (`sans`
 * at `labelSize`) on `select`; no second label on the element and no Comment
 * chip. The tab's width is capped two `space4` short of the viewport, and the
 * view fits its words to it (`overlayView.ts`).
 *
 * The outline (Select mode, issue #507) is a `ring` line in `select` with
 * the `selectFill` fill over the element's box. The line is a CSS `outline`
 * at offset 0, so it sits just outside the element as in the browser and the
 * Markdown preview, and the box keeps the element's geometry. It is
 * `ring / zoom` CSS px wide – `zoom` is the page's own zoom factor – so it
 * stays two screen pixels at any page zoom.
 *
 * Pin states, most specific last: hover changes the fill of an open pin only
 * (never a selected or damaged one, and not in forced colours, where the
 * system colours stand); selected inverts the bubble; damaged keeps its
 * warning fill, and its `!` stays ink when selected too – accent on the
 * warning fill would be about 1.05:1.
 */
export function overlayCss(t: OverlayTheme, hidden = false, zoom = 1): string {
  return `
.erf-hpc-root, .erf-hpc-root * { box-sizing: border-box; border-radius: 0; margin: 0; padding: 0; }
.erf-hpc-root { position: fixed; inset: 0; pointer-events: none; font-family: ${t.font}; font-size: ${t.size}; line-height: ${t.leading}; color: ${t.paper}; }
.erf-hpc-outline { position: fixed; pointer-events: none; outline: calc(${t.ring} / ${zoom}) solid ${t.select}; outline-offset: 0; background: ${t.selectFill}; }
.erf-hpc-flash { position: fixed; pointer-events: none; border: ${t.ring} solid ${t.accent}; background: color-mix(in srgb, ${t.accent} 24%, transparent); }
.erf-hpc-pin { position: fixed; pointer-events: auto; cursor: pointer; display: block; }
.erf-hpc-pin svg { display: block; width: 100%; height: 100%; overflow: visible; }
.erf-hpc-pin__body { fill: ${t.accent}; stroke: ${t.ink}; stroke-width: 1.5; stroke-linejoin: miter; }
.erf-hpc-pin__line { fill: ${t.ink}; }
.erf-hpc-pin__count { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: ${t.ink}; font-family: ${t.font}; font-size: ${t.size}; font-weight: 700; }
@media (forced-colors: none) {
  .erf-hpc-pin:not(.erf-hpc-pin--selected):not(.erf-hpc-pin--damaged):hover .erf-hpc-pin__body,
  .erf-hpc-pin--hover:not(.erf-hpc-pin--selected):not(.erf-hpc-pin--damaged) .erf-hpc-pin__body { fill: ${t.accentHover}; }
}
.erf-hpc-pin--selected .erf-hpc-pin__body { fill: ${t.ink}; stroke: ${t.accent}; stroke-width: 2; }
.erf-hpc-pin--selected .erf-hpc-pin__line { fill: ${t.accent}; }
.erf-hpc-pin--selected .erf-hpc-pin__count { color: ${t.accent}; }
.erf-hpc-pin--damaged .erf-hpc-pin__body { fill: ${t.warning}; }
.erf-hpc-pin--damaged.erf-hpc-pin--selected .erf-hpc-pin__count { color: ${t.ink}; }
/* A changed target (spec 024 C-06): a filled notch at the pin's top-left – a shape, not a colour. */
.erf-hpc-pin--changed::before { content: ''; position: absolute; top: 0; left: 0; width: ${t.space2}; height: ${t.space2}; background: ${t.paper}; box-shadow: 0 0 0 ${t.hairline} ${t.ink}; }
/* A stack pin, "+3" (spec 024 C-17): the elevated fill with an accent edge and count, so it reads apart from a count. */
.erf-hpc-pin--stack:not(.erf-hpc-pin--damaged) .erf-hpc-pin__body { fill: ${t.ink}; stroke: ${t.accent}; }
.erf-hpc-pin--stack:not(.erf-hpc-pin--damaged) .erf-hpc-pin__count { color: ${t.accent}; }
/* The comment mark (spec 024 C-12): the accent at 35% under the words and a continuous bar along their bottom – never the selection's colour. The bar is the deep violet on a light ground (K-20). */
.erf-hpc-mark { position: fixed; pointer-events: none; background: color-mix(in srgb, ${t.accent} 35%, transparent); border-bottom: ${t.ring} solid ${t.accent}; }
.erf-hpc-marks--clickable .erf-hpc-mark { pointer-events: auto; cursor: pointer; }
/* Linked hover and the open comment (C-17, K-20): the same fill and a double bar, never a stronger fill (R-01). A double line needs three pixels. */
.erf-hpc-mark--active { border-bottom: calc(${t.ring} + ${t.hairline}) double ${t.accent}; }
.erf-hpc-mark--light { border-bottom-color: ${t.accentDeep}; }
.erf-hpc-mark--active.erf-hpc-mark--light { border-bottom-color: ${t.accentDeep}; }
/* Changed words (C-06, S-04): a dashed bar and no fill, unless their comment is open (Text highlights card). */
.erf-hpc-mark--changed:not(.erf-hpc-mark--active) { background: transparent; border-bottom-style: dashed; }
/* Select mode's "…" bubble (owner decisions 2026-12-16): ink dots on violet-active, the brand violet on hover – the Markdown preview's look. Its tooltip is generated content (E-022). */
.erf-hpc-bubble { position: fixed; pointer-events: auto; cursor: pointer; display: flex; align-items: center; justify-content: center; background: ${t.select}; color: ${t.ink}; }
.erf-hpc-bubble:hover { background: ${t.accent}; }
.erf-hpc-bubble svg { width: calc(100% - 2 * ${t.space2}); height: calc(100% - 2 * ${t.space2}); fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
.erf-hpc-bubble:hover::after { content: attr(data-tip); position: absolute; right: 0; bottom: calc(100% + ${t.space2}); white-space: nowrap; padding: ${t.space1} ${t.space4}; font-family: ${t.sans}; font-size: ${t.labelSize}; background: ${t.ink}; color: ${t.paper}; border: ${t.hairline} solid ${t.muted}; }
.erf-hpc-bubble--tip-below:hover::after { bottom: auto; top: calc(100% + ${t.space2}); }
.erf-hpc-shield { position: fixed; pointer-events: auto; background: transparent; cursor: default; }
.erf-hpc-frame { position: fixed; inset: 0; pointer-events: none; border: ${t.ring} solid ${t.select}; }
.erf-hpc-tab { position: fixed; top: 0; left: 50%; transform: translateX(-50%); pointer-events: none; max-width: calc(100% - 2 * ${t.space4}); overflow: hidden; text-overflow: ellipsis; padding: ${t.space1} ${t.space4}; white-space: nowrap; direction: ltr; unicode-bidi: isolate; font-family: ${t.sans}; font-size: ${t.labelSize}; background: ${t.select}; color: ${t.ink}; }
.erf-hpc-tab--bottom { top: auto; bottom: 0; }
.erf-hpc-hidden { display: none; }
.erf-hpc-text::before { content: attr(data-text); }
${FORCED_COLOURS_CSS}
@media print { .erf-hpc-root { display: none; } }
${hidden ? HIDDEN_CSS : ''}`
}

/** The page-wide cursor rule for Select mode: the default arrow, links included (issue #507; was §10.1's crosshair). */
export const DEFAULT_CURSOR_CSS = '*, *::before, *::after { cursor: default !important; }'
