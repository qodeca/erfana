// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The pinned page function of Select mode's Down key (spec 025; owner
 * decision 2026-12-17, #530), kept beside `cdpPickFunctions.ts`, which is at
 * its size limit. It is pinned by exact source in `cdpPinned.ts`, like every
 * other function `Runtime.callFunctionOn` may carry.
 */
import { PICK_CHAIN_MAX, PICK_SIBLING_SKIPPED_TAGS } from './cdpPickFunctions'
import type { CdpPageFunction } from './cdpPinned'

/**
 * Down in Select mode: the first element child that is drawn – a box wider
 * and taller than 0 – by handle, or null when nothing inside is. Steps over
 * the tags of {@link PICK_SIBLING_SKIPPED_TAGS}, as Left and Right do
 * (`PICK_SIBLING`); never goes deeper than one level, and never into a frame's
 * document or a shadow root. Written with the DOM reads `PICK_SIBLING` already
 * passes V8's side-effect check with, plus `firstElementChild`. Reads only.
 */
export const PICK_FIRST_CHILD: CdpPageFunction = Object.freeze({
  name: 'pickFirstChild',
  source: `function () {
  const skipped = ${JSON.stringify(PICK_SIBLING_SKIPPED_TAGS)};
  let el = this.firstElementChild;
  for (let i = 0; el && i < ${PICK_CHAIN_MAX}; i += 1, el = el.nextElementSibling) {
    if (skipped.includes(el.localName)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}`,
  throwOnSideEffect: true
})
