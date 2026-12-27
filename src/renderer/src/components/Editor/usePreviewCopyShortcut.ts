// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import { useEffect, type RefObject } from 'react'
import { textClipboard } from '../../services/textClipboard'

/** Cmd/Ctrl+C copies the selected text of the preview in `previewRef`; a selection elsewhere is left alone. */
export function usePreviewCopyShortcut(previewRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      // Check for Cmd/Ctrl+C
      if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
        // Only handle if selection exists and is within the preview
        const sel = window.getSelection()
        if (sel && sel.toString().trim().length > 0 && previewRef.current) {
          // Check if selection is within the preview element
          const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null
          if (range && previewRef.current.contains(range.commonAncestorContainer)) {
            e.preventDefault()
            // Transport errors handled centrally by the service (issue #203).
            await textClipboard.writeText(sel.toString())
          }
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [previewRef])
}
