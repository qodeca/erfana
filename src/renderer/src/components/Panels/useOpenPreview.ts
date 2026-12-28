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
import { globalSettingsGateway } from '../../services/settingsGateway'
import { useProjectStore } from '../../stores/useProjectStore'
import { isHtmlFile } from '../../utils/fileUtils'
import { openFileInPanel } from '../../utils/openFileInPanel'
import { resolvePanelKind } from '../../utils/resolvePanelKind'

/**
 * Calls `onSaved` each time main has saved the HTML preview setting, in any window.
 *
 * Main's own event, not the value in `useGlobalSettingsStore`: the store shows a new
 * value before main has it, so an answer asked for then could still be the old one.
 */
function followHtmlPreviewSetting(onSaved: () => void): () => void {
  return globalSettingsGateway.onSettingsChanged(({ changedKey }) => {
    if (changedKey === 'htmlPreview' || changedKey === 'reset') onSaved()
  })
}

/**
 * @param filePath - The file of the tab; `undefined` before it loaded
 * @param isVisible - The tab is on screen. Asked again each time it is shown, as
 *   whether an HTML page may run can change meanwhile (`.gitignore`), and when the HTML
 *   preview setting changes while it is on screen (the Settings overlay)
 * @returns Opens the file's preview tab, or `undefined` for a file without one
 */
export function useOpenPreview(filePath: string | undefined, isVisible: boolean): (() => void) | undefined {
  const [answer, setAnswer] = useState<{ readonly filePath: string; readonly kind: FilePanelKind } | null>(null)

  useEffect(() => {
    if (filePath === undefined || !isVisible) return undefined
    let current = true
    // One after the other: `resolvePanelKind` shares an answer still on its way, which can be from before the save
    let asked = Promise.resolve()
    const ask = (): void => {
      asked = asked.then(async () => {
        if (!current) return
        const kind = await resolvePanelKind(filePath)
        if (current) setAnswer({ filePath, kind })
      })
    }
    ask()
    // Main has a say only in HTML; every other type is told by its name
    const unfollow = isHtmlFile(filePath) ? followHtmlPreviewSetting(ask) : undefined
    return () => {
      current = false
      unfollow?.()
    }
  }, [filePath, isVisible])

  // An answer for another file is not one for this file
  const kind = answer !== null && answer.filePath === filePath ? answer.kind : 'editor'
  const open = useCallback(() => {
    if (filePath !== undefined) openFileInPanel(useProjectStore.getState().dockviewApi ?? undefined, filePath, { kind })
  }, [filePath, kind])
  return kind === 'editor' ? undefined : open
}
