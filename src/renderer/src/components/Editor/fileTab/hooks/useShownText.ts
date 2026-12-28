// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Waiting until a preview shows what is on disk.
 *
 * A preview hears of a save from its file watch, a moment after the write.
 * Who needs the newest page – an export – waits here for that moment. The watch
 * can also be stopped or wait for a slot, so the preview is told to look itself.
 *
 * @module useShownText
 */
import { useCallback, useEffect, useRef } from 'react'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { readEditorText } from '../../../Panels/editorFreshness.logic'

/** How long a preview may take to show a text that is on disk. */
export const SHOWN_TEXT_TIMEOUT_MS = 10_000

/**
 * `shown` – the preview has the disk's text; `behind` – it did not take it in
 * time; `unreadable` – the file cannot be read; `closed` – the preview closed.
 */
export type ShownTextResult = 'shown' | 'behind' | 'unreadable' | 'closed'

/** What {@link useShownText} answers; both functions are stable. */
export interface ShownText {
  /** Waits until the preview has the text the file holds on disk. Never rejects; ends at once when the preview closes. */
  readonly waitUntilShown: (filePath: string) => Promise<ShownTextResult>
  /** Whether the preview is gone, so nobody waits for an answer. */
  readonly isClosed: () => boolean
}

/**
 * Follows the text a preview was given.
 *
 * @param content - The preview's text; `undefined` while it has none
 * @param checkDisk - Has the preview compare itself with the disk now
 * @returns See {@link ShownText}
 */
export function useShownText(content: string | undefined, checkDisk?: () => void): ShownText {
  const contentRef = useRef(content)
  const checkDiskRef = useLatestRef(checkDisk)
  const closedRef = useRef(false)
  const waitersRef = useRef(new Set<(changed: boolean) => void>())

  // A passive effect: the preview's own, which `flush()` relies on, ran before it
  useEffect(() => {
    contentRef.current = content
    for (const wake of [...waitersRef.current]) wake(true)
  }, [content])

  useEffect(() => {
    const waiters = waitersRef.current
    closedRef.current = false
    return () => {
      closedRef.current = true
      for (const wake of [...waiters]) wake(false)
    }
  }, [])

  const nextChange = useCallback(
    (timeoutMs: number) =>
      new Promise<boolean>((resolve) => {
        const wake = (changed: boolean): void => {
          clearTimeout(timer)
          waitersRef.current.delete(wake)
          resolve(changed)
        }
        const timer = setTimeout(() => wake(false), timeoutMs)
        waitersRef.current.add(wake)
      }),
    []
  )

  const waitUntilShown = useCallback(
    async (filePath: string): Promise<ShownTextResult> => {
      const deadline = Date.now() + SHOWN_TEXT_TIMEOUT_MS
      for (;;) {
        // Read again after each change: an agent may have written the file since
        const onDisk = await textOnDisk(filePath)
        if (closedRef.current) return 'closed'
        if (onDisk === null) return 'unreadable'
        if (contentRef.current === onDisk) return 'shown'
        checkDiskRef.current?.()
        const changed = await nextChange(Math.max(0, deadline - Date.now()))
        if (closedRef.current) return 'closed'
        if (!changed) return 'behind'
      }
    },
    [nextChange, checkDiskRef]
  )
  const isClosed = useCallback(() => closedRef.current, [])
  return { waitUntilShown, isClosed }
}

/** The file's text, or `null` when it cannot be read. */
async function textOnDisk(filePath: string): Promise<string | null> {
  try {
    return (await readEditorText(filePath)).content
  } catch {
    // Its watch tells the user why the file cannot be read; here only the answer counts
    return null
  }
}
