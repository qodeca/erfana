// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * Page full screen on the `<webview>` page host (engine plan A9, G-18; engine fix 6).
 *
 * A guest has no frame in the window's document, so Blink cannot make the `<webview>` element full
 * screen when the page goes full screen. Fix 6 mirrors it: the guest's browser side emits
 * `-will-enter-html-full-screen` to the element, and the element calls `requestFullscreen()` in the
 * main window. That request is the WINDOW's own – it goes through the default session's permission
 * handlers, which deny `fullscreen` (and the `automatic-fullscreen` check Chromium 160 consults even
 * with a gesture, `electron-46-breaking-changes.md` row 46-11) to every page Erfana owns. Without a
 * grant the element never goes full screen and the page stays in its panel.
 *
 * So the window may go full screen only while one of its own guests is in page full screen: the
 * guest emits `enter-html-full-screen` in the same browser task that grants the window full screen,
 * before the element's request (sent from the window's renderer afterwards) arrives; `leave-html-full-screen`
 * and the guest's end take the grant back. Erfana's own UI never asks for full screen, so the window
 * gains nothing it could use otherwise. The guest's own request is decided by the tab's session
 * (`permissions/BrowserSite.ts`, 025-FR-019 notice) as on the native view.
 */

/** What the grants need of a guest. */
export interface FullscreenGuest {
  readonly id: number
  on(event: 'enter-html-full-screen' | 'leave-html-full-screen' | 'destroyed', listener: () => void): unknown
}

export class HostFullscreenGrants {
  /** Per window `webContents` id: its guests in page full screen now. */
  private readonly byHost = new Map<number, Set<number>>()

  /** Follow `guest`, attached to the window whose `webContents` id is `hostId`. */
  watch(hostId: number, guest: FullscreenGuest): void {
    const guestId = guest.id
    guest.on('enter-html-full-screen', () => this.set(hostId, guestId, true))
    guest.on('leave-html-full-screen', () => this.set(hostId, guestId, false))
    guest.on('destroyed', () => this.set(hostId, guestId, false))
  }

  /** Whether the window `webContents` `hostId` may go full screen now: one of its guests is in page full screen. */
  allows(hostId: number): boolean {
    return (this.byHost.get(hostId)?.size ?? 0) > 0
  }

  private set(hostId: number, guestId: number, on: boolean): void {
    const guests = this.byHost.get(hostId) ?? new Set<number>()
    if (on) guests.add(guestId)
    else guests.delete(guestId)
    if (guests.size > 0) this.byHost.set(hostId, guests)
    else this.byHost.delete(hostId)
  }
}

/** The process's grants: one per main process, like the attach guard that feeds them. */
export const hostFullscreenGrants = new HostFullscreenGrants()
