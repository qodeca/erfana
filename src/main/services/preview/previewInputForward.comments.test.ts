// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * The comment-mode toggle and Esc in comment mode (docs/designs/
 * html-preview-comments.md §3, §7.1, §10.1; M-052).
 */
import { describe, expect, it, vi } from 'vitest'
import {
  PREVIEW_COMMENT_TOGGLE,
  PREVIEW_FORWARDED_SHORTCUTS,
  attachInputForwarding,
  matchCommentToggle,
  matchForwardedShortcut,
  type CommentKeyState,
  type ForwardableInput,
  type InputForwardEvent
} from './previewInputForward'

function keyDown(overrides: Partial<ForwardableInput>): ForwardableInput {
  return { type: 'keyDown', key: '', code: '', control: false, meta: false, alt: false, shift: false, ...overrides }
}

const ON: CommentKeyState = { enabled: () => true, modeOn: () => false }
const MODE_ON: CommentKeyState = { enabled: () => true, modeOn: () => true }
const OFF: CommentKeyState = { enabled: () => false, modeOn: () => false }

const CTRL_ALT_M = keyDown({ key: 'm', code: 'KeyM', control: true, alt: true })
const CMD_OPT_M = keyDown({ key: 'µ', code: 'KeyM', meta: true, alt: true })

describe('M-052 the comment-mode toggle', () => {
  it('is its own frozen row, and only the comment stepper pair (C-13) and the Select-mode key (#507) joined the forward list', () => {
    expect(Object.isFrozen(PREVIEW_COMMENT_TOGGLE)).toBe(true)
    expect(PREVIEW_FORWARDED_SHORTCUTS.map(row => row.key)).toEqual(['f', 's', 'w', 'Escape', 'back', 'forward', 'comment-next', 'comment-previous', 'select-mode'])
  })

  it('M-052 matches the typed m with exactly Ctrl+Alt (Windows, Linux) or Cmd+Option (macOS)', () => {
    expect(matchForwardedShortcut(CTRL_ALT_M, 'win32', ON)).toBe('comment-mode')
    expect(matchForwardedShortcut(CTRL_ALT_M, 'linux', ON)).toBe('comment-mode')
    expect(matchForwardedShortcut({ ...CTRL_ALT_M, key: 'M' }, 'win32', ON)).toBe('comment-mode')
    expect(matchForwardedShortcut(CMD_OPT_M, 'darwin', ON)).toBe('comment-mode')
    expect(matchForwardedShortcut({ ...CMD_OPT_M, key: 'm' }, 'darwin', ON)).toBe('comment-mode')
  })

  it('M-052 AltGr+M typing µ is not captured, nor is the physical key under another letter', () => {
    // AltGr is Ctrl+Alt on Windows; on a German layout it types µ.
    expect(matchCommentToggle({ ...CTRL_ALT_M, key: 'µ' }, 'win32')).toBe(false)
    // An AZERTY-style layout where the M position types another letter.
    expect(matchCommentToggle({ ...CTRL_ALT_M, key: ',', code: 'KeyM' }, 'win32')).toBe(false)
    // A layout where `m` sits on another physical key still matches.
    expect(matchCommentToggle({ ...CTRL_ALT_M, code: 'Semicolon' }, 'win32')).toBe(true)
  })

  it('M-052 Cmd+Option+M on macOS matches whatever non-ASCII character Option types on the M key', () => {
    // Polish layout: Option+M types Ķ (U+0136), seen on a real Mac.
    expect(matchCommentToggle({ ...CMD_OPT_M, key: String.fromCharCode(0x136) }, 'darwin')).toBe(true)
    // A layout whose M position types another ASCII letter keeps its chord.
    expect(matchCommentToggle({ ...CMD_OPT_M, key: ',' }, 'darwin')).toBe(false)
    // A non-ASCII character on another physical key is not the toggle.
    expect(matchCommentToggle({ ...CMD_OPT_M, code: 'KeyN' }, 'darwin')).toBe(false)
  })

  it('M-052 any other modifier set is not the toggle', () => {
    for (const input of [
      { ...CTRL_ALT_M, shift: true },
      { ...CTRL_ALT_M, meta: true },
      { ...CTRL_ALT_M, alt: false },
      { ...CTRL_ALT_M, control: false },
      { ...CTRL_ALT_M, type: 'keyUp' },
      keyDown({ key: 'm' })
    ]) {
      expect(matchCommentToggle(input, 'win32')).toBe(false)
    }
    expect(matchCommentToggle({ ...CMD_OPT_M, control: true }, 'darwin')).toBe(false)
    expect(matchCommentToggle(CTRL_ALT_M, 'darwin')).toBe(false)
    expect(matchCommentToggle(CMD_OPT_M, 'win32')).toBe(false)
  })

  it('M-052 is the page\'s own chord while comments are off, or unwired', () => {
    expect(matchForwardedShortcut(CTRL_ALT_M, 'win32', OFF)).toBeNull()
    expect(matchForwardedShortcut(CTRL_ALT_M, 'win32')).toBeNull()
  })
})

