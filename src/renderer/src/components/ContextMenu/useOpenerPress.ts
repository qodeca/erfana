// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The opener exemption for a menu button (QG-8 #3): pressing the button of
 * its open menu closes the menu, and the press's click does not open it again.
 *
 * The DOM menu ignores a press on its opener; the menu in the layer cannot –
 * the press takes focus from the layer, so the layer dismisses the menu as
 * `outside` (`MenuLayerHost`, the layer losing focus), and that close may
 * reach the window just before or just after the press itself. A primary
 * press that starts while the menu is open, or within
 * {@link OPENER_PRESS_GRACE_MS} of the layer dismissing the menu as `outside`
 * or `blur` (the window losing focus), is therefore a press that closes. Any
 * other close – an item chosen, Escape, Tab, the DOM menu's own – starts no
 * grace, so the next press on the button opens it.
 *
 * The claim is the press's own: only the primary button makes one, it ends
 * with the press – a cancelled press clears it, and one that never reaches
 * its click (released off the button) expires {@link OPENER_PRESS_GRACE_MS}
 * after its last pointer event on the button – so a later click with no
 * press, such as assistive technology's, is never swallowed.
 *
 * Used by the browser's row-2 dropdowns (`useRowDropdown`) and the toolbar
 * overflow's "…" button (`ToolbarOverflow`).
 */
import { useCallback, useMemo, useRef } from 'react'
import type { DismissReason } from '../../../../shared/ipc/menu-layer-schema'
import { useLatestRef } from '../../hooks/useLatestRef'

/**
 * How long after the menu closed itself a press on its button still counts as
 * the press that closed it: the layer's close and the press travel separately.
 */
export const OPENER_PRESS_GRACE_MS = 300

/** The layer's dismissals a press on the opener causes: it took the layer's focus, or landed outside the menu. */
const PRESS_CAUSED: ReadonlySet<DismissReason> = new Set<DismissReason>(['outside', 'blur'])

/** The part of a pointer event the opener reads. */
export interface OpenerPointer {
  /** 0 for the primary button (a left click, a touch, a pen tip). */
  readonly button: number
}

/** What {@link useOpenerPress} returns. */
export interface OpenerPress {
  /** Call from the menu's own close (`ContextMenu`'s `onClose`, with its reason): an outside press or blur starts the grace. */
  readonly menuClosed: (reason?: DismissReason) => void
  /** The button's `onPointerDown`. */
  readonly onPointerDown: (event: OpenerPointer) => void
  /** The button's `onPointerUp`: a held press keeps its claim until its click. */
  readonly onPointerUp: () => void
  /** The button's `onPointerCancel`: the press ended without a click. */
  readonly onPointerCancel: () => void
  /** Call from the button's `onKeyDown`: a key's click is not the end of a press. */
  readonly keyPressed: () => void
  /**
   * Call first in the button's `onClick`: whether this click ends a press
   * that closed the menu, so it must not open it. Answers once per press.
   */
  readonly clickCloses: () => boolean
}

/**
 * Wires the opener exemption for one menu button.
 *
 * @param isOpen - The menu is open now
 * @returns {@link OpenerPress}
 */
export function useOpenerPress(isOpen: boolean): OpenerPress {
  const openRef = useLatestRef(isOpen)
  /** When the layer last dismissed the menu for an outside press or a lost focus. */
  const closedAt = useRef(Number.NEGATIVE_INFINITY)
  /**
   * When the press now on the button – begun while the menu was open, or as it closed – last showed on it (its
   * press or its release), or `null`: its click only closes.
   */
  const claimAt = useRef<number | null>(null)

  const menuClosed = useCallback((reason?: DismissReason) => {
    if (reason !== undefined && PRESS_CAUSED.has(reason)) closedAt.current = Date.now()
  }, [])
  const onPointerDown = useCallback(
    (event: OpenerPointer) => {
      const now = Date.now()
      const closes = event.button === 0 && (openRef.current || now - closedAt.current < OPENER_PRESS_GRACE_MS)
      claimAt.current = closes ? now : null
    },
    [openRef]
  )
  const onPointerUp = useCallback(() => {
    if (claimAt.current !== null) claimAt.current = Date.now()
  }, [])
  const dropClaim = useCallback(() => {
    // A cancelled press, or a key's click: no claim is left for a later click.
    claimAt.current = null
  }, [])
  const clickCloses = useCallback(() => {
    const at = claimAt.current
    claimAt.current = null
    return at !== null && Date.now() - at < OPENER_PRESS_GRACE_MS
  }, [])

  return useMemo(
    () => ({ menuClosed, onPointerDown, onPointerUp, onPointerCancel: dropClaim, keyPressed: dropClaim, clickCloses }),
    [menuClosed, onPointerDown, onPointerUp, dropClaim, clickCloses]
  )
}
