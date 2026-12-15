// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Which preview elements the scroll map must not measure.
 *
 * Chromium hides the content of a closed `<details>` behind a display lock
 * (the same mechanism as `content-visibility: hidden`). Reading the box of an
 * element inside it – `getBoundingClientRect` – forces a layout of the whole
 * document, and the lock is re-applied straight after, so the next read pays
 * again. On a 3,000-line document with one collapsed block per section that
 * was ~32 ms per element and ~1.7 s per scroll-map build, and a view-mode
 * switch builds the map several times: the renderer froze for over 10 s
 * (flake ledger, `preview-deferred.e2e.ts:102`).
 *
 * The box such a read returns describes nothing on screen either – the
 * content sits below the collapsed block's visible edge – so the map loses
 * nothing by skipping it: lines inside a collapsed block are interpolated
 * between the block's own top and bottom, which stay in the map.
 *
 * The check walks parents only and reads no style or layout.
 *
 * @module components/Panels/scrollMapVisibility
 */

/** The summary a `<details>` shows when closed: its first `<summary>` child, if any. */
function shownSummary(details: Element): Element | null {
  for (const child of Array.from(details.children)) {
    if (child.tagName === 'SUMMARY') return child
  }
  return null
}

/**
 * Whether `element` is hidden because a closed `<details>` around it is
 * collapsed. A closed `<details>` itself and its shown summary (with anything
 * inside that summary) are visible; everything else inside it is not, at any
 * depth, including inside an open `<details>` nested in a closed one.
 *
 * @param element - A preview element carrying line attributes
 * @returns `true` when the element is inside a collapsed block's hidden content
 */
export function isHiddenInClosedDetails(element: Element): boolean {
  let child: Element = element
  let ancestor = element.parentElement
  while (ancestor) {
    if (ancestor.tagName === 'DETAILS' && !ancestor.hasAttribute('open') && shownSummary(ancestor) !== child) {
      return true
    }
    child = ancestor
    ancestor = ancestor.parentElement
  }
  return false
}
