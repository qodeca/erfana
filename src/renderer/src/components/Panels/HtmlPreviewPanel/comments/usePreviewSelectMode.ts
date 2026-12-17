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
 * The one label (#530 "The violet label"): the page draws it, the mode tab,
 * and fits its words itself. Where focus is only the window knows, so for
 * those places it sends the page the words (`preview:commentCommand`
 * `label`, QG F14): focus in another panel – "click the preview to continue"
 * – and a dialog, which shows no label at all (QG M7; an empty list). A pick
 * paints without the tab before main captures the still that covers the page
 * (N1), so while the Select menu is open the panel draws the menu's words
 * over that still in the DOM ({@link SelectModeKeys.stillLabel}); a dialog
 * draws none. Where the window's menu layer is ready (#530 plan slice 12,
 * F15 – N1's live half), the Select menu is drawn in the layer above the live
 * page instead, so no still covers it: the page is sent the menu's words and
 * draws its one label itself, and the panel draws none. A comment window opened without a pick (a drawer row, a step
 * key) first waits for a still without the tab ({@link SelectModeKeys.labelOff}).
 *
 * @module HtmlPreviewPanel/comments/usePreviewSelectMode
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { selectLabelShortenings, selectModeLabel, type SelectModePlace } from '../../../../../../shared/selectMode/selectModeCopy'
import { matchSelectModeKey, selectModeKeyFromDomEvent } from '../../../../../../shared/selectModeKey'
import { commentGateway } from '../../../../services/preview/commentGateway'
import { previewGateway } from '../../../../services/previewGateway'
import { useLatestRef } from '../../../../hooks/useLatestRef'
import { ensureMenuLayerStatus, useMenuLayerStatus } from '../../../../services/menuLayer/menuLayerStatus'
import { isMacOS } from '../../../../utils/platform'
import { useSelectPlace } from '../../../Comments/overlay/useSelectPlace'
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
  /** A comment window is open: the page behind it shows no label (QG M7). */
  readonly windowOpen?: boolean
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
  /** The panel's root: focus outside it, in the window, is "another panel" (#530 M6). */
  readonly home: () => HTMLElement | null
}

/** How long a comment window waits for a still without the mode tab before it opens anyway. */
export const LABEL_OFF_WAIT_MS = 1_000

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
  /**
   * In Select mode, before a comment window opens without a pick: the page drops its tab and main keeps a still
   * without it (QG M7, N1). Resolves then, or after {@link LABEL_OFF_WAIT_MS}; at once with the mode off.
   */
  readonly labelOff: () => Promise<void>
}

/** What main holds when the window sent nothing: the page words its own label. */
const PAGE_OWN_WORDS = JSON.stringify(null)

/** The forms the page is sent for `place`: the window's for a place only it knows, else `null` (the page's own). */
function formsFor(place: SelectModePlace, menuOverPage: boolean): string[] | null {
  const windowWords = place === 'out' || place === 'dialog' || (place === 'menu' && menuOverPage)
  return windowWords ? selectLabelShortenings({ place, surface: 'preview' }) : null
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
  const focusPlace = useSelectPlace(options.mode && live, options.menuOpen, options.home)
  const place: SelectModePlace = dialogOpen ? 'dialog' : focusPlace
  // The page's label follows the place; one send per change of words. Main forgets the words when the mode changes,
  // so with the mode off nothing is sent and the page is known to word its own label (`null`).
  const sent = useRef(PAGE_OWN_WORDS)
  const on = options.mode && live
  // The Select menu drawn above the live page (the menu layer): the page words the menu itself (N1's live half).
  const menuOverPage = useMenuLayerStatus(s => s.menu)
  useEffect(() => ensureMenuLayerStatus(), [])
  useEffect(() => {
    const forms = on ? (options.windowOpen === true ? [] : formsFor(place, menuOverPage)) : null
    const key = JSON.stringify(forms)
    if (key === sent.current) return
    sent.current = key
    if (on) void commentGateway.setLabel(panelId, forms)
  }, [on, place, panelId, options.windowOpen, menuOverPage])
  const labelOff = useCallback(async (): Promise<void> => {
    const now = latest.current
    if (!now.mode || !now.live) return
    sent.current = JSON.stringify([])
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>(resolve => (timer = setTimeout(resolve, LABEL_OFF_WAIT_MS)))
    await Promise.race([commentGateway.setLabel(now.panelId, []).then(() => undefined), late])
    clearTimeout(timer)
  }, [latest])
  // #530 QG M7: a dialog shows no label; the menu's words go over the still, which holds no tab (N1).
  const stillLabel = on && !dialogOpen && options.menuOpen && !menuOverPage ? selectModeLabel('menu') : null
  return { onKey, stillLabel, onPromptDialog: setDialogOpen, endMode, labelOff }
}
