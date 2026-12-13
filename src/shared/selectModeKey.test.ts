// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The one Select-mode shortcut rule (#507 "Keys"; plan D16), held in step with
 * the built-in browser's `pick` binding.
 */
import { describe, expect, it } from 'vitest'
import { matchBrowserKey, type BrowserKeyInput } from './browser/browserKeys'
import { matchSelectModeKey, selectModeKeyFromDomEvent, type SelectModeKeyInput } from './selectModeKey'

type Mods = Partial<Pick<SelectModeKeyInput, 'meta' | 'control' | 'alt' | 'shift' | 'isComposing'>>

const press = (key: string, code: string, mods: Mods = {}, type = 'keyDown'): SelectModeKeyInput => ({
  type,
  key,
  code,
  meta: false,
  control: false,
  alt: false,
  shift: false,
  ...mods
})

const CMD: Mods = { meta: true }
const CTRL: Mods = { control: true }

describe('matchSelectModeKey', () => {
  it.each([
    ['Cmd+E', press('e', 'KeyE', CMD), true],
    ['Cmd+E with Caps Lock', press('E', 'KeyE', CMD), true],
    ['Cmd+E as a raw key press', press('e', 'KeyE', CMD, 'rawKeyDown'), true],
    ['Cmd on KeyE typing Cyrillic у', press('у', 'KeyE', CMD), true],
    ['AZERTY: e typed on KeyW', press('e', 'KeyW', CMD), true],
    ['a layout typing another ASCII letter on KeyE', press('f', 'KeyE', CMD), false],
    ['Ctrl+E is the other platforms\' chord', press('e', 'KeyE', CTRL), false],
    ['Cmd+Ctrl+E', press('e', 'KeyE', { ...CMD, control: true }), false],
    ['Cmd+Option+E', press('´', 'KeyE', { ...CMD, alt: true }), false],
    ['Cmd+Shift+E', press('E', 'KeyE', { ...CMD, shift: true }), false],
    ['E alone', press('e', 'KeyE'), false],
    ['a key release', press('e', 'KeyE', CMD, 'keyUp'), false],
    ['while an input method composes', press('e', 'KeyE', { ...CMD, isComposing: true }), false]
  ])('macOS: %s → %s', (_name, input, expected) => {
    expect(matchSelectModeKey(input, true)).toBe(expected)
  })

  it.each([
    ['Ctrl+E', press('e', 'KeyE', CTRL), true],
    ['Ctrl+E with Caps Lock', press('E', 'KeyE', CTRL), true],
    ['Ctrl on KeyE typing Cyrillic у', press('у', 'KeyE', CTRL), true],
    ['AZERTY: e typed on KeyW', press('e', 'KeyW', CTRL), true],
    ['AltGr+E typing € (Ctrl+Alt)', press('€', 'KeyE', { ...CTRL, alt: true }), false],
    ['Ctrl+Alt+E typing e', press('e', 'KeyE', { ...CTRL, alt: true }), false],
    ['Ctrl+Shift+E', press('E', 'KeyE', { ...CTRL, shift: true }), false],
    ['Ctrl+Win+E', press('e', 'KeyE', { ...CTRL, meta: true }), false],
    ['Win+E is the macOS chord', press('e', 'KeyE', CMD), false],
    ['the IME Process key', press('Process', 'KeyE', CTRL), false]
  ])('Windows and Linux: %s → %s', (_name, input, expected) => {
    expect(matchSelectModeKey(input, false)).toBe(expected)
  })
})

describe("agrees with browserKeys' pick binding", () => {
  const toBrowser = (i: SelectModeKeyInput): BrowserKeyInput => ({ ...i })

  // Every Cmd/Ctrl+E case of browserKeys.test.ts (025-AC-014 table and the AZERTY case), plus this file's edges.
  const cases: readonly SelectModeKeyInput[] = [
    press('e', 'KeyE', CMD),
    press('e', 'KeyE', CTRL),
    press('E', 'KeyE', CMD),
    press('E', 'KeyE', CTRL),
    press('e', 'KeyW', CTRL),
    press('e', 'KeyW', CMD),
    press('у', 'KeyE', CMD),
    press('у', 'KeyE', CTRL),
    press('f', 'KeyE', CTRL),
    press('€', 'KeyE', { ...CTRL, alt: true }),
    press('´', 'KeyE', { ...CMD, alt: true }),
    press('E', 'KeyE', { ...CTRL, shift: true }),
    press('e', 'KeyE', { ...CMD, control: true }),
    press('e', 'KeyE', { ...CTRL, meta: true }),
    press('e', 'KeyE'),
    press('e', 'KeyE', CTRL, 'keyUp'),
    press('e', 'KeyE', CMD, 'rawKeyDown'),
    press('e', 'KeyE', { ...CTRL, isComposing: true }),
    press('Process', 'KeyE', CTRL)
  ]

  it.each([
    ['darwin', true],
    ['win32', false],
    ['linux', false]
  ] as const)('on %s, every case matches exactly when the browser reads it as pick', (platform, mac) => {
    for (const c of cases) {
      expect({ c, select: matchSelectModeKey(c, mac) }).toEqual({ c, select: matchBrowserKey(toBrowser(c), platform) === 'pick' })
    }
  })
})

describe('selectModeKeyFromDomEvent', () => {
  it('reads a DOM keydown as the press main sees', () => {
    const dom = { type: 'keydown', key: 'e', code: 'KeyE', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }
    expect(selectModeKeyFromDomEvent(dom)).toEqual({ ...press('e', 'KeyE', CTRL), isComposing: false })
    expect(matchSelectModeKey(selectModeKeyFromDomEvent(dom), false)).toBe(true)
    expect(matchSelectModeKey(selectModeKeyFromDomEvent({ ...dom, type: 'keyup' }), false)).toBe(false)
    expect(matchSelectModeKey(selectModeKeyFromDomEvent({ ...dom, isComposing: true }), false)).toBe(false)
  })
})
