// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The page's text selection in Select mode (#530 "Click and selection"; plan
 * slice 9 step 5, T23). In Select mode a drag selects text and opens nothing;
 * a click inside the selection opens the Select menu for the selection; a
 * click outside clears it and outlines the element.
 *
 * - **Read** after a drag ends, and again after a wheel scroll moved the
 *   lines: `PICK_SELECTION`'s fixed source run on the top document in
 *   Erfana's isolated world ({@link SELECTION_READ_SCRIPT}) – its text (at
 *   most 4,000 characters) and its line boxes (at most 64), bounded by
 *   {@link SELECTION_READ_TIMEOUT_MS} (a paused page never answers). Not a
 *   pinned CDP read: Chromium's side-effect check rejects the Selection API,
 *   so under `throwOnSideEffect` every read failed (Linux e2e, #530). A newer
 *   read wins; a failed read forgets the selection.
 * - **Where a click lands** ({@link PickSelection.at}) is answered from the
 *   last read: `on` the lines, `off` them, or `none` when nothing is
 *   selected. While a read runs ({@link PickSelection.pending}) the mouse
 *   router waits for it first, so a quick click after a drag is not decided
 *   against the read before it.
 * - **Armed**: a click on the lines arms the selection for the confirm the
 *   router dispatches next; the capture takes its text ({@link takeArmed}).
 * - **Clear** runs a fixed script in the same isolated world (as the paint
 *   wait does, `pickPainted.ts`).
 * - **The click after a drag** never reaches the page ({@link guardClicks}): a
 *   drag's press is replayed to the page and its release goes through, so
 *   Chromium would fire a click on the element both landed on – a wobbly
 *   click on a page's button would press it instead of opening the menu.
 *
 * The selection is the top document's only: a frame's own selection is not read.
 */
import { isRecord } from '../cdp/cdpTypes'
import { PICK_SELECTION, PICK_SELECTION_RECTS_MAX, PICK_SELECTION_TEXT_MAX } from '../cdp/cdpPickFunctions'
import { pointerOnLines } from '../../../../shared/comments/overlayCore/selectionRules'
import { withTimeout } from '../../../utils/withTimeout'
import { logger } from '../../LoggingService'
import type { Box, Point } from './pickGeometry'

/** The isolated world of the selection read and clear (the tab's other fixed scripts use 994–996). */
export const SELECTION_CLEAR_WORLD_ID = 993

/**
 * The selection read: `PICK_SELECTION`'s reviewed source, called on the document (the selection is shared by every
 * world) once the page has drawn its next frame. Main reads as the drag's release goes by, but the page dispatches
 * the drag's last moves aligned to its next frame: read at once, it saw the selection before those moves – often
 * nothing – and the click on the words just selected opened the element's menu (#530, Linux e2e under load).
 * Frame-aligned input is dispatched before frame callbacks, so the read waits for one; the isolated world's own
 * `requestAnimationFrame` cannot be replaced by the page.
 */
export const SELECTION_READ_SCRIPT = `new Promise((resolve) => requestAnimationFrame(() => resolve((${PICK_SELECTION.source}).call(document))))`

/** Longest a selection read waits: a page paused under the menu, or a busy one, never answers. */
export const SELECTION_READ_TIMEOUT_MS = 1000

/** Clears the document's selection; the isolated world's `getSelection` is the document's. */
export const SELECTION_CLEAR_SCRIPT = 'void (getSelection() && getSelection().removeAllRanges())'

/**
 * Cancels every trusted `click` on the document while Select mode is on, in the capture phase on `window`: its
 * default action (a link, a checkbox, a submit) is always cancelled, and the page's listeners on the document and
 * its elements never run – a capture listener the page put on `window` before the guard still runs first. Main holds
 * every press in Select mode, so the only trusted click left is the one ending a drag; a click the page's script
 * sends (`element.click()`) is not trusted and goes through. Idempotent.
 */
export const CLICK_GUARD_SCRIPT = `void (() => {
  if (globalThis.__erfanaClickGuardOff) return
  const block = (event) => {
    if (!event.isTrusted) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  addEventListener('click', block, true)
  globalThis.__erfanaClickGuardOff = () => removeEventListener('click', block, true)
})()`

/** Lifts {@link CLICK_GUARD_SCRIPT}'s guard. */
export const CLICK_UNGUARD_SCRIPT = `void (() => {
  const off = globalThis.__erfanaClickGuardOff
  delete globalThis.__erfanaClickGuardOff
  if (off) off()
})()`

/** Where a click lands against the selection. */
export type SelectionHit = 'none' | 'on' | 'off'

export interface PickSelectionDeps {
  readonly contents: { executeJavaScriptInIsolatedWorld(worldId: number, scripts: Array<{ code: string }>): Promise<unknown> }
  /** A layout-viewport box (CSS px) in page view DIP, as the pointer reports it (`pageGeometry.layoutBoxToView`). */
  readonly toView: (box: Box) => Box
  /** Whether Select mode is on in the pick; absent reads as on. The click guard goes on only while it is. */
  readonly active?: () => boolean
  /** What is selected changed – a read landed, or it was cleared or forgotten: the "…" bubble follows (`pickSelected.ts`). */
  readonly changed?: () => void
}

/** What one read found: the text and the line boxes (layout viewport, CSS px). */
interface SelectionRead {
  readonly text: string
  readonly lines: readonly Box[]
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** `PICK_SELECTION`'s answer, checked: null for nothing selected or a shape main does not expect. */
export function parseSelection(value: unknown): SelectionRead | null {
  if (!isRecord(value) || typeof value.text !== 'string' || !Array.isArray(value.rects)) return null
  const text = value.text.slice(0, PICK_SELECTION_TEXT_MAX)
  const lines: Box[] = []
  for (const raw of value.rects.slice(0, PICK_SELECTION_RECTS_MAX)) {
    if (!isRecord(raw) || !finite(raw.x) || !finite(raw.y) || !finite(raw.w) || !finite(raw.h)) continue
    if (raw.w > 0 && raw.h > 0) lines.push({ x: raw.x, y: raw.y, width: raw.w, height: raw.h })
  }
  return text.trim() === '' || lines.length === 0 ? null : { text, lines }
}

export class PickSelection {
  private current: SelectionRead | null = null
  private armed: string | null = null
  /** Bumped by every read and every forget: only the newest read may land. */
  private turn = 0
  /** The newest read while it runs. */
  private reading: Promise<void> | null = null
  private forgotten = 0
  /** A click guard was sent to the page and not yet lifted. */
  private guarded = false

  constructor(private readonly deps: PickSelectionDeps) {}

  /** The selected text, or null. */
  get text(): string | null {
    return this.current?.text ?? null
  }

  /**
   * The line the "…" bubble goes after (layout viewport, CSS px): the selection's last line that shows in a page view
   * of `view` (DIP), so words that run past the view keep a bubble the pointer can reach (#530); the very last line
   * when none shows or the view's size is not known. Null with nothing selected.
   */
  lastLine(view: { readonly width: number; readonly height: number } | null = null): Box | null {
    const lines = this.current?.lines ?? []
    const last = lines.at(-1) ?? null
    if (view === null || last === null) return last
    const shows = (line: Box): boolean => {
      const at = this.deps.toView(line)
      return at.x < view.width && at.y < view.height && at.x + at.width > 0 && at.y + at.height > 0
    }
    return [...lines].reverse().find(shows) ?? last
  }

  /** Read the selection now (a drag ended, a wheel moved the lines). Never rejects. */
  read(): Promise<void> {
    const run = this.readOnce(++this.turn).finally(() => {
      if (this.reading === run) this.reading = null
    })
    this.reading = run
    return run
  }

  /** The read still running, or null: a click waits for it before it is decided (`browserMouseRouter`). */
  pending(): Promise<void> | null {
    return this.reading
  }

  /** Bumped by {@link forget} (Select mode off, a navigation), not by {@link clear}: a click waiting on a read from before it is dropped. */
  get epoch(): number {
    return this.forgotten
  }

  private async readOnce(turn: number): Promise<void> {
    let found: SelectionRead | null = null
    try {
      const read = this.deps.contents.executeJavaScriptInIsolatedWorld(SELECTION_CLEAR_WORLD_ID, [{ code: SELECTION_READ_SCRIPT }])
      found = parseSelection(await withTimeout(read, SELECTION_READ_TIMEOUT_MS, 'Selection read'))
    } catch (error) {
      logger.debug('Browser pick: the selection could not be read', { error: error instanceof Error ? error.message : String(error) })
    }
    if (turn !== this.turn) return
    this.current = found
    this.deps.changed?.()
  }

  /** Where a click at `point` (page view DIP) lands against the last read selection. */
  at(point: Point): SelectionHit {
    const current = this.current
    if (current === null) return 'none'
    const lines = current.lines.map(line => {
      const view = this.deps.toView(line)
      return { left: view.x, top: view.y, right: view.x + view.width, bottom: view.y + view.height }
    })
    return pointerOnLines(lines, point) ? 'on' : 'off'
  }

  /** A click landed on the lines: the confirm dispatched next is for the selection. */
  arm(): void {
    this.armed = this.current?.text ?? null
  }

  /** The armed selection's text for the confirm that runs now, once; null when none is armed. */
  takeArmed(): string | null {
    const text = this.armed
    this.armed = null
    return text
  }

  /** Clear the page's selection (a click outside it). Never rejects. */
  clear(): void {
    this.drop()
    this.run(SELECTION_CLEAR_SCRIPT, 'Browser pick: the selection could not be cleared')
  }

  /** Run a fixed script in the selection's isolated world; a failure is logged at debug with `failed`. */
  private run(code: string, failed: string): void {
    this.deps.contents.executeJavaScriptInIsolatedWorld(SELECTION_CLEAR_WORLD_ID, [{ code }]).catch((error: unknown) => {
      logger.debug(failed, { error: error instanceof Error ? error.message : String(error) })
    })
  }

  /**
   * Cancel the click that ends a drag, until {@link forget} (Select mode on; again as a drag starts, for a document
   * that came since). Never rejects.
   */
  guardClicks(): void {
    // Never with Select mode off: the guard would cancel every click on the page until the next navigation.
    if (this.deps.active?.() === false) return
    this.guarded = true
    this.run(CLICK_GUARD_SCRIPT, 'Browser pick: the page could not be guarded against the click after a drag')
  }

  /** Forget the selection (Select mode off, a navigation); the page is touched only to lift the click guard. */
  forget(): void {
    this.forgotten++
    this.drop()
    if (!this.guarded) return
    this.guarded = false
    this.run(CLICK_UNGUARD_SCRIPT, 'Browser pick: the click guard could not be lifted')
  }

  private drop(): void {
    this.turn++
    this.reading = null
    this.current = null
    this.armed = null
    this.deps.changed?.()
  }
}
