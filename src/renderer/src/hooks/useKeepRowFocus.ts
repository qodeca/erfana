// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { useCallback, useEffect, useRef, type FocusEvent } from 'react'

export interface KeepRowFocus {
  /** For the list's `onFocus` */
  onFocus: (event: FocusEvent<HTMLElement>) => void
  /** For the list's `onBlur` */
  onBlur: (event: FocusEvent<HTMLElement>) => void
}

/**
 * Keep the keyboard focus in a list that gets shorter: when the row that has it
 * is taken away, `focusLastRow` is called. Rows are `<li data-path>`.
 *
 * @param paths - The `data-path` of each row that shows, in order
 * @param focusLastRow - Focuses the last row that is left
 */
export function useKeepRowFocus(paths: readonly string[], focusLastRow: () => void): KeepRowFocus {
  const focusedPath = useRef<string | null>(null)
  const focusLast = useRef(focusLastRow)
  useEffect(() => {
    focusLast.current = focusLastRow
  })

  useEffect(() => {
    if (focusedPath.current === null || document.activeElement !== document.body) return
    if (paths.length > 0 && !paths.includes(focusedPath.current)) focusLast.current()
  }, [paths])

  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    focusedPath.current = event.target.closest<HTMLElement>('li[data-path]')?.dataset.path ?? null
  }, [])
  const onBlur = useCallback((event: FocusEvent<HTMLElement>) => {
    // A row that is taken away blurs too, but then it is no longer in the document
    if (event.target.isConnected) focusedPath.current = null
  }, [])
  return { onFocus, onBlur }
}
