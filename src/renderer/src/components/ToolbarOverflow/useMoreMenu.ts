// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The open state of a toolbar row's "More actions" (…) menu and its button's
 * handlers (#451; Toolbar overflow card):
 *
 * - a click toggles; ↓ opens on the first item, ↑ on the last (Menu card);
 * - pressing … while its menu is open closes it, and the press's click does
 *   not open it again – on the menu-layer path the layer's own close (the
 *   press took its focus) may reach the window before the click (the opener
 *   exemption, QG-8 #3, `useOpenerPress`);
 * - a resize closes the menu without starting the exemption's grace.
 *
 * @module components/ToolbarOverflow/useMoreMenu
 */
import { useCallback, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { DismissReason } from '../../../../shared/ipc/menu-layer-schema'
import { useOpenerPress, type OpenerPointer } from '../ContextMenu/useOpenerPress'

/** Closed, or open on the first or the last item. */
export type MoreMenuOpen = null | 'first' | 'last'

/** What {@link useMoreMenu} returns. */
export interface MoreMenu {
  readonly open: MoreMenuOpen
  /** Close it for a reason of the row's own (a resize, … gone). */
  readonly close: () => void
  /** The menu's `onClose`: it closed itself (Escape, an item, a click elsewhere), with the layer's reason. */
  readonly closedByMenu: (reason?: DismissReason) => void
  /** Spread on the … button. */
  readonly buttonHandlers: {
    readonly onPointerDown: (event: OpenerPointer) => void
    readonly onPointerUp: () => void
    readonly onPointerCancel: () => void
    readonly onClick: () => void
    readonly onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => void
  }
}

/**
 * Wires the … menu's open state.
 *
 * @returns {@link MoreMenu}
 */
export function useMoreMenu(): MoreMenu {
  const [open, setOpen] = useState<MoreMenuOpen>(null)
  const opener = useOpenerPress(open !== null)
  const { menuClosed, onPointerDown, onPointerUp, onPointerCancel, keyPressed, clickCloses } = opener

  const close = useCallback(() => setOpen(null), [])
  const closedByMenu = useCallback(
    (reason?: DismissReason) => {
      menuClosed(reason)
      setOpen(null)
    },
    [menuClosed]
  )
  const onClick = useCallback(() => {
    const closes = clickCloses()
    setOpen((current) => (current === null && !closes ? 'first' : null))
  }, [clickCloses])
  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      keyPressed()
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      setOpen(event.key === 'ArrowUp' ? 'last' : 'first')
    },
    [keyPressed]
  )

  return { open, close, closedByMenu, buttonHandlers: { onPointerDown, onPointerUp, onPointerCancel, onClick, onKeyDown } }
}
