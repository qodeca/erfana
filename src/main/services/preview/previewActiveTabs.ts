// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Which window's active tab is an HTML preview, as its renderer reports it.
 *
 * Main cannot tell from its live views alone: a page that failed or hangs is
 * hidden, and a tab whose page does not run ("Run HTML files" is off) has no
 * view at all. View > Reload must know, or it reloads Erfana's window over a
 * preview tab and closes the project.
 *
 * A window's record ends with its page: a reload of Erfana's window runs no
 * React cleanup, so the old page never says that its tab is gone.
 *
 * @module services/preview/previewActiveTabs
 */

/** The part of the reporting window's `webContents` this module listens to. */
export interface ActiveTabContents {
  on(event: 'did-navigate', listener: () => void): unknown
}

/** One tab's report: it became the active one, or stopped being it. */
export interface ActiveTabReport {
  readonly panelId: string
  readonly active: boolean
}

/** The record, one entry per window whose active tab is a preview. */
export interface PreviewActiveTabs {
  /** Take a report from the window `windowId`, whose page is `contents`. */
  report(windowId: number, contents: ActiveTabContents, report: ActiveTabReport): void
  /** The panel of the window's active tab when that is a preview, else `null`. */
  panelIn(windowId: number): string | null
  /** The window is gone. */
  forgetWindow(windowId: number): void
}

/** Build an empty record. */
export function createPreviewActiveTabs(): PreviewActiveTabs {
  const panels = new Map<number, string>()
  const heard = new WeakSet<ActiveTabContents>()
  return {
    report: (windowId, contents, { panelId, active }) => {
      if (!heard.has(contents)) {
        heard.add(contents)
        contents.on('did-navigate', () => panels.delete(windowId))
      }
      if (active) panels.set(windowId, panelId)
      // Two tabs trade places in either order: the one that leaves clears only its own entry.
      else if (panels.get(windowId) === panelId) panels.delete(windowId)
    },
    panelIn: windowId => panels.get(windowId) ?? null,
    forgetWindow: windowId => {
      panels.delete(windowId)
    }
  }
}
