// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The picked element's anchor facts, read from the page (#530 slice 13, plan
 * T18, QG A7): the frozen `PICK_ANCHOR_FACTS` read, run in Erfana's isolated
 * world before any freeze, and its answer checked here before main uses it.
 *
 * The answer is page-reachable data (the attributes are the page's), so every
 * field is checked: a tag the HTML parser could have made, a whole place of 1
 * or more, strings no longer than the read cuts them, at most
 * {@link PICK_CHAIN_MAX} steps. Anything else – a shadow root, a chain the
 * read gave up on, an element no longer in its document, a malformed value, a
 * read that failed – is `null`: the element cannot be tied to the file, and
 * Add comment greys out. The facts become the shared anchor algorithm's
 * steps (`overlayCore/htmlAnchor.ts`), the same the HTML Preview's preload
 * builds from an element.
 */
import { classTokensOf, type AnchorStep } from '../../../../shared/comments/overlayCore/htmlAnchor'
import { isRecord } from '../cdp/cdpTypes'
import { PICK_ANCHOR_FACTS, PICK_CHAIN_MAX, PICK_STRING_MAX } from '../cdp/cdpPickFunctions'
import type { PickNode, PickReader } from './pickCdp'

/** A tag name the HTML parser can make: a letter, then no white space, `/` or `>` (and at most what the read keeps). */
const TAG = /^[A-Za-z][^\t\n\f\r />]*$/

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= PICK_STRING_MAX
}

/** One step of the read, checked; null for anything malformed. */
function stepOf(raw: unknown): AnchorStep | null {
  if (!isRecord(raw)) return null
  const { tag, nth, id, cls } = raw
  if (!isText(tag) || !TAG.test(tag) || !isText(id) || !isText(cls)) return null
  if (typeof nth !== 'number' || !Number.isSafeInteger(nth) || nth < 1) return null
  return { tag, nth, id, classes: classTokensOf(cls) }
}

/**
 * The steps of a `PICK_ANCHOR_FACTS` answer, document element first, or null
 * when the element cannot be tied to a file (see the module header).
 *
 * @param raw - The read's value, as the page returned it.
 */
export function anchorStepsFromRead(raw: unknown): AnchorStep[] | null {
  if (!isRecord(raw) || raw.shadow !== false || raw.complete !== true || raw.connected !== true) return null
  const { steps } = raw
  if (!Array.isArray(steps) || steps.length === 0 || steps.length > PICK_CHAIN_MAX) return null
  const checked: AnchorStep[] = []
  for (const step of steps) {
    const value = stepOf(step)
    if (value === null) return null
    checked.push(value)
  }
  return checked
}

/**
 * Read `node`'s anchor facts in the isolated world; null on any failure. Never
 * call it while the page is frozen: a page function on a paused page hangs
 * (ADR 0008 probe).
 */
export async function readAnchorSteps(reader: Pick<PickReader, 'valueOn'>, node: PickNode): Promise<AnchorStep[] | null> {
  try {
    return anchorStepsFromRead(await reader.valueOn(node, PICK_ANCHOR_FACTS))
  } catch {
    return null
  }
}
