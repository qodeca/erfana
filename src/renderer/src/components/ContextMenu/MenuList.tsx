// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The items of a menu and their keyboard contract (#530 plan slice 12 step 7,
 * QG A3, F13): one component for every host – the DOM host
 * (`DomMenuHost.tsx`), the hidden measure pass of `ContextMenu` and the menu
 * layer's page (`menuLayer/MenuSurface.tsx`) – so a menu has the same roles,
 * names, states and keys whichever process draws it.
 *
 * The contract `role="menu"` promises (issue #90, Menu card – decided):
 * - focus moves to the first item on open (or the last, or a given index);
 * - roving `tabindex`: the active item is `0`, every other `-1`;
 * - ↑ ↓ move with wrap-around, Home / End jump; separators are skipped,
 *   disabled items are NOT (they stay discoverable, `aria-disabled` only);
 * - Enter / Space activate (a fresh press only; a disabled item does nothing);
 * - a printable key jumps to the next item starting with it (typeahead);
 * - Tab closes (`onTab`); Escape is the host's: the DOM host takes it from
 *   the shared overlay stack, the layer passes `onEscape`;
 * - the pointer and the keyboard share one active item.
 *
 * It renders the list only – no portal, no placement, no focus return.
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { Check } from 'lucide-react'
import { TEST_IDS } from '../../constants/testids'
import { toAriaKeyShortcuts } from './ariaKeyShortcuts'
import { firstItem, lastItem, stepFrom } from './menuItemSteps'

/** Typed characters within this many ms extend one typeahead search. */
export const TYPEAHEAD_RESET_MS = 800

/** What the list draws for one entry. */
export interface MenuListEntry {
  readonly label: string
  readonly icon?: ReactNode
  readonly danger?: boolean
  readonly separator?: boolean
  readonly disabled?: boolean
  readonly shortcut?: string
  readonly testId?: string
  readonly reason?: string
  readonly checked?: boolean
  readonly checkKind?: 'checkbox' | 'radio'
  readonly radioMark?: 'icon' | 'check'
}

/** Which item takes focus first. */
export type MenuInitialFocus = 'first' | 'last' | 'none' | number

export interface MenuListProps {
  readonly items: readonly MenuListEntry[]
  readonly ariaLabel?: string
  readonly initialFocus?: MenuInitialFocus
  /** An enabled item was activated (click, Enter or Space). */
  readonly onActivate: (index: number) => void
  /** Tab was pressed and the menu is dismissible. */
  readonly onTab: () => void
  /** Escape was pressed; only a host that owns Escape itself passes it (the layer). */
  readonly onEscape?: () => void
  /** `false` while the caller works on a chosen item: Tab and Escape do nothing. Default `true`. */
  readonly dismissible?: boolean
  /** Move real DOM focus to the roving item (not in a measure pass). Default `true`. */
  readonly takeFocus?: boolean
  readonly menuRef: RefObject<HTMLDivElement>
  readonly containerTestId?: string
  readonly className?: string
  readonly style?: CSSProperties
  /** Hidden from assistive tech (a measure pass). */
  readonly ariaHidden?: boolean
}

/**
 * Add a typed key to the typeahead buffer, starting it afresh after a pause of
 * more than {@link TYPEAHEAD_RESET_MS}. It reads the clock, so it only runs
 * from a key handler, never during render.
 */
function extendTypeahead(buffer: { text: string; at: number }, key: string): string {
  const now = Date.now()
  buffer.text = now - buffer.at > TYPEAHEAD_RESET_MS ? key : buffer.text + key
  buffer.at = now
  return buffer.text.toLowerCase()
}

/** The item the roving stop starts on. */
export function initialIndex(items: readonly MenuListEntry[], focus: MenuInitialFocus): number {
  if (focus === 'last') return lastItem(items)
  if (focus === 'none') return -1
  if (typeof focus === 'number') return items[focus] !== undefined && items[focus].separator !== true ? focus : firstItem(items)
  return firstItem(items)
}

function itemRole(item: MenuListEntry): 'menuitem' | 'menuitemradio' | 'menuitemcheckbox' {
  if (item.checked === undefined) return 'menuitem'
  return item.checkKind === 'radio' ? 'menuitemradio' : 'menuitemcheckbox'
}

/**
 * Renders the menu's list with its keyboard contract.
 *
 * @param props - {@link MenuListProps}
 * @returns The `role="menu"` element
 */
export function MenuList({
  items,
  ariaLabel,
  initialFocus = 'first',
  onActivate,
  onTab,
  onEscape,
  dismissible = true,
  takeFocus = true,
  menuRef,
  containerTestId,
  className,
  style,
  ariaHidden
}: MenuListProps): JSX.Element {
  // Unique per menu, so the label and reason ids of two menus never clash.
  const idBase = `cm${useId().replace(/[^\w-]/g, '')}`
  const itemRefs = useRef<Array<HTMLDivElement | null>>([])
  const [activeIndex, setActiveIndex] = useState(() => initialIndex(items, initialFocus))
  // A parent may rebuild `items` while the menu is open (the tab menu recounts
  // its tabs): never let the roving stop sit on a separator or past the end.
  const current =
    activeIndex >= 0 && activeIndex < items.length && items[activeIndex].separator !== true
      ? activeIndex
      : initialFocus === 'none' && activeIndex < 0
        ? -1
        : firstItem(items)
  const typeahead = useRef({ text: '', at: 0 })

  // Real DOM focus follows the roving stop; the first run is "focus moves into the menu on open".
  useEffect(() => {
    if (!takeFocus) return
    const target = current >= 0 ? itemRefs.current[current] : menuRef.current
    if (target && document.activeElement !== target) target.focus({ preventScroll: true })
  }, [current, takeFocus, menuRef])

  const activate = (index: number): void => {
    const item = items[index]
    if (item !== undefined && item.separator !== true && item.disabled !== true) onActivate(index)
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
      if (item.separator !== true && item.label.toLowerCase().startsWith(wanted)) return at
    }
    return current
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // Shortcuts with a modifier (Cmd+S, Ctrl+W) are not the menu's to take.
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape') {
      // The DOM host's Escape belongs to the shared overlay stack (capture phase).
      if (onEscape === undefined) return
      event.preventDefault()
      event.stopPropagation()
      if (dismissible) onEscape()
      return
    }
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
        if (current >= 0) activate(current)
        return
      case 'Tab':
        // A menu is modal to the keyboard while open: Tab closes it rather
        // than walking out into the page behind it.
        event.preventDefault()
        event.stopPropagation()
        if (dismissible) onTab()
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

  return (
    <div
      ref={menuRef}
      className={className ? `context-menu ${className}` : 'context-menu'}
      role="menu"
      aria-label={ariaLabel}
      aria-hidden={ariaHidden || undefined}
      // Focusable only so an EMPTY menu can still hold focus; with items the roving stop is always an item.
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      data-testid={containerTestId ?? TEST_IDS.CONTEXT_MENU}
      style={style}
    >
      {items.map((item, index) =>
        item.separator === true ? (
          <div key={index} className="context-menu-separator" role="separator" data-testid={TEST_IDS.CONTEXT_MENU_SEPARATOR} />
        ) : (
          <div
            key={index}
            ref={(node) => {
              itemRefs.current[index] = node
            }}
            className={`context-menu-item ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}${item.reason ? ' context-menu-item--described' : ''}`}
            role={itemRole(item)}
            aria-checked={item.checked}
            tabIndex={index === current ? 0 : -1}
            aria-disabled={item.disabled || undefined}
            aria-labelledby={item.reason ? `${idBase}-${index}-label` : undefined}
            aria-describedby={item.reason ? `${idBase}-${index}-reason` : undefined}
            // The hint is hidden below, so the shortcut reaches assistive tech as a property of the item rather
            // than as part of its name – in ARIA key names (`Meta+C`), not the display glyphs (`⌘C`).
            aria-keyshortcuts={toAriaKeyShortcuts(item.shortcut)}
            onClick={() => activate(index)}
            // One active item whichever device is in use: the pointer moves the roving stop instead of painting a second highlight.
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
}
