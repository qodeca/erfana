// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
import { describe, expect, it } from 'vitest'
import { isRightClick } from './rightClick'

describe('isRightClick', () => {
  it.each([
    ['the right button', { type: 'contextmenu', button: 2, ctrlKey: false }, true],
    ['Ctrl+click on a Mac', { type: 'contextmenu', button: 0, ctrlKey: true }, true],
    ['the event the Menu key fires', { type: 'contextmenu', button: 0, ctrlKey: false }, false],
    ['the press of the right button', { type: 'mousedown', button: 2, ctrlKey: false }, false],
    ['a click', { type: 'click', button: 0, ctrlKey: false }, false]
  ])('%s', (_name, event, expected) => {
    expect(isRightClick(event)).toBe(expected)
  })
})
