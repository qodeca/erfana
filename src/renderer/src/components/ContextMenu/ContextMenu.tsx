// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { TEST_IDS } from '../../constants/testids'
import { useLatestRef } from '../../hooks/useLatestRef'
import { useOccluder } from '../../hooks/useOccluder'
import { useOverlayStackEntry } from '../../hooks/useOverlayStackEntry'
import { toAriaKeyShortcuts } from './ariaKeyShortcuts'
import { firstItem, lastItem, stepFrom } from './menuItemSteps'
import { placeAtPoint, placeUnderAnchor } from './placeUnderAnchor'
import './ContextMenu.css'

/**
 * One entry in a {@link ContextMenu}.
 *
 * A separator is an entry with `separator: true`; its other fields are ignored
 * and the keyboard skips it.
 */
export interface ContextMenuItem {
  /** Visible label; also what typeahead matches against */
  label: string
  /** Decorative icon; hidden from assistive tech */
  icon?: ReactNode
  /** Runs when the item is activated (click, Enter or Space) */
  action: () => void
  /** Destructive styling; a disabled item never shows it (disabled wins) */
  danger?: boolean
  /** Renders a separator instead of an item */
  separator?: boolean
  /** Greyed out and inert, but still reachable by the arrow keys */
  disabled?: boolean
  /** Shortcut hint, e.g. `⌘C`; exposed as `aria-keyshortcuts` (`Meta+C`) */
  shortcut?: string
  /** Optional test ID for automated UI testing */
  testId?: string
  /**
   * A second visible line inside the item, mainly to say why it is disabled
   * (Menu card `#reason`, decided). The item names itself from its label
   * (`aria-labelledby`) and points at the reason (`aria-describedby`);
   * typeahead never matches it.
   */
  reason?: string
  /**
   * Makes the item a `menuitemcheckbox` with this `aria-checked`, drawn with a
   * lime check when on (Toolbar overflow card, rule 7: a toolbar toggle that
   * moved into the "…" menu). Leave unset for a plain `menuitem`. With
   * `checkKind: 'radio'` it is one choice of a set instead – see there.
   */
  checked?: boolean
  /**
   * With `checked`, `'radio'` makes the item one choice of a set
   * (`menuitemradio`, e.g. the browser's width presets). By default its visible check
   * stays the caller's `icon`, so no lime check is drawn; `aria-checked`
   * carries the state to assistive tech, which ignores the icon. Default
   * `'checkbox'`.
   */
  checkKind?: 'checkbox' | 'radio'
  /**
   * How a radio item (`checkKind: 'radio'`) shows it is the current choice:
   * `'icon'` (default) leaves it to the caller's icon; `'check'` draws the lime
   * check at the inline end, as a checkbox item does – for a toolbar's view
   * modes in the "…" menu and the browser's width presets, whose icon slot
   * keeps the button's own icon (Toolbar overflow card, rules 6
   * and 7). Ignored on other items.
   */
  radioMark?: 'icon' | 'check'
}

/** Give either `x` and `y` (a right-click) or `anchorElement` (a menu button). */
interface ContextMenuProps {
  /** Anchor x in viewport pixels (the menu opens 8 px right of it) */
  x?: number
  /** Anchor y in viewport pixels (the menu opens 8 px below it) */
  y?: number
  /**
   * A menu button to open under (`placeUnderAnchor`); wins over `x`/`y`. A press
   * on it is not an outside click (it toggles the menu), and focus returns to it.
   */
  anchorElement?: HTMLElement
  /** Entries in display order */
  items: ContextMenuItem[]
  /** Called to close the menu; the parent unmounts it */
  onClose: () => void
  /**
   * Splits "an item was chosen" from "the menu was closed" (issue #509, the
   * browser's Select menu). Without it an activated item hands focus back to
   * the opener, runs its action and then calls `onClose`. With it, the item's
   * action runs and then `onChosen(item)` – never `onClose`: the menu neither
   * closes itself nor moves focus on activation, and unmounting it after a
   * chosen item restores nothing. Escape, Tab and a click outside still call
   * `onClose`.
   *
   * With `onChosen` the caller owns focus: keep the menu mounted, or move focus
   * to a named element before unmounting it; focus must never fall to `<body>`.
   */
  onChosen?: (item: ContextMenuItem) => void
  /** `false` while the caller works on a chosen item (Explain sending, plan D31): Escape (still
   * consumed), Tab and a click outside do nothing and focus stays put. Default `true`. */
  dismissible?: boolean
  /** Optional test ID for the container element (overrides default) */
  containerTestId?: string
  /** The menu's accessible name (Menu card: "Element" for a page element's menu) */
  ariaLabel?: string
  /**
   * A first line that is not an item (the browser's link menu names the
   * link's host, spec 025 OD-12): never focusable, never an arrow stop or a
   * typeahead match; it describes the menu.
   */
  header?: string
  /** Which item takes focus on open: the first (default) or the last (↑ on a menu button) */
  initialFocus?: 'first' | 'last'
  /** Extra class on the menu element */
  className?: string
}

