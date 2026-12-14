// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * Keyboard focus and a browser tab's page view going in and out of its
 * window (spec 025, 025-FR-051; ADR 0011 decisions 3 and 16).
 *
 * - **Only a shown page can take focus.** A request made while the page is
 *   out of its window – the still image of a closing Select menu, prompt
 *   dialog or other Erfana surface still covers the page area, or the page
 *   lost focus as it was taken out – waits and is fulfilled when the page is
 *   shown again, once.
 * - **A waiting request is dropped as soon as focus goes anywhere else**, so
 *   a remote page never takes the keyboard back from where the user went
 *   (delta review F-01, SEC-001):
 *   - the tab's toolbar or strip reports focus, a new pick's menu opens, or
 *     the caller says so otherwise ({@link TabPageFocus.cancel});
 *   - a key press (not an auto-repeat) or a mouse press reaches Erfana's own
 *     window – the terminal, an editor, another tab's header, a menu
 *     shortcut that switches panels or editor tabs;
 *   - Erfana's window loses focus – to another page view (a browser tab, an
 *     HTML preview) or to another app;
 *   - a hide reaches the waiting page;
 *   - {@link PENDING_FOCUS_LIMIT_MS} passes – the backstop for a hide
 *     nobody typed or clicked for (an agent opening a file, say).
 * - **A page taken out of its window keeps no keyboard.** Focus left in a
 *   page nobody can see would swallow keys: the surface Erfana draws over its
 *   still image – the prompt-actions panel, a menu – takes them instead.
 */
import type { Clock, TimerHandle } from '../../../../shared/clock'
import type { TabHost } from '../BrowserTab'
import type { FocusDropReason } from './focusDropLog'
import type { FocusSource } from './focusSourceLog'

/**
 * How long a request waits for its page to show before it is dropped. A covering surface closes and the page
 * comes back within a few frames; a page still hidden after this went away for a reason of its own.
 */
export const PENDING_FOCUS_LIMIT_MS = 2000

/** The page `webContents` surface focus needs. */
export interface FocusableContents {
  focus(): void
  isFocused(): boolean
  isDestroyed(): boolean
}

type Listener = (...args: unknown[]) => void

/** The window `webContents` surface a waiting request listens to: Erfana's own input and focus. */
export interface WindowInputContents {
  focus(): void
  isDestroyed(): boolean
  on(event: string, listener: Listener): unknown
  removeListener(event: string, listener: Listener): unknown
}

export interface TabPageFocusDeps {
  readonly contents: FocusableContents
  readonly host: Pick<TabHost, 'isDestroyed' | 'isFocused'> & { readonly webContents: WindowInputContents }
  /** Whether the page view is in its window now. */
  readonly isShown: () => boolean
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>
  /**
   * Called when a request comes to nothing (`page/focusDropLog.ts`): the page is gone, focus did not take, or a
   * waiting request reached its time limit with the page still out of its window. A request dropped because the
   * user went elsewhere is expected and is not reported.
   */
  readonly onDrop?: (level: 'info' | 'warn', reason: FocusDropReason, context?: Readonly<Record<string, boolean>>) => void
  /** Called just before this module moves focus into the page (`page/focusSourceLog.ts`): now, or as it is shown. */
  readonly onFocus?: (source: Extract<FocusSource, 'request' | 'shown'>) => void
}

/** The fields of Electron's `before-input-event` and `before-mouse-event` inputs read here. */
interface WindowInput {
  readonly type?: unknown
  readonly isAutoRepeat?: unknown
}

/** Whether `input` is the user starting something in Erfana's window: a key or a mouse button going down. */
function isPress(input: WindowInput | undefined): boolean {
  const type = input?.type
  if (type === 'mouseDown') return true
  return (type === 'keyDown' || type === 'rawKeyDown') && input?.isAutoRepeat !== true
}

export class TabPageFocus {
  /** Stops the waiting request's listeners and time limit; null while nothing waits. */
  private stopWaiting: (() => void) | null = null

  constructor(private readonly deps: TabPageFocusDeps) {}

  /** Whether a request waits for the page to show. */
  get waiting(): boolean {
    return this.stopWaiting !== null
  }

  /** Focus the page now, or – while it is out of its window – once it is shown again. */
  request(): void {
    const { contents, host, onDrop } = this.deps
    if (contents.isDestroyed()) {
      onDrop?.('info', 'destroyed')
      return
    }
    if (!this.deps.isShown()) {
      if (!this.waiting) this.wait()
      return
    }
    this.cancel()
    this.deps.onFocus?.('request')
    contents.focus()
    if (contents.isFocused()) return
    onDrop?.('warn', 'not-taken', { windowFocused: !host.isDestroyed() && host.isFocused() })
  }

  /** Drop a request still waiting for the page to show: focus moved elsewhere first. */
  cancel(): void {
    const stop = this.stopWaiting
    this.stopWaiting = null
    stop?.()
  }

  /** The page view went into (`true`) or out of (`false`) its window. */
  shownChanged(shown: boolean): void {
    const { contents, host } = this.deps
    const waiting = this.waiting
    this.cancel()
    if (contents.isDestroyed()) return
    if (shown) {
      if (!waiting) return
      this.deps.onFocus?.('shown')
      contents.focus()
      return
    }
    if (contents.isFocused() && !host.isDestroyed()) host.webContents.focus()
  }

  /** Start waiting: listen for focus going elsewhere, and start the time limit. */
  private wait(): void {
    const { host, clock } = this.deps
    const timer: TimerHandle = clock.setTimeout(() => {
      this.cancel()
      this.deps.onDrop?.('info', 'detached')
    }, PENDING_FOCUS_LIMIT_MS)
    const window = host.isDestroyed() || host.webContents.isDestroyed() ? null : host.webContents
    const onInput = ((_event: unknown, input: WindowInput | undefined) => {
      if (isPress(input)) this.cancel()
    }) as Listener
    const onBlur = (): void => this.cancel()
    window?.on('before-input-event', onInput)
    window?.on('before-mouse-event', onInput)
    window?.on('blur', onBlur)
    this.stopWaiting = () => {
      clock.clearTimeout(timer)
      if (window === null || window.isDestroyed()) return
      window.removeListener('before-input-event', onInput)
      window.removeListener('before-mouse-event', onInput)
      window.removeListener('blur', onBlur)
    }
  }
}
