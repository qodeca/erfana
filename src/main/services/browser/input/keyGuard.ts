// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * The key guard of one main window on the `<webview>` engine (engine plan A4, L10;
 * `docs/engine/plan/04-security.md` § 4.6, threat T10, attack rows G-16 and G-17).
 *
 * Keys typed for Erfana must never land in a page. Chromium fix 2 hands focus back to the window
 * when Erfana moves it by script (measured 20/20 on all three OS, `docs/engine/a0-design-notes.md`
 * § 6); this guard is the second line, in main, where a page cannot reach it:
 *
 * - **Claimed** (the start state): every key event the window's guests get is dropped in their
 *   `before-input-event`, before the page sees it. The window claims again
 *   (`browser-tab:claimFocus`) whenever focus moves from a page to one of Erfana's own controls –
 *   the find row, the address bar, the palette, a dialog – by a click, a key or a script.
 * - **Released** only by something a page cannot fake: a real mouse press in one of the window's
 *   pages (`before-mouse-event`), Erfana itself focusing a page (`browser-tab:focusPage`: a load
 *   from the address bar, or a real press on a page that the engine gave to the window –
 *   `pageHostLayer.ts`, #721), or a real Tab / Shift+Tab in the window that moves focus into a page
 *   (the window's `before-input-event`, then that guest's `focus`, with no other key between).
 * - A page that pulls focus to itself (`focus()` in a loop) releases nothing: what the user types
 *   meanwhile is dropped, not given to the page.
 *
 * While an Erfana dialog is open, focus is in the dialog, so the window holds the claim; its
 * backdrop covers the page area, so no page press can release it.
 */
import type { PreventableEvent } from './browserKeyRouter'
import { logger } from '../../LoggingService'

/** The fields of `before-input-event`'s input read here. */
export interface GuardKeyInput {
  readonly type: string
  readonly key: string
  readonly control?: boolean
  readonly alt?: boolean
  readonly meta?: boolean
}

type KeyListener = (event: PreventableEvent, input: GuardKeyInput) => void
type MouseListener = (event: unknown, mouse: { readonly type: string }) => void
type Listener = (...args: never[]) => void

/** The part of a guest `webContents` the guard needs. */
export interface GuardedGuest {
  readonly id: number
  prependListener(event: 'before-input-event', listener: KeyListener): unknown
  on(event: 'before-mouse-event', listener: MouseListener): unknown
  on(event: 'focus', listener: () => void): unknown
  removeListener(event: string, listener: Listener): unknown
}

/** The part of the main window's `webContents` the guard needs. */
export interface GuardedWindow {
  on(event: 'before-input-event', listener: KeyListener): unknown
  removeListener(event: 'before-input-event', listener: KeyListener): unknown
}

/** Why the guard let the window's pages have keys again. */
export type KeyGuardRelease = 'page click' | 'app focus' | 'tab key'

/** One main window's guard over the keys its `<webview>` pages get. */
export class WindowKeyGuard {
  private claimed = true
  /** A real Tab or Shift+Tab was the window's last key: the next guest focus is the user moving into a page. */
  private tabPressed = false
  private dropped = 0
  /** What the claim in force came from: the start state, or the window ({@link claim}). */
  private since: 'start' | 'claim' = 'start'
  private readonly onWindowKey: KeyListener = (_event, input) => {
    if (input.type !== 'keyDown') return
    this.tabPressed = input.key === 'Tab' && input.control !== true && input.alt !== true && input.meta !== true
  }

  constructor(private readonly window: GuardedWindow) {
    window.on('before-input-event', this.onWindowKey)
  }

  /** Whether the window's pages get no keys now. */
  isClaimed(): boolean {
    return this.claimed
  }

  /** Erfana's own control has focus: the window's pages get no keys until a release. */
  claim(): void {
    if (!this.claimed) logger.debug('Browser key guard claimed for Erfana')
    if (!this.claimed) this.since = 'claim'
    this.claimed = true
    this.tabPressed = false
  }

  /** The window's pages may have keys again, for `why`. */
  release(why: KeyGuardRelease): void {
    if (!this.claimed) return
    this.claimed = false
    this.tabPressed = false
    if (this.dropped > 0) logger.info('Browser key guard dropped page keys while Erfana held focus', { dropped: this.dropped, released: why })
    this.dropped = 0
  }

  /** Guard `guest`, a `<webview>` page of this window; returns the undo. */
  watch(guest: GuardedGuest): () => void {
    const onKey: KeyListener = (event, input) => {
      if (!this.claimed) return
      event.preventDefault()
      if (input.type !== 'keyDown') return
      // Said at the first one: the release says how many, and may never come.
      if (this.dropped === 0) logger.info('Browser key guard drops the keys of a page', { since: this.since })
      this.dropped += 1
    }
    const onMouse: MouseListener = (_event, mouse) => {
      if (mouse.type === 'mouseDown') this.release('page click')
    }
    const onFocus = (): void => {
      if (this.tabPressed) this.release('tab key')
    }
    guest.prependListener('before-input-event', onKey)
    guest.on('before-mouse-event', onMouse)
    guest.on('focus', onFocus)
    return () => {
      guest.removeListener('before-input-event', onKey as Listener)
      guest.removeListener('before-mouse-event', onMouse as Listener)
      guest.removeListener('focus', onFocus as Listener)
    }
  }

  dispose(): void {
    this.window.removeListener('before-input-event', this.onWindowKey)
  }
}

/** The key guards of every window, made at a window's first `<webview>` page (engine plan A4). */
export class WindowKeyGuards {
  private readonly guards = new Map<number, WindowKeyGuard>()

  /** Put `guest` under window `windowId`'s guard; returns its undo, or `null` when `window` is gone. */
  watch(windowId: number, window: GuardedWindow & { isDestroyed(): boolean }, guest: GuardedGuest): (() => void) | null {
    let guard = this.guards.get(windowId)
    if (guard === undefined) {
      if (window.isDestroyed()) return null
      guard = new WindowKeyGuard(window)
      this.guards.set(windowId, guard)
    }
    return guard.watch(guest)
  }

  claim(windowId: number): void {
    this.guards.get(windowId)?.claim()
  }

  release(windowId: number, why: KeyGuardRelease): void {
    this.guards.get(windowId)?.release(why)
  }

  /** Whether `windowId`'s pages get no keys now; `null` without a guard. */
  isClaimed(windowId: number): boolean | null {
    return this.guards.get(windowId)?.isClaimed() ?? null
  }

  dispose(windowId: number): void {
    this.guards.get(windowId)?.dispose()
    this.guards.delete(windowId)
  }
}
