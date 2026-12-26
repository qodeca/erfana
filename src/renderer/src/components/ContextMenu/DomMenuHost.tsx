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
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLatestRef } from '../../hooks/useLatestRef'
import { useOverlayStackEntry } from '../../hooks/useOverlayStackEntry'
import type { ContextMenuItem, ContextMenuProps } from './contextMenuTypes'
import { MenuList } from './MenuList'
import { useMenuPlacement } from './useMenuPlacement'
import { usePagePointerGuard } from '../../hooks/usePagePointerGuard'

/**
 * The menu's item set as the pointer guard sees it: a new set re-arms the guard, as a new revision does in the
 * menu layer (`MenuLayerHost.place`). Labels and flags only – a parent re-render with equal items is the same set.
 */
export function menuItemsKey(items: readonly ContextMenuItem[]): string {
  return JSON.stringify(items.map((item) => (item.separator === true ? ['-'] : [item.label, item.disabled === true, item.checked ?? null, item.reason ?? null])))
}

/** Whether `target` is a `<webview>` page (engine plan A3): focus moving there is a press on the page. */
function isPageElement(target: EventTarget | null): boolean {
  return target instanceof Element && target.tagName === 'WEBVIEW'
}

/** What a press gives focus to. */
const TAKES_FOCUS = 'input, textarea, select, button, a[href], [tabindex], [contenteditable]:not([contenteditable="false"])'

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
  const menuRef = useRef<HTMLDivElement | null>(null)
  // Stamped on mount by the click-outside effect below, on the events' own clock; 0 until then.
  const openTimeRef = useRef<number>(0)
  // What had focus when the menu opened (the right-clicked tree row, say). Focus goes back there on every close,
  // and BEFORE an item's action runs, so a dialog the action opens records the real opener.
  const opener = useMenuOpener(anchorElement)
  const portalRoot = document.getElementById('portal-root')
  // Set once an item is chosen under `onChosen`: the caller owns focus from then on, so the unmount cleanup must
  // not pull it back to the opener.
  const chosenRef = useRef(false)
  // Set by a press outside that gives focus to a control of Erfana's: a page opener does not get it back.
  const pressedAwayRef = useRef(false)

  // Place the menu, kept inside the window, and occlude the native views it covers for its whole placed lifetime
  // (item 66; #530 slice 3 – the occluder carries the menu's rect). Before the focus effect, so the menu is placed
  // when it takes focus.
  useMenuPlacement(menuRef, x, y, anchorElement, anchorAlign)
  // Over a `<webview>` page, presses are ignored for 500 ms after the menu shows or its items change – the menu
  // layer's guard (engine plan A7, G-28). After the placement above, so the guard reads where the menu landed.
  usePagePointerGuard(menuRef, menuItemsKey(items))

  const onCloseRef = useLatestRef(onClose)
  const dismissibleRef = useLatestRef(dismissible)

  // Set while this menu hands focus back to its opener: that is not a press on a page, even when the opener is one.
  const restoringRef = useRef(false)
  const focusOpener = useCallback(() => {
    if (!opener) return
    restoringRef.current = true
    try {
      opener.focus()
    } finally {
      restoringRef.current = false
    }
  }, [opener])

  const restoreFocus = useCallback(() => {
    if (opener?.isConnected) {
      focusOpener()
      return
    }
    // Nothing to go back to: leave focus nowhere rather than on an item that is about to unmount.
    const active = document.activeElement
    if (active instanceof HTMLElement && menuRef.current?.contains(active)) active.blur()
  }, [opener, focusOpener])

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
      if (!menuRef.current || menuRef.current.contains(e.target as Node)) return
      // The press gives focus to what it lands on. A page that was handed focus just before would take it back: its
      // process answers after the press is over.
      if (isPageElement(opener) && e.target instanceof Element && e.target.closest(TAKES_FOCUS) !== null) pressedAwayRef.current = true
      onCloseRef.current()
    }
    // A press on a `<webview>` page (engine plan A7) reaches the page's own process, not this document: what this
    // document sees is focus moving into the page element. It closes the menu as a click elsewhere does – the
    // layer menu's `outside` dismissal.
    const handlePageFocus = (e: FocusEvent): void => {
      if (!restoringRef.current && dismissibleRef.current && isPageElement(e.target)) onCloseRef.current()
    }
    // Capture phase, to catch events before any stopPropagation in children.
    document.addEventListener('mousedown', handleClickOutside, { capture: true })
    document.addEventListener('focusin', handlePageFocus, { capture: true })
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, { capture: true })
      document.removeEventListener('focusin', handlePageFocus, { capture: true })
    }
  }, [onCloseRef, dismissibleRef, opener, anchorElement])

  // Whatever closes the menu, focus must not be left on a node that is about to disappear. The element's own ref is
  // cleared while the menu is still in the DOM, so focus inside it can still be seen – and only when the menu really
  // goes. An effect's cleanup also runs on a menu that stays open (StrictMode): a `<webview>` page handed focus there
  // took it for good a moment later, which closed the menu at once in development.
  const attachMenu = useCallback(
    (element: HTMLDivElement | null) => {
      const menu = menuRef.current
      menuRef.current = element
      if (element !== null || chosenRef.current || pressedAwayRef.current) return
      const active = document.activeElement
      if (menu && active instanceof Node && menu.contains(active) && opener?.isConnected) focusOpener()
    },
    [opener, focusOpener]
  )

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
      menuRef={attachMenu}
      containerTestId={containerTestId}
      className={className}
      // Under an anchor the menu is measured at the window's corner first, so a label is never wrapped by a narrow
      // space left of a right-edge anchor; it is drawn at opacity 0 until placed.
      style={{ position: 'fixed', left: `${x ?? 0}px`, top: `${y ?? 0}px`, opacity: 0 }}
    />,
    portalRoot
  )
}
