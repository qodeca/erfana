// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Keeps the active tab whole in the tab strip (DT-030).
 *
 * Dockview scrolls to a tab once, at the moment it becomes active. What changes
 * after that moved the tab out of view again: its name is drawn, a warning
 * badge widens a tab before it, the button for hidden tabs appears, a panel or
 * the window gets another size.
 *
 * @module DockLayout/hooks/useActiveTabInView
 */
import { useEffect } from 'react'
import { ACTIVE_TAB_CLASS, isTabInView, revealTab, TAB_OVERFLOW_BUTTON, TAB_STRIP, tabsOf } from '../tabStrip'

/** Dockview's own scrollbar, drawn under the tabs. */
const TAB_SCROLLBAR = '.dv-scrollbar-horizontal'

/**
 * Scroll to the active tab when it changes, and again after each change of
 * size – unless the user scrolled it away, which holds until a tab is activated.
 *
 * @param areaRef - The element dockview is rendered in
 */
export function useActiveTabInView(areaRef: React.RefObject<HTMLElement>): void {
  useEffect(() => {
    // Dockview makes its strip in its own effect; a child's effects run first, so it is here.
    const area = areaRef.current
    const strip = area?.querySelector(TAB_STRIP)
    const scroller = strip?.parentElement
    if (!area || !strip || !scroller) return undefined

    let follow = true
    const activeTab = (): Element | null => strip.querySelector(`:scope > .${ACTIVE_TAB_CLASS}`)
    /**
     * Dockview counts the hidden tabs when the strip scrolls or changes size, not when a tab does, so its number
     * went stale. No loop: a tab that is a rounding error too wide must not bring the button to a strip that
     * dockview itself says has room – dockview would take it away, and the strip would change size each time.
     */
    const recount = (): void => {
      const hasButton = area.querySelector(TAB_OVERFLOW_BUTTON) !== null
      if (hasButton || strip.scrollWidth > strip.clientWidth) strip.dispatchEvent(new Event('scroll'))
    }
    const reveal = (): void => {
      const tab = follow ? activeTab() : null
      if (tab) revealTab(strip, tab)
      recount()
    }

    const sizes = new ResizeObserver(reveal)
    const watchSizes = (): void => {
      sizes.disconnect()
      sizes.observe(strip)
      for (const tab of tabsOf(strip)) sizes.observe(tab)
    }
    const tabs = new MutationObserver((records) => {
      const activated = records.some(
        ({ type, target, oldValue }) =>
          type === 'attributes' &&
          target instanceof Element &&
          target.parentElement === strip &&
          target.classList.contains(ACTIVE_TAB_CLASS) &&
          !oldValue?.split(' ').includes(ACTIVE_TAB_CLASS)
      )
      if (activated) follow = true
      if (records.some(({ type, target }) => type === 'childList' && target === strip)) watchSizes()
      if (activated) reveal()
    })
    tabs.observe(strip, { childList: true, subtree: true, attributeFilter: ['class'], attributeOldValue: true })
    watchSizes()

    // The user's own scrolling: a wheel, or a drag of the scrollbar.
    const settle = (): void => {
      const tab = activeTab()
      follow = tab === null || isTabInView(strip, tab)
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Element && event.target.closest(TAB_SCROLLBAR)) {
        document.addEventListener('pointerup', settle, { once: true })
      }
    }
    // Added after dockview's own listener on the same element, so the strip has already moved.
    scroller.addEventListener('wheel', settle, { passive: true })
    scroller.addEventListener('pointerdown', onPointerDown)
    return () => {
      sizes.disconnect()
      tabs.disconnect()
      scroller.removeEventListener('wheel', settle)
      scroller.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('pointerup', settle)
    }
  }, [areaRef])
}
