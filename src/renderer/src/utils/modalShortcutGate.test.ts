// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
/** No app shortcut acts behind a modal dialog; the dialog itself still gets every key (DT-066). */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { installModalShortcutGate } from './modalShortcutGate'
import { registerOverlay, resetOverlayStackForTests } from './overlayStack'

const shortcut = vi.fn()

/** Put a surface on the stack and return it. */
function open(modal: boolean): HTMLElement {
  const element = document.createElement('div')
  document.body.append(element)
  registerOverlay({ ref: { current: element }, zIndex: 1, modal, getEscapeHandler: () => null })
  return element
}

/** Press a key on `target`; true when its default was stopped. */
function press(target: Element, init: KeyboardEventInit): boolean {
  return !target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
}

describe('modal shortcut gate', () => {
  beforeAll(() => {
    installModalShortcutGate()
    window.addEventListener('keydown', shortcut)
  })
  afterAll(() => window.removeEventListener('keydown', shortcut))
  afterEach(() => {
    resetOverlayStackForTests()
    document.body.replaceChildren()
    shortcut.mockClear()
  })

  it('lets shortcuts through with nothing open, or only a menu', () => {
    press(document.body, { key: 'j', metaKey: true })
    press(open(false), { key: 'j', metaKey: true })
    expect(shortcut).toHaveBeenCalledTimes(2)
  })

  it('ends a chord after the dialog had it, and leaves its default alone', () => {
    const dialog = open(true)
    const inDialog = vi.fn()
    dialog.addEventListener('keydown', inDialog)
    expect(press(dialog, { key: 'j', metaKey: true })).toBe(false)
    expect(press(dialog, { key: 'q', metaKey: true })).toBe(false)
    expect(inDialog).toHaveBeenCalledTimes(2)
    expect(shortcut).not.toHaveBeenCalled()
  })

  it('keeps close and reload from the app menu', () => {
    const dialog = open(true)
    expect(press(dialog, { key: 'w', ctrlKey: true })).toBe(true)
    expect(press(dialog, { key: 'R', ctrlKey: true, shiftKey: true })).toBe(true)
  })

  it('lets a key with no Cmd or Ctrl through', () => {
    press(open(true), { key: 'F10', shiftKey: true })
    expect(shortcut).toHaveBeenCalledTimes(1)
  })
})
