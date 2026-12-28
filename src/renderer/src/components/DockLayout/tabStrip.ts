// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** Dockview's tab strip as the DOM shows it: dockview has no API for what is in view. */

/** The scrolling row that holds the tabs, in panel order. */
export const TAB_STRIP = '.dv-tabs-container'
/** The class dockview gives the active tab. */
export const ACTIVE_TAB_CLASS = 'dv-active-tab'
/** The "N tabs do not fit" button at the end of the strip. */
export const TAB_OVERFLOW_BUTTON = '.dv-tabs-overflow-dropdown-root'

/** The strip's tabs, in panel order. */
export function tabsOf(strip: Element): HTMLElement[] {
  return Array.from(strip.children).filter((child): child is HTMLElement => child instanceof HTMLElement)
}

/** Whether the whole tab is in view. */
export function isTabInView(strip: Element, tab: Element): boolean {
  const room = strip.getBoundingClientRect()
  const box = tab.getBoundingClientRect()
  return box.left >= room.left && box.right <= room.right
}

/**
 * Scroll the strip just enough to show the whole tab; its start wins when the
 * tab is wider than the strip. Whole pixels, rounded outward: a fraction left
 * outside would still count as hidden.
 */
export function revealTab(strip: Element, tab: Element): void {
  const room = strip.getBoundingClientRect()
  if (room.width === 0) return
  const box = tab.getBoundingClientRect()
  if (box.left < room.left || box.width > room.width) strip.scrollLeft -= Math.ceil(room.left - box.left)
  else if (box.right > room.right) strip.scrollLeft += Math.ceil(box.right - room.right)
}
