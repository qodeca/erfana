// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * One small dropdown on the browser's second row – Page width, Clear data
 * (#530 slice 10; design § Row 2, § Toolbars): a menu button whose menu opens
 * directly under it, start edges aligned, over the page's still image
 * (`useStillSurface`; slice 12 moves it to the menu layer).
 *
 * - Click toggles; ↓ opens on the first item, ↑ on the last (Menu card).
 * - `disabled` (`aria-disabled` on the button) opens nothing, and closes the
 *   menu if it turns on while the menu is open.
 * - A dropdown that goes while open – the row moved it into "…", the tab
 *   closed – lets its still go, so the page never stays a picture.
 * - Pressing the button of the open dropdown closes it, and the press's click
 *   does not open it again (the opener exemption, QG-8 #3; `useOpenerPress`).
 */
import { useCallback, useEffect, useState } from 'react'
import { useLatestRef } from '../../../hooks/useLatestRef'
import type { DismissReason } from '../../../../../shared/ipc/menu-layer-schema'
import { useOpenerPress, type OpenerPointer } from '../../ContextMenu/useOpenerPress'
import type { StillSurface } from './useStillSurface'

export { OPENER_PRESS_GRACE_MS } from '../../ContextMenu/useOpenerPress'

/** What the menu is opened with: the first item, or the last (↑). */
type OpenAt = 'first' | 'last'

/** What {@link useRowDropdown} returns. */
export interface RowDropdown {
  /** The menu is shown. */
  readonly isOpen: boolean
  /** Spread on the button. */
  readonly buttonProps: {
    readonly ref: (element: HTMLButtonElement | null) => void
    readonly 'aria-haspopup': 'menu'
    readonly 'aria-expanded': boolean
    readonly onClick: () => void
    readonly onPointerDown: (event: OpenerPointer) => void
    readonly onPointerUp: () => void
    readonly onPointerCancel: () => void
    readonly onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void
  }
  /** Spread on the `ContextMenu` while {@link RowDropdown.isOpen}. */
  readonly menuProps: {
    readonly anchorElement: HTMLElement | undefined
    readonly anchorAlign: 'start'
    readonly initialFocus: OpenAt
    readonly onClose: (reason?: DismissReason) => void
  }
}

/**
 * Wires one row-2 dropdown.
 *
 * @param still - Opens the menu over the page's still image; without it the menu opens at once
 * @param disabled - The button is reached but opens nothing
 * @returns {@link RowDropdown}
 */
export function useRowDropdown(still: StillSurface | undefined, disabled = false): RowDropdown {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const [openAt, setOpenAt] = useState<OpenAt | null>(null)
  const stillRef = useLatestRef(still)
  const openRef = useLatestRef(openAt !== null)
  const disabledRef = useLatestRef(disabled)
  const opener = useOpenerPress(openAt !== null)

  const open = useCallback(
    (at: OpenAt) => {
      if (disabled) return
      const show = (): void => {
        // Disabled while the still was being taken (the Select menu came up, the page went): nothing opens, and
        // the still it asked for goes.
        if (disabledRef.current) {
          stillRef.current?.close()
          return
        }
        setOpenAt(at)
      }
      const surface = stillRef.current
      if (surface === undefined) show()
      else surface.open(show)
    },
    [disabled, disabledRef, stillRef]
  )
  const close = useCallback(() => {
    setOpenAt(null)
    stillRef.current?.close()
  }, [stillRef])
  const { menuClosed } = opener
  const closedByMenu = useCallback((reason?: DismissReason) => {
    menuClosed(reason)
    close()
  }, [menuClosed, close])

  // Disabled while open (the Select menu or dialog came up, the page went): the menu closes and lets its still go,
  // so it does not come back when the button is enabled again.
  useEffect(() => {
    if (disabled && openRef.current) close()
  }, [disabled, openRef, close])

  // Going while open (moved into "…", unmounted) lets the still go.
  useEffect(
    () => () => {
      if (openRef.current) stillRef.current?.close()
    },
    [openRef, stillRef]
  )

  const isOpen = openAt !== null && !disabled
  return {
    isOpen,
    buttonProps: {
      ref: setButton,
      'aria-haspopup': 'menu',
      'aria-expanded': isOpen,
      onClick: () => {
        const closes = opener.clickCloses()
        if (openAt !== null) close()
        else if (!closes) open('first')
      },
      onPointerDown: opener.onPointerDown,
      onPointerUp: opener.onPointerUp,
      onPointerCancel: opener.onPointerCancel,
      onKeyDown: event => {
        opener.keyPressed()
        if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || openAt !== null) return
        event.preventDefault()
        open(event.key === 'ArrowUp' ? 'last' : 'first')
      }
    },
    menuProps: { anchorElement: button ?? undefined, anchorAlign: 'start', initialFocus: openAt ?? 'first', onClose: closedByMenu }
  }
}
