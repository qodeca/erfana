// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Select mode's selected mark drawn **inside the page** (owner UAT
 * 2026-12-16): the selected element's line and the "…" bubble, or the bubble
 * after selected words.
 *
 * Why in the page: drawn on the outline's own surface (`pickBand.ts`) the mark
 * can only be moved after main has read where the element went, so it always
 * trails the compositor's scroll and jumps. A node in the page's document is
 * scrolled by the compositor with the content. The hover outline stays on the
 * band – it is hidden while the page scrolls.
 *
 * This deviates from "the page sees no mutation" (ADR 0007 decision 6) for
 * the selected mark only, and only while something is selected:
 *
 * - The page can see one more child of its document element, and that node's
 *   inline position and size – so it can tell that something is selected and
 *   where. It cannot read the parts (a closed shadow root) or the script's
 *   state (Erfana's isolated world).
 * - The page can hide, move or remove that node. Main therefore takes
 *   **geometry only** from the script – the target's box and where the bubble
 *   was put, each a checked finite number – and decides everything else
 *   itself: what is selected, what a press on the bubble opens, what is
 *   captured. A page that moved the node could make the bubble show somewhere
 *   main does not take a press for it; the press then selects, as anywhere
 *   else on the page.
 * - The node must not be in a capture's picture: {@link PickPageMark.conceal}
 *   takes it out before the screenshot (`pickCaptureTake.ts`).
 *
 * The scripts are built from numbers and `#rrggbb` colours main checked; the
 * element is named by {@link PICK_PATH}'s child indexes, never by page text.
 * Where the mark cannot be drawn in the page – an element in a frame or a
 * closed shadow root, a script that fails or does not answer – the caller
 * draws it on the band as before.
 */
/* deviates: docs/design-system/system/foundations/focus.html – the selected line and "…" bubble are drawn inside the page so they stay on the element while it scrolls; interim until Surface Embed with the Chromium outline patch (#530 D5, owner 2026-12-17) */
import { PICK_ANCHOR_SIBLINGS_MAX, PICK_CHAIN_MAX, PICK_PATH } from '../cdp/cdpPickFunctions'
import { isRecord } from '../cdp/cdpTypes'
import { withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import type { PickNode, PickReader } from './pickCdp'
import type { PickFrames } from './pickFrames'
import type { Box } from './pickGeometry'
import { PAGE_MARK_GLOBAL, PAGE_MARK_RUNTIME } from './pickPageMarkScript'
import { SELECTION_CLEAR_WORLD_ID } from './pickSelection'

/** Longest a mark script waits for its answer: a paused or busy page never answers. */
export const PAGE_MARK_TIMEOUT_MS = 1000

/** Longest the capture waits for the mark to leave the page before its picture. */
export const PAGE_MARK_CONCEAL_TIMEOUT_MS = 250

/** The smallest and largest view DIP per CSS px a mark is drawn at. */
const SCALE_MIN = 0.05
const SCALE_MAX = 20

/** How the mark looks: its colours (`#rrggbb`) and the scale its DIP lengths are drawn at. */
export interface PageMarkLook {
  /** View DIP per page CSS px: the line stays 2 DIP and the bubble its DIP size at any zoom. */
  readonly scale: number
  /** The element's line. */
  readonly line: string
  /** The bubble's body, and its body under the pointer. */
  readonly body: string
  readonly hover: string
  /** The bubble's dots. */
  readonly ink: string
}

/** What is marked: the element at `path` ({@link pagePath}), or the page's selected words. */
export type PageMarkTarget = { readonly path: readonly number[] } | { readonly words: true }

/** Where the mark is, layout viewport CSS px: the target's box (null while it has none) and the bubble (null while none shows). */
export interface PageMarkRead {
  readonly box: Box | null
  readonly bubble: Box | null
}

const COLOUR = /^#[0-9a-f]{6}$/i

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const scaleOf = (scale: number): number => (finite(scale) && scale > 0 ? Math.min(Math.max(scale, SCALE_MIN), SCALE_MAX) : 1)

/** `PICK_PATH`'s answer, checked: integers within the read's own bounds, or null. */
export function parsePath(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length > PICK_CHAIN_MAX) return null
  const path: number[] = []
  for (const step of value) {
    if (!Number.isInteger(step) || Math.abs(step) > PICK_ANCHOR_SIBLINGS_MAX + 1) return null
    path.push(step)
  }
  return path
}

/**
 * Where `node` sits in the top document ({@link PICK_PATH}), or null when the mark cannot be drawn in the page for
 * it: it is in a frame (the script runs in the top document only), in a closed shadow root, or gone. Never rejects.
 */
export async function pagePath(reader: PickReader, frames: Pick<PickFrames, 'frameChain'>, node: PickNode): Promise<number[] | null> {
  try {
    const [chain, path] = await Promise.all([frames.frameChain(node.frameId), reader.valueOn(node, PICK_PATH)])
    return chain.length === 1 && chain[0].parentId === null ? parsePath(path) : null
  } catch {
    return null
  }
}

function boxOf(value: unknown, length: number): number[] | null {
  return Array.isArray(value) && value.length === length && value.every(finite) ? (value as number[]) : null
}

/** A mark script's answer, checked: null for no mark or a shape main does not expect. */
export function parseMarkRead(value: unknown): PageMarkRead | null {
  if (!isRecord(value)) return null
  const b = boxOf(value.b, 4)
  const u = boxOf(value.u, 3)
  if ((value.b !== null && b === null) || (value.u !== null && u === null)) return null
  if ((b !== null && (b[2] < 0 || b[3] < 0)) || (u !== null && u[2] <= 0)) return null
  return {
    box: b === null ? null : { x: b[0], y: b[1], width: b[2], height: b[3] },
    bubble: u === null ? null : { x: u[0], y: u[1], width: u[2], height: u[2] }
  }
}

/** A call on the runtime when it is there, else null. */
const call = (method: string, argument: string): string => `(() => { const mark = globalThis.${PAGE_MARK_GLOBAL}; return mark ? mark.${method}(${argument}) : null })()`

/** The script that shows the mark for `target`, or null when `look` holds anything but numbers and `#rrggbb` colours. */
export function showScript(target: PageMarkTarget, look: PageMarkLook): string | null {
  if (![look.line, look.body, look.hover, look.ink].every((colour) => COLOUR.test(colour))) return null
  const path = 'path' in target ? parsePath([...target.path]) : []
  if (path === null) return null
  const spec = { path, words: 'words' in target, k: scaleOf(look.scale), line: look.line, body: look.body, hover: look.hover, ink: look.ink }
  return `${PAGE_MARK_RUNTIME};${call('show', JSON.stringify(spec))}`
}

export interface PageMarkContents {
  executeJavaScriptInIsolatedWorld(worldId: number, scripts: Array<{ code: string }>): Promise<unknown>
}

/** How long {@link PickPageMark.painted} waits for the page's frames. */
export const PAGE_MARK_PAINT_TIMEOUT_MS = 250

/** Answers at the second animation frame from now: the first one's picture has been handed over by then. */
export const PAINTED_SCRIPT = 'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'

/** The selected mark of one tab's page. Every call is bounded and never rejects. */
export class PickPageMark {
  /** A mark may be on the page: shown, and not yet removed. */
  private used = false
  /** Bumped by every {@link show}: a probe sent before the latest mark cannot tell that the page drew it. */
  private shown = 0
  /** The one {@link painted} probe in flight, and the {@link shown} it was sent at. */
  private probe: { readonly answer: Promise<unknown>; readonly shown: number } | null = null

  /**
   * @param track - Counts a script in flight (the page-call gate): a freeze waits for it, since a page paused under
   *   a script never answers it (ADR 0008 decision 3).
   */
  constructor(
    private readonly contents: PageMarkContents,
    private readonly track: (call: Promise<unknown>) => Promise<unknown> = (call) => call
  ) {}

  /** Show the mark for `target` in place of any other; where it is once the page drew it, or null when it could not be shown. */
  async show(target: PageMarkTarget, look: PageMarkLook): Promise<PageMarkRead | null> {
    const code = showScript(target, look)
    if (code === null) return null
    this.used = true
    this.shown++
    return parseMarkRead(await this.run(code, PAGE_MARK_TIMEOUT_MS))
  }

  /** Where the mark is now, drawn at `scale`; null when the page has none (a new document, or it removed itself). */
  async read(scale: number): Promise<PageMarkRead | null> {
    return parseMarkRead(await this.run(call('read', String(scaleOf(scale))), PAGE_MARK_TIMEOUT_MS))
  }

  /** The pointer is over the bubble, or left it. */
  hover(on: boolean): void {
    void this.run(call('hover', on ? 'true' : 'false'), PAGE_MARK_TIMEOUT_MS)
  }

  /**
   * Take the mark out of the page's picture (`true`, before a capture), or draw it again (`false`; answers once
   * the page drew it). Where it is, or null when the page has none.
   */
  async conceal(on: boolean): Promise<PageMarkRead | null> {
    return parseMarkRead(await this.run(call('conceal', on ? 'true' : 'false'), on ? PAGE_MARK_CONCEAL_TIMEOUT_MS : PAGE_MARK_TIMEOUT_MS))
  }

  /**
   * Whether the page has put a frame with the mark on the screen – two animation frames on. False when it did not
   * answer within {@link PAGE_MARK_PAINT_TIMEOUT_MS}: the page draws no frame now (its view is out of the window
   * under a still picture, or it is busy). A page paused before that would never paint the mark it was just given,
   * so the freeze of a selection waits for a `true` (owner decision D9, `pickSelectHold.ts`). With no mark in the
   * page (the band draws it) there is nothing to wait for: `true`.
   *
   * The probe is not counted by the page-call gate: it only reads, and on a page that draws no frame it stays in
   * flight until the page draws again – counted, it would keep every later freeze waiting for it, and a capture's
   * freeze would be skipped (`pickFreezeGate.ts`). At most one probe is in flight; a caller while one is waits for
   * that one. A probe sent before the latest {@link show} answers `false`: its frames may predate that mark.
   *
   * @param drawn - Something else was just drawn in the page's own paint – the engine's `selected` outline
   *   (`pickEngineOutline.ts`) – so wait for the page's frames even with no mark in it.
   */
  async painted(drawn = false): Promise<boolean> {
    if (!this.used && !drawn) return true
    const probe = this.probe ?? this.sendProbe()
    const answer = await this.bounded(probe.answer, PAGE_MARK_PAINT_TIMEOUT_MS)
    return answer === true && probe.shown === this.shown
  }

  /** Take the mark off the page, when one may be there. A page paused under a menu runs it once it resumes. */
  remove(): void {
    if (!this.used) return
    this.used = false
    void this.run(call('remove', ''), PAGE_MARK_TIMEOUT_MS)
  }

  private sendProbe(): { readonly answer: Promise<unknown>; readonly shown: number } {
    const probe = { answer: this.contents.executeJavaScriptInIsolatedWorld(SELECTION_CLEAR_WORLD_ID, [{ code: PAINTED_SCRIPT }]), shown: this.shown }
    this.probe = probe
    const settled = (): void => {
      if (this.probe === probe) this.probe = null
    }
    probe.answer.then(settled, settled)
    return probe
  }

  private run(code: string, ms: number): Promise<unknown> {
    return this.bounded(this.track(this.contents.executeJavaScriptInIsolatedWorld(SELECTION_CLEAR_WORLD_ID, [{ code }])), ms)
  }

  /** `call`'s answer, or null when it failed or did not answer within `ms`. */
  private async bounded(call: Promise<unknown>, ms: number): Promise<unknown> {
    try {
      return await withTimeout(call, ms, 'Selected mark')
    } catch (error) {
      logger.debug('Browser pick: the selected mark script did not answer', { error: error instanceof Error ? error.message : String(error) })
      return null
    }
  }
}