describe('Esc in comment mode', () => {
  const escape = keyDown({ key: 'Escape', code: 'Escape' })

  it('stays with the page while comment mode is on, so its preload leaves the mode', () => {
    expect(matchForwardedShortcut(escape, 'win32', MODE_ON)).toBeNull()
  })

  it('is forwarded as before otherwise, and the other keys are unchanged in the mode', () => {
    expect(matchForwardedShortcut(escape, 'win32', ON)).toBe('Escape')
    expect(matchForwardedShortcut(escape, 'win32')).toBe('Escape')
    expect(matchForwardedShortcut(keyDown({ key: 'f', control: true }), 'win32', MODE_ON)).toBe('f')
  })

  it('the attached listener prevents the toggle\'s default and leaves Esc alone in the mode', () => {
    let listener: ((event: InputForwardEvent, input: ForwardableInput) => void) | undefined
    const target = {
      on: vi.fn((_event: 'before-input-event', l: typeof listener) => (listener = l)),
      removeListener: vi.fn()
    }
    let mode = false
    const forwarded: string[] = []
    const detach = attachInputForwarding(target, key => forwarded.push(key), 'win32', {
      enabled: () => true,
      modeOn: () => mode
    })
    const toggleEvent = { preventDefault: vi.fn() }
    listener!(toggleEvent, CTRL_ALT_M)
    expect(toggleEvent.preventDefault).toHaveBeenCalledTimes(1)
    mode = true
    const escEvent = { preventDefault: vi.fn() }
    listener!(escEvent, escape)
    expect(escEvent.preventDefault).not.toHaveBeenCalled()
    expect(forwarded).toEqual(['comment-mode'])
    detach()
    expect(target.removeListener).toHaveBeenCalledTimes(1)
  })
})

describe('C-13 the comment stepper keys with focus in the page', () => {
  const ALT_F9 = keyDown({ key: 'F9', code: 'F9', alt: true })
  const ALT_SHIFT_F9 = keyDown({ key: 'F9', code: 'F9', alt: true, shift: true })

  it('024-AC-019 C-13 Alt+F9 is the next comment and Alt+Shift+F9 the previous, on every system, while comments are on', () => {
    for (const platform of ['darwin', 'win32', 'linux'] as const) {
      expect(matchForwardedShortcut(ALT_F9, platform, ON)).toBe('comment-next')
      expect(matchForwardedShortcut(ALT_SHIFT_F9, platform, ON)).toBe('comment-previous')
      expect(matchForwardedShortcut(ALT_F9, platform, MODE_ON)).toBe('comment-next')
    }
  })

  it('024-AC-019 C-13 off for the view, or with Ctrl, Cmd or no Alt, the press stays with the page', () => {
    expect(matchForwardedShortcut(ALT_F9, 'win32', OFF)).toBeNull()
    expect(matchForwardedShortcut(ALT_F9, 'win32')).toBeNull()
    expect(matchForwardedShortcut({ ...ALT_F9, control: true }, 'win32', ON)).toBeNull()
    expect(matchForwardedShortcut({ ...ALT_F9, meta: true }, 'darwin', ON)).toBeNull()
    expect(matchForwardedShortcut(keyDown({ key: 'F9', code: 'F9' }), 'win32', ON)).toBeNull()
    expect(matchForwardedShortcut(keyDown({ key: 'F8', code: 'F8', alt: true }), 'win32', ON)).toBeNull()
    expect(matchForwardedShortcut({ ...ALT_F9, type: 'keyUp' }, 'win32', ON)).toBeNull()
  })

  it('024-AC-019 C-13 matches the physical key: an F-row that types something else still steps', () => {
    expect(matchForwardedShortcut(keyDown({ key: 'MediaPlayPause', code: 'F9', alt: true }), 'darwin', ON)).toBe('comment-next')
  })

  it('024-AC-019 C-13 the forwarder hides the press from the page and reports the step', () => {
    let listener: ((event: InputForwardEvent, input: ForwardableInput) => void) | undefined
    const target = { on: vi.fn((_: 'before-input-event', l: typeof listener) => (listener = l)), removeListener: vi.fn() }
    const forwarded: string[] = []
    attachInputForwarding(target, key => forwarded.push(key), 'win32', ON)
    const event = { preventDefault: vi.fn() }
    listener!(event, ALT_SHIFT_F9)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(forwarded).toEqual(['comment-previous'])
  })
})

