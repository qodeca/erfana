// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2027 Qodeca sp. z o.o.
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
import { describe, expect, it } from 'vitest'
import { showWhenReady } from './showWhenReady'

/** A hidden window that counts how often it was shown. */
class FakeWindow extends EventEmitter {
  readonly webContents = new EventEmitter()
  shown = 0
  destroyed = false
  show(): void {
    this.shown += 1
  }
  isDestroyed(): boolean {
    return this.destroyed
  }
}

function hiddenWindow(): FakeWindow {
  const window = new FakeWindow()
  showWhenReady(window as unknown as BrowserWindow)
  return window
}

describe('showWhenReady', () => {
  it('keeps the window hidden until there is something to show', () => {
    expect(hiddenWindow().shown).toBe(0)
  })

  it('shows the window at its first drawn frame', () => {
    const window = hiddenWindow()
    window.emit('ready-to-show')
    expect(window.shown).toBe(1)
  })

  // Regression: without a graphics card the hidden window may never draw a frame, and the app ran with no window.
  it('shows the window when its page has loaded and no frame was drawn', () => {
    const window = hiddenWindow()
    window.webContents.emit('did-finish-load')
    expect(window.shown).toBe(1)
  })

  it('shows the window only once, so a later reload does not bring it to the front', () => {
    const window = hiddenWindow()
    window.webContents.emit('did-finish-load')
    window.emit('ready-to-show')
    window.webContents.emit('did-finish-load')
    window.emit('ready-to-show')
    expect(window.shown).toBe(1)
  })

  it('leaves a window alone that was closed while it loaded', () => {
    const window = hiddenWindow()
    window.destroyed = true
    window.webContents.emit('did-finish-load')
    expect(window.shown).toBe(0)
  })
})
