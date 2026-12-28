// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Comment mode for a renderer-hosted preview: the shared `overlayCore/modeState`
 * rules over `usePreviewCommentStore`, where the mode is kept per panel.
 *
 * The mode belongs to the tab. It goes when comments go, when no new comment can be written
 * (menu matrix § 2), or – Select mode, #507 "When the mode ends" (plan D23) –
 * when the panel stops being the active one (another tab or panel took over).
 * A re-render of the preview does not end it.
 *
 * @module components/Comments/overlay/useHostCommentMode
 */
import { useCallback, useEffect, useRef } from 'react'
import { reduceCommentMode } from '../../../../../shared/comments/overlayCore/modeState'
import { usePanelCommentState, usePreviewCommentStore } from '../../../stores/usePreviewCommentStore'

/** Options for {@link useHostCommentMode}. */
export interface HostCommentModeOptions {
  readonly panelId: string
  /** Comments are on for the panel's preview, tab shown or not. */
  readonly enabled: boolean
  /** Why no new comment can be written, or `null`. */
  readonly blocked: string | null
  /** This panel is the active one; losing that ends the mode (D23). */
  readonly activePanel: boolean
}

/**
 * Keeps one panel's comment mode to its rules.
 *
 * @param options - {@link HostCommentModeOptions}
 * @returns `setMode`, which answers whether the mode changed.
 */
export function useHostCommentMode({
  panelId,
  enabled,
  blocked,
  activePanel
}: HostCommentModeOptions): (on: boolean) => boolean {
  const stored = usePanelCommentState(panelId).mode
  const store = usePreviewCommentStore
  const setMode = useCallback(
    (on: boolean) => {
      const step = reduceCommentMode({ on: store.getState().panels.get(panelId)?.mode ?? false }, { type: 'set', on })
      if (step.changed) store.getState().patch(panelId, { mode: step.on })
      return step.changed
    },
    [panelId, store]
  )
  useEffect(() => {
    if (stored && (!enabled || blocked !== null)) store.getState().patch(panelId, { mode: false })
  }, [stored, enabled, blocked, panelId, store])
  // D23: only a change from active to inactive ends it – a panel that was never active keeps what it had.
  const wasActive = useRef(activePanel)
  useEffect(() => {
    const left = wasActive.current && !activePanel
    wasActive.current = activePanel
    if (left && (store.getState().panels.get(panelId)?.mode ?? false)) store.getState().patch(panelId, { mode: false })
  }, [activePanel, panelId, store])
  return setMode
}