describe('K-1 main records the menu key', () => {
  function attached(state: Partial<CommentKeyState> = {}) {
    const listeners: Array<(event: InputForwardEvent, input: ForwardableInput) => void> = []
    const target = {
      on: (_event: 'before-input-event', listener: (event: InputForwardEvent, input: ForwardableInput) => void) => void listeners.push(listener),
      removeListener: () => {}
    }
    const pressed = vi.fn()
    const forwarded: string[] = []
    attachInputForwarding(target, key => forwarded.push(key), 'darwin', { ...ON, menuKeyPressed: pressed, ...state })
    const press = (input: ForwardableInput): ReturnType<typeof vi.fn> => {
      const event = { preventDefault: vi.fn() }
      listeners.forEach(listener => listener(event, input))
      return event.preventDefault
    }
    return { press, pressed, forwarded }
  }
  const SHIFT_F10 = keyDown({ key: 'F10', code: 'F10', shift: true })
  const MENU_KEY = keyDown({ key: 'ContextMenu', code: 'ContextMenu' })

  it.each([
    ['Shift+F10', SHIFT_F10],
    ['the Menu key', MENU_KEY]
  ])('K-1 %s is recorded, and stays with the page: nothing is forwarded or cancelled', (_name, input) => {
    const { press, pressed, forwarded } = attached()
    const preventDefault = press(input)
    expect(pressed).toHaveBeenCalledTimes(1)
    expect(preventDefault).not.toHaveBeenCalled()
    expect(forwarded).toEqual([])
  })

  it.each([
    ['plain F10', keyDown({ key: 'F10', code: 'F10' })],
    ['Ctrl+Shift+F10', { ...SHIFT_F10, control: true }],
    ['Cmd+Shift+F10', { ...SHIFT_F10, meta: true }],
    ['Alt+Shift+F10', { ...SHIFT_F10, alt: true }],
    ['Alt+Menu', { ...MENU_KEY, alt: true }],
    ['a release', { ...SHIFT_F10, type: 'keyUp' }],
    ['a held key repeating', { ...SHIFT_F10, isAutoRepeat: true }]
  ])('L-1 %s is not a press of the menu key', (_name, input) => {
    const { press, pressed } = attached()
    press(input)
    expect(pressed).not.toHaveBeenCalled()
  })

  describe('L-1 in comment mode the picker keys are recorded instead', () => {
    const ENTER = keyDown({ key: 'Enter', code: 'Enter' })
    const inMode = (state: Partial<CommentKeyState> = {}) => {
      const pickKeyPressed = vi.fn()
      return { ...attached({ modeOn: () => true, pickKeyPressed, ...state }), pickKeyPressed }
    }

    it.each([
      ['Enter', ENTER],
      ['Shift+F10', SHIFT_F10],
      ['the Menu key', MENU_KEY]
    ])('L-1 %s is recorded, and stays with the page', (_name, input) => {
      const { press, pickKeyPressed, forwarded } = inMode()
      const preventDefault = press(input)
      expect(pickKeyPressed).toHaveBeenCalledTimes(1)
      expect(preventDefault).not.toHaveBeenCalled()
      expect(forwarded).toEqual([])
    })

    it.each([
      ['a held Enter', { ...ENTER, isAutoRepeat: true }],
      ['a release', { ...ENTER, type: 'keyUp' }],
      ['Tab, which only moves', keyDown({ key: 'Tab', code: 'Tab' })],
      ['a letter', keyDown({ key: 'a', code: 'KeyA' })]
    ])('L-1 %s buys no pick', (_name, input) => {
      const { press, pickKeyPressed } = inMode()
      press(input)
      expect(pickKeyPressed).not.toHaveBeenCalled()
    })

    it('L-1 Enter buys nothing outside comment mode or with comments off', () => {
      const outside = inMode({ modeOn: () => false })
      outside.press(ENTER)
      expect(outside.pickKeyPressed).not.toHaveBeenCalled()
      const off = inMode({ enabled: () => false })
      off.press(ENTER)
      expect(off.pickKeyPressed).not.toHaveBeenCalled()
    })
  })

  it('L-1 it is recorded only while the page could ask: comments on, comment mode off', () => {
    const off = attached({ enabled: () => false })
    off.press(SHIFT_F10)
    expect(off.pressed).not.toHaveBeenCalled()
    const mode = attached({ modeOn: () => true })
    mode.press(SHIFT_F10)
    expect(mode.pressed).not.toHaveBeenCalled()
  })
})