/** Typed characters within this many ms extend one typeahead search. */
export const TYPEAHEAD_RESET_MS = 800

/**
 * Add a typed key to the typeahead buffer, starting it afresh after a pause of
 * more than {@link TYPEAHEAD_RESET_MS}. Outside the component because it reads
 * the clock: it only ever runs from a key handler, never during render.
 *
 * @returns The buffered text, lower-cased
 */
function extendTypeahead(buffer: { text: string; at: number }, key: string): string {
  const now = Date.now()
  buffer.text = now - buffer.at > TYPEAHEAD_RESET_MS ? key : buffer.text + key
  buffer.at = now
  return buffer.text.toLowerCase()
}

/**
 * The shared right-click menu, with the keyboard contract `role="menu"`
 * promises (issue #90, docs/design-system/system/components/menu – decided).
 *
 * - Focus moves to the first item when the menu opens.
 * - Roving `tabindex`: the active item is `0`, every other item `-1`, so the
 *   menu is one Tab stop and real DOM focus drives `:focus-visible`.
 * - ↑ ↓ move with wrap-around and Home / End jump. Separators are skipped;
 *   disabled items are NOT, so they stay discoverable (`aria-disabled` only).
 * - Enter / Space activate; a disabled item does nothing.
 * - A printable key jumps to the next item starting with it (typeahead).
 * - Escape and Tab close and return focus to whatever had it at open.
 * - The pointer and the keyboard share one active item: hovering an item
 *   moves the roving stop to it.
 *
 * Opening it from the keyboard (Shift+F10, the Menu key) is the trigger's job;
 * see `contextMenuKey.ts`.
 *
 * @param props - Anchor, items and close callback
 * @returns The menu, portalled into `#portal-root`, or null when that is absent
 *
 * @example
 * ```tsx
 * {menu && (
 *   <ContextMenu
 *     x={menu.x}
 *     y={menu.y}
 *     items={[
 *       { label: 'Rename', action: rename },
 *       { label: 'Delete', action: remove, danger: true }
 *     ]}
 *     onClose={() => setMenu(null)}
 *   />
 * )}
 * ```
 */
