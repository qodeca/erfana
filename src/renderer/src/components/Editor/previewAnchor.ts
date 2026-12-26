// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Heading jumps inside one Markdown preview (`#section` links).
 *
 * Every open tab stays mounted, so the same heading id can be in the window
 * many times: a heading is looked up in its own preview, never in `document`.
 */

/** How long a jump waits for a heading that is not drawn yet. */
export const ANCHOR_WAIT_MS = 2000

/** The heading id a `#…` link names. Ids are decoded text: `#%C3%A9t%C3%A9` is `été`. */
export function anchorIdOf(href: string): string {
  const written = href.slice(1)
  try {
    return decodeURIComponent(written)
  } catch {
    // malformed escape: use the text as written
    return written
  }
}

/** Scroll the preview to the heading. False when this preview has no such heading. */
export function jumpToAnchor(preview: HTMLElement | null, anchorId: string): boolean {
  if (!preview || anchorId === '') return false
  const target = preview.querySelector(`#${CSS.escape(anchorId)}`)
  if (!target) return false
  target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return true
}

/**
 * Jump now, or as soon as the preview draws the heading.
 *
 * @param onSettled - called once: true after the jump, false when the heading did
 *   not come within {@link ANCHOR_WAIT_MS}. Not called after the wait is stopped.
 * @returns stops the wait
 */
export function jumpWhenReady(
  preview: HTMLElement,
  anchorId: string,
  onSettled: (found: boolean) => void
): () => void {
  if (jumpToAnchor(preview, anchorId)) {
    onSettled(true)
    return () => {}
  }

  const stop = (): void => {
    observer.disconnect()
    clearTimeout(timer)
  }
  const observer = new MutationObserver(() => {
    if (!jumpToAnchor(preview, anchorId)) return
    stop()
    onSettled(true)
  })
  const timer = setTimeout(() => {
    stop()
    onSettled(false)
  }, ANCHOR_WAIT_MS)
  observer.observe(preview, { childList: true, subtree: true })
  return stop
}
