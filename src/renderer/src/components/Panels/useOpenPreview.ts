// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * "Open preview" of the source code tab: the way back that "Open as source"
 * leaves. Which files have a preview is not decided here: `resolvePanelKind`
 * answers, as it does for a click in the project tree.
 *
 * @module components/Panels/useOpenPreview
 */
import { useCallback, useEffect, useState } from 'react'
import type { FilePanelKind } from '../../../../shared/ipc/preview-types'
import { useProjectStore } from '../../stores/useProjectStore'
import { openFileInPanel } from '../../utils/openFileInPanel'
import { resolvePanelKind } from '../../utils/resolvePanelKind'

/**
 * @param filePath - The file of the tab; `undefined` before it loaded
 * @param isVisible - The tab is on screen. Asked again each time it is shown: whether
 *   an HTML page may run can change meanwhile (a setting, `.gitignore`)
 * @returns Opens the file's preview tab, or `undefined` for a file without one
 */
export function useOpenPreview(filePath: string | undefined, isVisible: boolean): (() => void) | undefined {
  const [answer, setAnswer] = useState<{ readonly filePath: string; readonly kind: FilePanelKind } | null>(null)

  useEffect(() => {
    if (filePath === undefined || !isVisible) return undefined
    let current = true
    void resolvePanelKind(filePath).then((kind) => {
      if (current) setAnswer({ filePath, kind })
    })
    return () => {
      current = false
    }
  }, [filePath, isVisible])

  // An answer for another file is not one for this file
  const kind = answer !== null && answer.filePath === filePath ? answer.kind : 'editor'
  const open = useCallback(() => {
    if (filePath !== undefined) openFileInPanel(useProjectStore.getState().dockviewApi ?? undefined, filePath, { kind })
  }, [filePath, kind])
  return kind === 'editor' ? undefined : open
}