export function ContextMenu({
  x,
  y,
  anchorElement,
  items,
  onClose,
  onChosen,
  dismissible = true,
  containerTestId,
  ariaLabel,
  header,
  initialFocus = 'first',
  className
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  // Stamped on mount by the click-outside effect below, on the events' own clock; 0 until then.
  const openTimeRef = useRef<number>(0)
  // What had focus when the menu opened (the right-clicked tree row, say),
  // captured on the first render – before the menu moves focus into itself –
  // so it is remembered on open, never looked up on close. Focus goes back
  // there on every close, and BEFORE an item's action runs, so a dialog the
  // action opens records the real opener and can return focus there.
  const [opener] = useState<HTMLElement | null>(() => {
    if (anchorElement) return anchorElement
    const active = document.activeElement
    return active instanceof HTMLElement && active !== document.body ? active : null
  })
  const portalRoot = document.getElementById('portal-root')
  // Unique per menu, so the label and reason ids of two menus never clash.
  const idBase = `cm${useId().replace(/[^\w-]/g, '')}`
  const itemRefs = useRef<Array<HTMLDivElement | null>>([])
  const [activeIndex, setActiveIndex] = useState(() =>
    initialFocus === 'last' ? lastItem(items) : firstItem(items)
  )
  // A parent may rebuild `items` while the menu is open (the tab menu
  // recounts its tabs): never let the roving stop sit on a separator or past
  // the end.
  const current =
    activeIndex >= 0 && activeIndex < items.length && !items[activeIndex].separator
      ? activeIndex
      : firstItem(items)
  const typeahead = useRef({ text: '', at: 0 })
  // Set once an item is chosen under `onChosen`: the caller owns focus from
  // then on, so the unmount cleanup must not pull it back to the opener.
  const chosenRef = useRef(false)

  // Occlude the live preview view for this menu's whole lifetime (item 66). The
  // shared ContextMenu is only mounted while open (parents render it behind a
  // guard), so `active` is `true` until it unmounts. Called before the early
  // `portalRoot` return so the hook order is stable.
  useOccluder('menu', true)

  // Store onClose in a ref to avoid re-running effect when it changes
  // This prevents openTimeRef from being reset when context value updates
  const onCloseRef = useLatestRef(onClose)
  const dismissibleRef = useLatestRef(dismissible)

  const restoreFocus = useCallback(() => {
    if (opener?.isConnected) {
      opener.focus()
      return
    }
    // Nothing to go back to: leave focus nowhere rather than on an item that
    // is about to unmount.
    const active = document.activeElement
    if (active instanceof HTMLElement && menuRef.current?.contains(active)) active.blur()
  }, [opener])

  // Escape goes through the shared overlay stack (#229) rather than a private
  // document listener: a private listener fired alongside every other
  // overlay's on the same keystroke, and – because it never stopped the event
  // – also let Escape through to the focused control underneath (the terminal,
  // where a stray Escape interrupts a running agent).
  useOverlayStackEntry(menuRef, {
    active: true,
    // The token `.context-menu` paints with: a menu paints above dialogs, so
    // it is also the overlay that takes Escape first.
    zIndex: '--z-context-menu',
    onEscape: () => {
      if (!dismissibleRef.current) return
      restoreFocus()
      onCloseRef.current()
    },
    // A menu is transient chrome, not a modal: a trapping dialog beneath it
    // (a menu opened inside one) must keep its Tab trap and focus rescue.
    modal: false
  })

  useEffect(() => {
    // Record when the menu opened, to ignore a press that began before it
    // (the opening gesture's own). Read from a fresh event, so it is on the
    // clock `event.timeStamp` uses. A fixed window after opening (it was 50 ms)
    // also swallowed a real press that came quickly: the menu stayed open.
    openTimeRef.current = new Event('context-menu-open').timeStamp

    const handleClickOutside = (e: MouseEvent) => {
      if (e.timeStamp < openTimeRef.current || !dismissibleRef.current) return

      // A press on the menu button is the button's to handle: it toggles the menu.
      if (opener && opener === anchorElement && opener.contains(e.target as Node)) return
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onCloseRef.current()
      }
    }

    // Use capture phase to catch events before any stopPropagation in children
    // Add immediately (no delay) - timestamp check handles the opening click
    document.addEventListener('mousedown', handleClickOutside, { capture: true })

    return () => {
      // Must match capture option when removing
      document.removeEventListener('mousedown', handleClickOutside, { capture: true })
    }
    // onCloseRef and the opener are stable, so this runs on mount/unmount only
  }, [onCloseRef, dismissibleRef, opener, anchorElement])

  // Place the menu, kept inside the window
  useEffect(() => {
    if (menuRef.current && anchorElement) {
      placeUnderAnchor(menuRef.current, anchorElement)
      return
    }
    if (menuRef.current && x !== undefined && y !== undefined) placeAtPoint(menuRef.current, x, y)
  }, [x, y, anchorElement])

  // Real DOM focus follows the roving stop. Declared after the positioning
  // effect, so the menu is in place (and visible) when it takes focus; the
  // first run is the "focus moves into the menu on open" half of the contract.
  useEffect(() => {
    const target = current >= 0 ? itemRefs.current[current] : menuRef.current
    if (target && document.activeElement !== target) target.focus({ preventScroll: true })
  }, [current])

  // Whatever closes the menu – Escape, Tab, an item, a click elsewhere, the
  // parent – focus must not be left on a node that is about to disappear. A
  // layout-effect cleanup runs while the menu is still in the DOM, so it can
  // still see that focus is inside it. A click on another control has not
  // moved focus yet at this point, and still wins afterwards.
  useLayoutEffect(() => {
    const menu = menuRef.current
    return () => {
      const active = document.activeElement
      if (chosenRef.current) return
      if (menu && active instanceof Node && menu.contains(active) && opener?.isConnected) {
        opener.focus()
      }
    }
  }, [opener])

  const handleItemClick = (item: ContextMenuItem) => {
    if (!item.separator && !item.disabled) {
      if (onChosen) {
        chosenRef.current = true
        item.action()
        onChosen(item)
      } else {
        restoreFocus()
        item.action()
        onClose()
      }
    }
  }

  /**
   * The next item whose label starts with the typed text. The buffer resets
   * after a pause, so "de" finds Delete but a later "d" starts again; one
   * letter pressed repeatedly cycles through the items that start with it.
   */
  const findByTypeahead = (key: string): number => {
    const typed = extendTypeahead(typeahead.current, key)
    // "ooo" means "the next item starting with o", not a search for "ooo".
    const repeated = [...typed].every((char) => char === typed[0])
    const wanted = repeated ? typed[0] : typed
    const from = wanted.length === 1 ? current + 1 : current
    for (let i = 0; i < items.length; i += 1) {
      const at = (((from + i) % items.length) + items.length) % items.length
      const item = items[at]
      if (!item.separator && item.label.toLowerCase().startsWith(wanted)) return at
    }
    return current
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Escape belongs to the shared overlay stack (capture phase, above), and
    // shortcuts with a modifier (Cmd+S, Ctrl+W) are not the menu's to take.
    if (event.key === 'Escape' || event.metaKey || event.ctrlKey || event.altKey) return

    let next: number | null = null
    switch (event.key) {
      case 'ArrowDown':
        next = stepFrom(items, current, 1)
        break
      case 'ArrowUp':
        next = stepFrom(items, current < 0 ? 0 : current, -1)
        break
      case 'Home':
        next = firstItem(items)
        break
      case 'End':
        next = lastItem(items)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        event.stopPropagation()
        // Only a fresh press runs an item: an auto-repeat held from before the menu opened (a Select-mode pick's Enter, 025-AC-030) does not.
        if (event.repeat) return
        if (current >= 0) handleItemClick(items[current])
        return
      case 'Tab':
        // A menu is modal to the keyboard while open: Tab closes it rather
        // than walking out into the page behind it.
        event.preventDefault()
        event.stopPropagation()
        if (!dismissible) return
        restoreFocus()
        onClose()
        return
      default:
        if (event.key.length === 1 && /\S/.test(event.key)) next = findByTypeahead(event.key)
    }
    if (next === null) return
    // Handled: keep it from also reaching a React ancestor through the portal
    // (the tree's own arrow keys and typeahead would move the tree as well).
    event.preventDefault()
    event.stopPropagation()
    if (next >= 0) setActiveIndex(next)
  }

  if (!portalRoot) return null

  const menu = (
    <div
      ref={menuRef}
      className={className ? `context-menu ${className}` : 'context-menu'}
      role="menu"
      aria-label={ariaLabel}
      aria-describedby={header === undefined ? undefined : `${idBase}-header`}
      // Focusable only so an EMPTY menu can still hold focus; with items the
      // roving stop is always an item.
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      data-testid={containerTestId ?? TEST_IDS.CONTEXT_MENU}
      style={{
        position: 'fixed',
        // Under an anchor the menu is measured at the window's corner first, so
        // a label is never wrapped by a narrow space left of a right-edge anchor.
        left: `${x ?? 0}px`,
        top: `${y ?? 0}px`,
        opacity: 0
      }}
    >
      {header !== undefined && (
        <div id={`${idBase}-header`} className="context-menu-header" role="presentation">
          {header}
        </div>
      )}
      {items.map((item, index) =>
        item.separator ? (
          <div
            key={index}
            className="context-menu-separator"
            role="separator"
            data-testid={TEST_IDS.CONTEXT_MENU_SEPARATOR}
          />
        ) : (
          <div
            key={index}
            ref={(node) => {
              itemRefs.current[index] = node
            }}
            className={`context-menu-item ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}${item.reason ? ' context-menu-item--described' : ''}`}
            role={item.checked === undefined ? 'menuitem' : item.checkKind === 'radio' ? 'menuitemradio' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            tabIndex={index === current ? 0 : -1}
            aria-disabled={item.disabled || undefined}
            aria-labelledby={item.reason ? `${idBase}-${index}-label` : undefined}
            aria-describedby={item.reason ? `${idBase}-${index}-reason` : undefined}
            // The hint is hidden below, so the shortcut reaches assistive tech
            // as a property of the item rather than as part of its name – in
            // ARIA key names (`Meta+C`), not the display glyphs (`⌘C`).
            aria-keyshortcuts={toAriaKeyShortcuts(item.shortcut)}
            onClick={() => handleItemClick(item)}
            // One active item whichever device is in use: the pointer moves the
            // roving stop instead of painting a second highlight.
            onMouseMove={() => {
              if (index !== current) setActiveIndex(index)
            }}
            data-testid={item.testId}
          >
            {item.icon && (
              <span className="context-menu-icon" aria-hidden="true">
                {item.icon}
              </span>
            )}
            <span className="context-menu-label" id={item.reason ? `${idBase}-${index}-label` : undefined}>
              {item.label}
            </span>
            {item.shortcut && (
              <span className="context-menu-shortcut" aria-hidden="true">
                {item.shortcut}
              </span>
            )}
            {item.checked !== undefined && (item.checkKind !== 'radio' || item.radioMark === 'check') && (
              <span className="context-menu-check" aria-hidden="true">
                {item.checked && <Check size={16} strokeWidth={2} />}
              </span>
            )}
            {item.reason && (
              <span className="context-menu-reason" id={`${idBase}-${index}-reason`} data-testid={TEST_IDS.COMMENT_MENU_REASON}>
                {item.reason}
              </span>
            )}
          </div>
        )
      )}
    </div>
  )

  return createPortal(menu, portalRoot)
}
