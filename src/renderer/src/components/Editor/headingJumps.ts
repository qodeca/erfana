// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Jumps to a heading of another file (`[x](other.md#part)`).
 *
 * The file with the link and the file with the heading are two panels, and the
 * second one may not exist yet. The link asks here by file; the preview of that
 * file answers, now or when it opens.
 */
import { useEffect, type RefObject } from 'react'
import { logger } from '../../utils/logger'
import { stablePathDigest } from '../../utils/fileUtils'
import { jumpWhenReady } from './previewAnchor'

/** A request nobody took by then (the file opened without a preview) is dropped. */
export const HEADING_JUMP_TTL_MS = 5000

type Jump = (anchorId: string) => void

const previews = new Map<string, Jump>()
let waiting: { filePath: string; anchorId: string; askedAt: number } | null = null

/** Show a heading in the preview of `filePath`, once that preview is on screen. */
export function requestHeadingJump(filePath: string, anchorId: string): void {
  waiting = null
  const jump = previews.get(filePath)
  if (jump) jump(anchorId)
  else waiting = { filePath, anchorId, askedAt: Date.now() }
}

/** Answer the requests for one file. Returns the function that stops it. */
export function answerHeadingJumps(filePath: string, jump: Jump): () => void {
  previews.set(filePath, jump)
  if (waiting?.filePath === filePath) {
    const { anchorId, askedAt } = waiting
    waiting = null
    if (Date.now() - askedAt <= HEADING_JUMP_TTL_MS) jump(anchorId)
  }
  return () => {
    if (previews.get(filePath) === jump) previews.delete(filePath)
  }
}

/**
 * Lets links in other files reach the headings of this preview.
 *
 * @param onJumped - The heading was found and the preview is on its way there. Must be stable between renders.
 */
export function useHeadingJumps(
  filePath: string | undefined,
  previewRef: RefObject<HTMLElement>,
  onJumped?: () => void
): void {
  useEffect(() => {
    if (!filePath) return
    let cancel = (): void => {}
    let unfinished: string | null = null
    const stop = answerHeadingJumps(filePath, (anchorId) => {
      cancel()
      if (!previewRef.current) return
      unfinished = anchorId
      cancel = jumpWhenReady(previewRef.current, anchorId, (found) => {
        unfinished = null
        if (found) onJumped?.()
        else logger.warn('Anchor not found after timeout', { anchorDigest: stablePathDigest(anchorId) })
      })
    })
    return () => {
      stop()
      cancel()
      // A preview that is mounted again (React StrictMode) goes on with the jump
      if (unfinished !== null) requestHeadingJump(filePath, unfinished)
    }
  }, [filePath, previewRef, onJumped])
}
