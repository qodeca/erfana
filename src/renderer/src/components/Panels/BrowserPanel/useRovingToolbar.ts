// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * A roving tabindex for a `role="toolbar"` element (#508; Toolbar card,
 * proposed – "The keyboard contract"): the toolbar is one Tab stop, and the
 * arrow keys move between its controls.
 *
 * - **One stop.** Exactly one control has `tabindex="0"` – the one last
 *   focused (by any means: a click, F6, Cmd/Ctrl+L), else the first – and
 *   every other control `-1`, so Tab enters the toolbar once and leaves it
 *   with the next press.
 * - **← / →** move to the previous / next control and wrap at both ends;
 *   **Home / End** go to the first / last.
 * - **Skipped:** natively `disabled` controls (an `aria-disabled` one is
 *   reached, as the card asks) and hidden ones – `hidden`, `inert`,
 *   `display: none` or `visibility: hidden` (a tool folded into More).
 * - **A text field keeps its own keys** (←, →, Home, End move the caret);
 *   Tab leaves it, as from any control. It never holds the one stop: its
 *   arrows are the caret's, so a toolbar entered there could not be walked
 *   (QG-8 UX-01). The stop stays on the control focused before it, else the
 *   first control that is not a text field.
 *
 * The controls are re-read whenever the toolbar's DOM changes (a control
 * appears, disables, folds), so the one stop always names a control that
 * can take focus.
 */
import { useEffect } from 'react'

/** The controls a toolbar holds. */
const CONTROL = 'button, input:not([type="hidden"]), textarea, select, [data-roving-item]'

/** The keys the toolbar moves on. */
const MOVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Input types whose caret moves on ←, →, Home and End. */
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'password', 'number', ''])

/** Whether `element` edits text, so the arrow keys are its own. */
export function isTextField(element: Element): boolean {
  if (element instanceof HTMLTextAreaElement) return true
  if (element instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(element.type)
  return element instanceof HTMLElement && element.isContentEditable === true
}

/** Whether `element` or an ancestor up to `container` hides it from focus. */
function isHidden(element: HTMLElement, container: HTMLElement): boolean {
  if (getComputedStyle(element).visibility === 'hidden') return true
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    if (node.hidden || node.inert || getComputedStyle(node).display === 'none') return true
    if (node === container) break
  }
  return false
}

/**
 * The controls of `container` that can take focus now, in DOM order.
 *
 * @param container - The toolbar element
 * @returns Its reachable controls
 */
export function toolbarControls(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(CONTROL)].filter(
    control => !(control as HTMLButtonElement).disabled && !isHidden(control, container)
  )
}

/**
 * Runs the roving tabindex of `container`.
 *
 * @param container - The `role="toolbar"` element, or `null` while it is not mounted (nothing runs)
 */
export function useRovingToolbar(container: HTMLElement | null): void {
  useEffect(() => {
    if (container === null) return
    /** The control last focused in the toolbar; until one is, the stop follows the first control. */
    let current: HTMLElement | null = null

    /** One control at tabindex 0 – the last focused while it can take focus, else the first. */
    const sync = (): HTMLElement[] => {
      const controls = toolbarControls(container)
      if (current !== null && !controls.includes(current)) current = null
      const stop = current ?? controls.find(control => !isTextField(control)) ?? controls[0] ?? null
      for (const control of container.querySelectorAll<HTMLElement>(CONTROL)) {
        // Written as the attribute, even where the default already is 0, so `[tabindex="0"]` names the stop.
        const tabIndex = control === stop ? '0' : '-1'
        if (control.getAttribute('tabindex') !== tabIndex) control.setAttribute('tabindex', tabIndex)
      }
      return controls
    }

    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.matches(CONTROL)) return
      if (!isTextField(target)) current = target
      sync()
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || !MOVE_KEYS.has(event.key)) return
      const target = event.target
      if (!(target instanceof HTMLElement) || !container.contains(target) || isTextField(target)) return
      const controls = sync()
      const at = controls.indexOf(target)
      if (at === -1 || controls.length === 0) return
      const last = controls.length - 1
      const next =
        event.key === 'Home' ? 0 : event.key === 'End' ? last : event.key === 'ArrowRight' ? (at === last ? 0 : at + 1) : at === 0 ? last : at - 1
      event.preventDefault()
      controls[next].focus()
    }

    sync()
    // A control that appears, goes, disables or folds changes which one can hold the stop.
    const observer = new MutationObserver(() => sync())
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'inert', 'class', 'style', 'data-fold']
    })
    container.addEventListener('focusin', onFocusIn)
    container.addEventListener('keydown', onKeyDown)
    return () => {
      observer.disconnect()
      container.removeEventListener('focusin', onFocusIn)
      container.removeEventListener('keydown', onKeyDown)
    }
  }, [container])
}
