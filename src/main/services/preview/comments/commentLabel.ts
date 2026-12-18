// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The Select mode label's forms the window sends for one view (#530 QG F14,
 * M7, N1; `preview:commentCommand` `label`).
 *
 * The page draws one label, the mode tab, and fits its words itself. Only the
 * page knows what it outlines, so it words its own target; the window knows
 * where focus is, so for those places it sends the words: focus in another
 * panel ("click the preview to continue"), or a dialog, which shows no label
 * at all (an empty list).
 *
 * A dialog opened without a pick (a drawer row, a comment step) sits over the
 * view's still picture, which was captured with the tab in it. So an empty
 * list also waits for the page to paint without its tab and stores a fresh
 * still – only while the view is drawn – before the command is answered; the
 * renderer opens the dialog after that answer (bounded on its side). A pick's
 * own still needs none of this: the page paints a pick without its tab.
 */
import type { CommentAck } from '../../../../shared/ipc/preview-comment-schema'
import { captureFreshStill, waitForPaint, type FreshStillDeps } from './commentStillCapture'

/** The top frame: where the tab is drawn. */
const TOP_FRAME = { childIndex: -1, nested: false } as const

/** What the label needs from its view. */
export interface CommentLabelDeps {
  /** Send every frame its state again. */
  readonly broadcast: () => void
  /** Select mode is on. */
  readonly mode: () => boolean
  readonly still: FreshStillDeps
}

/** One view's label forms. */
export class CommentLabel {
  private forms: readonly string[] | null = null

  constructor(private readonly deps: CommentLabelDeps) {}

  /** The forms every state carries; `undefined`: the page's own words. */
  get shortenings(): readonly string[] | undefined {
    return this.forms ?? undefined
  }

  /**
   * Take the window's forms (`null`: the page's own words again) and send
   * them. An empty list in Select mode resolves once the view's still has been
   * captured without the tab, or the paint wait gave up.
   */
  async set(forms: readonly string[] | null): Promise<CommentAck> {
    this.forms = forms === null ? null : [...forms]
    this.deps.broadcast()
    if (forms === null || forms.length > 0 || !this.deps.mode()) return { ok: true }
    if ((await waitForPaint(this.deps.still.contents, TOP_FRAME)) !== null) await captureFreshStill(this.deps.still, { place: TOP_FRAME })
    return { ok: true }
  }

  /** Select mode ended: the next time it starts, the page words its own label. */
  reset(): void {
    this.forms = null
  }
}
