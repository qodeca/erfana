// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The HTML Preview's Select-mode key and the mode's end (#507 "Keys" and
 * "When the mode ends"; plan S8c, D16, D23, QG-4b M24).
 *
 * Cmd+E on macOS, Ctrl+E elsewhere (`shared/selectModeKey`), from either side
 * of the native view:
 * - focus in the page: main forwards it as `select-mode`
 *   (`previewInputForward.ts`), heard here for THIS panel only;
 * - focus in the panel's chrome or on its dockview group: the root
 *   `onKeyDown` chain calls {@link SelectModeKeys.onKey}.
 *
 * With the mode off it turns the mode on, as the toggle does by keyboard (the
 * keyboard goes into the page with the picker started). With the mode on it
 * asks main for the Select menu (`preview:commentCommand` `select-menu`),
 * which tells this panel's own page – the frame under the pointer, else the
 * top frame, opens the menu for that element or the outlined one.
 *
 * The mode ends, silently, when the tab is no longer shown, when it moves to
 * another page, when the page fails to load (a crash included), and when the
 * reader reloads the page ({@link SelectModeKeys.endMode}, called by the
 * panel's Reload; QG-9 F7). A live reload after a save keeps it, so writing a
 * comment does not end the mode.
 *
 * While the Select menu or a prompt's dialog is open the native page is
 * hidden behind its still image, which may show an old mode tab; the panel
 * draws {@link SelectModeKeys.stillLabel} over it in the DOM instead (D20).
 *
 * @module HtmlPreviewPanel/comments/usePreviewSelectMode
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { selectModeLabel } from '../../../../../../shared/selectMode/selectModeCopy'
import { matchSelectModeKey, selectModeKeyFromDomEvent } from '../../../../../../shared/selectModeKey'
import { commentGateway } from '../../../../services/preview/commentGateway'
import { previewGateway } from '../../../../services/previewGateway'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { isMacOS } from '../../../../utils/platform'
import type { PreviewKeyEventLike } from '../hooks/usePreviewGroupKeys'

/** Options for {@link usePreviewSelectMode}. */
export interface UsePreviewSelectModeOptions {
  readonly panelId: string
  /** Comments are on and the page is ready: the key does something. */
  readonly live: boolean
  /** Select mode is on (the store's record of main's answer). */
  readonly mode: boolean
  /** A menu or a window is open: the key waits for it. */
  readonly busy: boolean
  /** The comment menu is open. */
  readonly menuOpen: boolean
  /** dockview shows the tab. */
  readonly visible: boolean
  /** The page the tab shows. */
  readonly filePath: string
  /** The page failed to load or its process went away. */
  readonly failed: boolean
  /** Turns the mode on as the toggle does by keyboard. */
  readonly turnOn: () => void
  /** Turns the mode off, saying nothing. */
  readonly turnOff: () => void
}

/** What the panel's key chain needs. */
export interface SelectModeKeys {
  /** The key with focus in the chrome: `true` when it was the Select-mode key and was taken. */
  readonly onKey: (event: PreviewKeyEventLike) => boolean
  /** The label over the still image while the Select menu or a prompt's dialog is open, else `null`. */
  readonly stillLabel: string | null
  /** A prompt's dialog opened or closed. */
  readonly onPromptDialog: (open: boolean) => void
  /** End the mode, silently: the reader reloaded the page (QG-9 F7). Off already: nothing. */
  readonly endMode: () => void
}

/**
 * Wires one preview tab's Select-mode key and the mode's end.
 *
 * @param options - {@link UsePreviewSelectModeOptions}
 * @returns {@link SelectModeKeys}
 */
export function usePreviewSelectMode(options: UsePreviewSelectModeOptions): SelectModeKeys {
  const latest = useLatestRef(options)
  const { panelId, live, visible, filePath, failed } = options

  const press = useCallback(() => {
    const now = latest.current
    if (!now.live || now.busy) return
    if (!now.mode) now.turnOn()
    else void commentGateway.selectMenu(now.panelId)
  }, [latest])

  useEffect(() => {
    if (!live) return undefined
    return previewGateway.onForwardedShortcut(payload => {
      if (payload.panelId === panelId && payload.key === 'select-mode') press()
    })
  }, [live, panelId, press])

  // The ends of the mode (D23): hidden, another page, a failed load.
  const shown = useRef({ visible, filePath })
  useEffect(() => {
    const before = shown.current
    shown.current = { visible, filePath }
    const ended = (before.visible && !visible) || before.filePath !== filePath || failed
    if (ended && latest.current.mode) latest.current.turnOff()
  }, [visible, filePath, failed, latest])

  const onKey = useCallback(
    (event: PreviewKeyEventLike): boolean => {
      if (!matchSelectModeKey(selectModeKeyFromDomEvent(event), isMacOS())) return false
      event.preventDefault()
      press()
      return true
    },
    [press]
  )
  const endMode = useCallback(() => {
    if (latest.current.mode) latest.current.turnOff()
  }, [latest])
  const [dialogOpen, setDialogOpen] = useState(false)
  const stillLabel = !options.mode ? null : dialogOpen ? selectModeLabel('dialog') : options.menuOpen ? selectModeLabel('menu') : null
  return { onKey, stillLabel, onPromptDialog: setDialogOpen, endMode }
}
