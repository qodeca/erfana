// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/**
 * A press that started in Erfana's window and was released over a `<webview>` page (engine plan A10; G-27's
 * stuck tree drag, the "tab drag blocked" spike defect).
 *
 * On the own engine the release of such a press goes to the page under the pointer, not to the window where the
 * press began, and marking the pages click-through (`pageHostLayer.css`) does not change that for real input
 * (measured: a project-tree drag let go over a page – the page saw `pointerup`, the window never did, so the tree's
 * drag stayed open with its picture on screen). So main catches the release: a `mouseUp` reaching a page that saw
 * no `mouseDown` since its last release belongs to a press that started elsewhere. The page never gets it, and the
 * window gets it instead, at the same screen point; while Erfana's press runs the pages are click-through in the
 * window's own document (`pageHostDrags.ts`), so it lands on Erfana's element under the page and the press ends
 * where it was let go, as over any other part of the window. A page's own press and release (a click, a text
 * selection, a drag inside the page) are untouched.
 */

import { screen } from 'electron'

/** The fields of Electron's `before-mouse-event` input read here. */
export interface StrayMouseInput {
  readonly type: string
  readonly button?: 'left' | 'middle' | 'right'
  readonly globalX?: number
  readonly globalY?: number
}

type StrayListener = (event: { preventDefault(): void }, input: StrayMouseInput) => void

/** What is needed of the page. */
export interface StrayGuest {
  on(event: 'before-mouse-event', listener: StrayListener): unknown
  removeListener(event: 'before-mouse-event', listener: StrayListener): unknown
}

/** What is needed of the window: where its content is on screen, its zoom, and a way to give it a mouse event. */
export interface StrayHost {
  isDestroyed(): boolean
  getContentBounds(): { x: number; y: number }
  readonly webContents: {
    isDestroyed(): boolean
    getZoomFactor(): number
    sendInputEvent(input: { type: 'mouseUp'; x: number; y: number; button: 'left' | 'middle' | 'right'; clickCount: number }): void
  }
}

/**
 * Hand every stray release on `guest` to `host` until the returned undo. `cursor` is the pointer on screen (DIP),
 * used when the event carries no screen point.
 */
export function handStrayReleasesToWindow(guest: StrayGuest, host: StrayHost, cursor: () => { x: number; y: number } = () => screen.getCursorScreenPoint()): () => void {
  const pressed = new Set<string>()
  const listener: StrayListener = (event, input) => {
    const button = input.button ?? 'left'
    if (input.type === 'mouseDown') {
      pressed.add(button)
      return
    }
    if (input.type !== 'mouseUp') return
    if (pressed.delete(button)) return
    event.preventDefault()
    if (host.isDestroyed() || host.webContents.isDestroyed()) return
    const at = input.globalX !== undefined && input.globalY !== undefined && (input.globalX !== 0 || input.globalY !== 0)
      ? { x: input.globalX, y: input.globalY }
      : cursor()
    const origin = host.getContentBounds()
    const zoom = host.webContents.getZoomFactor() || 1
    host.webContents.sendInputEvent({
      type: 'mouseUp',
      x: Math.round((at.x - origin.x) / zoom),
      y: Math.round((at.y - origin.y) / zoom),
      button,
      clickCount: 1
    })
  }
  guest.on('before-mouse-event', listener)
  return () => void guest.removeListener('before-mouse-event', listener)
}
