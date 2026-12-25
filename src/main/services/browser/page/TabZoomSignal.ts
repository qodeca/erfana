// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Tells that a tab's page zoom changed. Electron has no event for a zoom set by the app, so the page features
 * (`BrowserTabPage.applyZoom`) say it, and whoever keeps a place in the page – Select mode – listens.
 */
export class TabZoomSignal {
  private readonly listeners = new Set<() => void>()

  /** Hear every later change; returns the unsubscribe. */
  watch(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** The page has a new zoom. */
  changed(): void {
    for (const listener of [...this.listeners]) listener()
  }
}
