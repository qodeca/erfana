// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The load state of one preview view, as the renderer was last told it.
 *
 * A page that hangs is shown as `failed`, but the hang says nothing about the
 * page itself: when it answers again, what was true before counts – still
 * loading, ready with its unwatched files, or failed. So the hang is reported
 * beside the state and never becomes it. What is reported meanwhile does: the
 * page of a file deleted during the hang stays failed.
 *
 * @module services/preview/previewLoadState
 */
import type { PreviewEmitters } from '../../../shared/ipc/preview-types'

type LoadState = Parameters<PreviewEmitters['loadStateChanged']>[1]

export interface PreviewLoadState {
  /** The page's own state changed: tell the renderer. */
  report(state: LoadState, droppedCount: number): void
  /** The page stopped answering: it is shown as failed. */
  hung(): void
  /** The page answers again: it is shown as it would be had it never hung. */
  hangEnded(): void
  /** The process of the page ended, hung or not: what is reported next is about a new one. */
  processGone(): void
}

export function createPreviewLoadState(
  panelId: string,
  emit: Pick<PreviewEmitters, 'loadStateChanged'>
): PreviewLoadState {
  let state: LoadState = 'loading'
  let dropped = 0
  let isHung = false
  return {
    report: (next, droppedCount) => {
      state = next
      dropped = droppedCount
      // Its files can be ready while the page still hangs: Reload must stay on the screen
      if (isHung && next !== 'failed') return
      emit.loadStateChanged(panelId, state, dropped)
    },
    hung: () => {
      isHung = true
      emit.loadStateChanged(panelId, 'failed', 0)
    },
    processGone: () => {
      isHung = false
    },
    hangEnded: () => {
      isHung = false
      // A failed page is shown as failed already.
      if (state !== 'failed') emit.loadStateChanged(panelId, state, dropped)
    }
  }
}
