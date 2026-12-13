// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Test ids of the built-in browser's renderer UI (spec 025, commit 17). Kept
 * beside the components rather than in `constants/testids.ts`, which the
 * max-lines ratchet holds at its size. Controls are found by role and name;
 * these ids name only what has neither.
 */
export const BROWSER_TEST_IDS = {
  /** A browser panel's root; `data-browser-tab-id` carries main's tab id once known. */
  PANEL: 'browser-panel',
  /** The element the page's native view covers exactly. */
  PAGE_PLACEHOLDER: 'browser-page-placeholder',
  /** A browser editor tab's root in the tab strip. */
  EDITOR_TAB: 'browser-editor-tab',
  /** The refused-address message under the navigation row. */
  REFUSED: 'browser-refused-address',
  /** The strip above the page: refused address and site prompts. */
  STRIP: 'browser-strip',
  /** The tab's polite announcement region. */
  STRIP_ANNOUNCER: 'browser-strip-announcer',
  /** The find row. */
  FIND_ROW: 'browser-find-row',
  /** The address bar's chips. */
  /** A browser popup's origin strip (its own window). */
  POPUP_STRIP: 'browser-popup-strip',
  /** The pick row under the navigation row. */
  PICK_ROW: 'browser-pick-row',
  /** The status bar at the bottom of the tab (#508); each item carries `data-status-item`. */
  STATUS_BAR: 'browser-status-bar',
  /** The tab's one `role="toolbar"`: the navigation row and the pick row (#508). */
  TOOLBAR: 'browser-toolbar',
  /** The tab's hidden polite region for pick and send (design § Announcements, M-45). */
  PICK_ANNOUNCER: 'browser-pick-announcer',
  /** The tab's hidden polite region for page-width changes (design § Announcements, #499 addition). */
  WIDTH_ANNOUNCER: 'browser-width-announcer',
  /** A toolbar or status-bar tooltip, drawn inside the pick row's or the status bar's band (025-AC-065). */
  TOOLBAR_TOOLTIP: 'browser-toolbar-tooltip',
  /** The page's still image in the page area. */
  STILL: 'browser-still-image',
  /** The Select menu (#509); each item is `browser-select-menu-{action}`. */
  SELECT_MENU: 'browser-select-menu',
  /** The in-panel prompt dialog of Ask…, Change…, Prompt… and a guard after Explain (#509, plan D9). */
  SELECT_DIALOG: 'browser-select-dialog'
} as const