describe('#507 D16 the Select-mode key with focus in the page', () => {
  const CMD_E = keyDown({ key: 'e', code: 'KeyE', meta: true })
  const CTRL_E = keyDown({ key: 'e', code: 'KeyE', control: true })

  it('507-2 Cmd+E (macOS) and Ctrl+E (elsewhere) are forwarded as select-mode while comments are on, mode off or on', () => {
    expect(matchForwardedShortcut(CMD_E, 'darwin', ON)).toBe('select-mode')
    expect(matchForwardedShortcut(CMD_E, 'darwin', MODE_ON)).toBe('select-mode')
    expect(matchForwardedShortcut(CTRL_E, 'win32', ON)).toBe('select-mode')
    expect(matchForwardedShortcut(CTRL_E, 'linux', MODE_ON)).toBe('select-mode')
    // A layout typing no ASCII on the E key (Cyrillic у) still is the key; the typed e on another key too.
    expect(matchForwardedShortcut({ ...CTRL_E, key: 'у' }, 'linux', ON)).toBe('select-mode')
    expect(matchForwardedShortcut({ ...CTRL_E, code: 'KeyW' }, 'win32', ON)).toBe('select-mode')
  })

  it('507-2 Cmd/Ctrl+Alt+M still toggles, as its own row, and is never forwarded as select-mode', () => {
    expect(matchForwardedShortcut(CTRL_ALT_M, 'win32', ON)).toBe('comment-mode')
    expect(matchForwardedShortcut(CMD_OPT_M, 'darwin', MODE_ON)).toBe('comment-mode')
  })

  it('stays with the page while comments are off or unwired, on the other platform\'s modifier, and with any other modifier', () => {
    expect(matchForwardedShortcut(CMD_E, 'darwin', OFF)).toBeNull()
    expect(matchForwardedShortcut(CMD_E, 'darwin')).toBeNull()
    expect(matchForwardedShortcut(CTRL_E, 'darwin', ON)).toBeNull()
    expect(matchForwardedShortcut(CMD_E, 'win32', ON)).toBeNull()
    for (const extra of [{ shift: true }, { alt: true }, { meta: true }]) {
      expect(matchForwardedShortcut({ ...CTRL_E, ...extra }, 'win32', ON)).toBeNull()
    }
    expect(matchForwardedShortcut(keyDown({ key: 'e', code: 'KeyE' }), 'win32', ON)).toBeNull()
    expect(matchForwardedShortcut({ ...CTRL_E, type: 'keyUp' }, 'win32', ON)).toBeNull()
  })

  it('the forwarder hides the press from the page and reports select-mode', () => {
    let listener: ((event: InputForwardEvent, input: ForwardableInput) => void) | undefined
    const onShortcut = vi.fn()
    attachInputForwarding({ on: (_e, l) => void (listener = l), removeListener: vi.fn() }, onShortcut, 'darwin', MODE_ON)
    const event = { preventDefault: vi.fn() }
    listener?.(event, CMD_E)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(onShortcut).toHaveBeenCalledExactlyOnceWith('select-mode')
  })
})
