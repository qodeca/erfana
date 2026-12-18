// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A {@link ContextMenu} drawn in the main window's DOM (#530 plan slice 12
 * step 7, QG A3): the shared {@link MenuList} in `#portal-root`, placed with
 * `useMenuPlacement` (which registers the menu's rect as a `menu` occluder,
 * so a native view it crosses shows its still picture – slice 3, the
 * fallback when the menu layer cannot draw it), Escape through the shared
 * overlay stack, a click outside, and focus back to the opener on every close.
 *
 * - Focus moves into the menu on open (the list's own effect).
 * - Escape and Tab close and return focus to whatever had it at open.
 * - An item's action runs after focus went back to the opener, so a dialog
 *   it opens records the real opener; with `onChosen` the caller owns focus.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLatestRef } from '../../hooks/useLatestRef'
import { useOverlayStackEntry } from '../../hooks/useOverlayStackEntry'
import type { ContextMenuItem, ContextMenuProps } from './contextMenuTypes'
import { MenuList } from './MenuList'
import { useMenuPlacement } from './useMenuPlacement'

/** What had focus when the menu opened, read on the first render – before the menu takes focus. */
export function useMenuOpener(anchorElement: HTMLElement | undefined): HTMLElement | null {
  const [opener] = useState<HTMLElement | null>(() => {
    if (anchorElement) return anchorElement
    const active = document.activeElement
    return active instanceof HTMLElement && active !== document.body ? active : null
  })
  return opener
}

/**
 * Renders the menu in the DOM.
 *
 * @param props - {@link ContextMenuProps}
 * @returns The menu, portalled into `#portal-root`, or null when that is absent
 */
export function DomMenuHost({
  x,
  y,
  anchorElement,
  anchorAlign,
  items,
  onClose,
  onChosen,
  dismissible = true,
  containerTestId,
  ariaLabel,
  initialFocus = 'first',
  className
}: ContextMenuProps): JSX.Element | null {
  const menuRef = useRef<HTMLDivElement>(null)
  // Stamped on mount by the click-outside effect below, on the events' own clock; 0 until then.
  const openTimeRef = useRef<number>(0)
  // What had focus when the menu opened (the right-clicked tree row, say). Focus goes back there on every close,
  // and BEFORE an item's action runs, so a dialog the action opens records the real opener.
  const opener = useMenuOpener(anchorElement)
  const portalRoot = document.getElementById('portal-root')
  // Set once an item is chosen under `onChosen`: the caller owns focus from then on, so the unmount cleanup must
  // not pull it back to the opener.
  const chosenRef = useRef(false)

  // Place the menu, kept inside the window, and occlude the native views it covers for its whole placed lifetime
  // (item 66; #530 slice 3 – the occluder carries the menu's rect). Before the focus effect, so the menu is placed
  // when it takes focus.
  useMenuPlacement(menuRef, x, y, anchorElement, anchorAlign)

  const onCloseRef = useLatestRef(onClose)
  const dismissibleRef = useLatestRef(dismissible)

  const restoreFocus = useCallback(() => {
    if (opener?.isConnected) {
      opener.focus()
      return
    }
    // Nothing to go back to: leave focus nowhere rather than on an item that is about to unmount.
    const active = document.activeElement
    if (active instanceof HTMLElement && menuRef.current?.contains(active)) active.blur()
  }, [opener])

  // Escape goes through the shared overlay stack (#229) rather than a private document listener, so it never also
  // reaches the focused control underneath (the terminal, where a stray Escape interrupts a running agent).
  useOverlayStackEntry(menuRef, {
    active: true,
    // The token `.context-menu` paints with: a menu paints above dialogs, so it is also the overlay that takes Escape first.
    zIndex: '--z-context-menu',
    onEscape: () => {
      if (!dismissibleRef.current) return
      restoreFocus()
      onCloseRef.current()
    },
    // A menu is transient chrome, not a modal: a trapping dialog beneath it keeps its Tab trap and focus rescue.
    modal: false
  })

  useEffect(() => {
    // Record when the menu opened, to ignore a press that began before it (the opening gesture's own), on the
    // clock `event.timeStamp` uses.
    openTimeRef.current = new Event('context-menu-open').timeStamp
    const handleClickOutside = (e: MouseEvent): void => {
      if (e.timeStamp < openTimeRef.current || !dismissibleRef.current) return
      // A press on the menu button is the button's to handle: it toggles the menu.
      if (opener && opener === anchorElement && opener.contains(e.target as Node)) return
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onCloseRef.current()
    }
    // Capture phase, to catch events before any stopPropagation in children.
    document.addEventListener('mousedown', handleClickOutside, { capture: true })
    return () => document.removeEventListener('mousedown', handleClickOutside, { capture: true })
  }, [onCloseRef, dismissibleRef, opener, anchorElement])

  // Whatever closes the menu, focus must not be left on a node that is about to disappear. A layout-effect cleanup
  // runs while the menu is still in the DOM, so it can still see that focus is inside it.
  useLayoutEffect(() => {
    const menu = menuRef.current
    return () => {
      const active = document.activeElement
      if (chosenRef.current) return
      if (menu && active instanceof Node && menu.contains(active) && opener?.isConnected) opener.focus()
    }
  }, [opener])

  const activate = (item: ContextMenuItem): void => {
    if (onChosen) {
      chosenRef.current = true
      item.action()
      onChosen(item)
      return
    }
    restoreFocus()
    item.action()
    onClose()
  }

  if (!portalRoot) return null
  return createPortal(
    <MenuList
      items={items}
      ariaLabel={ariaLabel}
      initialFocus={initialFocus}
      onActivate={(index) => activate(items[index])}
      onTab={() => {
        restoreFocus()
        onClose()
      }}
      dismissible={dismissible}
      menuRef={menuRef}
      containerTestId={containerTestId}
      className={className}
      // Under an anchor the menu is measured at the window's corner first, so a label is never wrapped by a narrow
      // space left of a right-edge anchor; it is drawn at opacity 0 until placed.
      style={{ position: 'fixed', left: `${x ?? 0}px`, top: `${y ?? 0}px`, opacity: 0 }}
    />,
    portalRoot
  )
}
